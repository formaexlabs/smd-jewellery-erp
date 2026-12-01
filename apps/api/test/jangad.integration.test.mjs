import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assertDisposableDatabaseUrl} from './helpers/test-database-url.mjs';
import {canonicalJangadReturn,issueIsolatedJangad,returnIsolatedJangadItem,readIsolatedJangadVoucher}
 from '../src/isolated-jangad.mjs';

// Source, photography and accounting are not yet integrated into a public UI.
// This suite mutates only an explicitly opted-in disposable loopback database.
const url=process.env.SMD_TEST_DATABASE_URL;
if(url)assertDisposableDatabaseUrl(url);
if(!url){
 test('Jangad integration requires a disposable local PostgreSQL database',{
  skip:'No local smd_erp_test; real database Jangad triggers NOT verified'},()=>{});
}else{
 const [{Pool},{default:argon2}]=await Promise.all([import('pg'),import('argon2')]);
 process.env.DATABASE_URL=url;
 process.env.SMD_ALLOWED_ORIGIN='http://localhost:5173';
 process.env.SMD_TEST_MODE='1';
 const {app,db:apiDb}=await import('../src/server.mjs');
 const db=new Pool({connectionString:url,max:6,statement_timeout:20000});
 const auth=async(x)=>{
  const response=await app.inject({method:'POST',url:'/v1/auth/login',
   payload:{email:x.email,password:x.password}});
  assert.equal(response.statusCode,200,response.body);
  return response.json().token;
 };
 const get=async(token,urlPath)=>app.inject({method:'GET',url:urlPath,
  headers:{authorization:'Bearer '+token}});
 const pilotPost=(token,urlPath,payload,idempotencyKey)=>app.inject({
  method:'POST',url:urlPath,payload,
  headers:{authorization:'Bearer '+token,
   'idempotency-key':idempotencyKey}
 });
 const fresh=()=>randomUUID();
 const createBusiness=async()=>{
  const org=(await db.query('INSERT INTO organisations(name) VALUES($1) RETURNING id',
   ['SMD disposable Jangad '+fresh()])).rows[0].id;
  const email='jangad-'+fresh()+'@example.invalid';
  const password='disposable-jangad-test-password-123';
  const actor=(await db.query('INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id',
   [email,await argon2.hash(password)])).rows[0].id;
  await db.query("INSERT INTO memberships(organisation_id,user_id,role) VALUES($1,$2,'ADMIN')",[org,actor]);
  const party=(await db.query('INSERT INTO smd_jangad_parties('+
   'organisation_id,party_code,display_name,created_by) VALUES($1,$2,$3,$4) RETURNING id',
   [org,'PARTY-'+fresh().slice(0,10).toUpperCase(),'Synthetic exhibition party',actor])).rows[0].id;
  return {org,actor,party,email,password,
   principal:{organisation_id:org,user_id:actor}};
 };
 const item=async(x,n,tagCode='JANGAD-'+n+'-'+fresh().slice(0,8).toUpperCase())=>{
  const r=await db.query('INSERT INTO inventory_items('+
   'organisation_id,tag_code,description,category,metal,purity_permille,'+
   'gross_weight_g,deduction_weight_g,location,created_by) '+
   "VALUES($1,$2,'Disposable tagged piece','Rings','GOLD',916.0,10.000,1.000,'Vault A',$3) "+
   'RETURNING id,tag_code,row_version',
   [x.org,tagCode,x.actor]);
  return r.rows[0];
 };
 const issue=(x,items,extra={})=>({
  schema:'SMD_JANGAD_ISSUE_V1',organisationId:x.org,voucherId:fresh(),
  voucherCode:'JA-'+fresh().slice(0,10).toUpperCase(),
  actorId:x.actor,partyId:x.party,purpose:'EXHIBITION',dueAt:null,
  note:'Synthetic exhibition custody with no charge',
  lines:items.map(it=>({itemId:it.id,tagCode:it.tag_code,
   expectedVersion:it.row_version})),...extra
 });
 const returning=(x,command,stockItem,extra={})=>({
  schema:'SMD_JANGAD_RETURN_V1',organisationId:x.org,
  operationId:fresh(),voucherId:command.voucherId,itemId:stockItem.id,
  actorId:x.actor,condition:'GOOD',
  note:'Good condition verified synthetic custody return',...extra
 });
 test('Jangad: 50 issued, 45 returned, 5 outstanding, tenant isolation, immutable reservations and concurrent issue serialization and non-GOOD return rejection',async()=>{
  try{
   assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name,'smd_erp_test');
   const r=await db.query("SELECT to_regclass('public.smd_jangad_vouchers') AS vouchers,"+
    "to_regclass('public.smd_jangad_returns') AS returns");
   assert.ok(r.rows[0].vouchers&&r.rows[0].returns,
    'Apply local-only migration 010 to disposable PostgreSQL first');
   const a=await createBusiness(),b=await createBusiness();
   // Two independent issue transactions must serialize on the same physical
   // inventory row. Hold the row first so both attempts are demonstrably
   // blocked before either is allowed to proceed.
   const raceBusiness=await createBusiness();
   const contested=await item(raceBusiness,999);
   const raceCommands=[
    issue(raceBusiness,[contested]),
    issue(raceBusiness,[contested])
   ];
   const blocker=await db.connect(),raceAttempts=[];
   try{
    await blocker.query('BEGIN');
    await blocker.query(
     'SELECT id FROM inventory_items WHERE organisation_id=$1 AND id=$2 FOR UPDATE',
     [raceBusiness.org,contested.id]);
    const firstAttempt=issueIsolatedJangad({
     db,principal:raceBusiness.principal,command:raceCommands[0]});
    const secondAttempt=issueIsolatedJangad({
     db,principal:raceBusiness.principal,command:raceCommands[1]});
    // Attach rejection handlers immediately while both transactions wait.
    firstAttempt.catch(()=>{});secondAttempt.catch(()=>{});
    raceAttempts.push(firstAttempt,secondAttempt);
    const deadline=Date.now()+5000;
    let waiting=0;
    while(Date.now()<deadline){
     const blocked=await db.query(
      "SELECT count(*)::int AS n FROM pg_stat_activity "+
      "WHERE datname=current_database() AND wait_event_type='Lock' "+
      "AND query LIKE 'SELECT id,tag_code,row_version,status FROM inventory_items%'");
     waiting=Number(blocked.rows[0]?.n||0);
     if(waiting===2)break;
     await new Promise(resolve=>setTimeout(resolve,25));
    }
    assert.equal(waiting,2,
     'Both same-item issue transactions must be waiting on the held stock row');
    await blocker.query('COMMIT');
    const outcomes=await Promise.allSettled(raceAttempts);
    assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1,
     'Exactly one concurrent issue may reserve a tagged item');
    assert.equal(outcomes.filter(x=>x.status==='rejected').length,1,
     'The losing issue must fail after the stock row version changes');
    const winner=outcomes.find(x=>x.status==='fulfilled').value;
    assert.equal(winner.issued,1);
    const activeRace=await db.query(
     'SELECT count(*)::int AS n FROM smd_jangad_active_items '+
     'WHERE organisation_id=$1 AND item_id=$2',
     [raceBusiness.org,contested.id]);
    assert.equal(activeRace.rows[0].n,1,
     'Only one durable active custody reservation may exist');
    const voucherRace=await db.query(
     'SELECT count(*)::int AS n FROM smd_jangad_vouchers '+
     'WHERE organisation_id=$1 AND sealed=true',[raceBusiness.org]);
    assert.equal(voucherRace.rows[0].n,1,
     'The losing transaction must not leave an orphan voucher');
    const versionRace=await db.query(
     'SELECT row_version FROM inventory_items WHERE organisation_id=$1 AND id=$2',
     [raceBusiness.org,contested.id]);
    assert.equal(Number(versionRace.rows[0].row_version),Number(contested.row_version)+1,
     'The winning issue must increment the stock version exactly once');
   }finally{
    await blocker.query('ROLLBACK').catch(()=>{});
    blocker.release();
    if(raceAttempts.length)await Promise.allSettled(raceAttempts);
   }
   // Direct SQL must not create a fake sealed voucher without any
   // source-checked reserved pieces (pre-sealed INSERT bypass).
   await assert.rejects(db.query(
    'INSERT INTO smd_jangad_vouchers('+
    'organisation_id,id,voucher_code,party_id,purpose,note,actor_id,'+
    'fingerprint,canonical,sealed) '+
    "VALUES($1,$2,$3,$4,'SAMPLE',$5,$6,$7,$8::jsonb,true)",
    [a.org,fresh(),'JA-'+fresh().slice(0,10).toUpperCase(),a.party,
     'Direct SQL must not bypass custody checks',a.actor,
     'f'.repeat(64),'{}']),
    /must begin unsealed/);
   // Deferred constraint must stop an unsealed voucher from committing.
   await assert.rejects(db.query(
    'INSERT INTO smd_jangad_vouchers('+
    'organisation_id,id,voucher_code,party_id,purpose,note,actor_id,'+
    'fingerprint,canonical) '+
    "VALUES($1,$2,$3,$4,'SAMPLE',$5,$6,$7,$8::jsonb)",
    [a.org,fresh(),'JA-'+fresh().slice(0,10).toUpperCase(),a.party,
     'Direct SQL unsealed custody must not commit',a.actor,
     'f'.repeat(64),'{}']),
    /cannot commit unsealed/);
   const pieces=[];
   for(let n=0;n<50;n++)pieces.push(await item(a,n));
   // The same tag may belong to a different business, never the same owner.
   const foreign=await item(b,0,pieces[0].tag_code);
   const cmd=issue(a,pieces);
   // Hold a REPEATABLE READ snapshot from BEFORE issue. A later stock edit
   // using that snapshot MUST serialize-fail after custody bumps row_version.
   let issued;
   const stale=await db.connect();
   let staleOpen=false;
   try{
    await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ');staleOpen=true;
    const before=(await stale.query(
     'SELECT row_version FROM inventory_items WHERE organisation_id=$1 AND id=$2',
     [a.org,pieces[49].id])).rows[0].row_version;
    assert.equal(before,pieces[49].row_version);
    issued=await issueIsolatedJangad({db,principal:a.principal,command:cmd});
    assert.equal(issued.issued,50);
    await assert.rejects(
     stale.query("UPDATE inventory_items SET location='Stale shelf' "+
      'WHERE organisation_id=$1 AND id=$2',[a.org,pieces[49].id]),
     e=>e.code==='40001','Stale snapshot must not mutate a piece after custody issue');
   }finally{
    if(staleOpen)await stale.query('ROLLBACK').catch(()=>{});
    stale.release();
   }
   assert.equal(issued.issued,50);
   assert.equal(issued.issued,50);
   const issuedVersion=(await db.query(
    'SELECT row_version FROM inventory_items WHERE organisation_id=$1 AND id=$2',
    [a.org,pieces[0].id])).rows[0].row_version;
   assert.equal(issuedVersion,pieces[0].row_version+1,
    'Issue must increment the SAME stock row version');
   // Real HTTP read model must not call 50 absent pieces "available".
   const tokenA=await auth(a),tokenB=await auth(b);
   const availableAfterIssue=await get(tokenA,'/v1/inventory/summary');
   assert.equal(availableAfterIssue.statusCode,200,availableAfterIssue.body);
   assert.equal(availableAfterIssue.json().totals.item_count,0);
   assert.equal(availableAfterIssue.json().on_jangad.item_count,50);
   const awayAfterIssue=await get(tokenA,'/v1/inventory?status=ON_JANGAD&limit=100');
   assert.equal(awayAfterIssue.statusCode,200,awayAfterIssue.body);
   assert.equal(awayAfterIssue.json().items.length,50);
   assert.ok(awayAfterIssue.json().items.every(x=>x.status==='ON_JANGAD'));
   const reserved=awayAfterIssue.json().items.find(x=>x.id===pieces[46].id);
   assert.ok(reserved,'The reserved piece must be visible in the custody register');
   const blockedMove=await pilotPost(tokenA,
    '/v1/inventory/'+reserved.id+'/relocate',{
     expectedVersion:reserved.row_version,
     location:'Showroom tray after attempted invalid movement',
     note:'Custody prohibits stock movement'
    },fresh());
   assert.equal(blockedMove.statusCode,409,blockedMove.body);
   assert.match(blockedMove.json().error,/issued on Jangad/);
   const blockedVoid=await pilotPost(tokenA,
    '/v1/inventory/'+reserved.id+'/void',{
     expectedVersion:reserved.row_version,
     reason:'Custody prevents voiding this issue'
    },fresh());
   assert.equal(blockedVoid.statusCode,409,blockedVoid.body);
   assert.match(blockedVoid.json().error,/issued on Jangad/);
   const noPhantomMoves=await db.query(
    "SELECT count(*)::int AS n FROM inventory_events "+
     "WHERE organisation_id=$1 AND item_id=$2 AND type IN ('VOIDED','RELOCATED')",
    [a.org,reserved.id]);
   assert.equal(noPhantomMoves.rows[0].n,0,
    'Rejected custody edit must leave no movement or void history');
   const notAvailable=await get(tokenA,'/v1/inventory?status=AVAILABLE&limit=100');
   assert.equal(notAvailable.statusCode,200,notAvailable.body);
   assert.equal(notAvailable.json().items.length,0);
   const otherAway=await get(tokenB,'/v1/inventory?status=ON_JANGAD');
   assert.equal(otherAway.statusCode,200,otherAway.body);
   assert.equal(otherAway.json().items.length,0);
   const otherSummary=await get(tokenB,'/v1/inventory/summary');
   assert.equal(otherSummary.statusCode,200,otherSummary.body);
   assert.equal(otherSummary.json().on_jangad.item_count,0);
   assert.equal(otherSummary.json().totals.item_count,1);
   const listOpen=await get(tokenA,'/v1/jangad/vouchers?state=OPEN');
   assert.equal(listOpen.statusCode,200,listOpen.body);
   assert.ok(listOpen.json().items.some(v=>v.id===cmd.voucherId&&
    v.issued===50&&v.outstanding===50));
   const originalDetail=await get(tokenA,'/v1/jangad/vouchers/'+cmd.voucherId);
   assert.equal(originalDetail.statusCode,200,originalDetail.body);
   assert.equal(originalDetail.json().lines.length,50);
   assert.equal(originalDetail.json().lines.filter(x=>x.custody_state==='OUTSTANDING').length,50);
   assert.equal(originalDetail.json().salesPosted,false);
   const issuedHistory=await get(tokenA,'/v1/inventory/'+pieces[0].id+'/history');
   assert.equal(issuedHistory.statusCode,200,issuedHistory.body);
   assert.equal(issuedHistory.json().localOnly,true);
   assert.equal(issuedHistory.json().cloudConfirmed,false);
   const custodyIssue=issuedHistory.json().events.filter(e=>e.type==='JANGAD_ISSUED');
   assert.equal(custodyIssue.length,1,'Every issued tag has one immutable custody issue');
   assert.equal(custodyIssue[0].voucher_code,cmd.voucherCode);
   assert.equal(custodyIssue[0].party_name,'Synthetic exhibition party');
   assert.equal(custodyIssue[0].location_before,'Vault A');
   assert.equal(issuedHistory.json().events.some(e=>e.type==='JANGAD_RETURNED'),false);
   const otherIssuedHistory=await get(tokenB,'/v1/inventory/'+pieces[0].id+'/history');
   assert.equal(otherIssuedHistory.statusCode,200);
   assert.deepEqual(otherIssuedHistory.json().events,[],
    'Stock history must not expose another business custody events');
   const otherDetail=await get(tokenB,'/v1/jangad/vouchers/'+cmd.voucherId);
   assert.equal(otherDetail.statusCode,404);
   const otherList=await get(tokenB,'/v1/jangad/vouchers?state=ALL');
   assert.equal(otherList.statusCode,200,otherList.body);
   assert.equal(otherList.json().items.some(v=>v.id===cmd.voucherId),false);
   assert.equal(issued.replayed,false);
   assert.equal(issued.revenuePosted,false);
   assert.equal(issued.ledgerPosted,false);
   assert.equal(issued.cloudConfirmed,false);
   // PostgreSQL captures physical amounts directly from the locked
   // inventory row. History must retain them after custody is returned.
   const sourceSnapshot=await db.query(
    "SELECT stock_snapshot->>'metal' AS metal,"+
    "stock_snapshot->>'grossWeightG' AS gross,"+
    "stock_snapshot->>'fineMetalWeightG' AS fine,"+
    "stock_snapshot->>'location' AS location "+
    'FROM smd_jangad_issue_lines WHERE organisation_id=$1 '+
    'AND voucher_id=$2 AND item_id=$3',
    [a.org,cmd.voucherId,pieces[0].id]);
   assert.deepEqual(sourceSnapshot.rows,[{
    metal:'GOLD',gross:'10.000',fine:'8.244',location:'Vault A'
   }]);
   const replay=await issueIsolatedJangad({db,principal:a.principal,command:cmd});
   assert.equal(replay.replayed,true);
   await assert.rejects(
    issueIsolatedJangad({db,principal:a.principal,
     command:{...cmd,note:'Different source voucher description'}}),
    /different source/);
   await assert.rejects(
    db.query("UPDATE inventory_items SET location='Tray B' "+
     'WHERE organisation_id=$1 AND id=$2',[a.org,pieces[46].id]),
    /issued on Jangad/);
   await assert.rejects(
    db.query('DELETE FROM smd_jangad_active_items '+
     'WHERE organisation_id=$1 AND item_id=$2',[a.org,pieces[46].id]),
    /Cannot release Jangad custody without an immutable return/);
   await assert.rejects(
    issueIsolatedJangad({db,principal:a.principal,
     command:issue(a,[pieces[46]])}),
    /duplicate key|unique constraint|smd_jangad_active_items/i);
   await assert.rejects(
    issueIsolatedJangad({db,principal:a.principal,
     command:issue(a,[foreign])}),
    /missing or cross-business stock/);
   for(let n=0;n<45;n++){
    const event=returning(a,cmd,pieces[n]);
    const returned=await returnIsolatedJangadItem({
     db,principal:a.principal,command:event});
    assert.equal(returned.returned,1);
    assert.equal(returned.replayed,false);
    if(n===0){
     const same=await returnIsolatedJangadItem({
      db,principal:a.principal,command:event});
     assert.equal(same.replayed,true);
     await assert.rejects(returnIsolatedJangadItem({
      db,principal:a.principal,command:{...event,note:'Changed source note'}}),
      /different source/);
     await assert.rejects(returnIsolatedJangadItem({
      db,principal:a.principal,command:returning(a,cmd,pieces[n])}),
      /duplicate key|unique constraint|active issued custody/);
    }
   }
   await assert.rejects(db.query(
    'INSERT INTO smd_jangad_active_items(organisation_id,item_id,voucher_id) '+
    'VALUES($1,$2,$3)',[a.org,pieces[0].id,cmd.voucherId]),
    /Already returned Jangad piece/);
   const tally=await readIsolatedJangadVoucher({
    db,principal:a.principal,voucherId:cmd.voucherId});
   assert.equal(tally.issued,50);
   assert.equal(tally.returned,45);
   assert.equal(tally.outstanding,5);
   const partialSummary=await get(tokenA,'/v1/inventory/summary');
   assert.equal(partialSummary.statusCode,200,partialSummary.body);
   assert.equal(partialSummary.json().totals.item_count,45);
   assert.equal(partialSummary.json().on_jangad.item_count,5);
   const partialAway=await get(tokenA,'/v1/inventory?status=ON_JANGAD');
   assert.equal(partialAway.statusCode,200,partialAway.body);
   assert.equal(partialAway.json().items.length,5);
   const partialDetail=await get(tokenA,'/v1/jangad/vouchers/'+cmd.voucherId);
   assert.equal(partialDetail.statusCode,200,partialDetail.body);
   assert.equal(partialDetail.json().voucher.outstanding,5);
   assert.equal(partialDetail.json().lines.filter(x=>x.custody_state==='RETURNED').length,45);
   const returnedHistory=await get(tokenA,'/v1/inventory/'+pieces[0].id+'/history');
   assert.equal(returnedHistory.statusCode,200,returnedHistory.body);
   const returnEvents=returnedHistory.json().events;
   assert.equal(returnEvents.filter(e=>e.type==='JANGAD_RETURNED').length,1);
   assert.equal(returnEvents.filter(e=>e.type==='JANGAD_ISSUED').length,1);
   assert.equal(returnEvents[0].type,'JANGAD_RETURNED');
   assert.equal(returnEvents[0].voucher_code,cmd.voucherCode);
   assert.equal(returnEvents.filter(e=>e.type==='RECEIVED').length,1,
    'Preserve the one original physical stock receipt; Jangad return cannot add another');
   assert.equal(returnEvents.some(e=>e.type==='SOLD'),false,
    'Jangad is custody, not a sale');
   const outstandingHistory=await get(tokenA,'/v1/inventory/'+pieces[49].id+'/history');
   assert.equal(outstandingHistory.statusCode,200,outstandingHistory.body);
   assert.equal(outstandingHistory.json().events.filter(e=>e.type==='JANGAD_ISSUED').length,1);
   assert.equal(outstandingHistory.json().events.some(e=>e.type==='JANGAD_RETURNED'),false);
   const returnedVersion=(await db.query(
    'SELECT row_version FROM inventory_items WHERE organisation_id=$1 AND id=$2',
    [a.org,pieces[0].id])).rows[0].row_version;
   assert.equal(returnedVersion,pieces[0].row_version+2,
    'Return must also invalidate stale stock versions');
   const proof=await get(tokenA,'/v1/jangad/reconciliation');
   assert.equal(proof.statusCode,200,proof.body);
   assert.equal(proof.json().issued,50);
   assert.equal(proof.json().returned,45);
   assert.equal(proof.json().outstanding,5);
   assert.deepEqual(proof.json().metals,[{
    metal:'GOLD',pieces:5,grossWeightG:'50.000',
    netMetalWeightG:'45.000',fineMetalWeightG:'41.220'
   }]);
   assert.equal(proof.json().monetaryPosting,false);
   assert.equal(proof.json().cloudConfirmed,false);
   const otherProof=await get(tokenB,'/v1/jangad/reconciliation');
   assert.equal(otherProof.statusCode,200,otherProof.body);
   assert.equal(otherProof.json().issued,0);
   assert.equal(otherProof.json().outstanding,0);
   assert.deepEqual(otherProof.json().metals,[]);
   const historical=await db.query(
    "SELECT stock_snapshot->>'fineMetalWeightG' AS fine "+
    'FROM smd_jangad_issue_lines WHERE organisation_id=$1 '+
    'AND voucher_id=$2 AND item_id=$3',
    [a.org,cmd.voucherId,pieces[0].id]);
   assert.equal(historical.rows[0].fine,'8.244');
   const other=await readIsolatedJangadVoucher({
    db,principal:b.principal,voucherId:cmd.voucherId});
   assert.equal(other,null);
   const active=await db.query(
    'SELECT count(*)::int AS outstanding FROM smd_jangad_active_items '+
    'WHERE organisation_id=$1 AND voucher_id=$2',[a.org,cmd.voucherId]);
   assert.equal(active.rows[0].outstanding,5);
   const journals=await db.query(
    'SELECT count(*)::int AS total FROM smd_ledger_postings WHERE organisation_id=$1',
    [a.org]);
   assert.equal(journals.rows[0].total,0,'Zero-charge Jangad must not post money');
   await assert.rejects(db.query('DELETE FROM smd_jangad_issue_lines '+
    'WHERE organisation_id=$1 AND voucher_id=$2',[a.org,cmd.voucherId]),
    /immutable/);
   await assert.rejects(db.query(
    "UPDATE smd_jangad_returns SET note='Tampered' "+
    'WHERE organisation_id=$1 AND voucher_id=$2',[a.org,cmd.voucherId]),
    /immutable/);
   const [one,two]=await Promise.allSettled(
    [returning(a,cmd,pieces[45]),returning(a,cmd,pieces[45])].map(command=>
     returnIsolatedJangadItem({db,principal:a.principal,command})));
   assert.equal([one,two].filter(x=>x.status==='fulfilled').length,1);
   assert.equal([one,two].filter(x=>x.status==='rejected').length,1);
   assert.equal((await readIsolatedJangadVoucher({
    db,principal:a.principal,voucherId:cmd.voucherId})).outstanding,4);
   // The trial write routes are absent unless test-only opt-in is active.
   const bCmd=issue(b,[foreign]);
   const pilotBody={
    voucherId:bCmd.voucherId,voucherCode:bCmd.voucherCode,
    partyId:bCmd.partyId,purpose:bCmd.purpose,dueAt:bCmd.dueAt,
    note:bCmd.note,lines:bCmd.lines
   };
   const blockedBeforeOptIn=await pilotPost(tokenB,'/v1/jangad/pilot/issue',
    pilotBody,bCmd.voucherId);
   assert.equal(blockedBeforeOptIn.statusCode,404);
   process.env.SMD_ENABLE_JANGAD_MUTATION_PILOT='1';
   const bIssue=await pilotPost(tokenB,'/v1/jangad/pilot/issue',
    pilotBody,bCmd.voucherId);
   assert.equal(bIssue.statusCode,201,bIssue.body);
   assert.equal(bIssue.json().issued,1);
   assert.equal(bIssue.json().photoEvidenceVerified,false);
   assert.equal(bIssue.json().accountingPosted,false);
   const bReplay=await pilotPost(tokenB,'/v1/jangad/pilot/issue',
    pilotBody,bCmd.voucherId);
   assert.equal(bReplay.statusCode,200,bReplay.body);
   assert.equal(bReplay.json().replayed,true);
   const alteredReplay=await pilotPost(tokenB,'/v1/jangad/pilot/issue',
    {...pilotBody,note:'Altered source must not replace original issue'},
    bCmd.voucherId);
   assert.equal(alteredReplay.statusCode,409);
   const mismatchedKey=await pilotPost(tokenB,'/v1/jangad/pilot/issue',
    pilotBody,fresh());
   assert.equal(mismatchedKey.statusCode,400);
   const forgedActor=await pilotPost(tokenB,'/v1/jangad/pilot/issue',
    {...pilotBody,actorId:a.actor,organisationId:a.org},bCmd.voucherId);
   assert.equal(forgedActor.statusCode,400);
   const stolen=await get(tokenA,'/v1/jangad/vouchers/'+bCmd.voucherId);
   assert.equal(stolen.statusCode,404);
   const bSummary=await get(tokenB,'/v1/inventory/summary');
   assert.equal(bSummary.statusCode,200);
   assert.equal(bSummary.json().on_jangad.item_count,1);
   const bReturnId=fresh(),bReturn={operationId:bReturnId,itemId:foreign.id,
    condition:'GOOD',note:'Synthetic readback verified; no payment made'};
   const bReturnRoute='/v1/jangad/pilot/vouchers/'+bCmd.voucherId+'/return';
   const damagedAttempt=await pilotPost(tokenB,bReturnRoute,
    {...bReturn,condition:'DAMAGED'},bReturnId);
   assert.equal(damagedAttempt.statusCode,400,
    'A damaged return must not be silently accepted as a clean return');
   const stillOutstanding=await get(tokenB,'/v1/jangad/reconciliation');
   assert.equal(stillOutstanding.statusCode,200);
   assert.equal(stillOutstanding.json().outstanding,1,
    'Rejected non-GOOD return must leave custody outstanding until QC workflow exists');
   const bReturned=await pilotPost(tokenB,bReturnRoute,bReturn,bReturnId);
   assert.equal(bReturned.statusCode,201,bReturned.body);
   const repeatedReturn=await pilotPost(tokenB,bReturnRoute,bReturn,bReturnId);
   assert.equal(repeatedReturn.statusCode,200,repeatedReturn.body);
   assert.equal(repeatedReturn.json().replayed,true);
   const bAfter=await get(tokenB,'/v1/jangad/reconciliation');
   assert.equal(bAfter.statusCode,200);
   assert.equal(bAfter.json().issued,1);
   assert.equal(bAfter.json().returned,1);
   assert.equal(bAfter.json().outstanding,0);
   // A return can commit while another session tries to recreate the
   // original reservation. The INSERT trigger must wait for the same
   // inventory row lock and then reject the now-recorded return.
   const retCx=await db.connect(),reservationCx=await db.connect();
   try{
    const command=returning(a,cmd,pieces[46]);
    const {canonical,fingerprint}=canonicalJangadReturn(command);
    await retCx.query('BEGIN');
    await retCx.query(
     'INSERT INTO smd_jangad_returns('+
      'organisation_id,operation_id,voucher_id,item_id,actor_id,condition,'+
      'note,fingerprint,canonical) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)',
     [a.org,command.operationId,cmd.voucherId,pieces[46].id,a.actor,
      command.condition,command.note,fingerprint,JSON.stringify(canonical)]);
    const competing=reservationCx.query(
     'INSERT INTO smd_jangad_active_items(organisation_id,item_id,voucher_id) '+
      'VALUES($1,$2,$3)',[a.org,pieces[46].id,cmd.voucherId]);
    await retCx.query('COMMIT');
    await assert.rejects(competing,/Already returned Jangad piece/);
   }finally{
    await retCx.query('ROLLBACK').catch(()=>{});
    retCx.release();reservationCx.release();
   }
   const afterRace=await readIsolatedJangadVoucher({
    db,principal:a.principal,voucherId:cmd.voucherId});
   assert.equal(afterRace.outstanding,3);
  }finally{
   delete process.env.SMD_ENABLE_JANGAD_MUTATION_PILOT;
   await app.close();await apiDb.end();await db.end();
  }
 });
}
