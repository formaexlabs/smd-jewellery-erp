// First isolated PostgreSQL accounting journal slice.
// No API route, no Supabase writes, no real invoice/stock movements.
// A caller must supply a verified local principal; membership is locked and
// revalidated in the SAME transaction before a journal can be written.
import {createCanonicalPosting} from './canonical-posting.mjs';
import {isDeepStrictEqual} from 'node:util';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export class LedgerConflict extends Error {
 constructor(message){super(message);this.code='SMD_LEDGER_CONFLICT';}
}
const fail=message=>{throw new LedgerConflict(message)};
const receipt=(c,fingerprint)=>Object.freeze({
 organisationId:c.organisationId,operationId:c.operationId,
 actorId:c.actorId,domain:c.domain,intent:c.intent,
 fingerprint,linesCount:c.lines.length,localOnly:true,
 cloudConfirmed:false,sealed:true
});

export async function postIsolatedLocalLedger({db,principal,command}){
 if(!db||typeof db.connect!=='function')
  throw Error('PostgreSQL pool required for local journal');
 if(!principal||!UUID.test(principal.organisation_id||'')||
    !UUID.test(principal.user_id||''))
  throw Error('A verified local operator principal is required');
 const {canonical:c,fingerprint}=createCanonicalPosting(command);
 if(c.organisationId!==principal.organisation_id.toLowerCase()||
    c.actorId!==principal.user_id.toLowerCase())
  fail('Operator and journal organisation do not match');
 if(c.domain!=='ACCOUNTING')
  fail('Only isolated ACCOUNTING journals can be written here');
 if(c.expectedVersions.length!==new Set(c.lines.map(l=>l.accountId)).size)
  fail('Each journal account requires its own expected version');
 const versionMap=new Map();
 for(const v of c.expectedVersions){
  if(v.entityKind!=='LEDGER_ACCOUNT'||versionMap.has(v.entityId))
   fail('Only unique ledger account versions are currently supported');
  versionMap.set(v.entityId,v.version);
 }
 if(c.lines.some(l=>!versionMap.has(l.accountId)))
  fail('Every journal account must have an expected version');

 const cx=await db.connect();
 let began=false;
 try{
  await cx.query('BEGIN');
  began=true;
  const org=await cx.query('SELECT id FROM organisations WHERE id=$1 FOR SHARE',[c.organisationId]);
  if(org.rowCount!==1)fail('Business no longer exists');
  const current=await cx.query(
   'SELECT m.role,m.active AS member_active,u.active AS user_active '+
   'FROM memberships m JOIN users u ON u.id=m.user_id '+
   'WHERE m.organisation_id=$1 AND m.user_id=$2 FOR SHARE OF m,u',
   [c.organisationId,c.actorId]);
  if(current.rowCount!==1||!current.rows[0]?.member_active||
    !current.rows[0]?.user_active||current.rows[0]?.role!=='ADMIN')
   fail('Active local administrator permission required');

  // Reserve operation ID first. An identical concurrent retry waits for
  // the first transaction, then returns its sealed receipt without trying
  // to increment already-advanced account versions again.
  const made=await cx.query(
   'INSERT INTO smd_ledger_postings('+
   'organisation_id,operation_id,actor_id,device_id,domain,intent,'+
   'fingerprint,canonical) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb) '+
   'ON CONFLICT(organisation_id,operation_id) DO NOTHING RETURNING operation_id',
   [c.organisationId,c.operationId,c.actorId,c.deviceId,c.domain,
    c.intent,fingerprint,JSON.stringify(c)]);
  if(made.rowCount!==1){
   const prior=await cx.query(
    'SELECT fingerprint,canonical,sealed FROM smd_ledger_postings '+
    'WHERE organisation_id=$1 AND operation_id=$2 FOR SHARE',
    [c.organisationId,c.operationId]);
   if(prior.rowCount!==1||!prior.rows[0]?.sealed)
    fail('Ledger operation has an unconfirmed outcome');
   if(prior.rows[0].fingerprint!==fingerprint||
      !isDeepStrictEqual(prior.rows[0].canonical,c))
    fail('Operation ID was used with different journal content');
   await cx.query('COMMIT');began=false;
   return {...receipt(c,fingerprint),replayed:true};
  }
  const ids=[...versionMap.keys()].sort();
  const queried=await cx.query(
   'SELECT id,unit,active,row_version FROM smd_ledger_accounts '+
   'WHERE organisation_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE',
   [c.organisationId,ids]);
  if(queried.rowCount!==ids.length)
   fail('Journal references missing or cross-business accounts');
  const accountMap=new Map(queried.rows.map(a=>[a.id,a]));
  for(const line of c.lines){
   const account=accountMap.get(line.accountId);
   if(!account?.active||account.unit!==line.unit)
    fail('Ledger account is inactive or uses a different unit');
   if(account.row_version!==versionMap.get(line.accountId))
    fail('Ledger account version changed; review before retrying');
  }
  for(let i=0;i<c.lines.length;i++){
   const line=c.lines[i];
   const saved=await cx.query(
    'INSERT INTO smd_ledger_lines('+
    'organisation_id,operation_id,line_index,account_id,unit,delta_atoms) '+
    'VALUES($1,$2,$3,$4,$5,$6::numeric(19,0)) RETURNING line_index',
    [c.organisationId,c.operationId,i,line.accountId,line.unit,line.deltaAtoms]);
   if(saved.rowCount!==1)throw Error('Ledger line could not be saved');
  }
  for(const id of ids){
   const updated=await cx.query(
    'UPDATE smd_ledger_accounts SET row_version=row_version+1 '+
    'WHERE organisation_id=$1 AND id=$2 AND row_version=$3 '+
    'AND row_version<2147483647 RETURNING row_version',
    [c.organisationId,id,versionMap.get(id)]);
   if(updated.rowCount!==1)
    fail('Ledger account changed before commit');
  }
  const final=await cx.query(
   'UPDATE smd_ledger_postings SET sealed=true WHERE '+
   'organisation_id=$1 AND operation_id=$2 AND sealed=false '+
   'RETURNING operation_id',[c.organisationId,c.operationId]);
  if(final.rowCount!==1)
   throw Error('Ledger posting did not seal');
  await cx.query('COMMIT');began=false;
  return {...receipt(c,fingerprint),replayed:false};
 }catch(error){
  if(began)await cx.query('ROLLBACK').catch(()=>{});
  throw error;
 }finally{cx.release();}
}
