import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assertDisposableDatabaseUrl} from './helpers/test-database-url.mjs';
import {postIsolatedLocalLedger} from '../src/isolated-local-ledger.mjs';
import {createCanonicalPosting} from '../src/canonical-posting.mjs';

const url=process.env.SMD_TEST_DATABASE_URL;
if(url)assertDisposableDatabaseUrl(url);
if(!url){
 test('isolated ledger requires disposable local PostgreSQL smd_erp_test',{
  skip:'No SMD_TEST_DATABASE_URL — real database triggers NOT exercised'},()=>{});
}else{
 const [{Pool},{default:argon2}]=await Promise.all([
  import('pg'),import('argon2')]);
 process.env.DATABASE_URL=url;
 process.env.SMD_ALLOWED_ORIGIN='http://localhost:5173';
 process.env.SMD_TEST_MODE='1';
 const {app,db:apiDb}=await import('../src/server.mjs');
 const pool=new Pool({connectionString:url,max:6,statement_timeout:10000});
 const fresh=()=>randomUUID();
 async function createBusiness(){
  const organisationId=(await pool.query(
   'INSERT INTO organisations(name) VALUES($1) RETURNING id',
   ['SMD test ledger '+fresh()])).rows[0].id;
  const email='ledger-'+fresh()+'@example.invalid';
  const password='disposable-ledger-only-pass-321';
  const actorId=(await pool.query(
   'INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id',
   [email,await argon2.hash(password)])).rows[0].id;
  await pool.query(
   "INSERT INTO memberships(organisation_id,user_id,role) VALUES($1,$2,'ADMIN')",
   [organisationId,actorId]);
  return {organisationId,actorId,email,password,principal:{
   organisation_id:organisationId,user_id:actorId}};
 }
 async function account(org,code,unit='INR_PAISE'){
  return (await pool.query('INSERT INTO smd_ledger_accounts('+
   'organisation_id,account_code,account_name,account_kind,unit) '+
   "VALUES($1,$2,$3,'ASSET',$4) RETURNING id",
   [org,code,'Isolated test ledger '+code,unit])).rows[0].id;
 }
 const command=(who,a,b,operationId=fresh(),aVersion=0,bVersion=0)=>({
  schema:'SMD_POSTING_COMMAND_V1',organisationId:who.organisationId,
  operationId,actorId:who.actorId,deviceId:fresh(),
  domain:'ACCOUNTING',intent:'ACCOUNT_TRANSFER',
  expectedVersions:[
   {entityKind:'LEDGER_ACCOUNT',entityId:a,version:aVersion},
   {entityKind:'LEDGER_ACCOUNT',entityId:b,version:bVersion}
  ],
  lines:[
   {accountId:a,unit:'INR_PAISE',deltaAtoms:'125050'},
   {accountId:b,unit:'INR_PAISE',deltaAtoms:'-125050'}
  ]
 });
 test('transactional local ledger, idempotency, inter-tenant FK and DB immutability',async()=>{
  try{
   assert.equal((await pool.query('SELECT current_database() AS n')).rows[0].n,'smd_erp_test');
   const has=(await pool.query(
    "SELECT to_regclass('public.smd_ledger_postings') AS p, "+
    "to_regclass('public.smd_ledger_lines') AS l")).rows[0];
   assert.ok(has.p&&has.l,'Apply migration 009 to disposable database first');
   const x=await createBusiness(),y=await createBusiness();
   const a=await account(x.organisationId,'CASH-'+fresh().slice(0,8).toUpperCase());
   const b=await account(x.organisationId,'BANK-'+fresh().slice(0,8).toUpperCase());
   const foreign=await account(y.organisationId,'OTHER-'+fresh().slice(0,8).toUpperCase());
   const posting=command(x,a,b);
   const first=await postIsolatedLocalLedger({db:pool,principal:x.principal,command:posting});
   assert.equal(first.sealed,true);
   assert.equal(first.localOnly,true);
   assert.equal(first.replayed,false);
   const replay=await postIsolatedLocalLedger({db:pool,principal:x.principal,command:posting});
   assert.equal(replay.replayed,true);
   assert.equal(replay.fingerprint,first.fingerprint);
   const versions=(await pool.query(
    'SELECT row_version FROM smd_ledger_accounts WHERE organisation_id=$1 '+
    'AND id=ANY($2::uuid[]) ORDER BY id',[x.organisationId,[a,b]])).rows;
   assert.deepEqual(versions.map(r=>r.row_version),[1,1]);
   const sums=(await pool.query(
    'SELECT unit,sum(delta_atoms)::text AS balance '+
    'FROM smd_ledger_lines WHERE organisation_id=$1 AND operation_id=$2 '+
    'GROUP BY unit',[x.organisationId,posting.operationId])).rows;
   assert.deepEqual(sums,[{unit:'INR_PAISE',balance:'0'}]);
   await assert.rejects(
    pool.query('DELETE FROM smd_ledger_lines WHERE organisation_id=$1 AND operation_id=$2',
     [x.organisationId,posting.operationId]),/immutable/i);
   await assert.rejects(
    pool.query("UPDATE smd_ledger_postings SET sealed=false WHERE organisation_id=$1 AND operation_id=$2",
     [x.organisationId,posting.operationId]),/immutable/i);
   await assert.rejects(
    pool.query('INSERT INTO smd_ledger_lines('+
     'organisation_id,operation_id,line_index,account_id,unit,delta_atoms) '+
     "VALUES($1,$2,9,$3,'INR_PAISE',1)",[x.organisationId,posting.operationId,a]),
     /unsealed|immutable/i);
   const otherOperation=command(x,a,foreign);
   await assert.rejects(
    postIsolatedLocalLedger({db:pool,principal:x.principal,command:otherOperation}),
    /missing or cross-business/i);
   const badHash={...posting,intent:'OTHER_TRANSFER'};
   await assert.rejects(
    postIsolatedLocalLedger({db:pool,principal:x.principal,command:badHash}),
    /different journal content/i);
   const two=command(x,a,b,fresh(),1,1);
   const three=command(x,a,b,fresh(),1,1);
   const results=await Promise.allSettled([
    postIsolatedLocalLedger({db:pool,principal:x.principal,command:two}),
    postIsolatedLocalLedger({db:pool,principal:x.principal,command:three})
   ]);
   assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
   assert.equal(results.filter(r=>r.status==='rejected').length,1);
   const after=(await pool.query(
    'SELECT row_version FROM smd_ledger_accounts '+
    'WHERE organisation_id=$1 AND id=ANY($2::uuid[]) ORDER BY id',
    [x.organisationId,[a,b]])).rows;
   assert.deepEqual(after.map(r=>r.row_version),[2,2]);
   // An attacker using direct SQL must not seal mathematically balanced
   // lines if the stored source command identifies another item, party,
   // business, operator, intent or exact quantity.
   async function assertUnsealable(source,receiptIntent,amounts,expectedError){
    const cx=await pool.connect();
    try{
     await cx.query('BEGIN');
     const operation=source.operationId;
     await cx.query(
      'INSERT INTO smd_ledger_postings('+
      'organisation_id,operation_id,actor_id,device_id,domain,intent,'+
      'fingerprint,canonical) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)',
      [x.organisationId,operation,x.actorId,source.deviceId,'ACCOUNTING',
       receiptIntent,'a'.repeat(64),JSON.stringify(source)]);
     for(let i=0;i<source.lines.length;i++){
      const l=source.lines[i];
      await cx.query(
       'INSERT INTO smd_ledger_lines('+
       'organisation_id,operation_id,line_index,account_id,unit,delta_atoms) '+
       'VALUES($1,$2,$3,$4,$5,$6::numeric(19,0))',
       [x.organisationId,operation,i,l.accountId,l.unit,amounts?.[i]??l.deltaAtoms]);
     }
     await assert.rejects(
      cx.query('UPDATE smd_ledger_postings SET sealed=true '+
       'WHERE organisation_id=$1 AND operation_id=$2',
       [x.organisationId,operation]),expectedError);
    }finally{
     await cx.query('ROLLBACK').catch(()=>{});
     cx.release();
    }
   }
   const correct=createCanonicalPosting(command(x,a,b)).canonical;
   await assertUnsealable(correct,'FORGED_INTENT',null,/metadata.*disagree/i);
   const anotherBusiness={...createCanonicalPosting(command(x,a,b)).canonical,
    organisationId:y.organisationId};
   await assertUnsealable(anotherBusiness,'ACCOUNT_TRANSFER',null,
    /metadata.*disagree/i);
   const offset=createCanonicalPosting(command(x,a,b)).canonical;
   await assertUnsealable(offset,'ACCOUNT_TRANSFER',
    offset.lines.map(l=>l.deltaAtoms.startsWith('-')?'-125051':'125051'),
    /lines disagree/i);
   // Inserting an already-sealed receipt must not bypass the
   // balance validation and immutability machinery.
   await assert.rejects(
    pool.query('INSERT INTO smd_ledger_postings('+
     'organisation_id,operation_id,actor_id,device_id,domain,intent,'+
     'fingerprint,canonical,sealed) VALUES($1,$2,$3,$4,\'ACCOUNTING\','+
     '\'TEST\',$5,$6::jsonb,true)',
     [x.organisationId,fresh(),x.actorId,fresh(),'0'.repeat(64),'{}']),
    /must begin unsealed/i);
   // The deferred database constraint also refuses a forged unsealed
   // posting, even if somebody bypassed the Node posting function.
   await assert.rejects(
    pool.query('INSERT INTO smd_ledger_postings('+
     'organisation_id,operation_id,actor_id,device_id,domain,intent,'+
     'fingerprint,canonical) VALUES($1,$2,$3,$4,\'ACCOUNTING\',\'TEST\',$5,$6::jsonb)',
     [x.organisationId,fresh(),x.actorId,fresh(),'0'.repeat(64),'{}']),
    /cannot commit before sealing/i);
  // Verify authenticated, administrator-only local accounting reads against
  // committed PostgreSQL postings, including two-business isolation.
  const login=async who=>{
   const res=await app.inject({method:'POST',url:'/v1/auth/login',
    payload:{email:who.email,password:who.password}});
   assert.equal(res.statusCode,200,res.body);
   return res.json().token;
  };
  const aToken=await login(x),bToken=await login(y);
  const ledgerGet=token=>app.inject({method:'GET',
   url:'/v1/accounting/local-ledger?limit=50',
   headers:{authorization:'Bearer '+token}});
  const xView=await ledgerGet(aToken);
  assert.equal(xView.statusCode,200,xView.body);
  assert.equal(xView.json().readOnly,true);
  assert.equal(xView.json().cloudConfirmed,false);
  const accountBalances=new Map(xView.json().accounts.map(v=>[
   v.accountId,v.balanceAtoms]));
  assert.equal(accountBalances.get(a),'250100');
  assert.equal(accountBalances.get(b),'-250100');
  assert.equal(xView.json().postings.length,2);
  const yView=await ledgerGet(bToken);
  assert.equal(yView.statusCode,200,yView.body);
  assert.deepEqual(yView.json().accounts.map(v=>v.accountId),[foreign]);
  assert.equal(yView.json().accounts[0].balanceAtoms,'0');
  assert.equal(yView.json().postings.length,0);
  const wrongOrg=await app.inject({method:'GET',
   url:'/v1/accounting/local-ledger?organisationId='+y.organisationId,
   headers:{authorization:'Bearer '+aToken}});
  assert.equal(wrongOrg.statusCode,400);
  assert.equal((await app.inject({method:'GET',
   url:'/v1/accounting/local-ledger'})).statusCode,401);
  }finally{await app.close();await apiDb.end();await pool.end();}
 });
}
