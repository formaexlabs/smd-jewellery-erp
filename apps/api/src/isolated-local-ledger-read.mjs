// Read-only local accounting register. It uses an isolated PostgreSQL
// repeatable-read snapshot and NEVER claims to reconcile Supabase or real stock.
// The ADMIN membership is rechecked within the same snapshot as all balances.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function readIsolatedLocalLedger({
 db,principal,limit=50
}){
 if(!db||typeof db.connect!=='function'||!principal||
    !UUID.test(principal.organisation_id||'')||
    !UUID.test(principal.user_id||''))
  throw Error('A verified local principal and PostgreSQL pool are required');
 if(!Number.isSafeInteger(limit)||limit<1||limit>100)
  throw Error('Local ledger read limit must be between 1 and 100');
 const org=principal.organisation_id.toLowerCase();
 const actor=principal.user_id.toLowerCase();
 const cx=await db.connect();
 let tx=false;
 try{
  await cx.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  tx=true;
  const membership=await cx.query(
   'SELECT m.role,m.active AS member_active,u.active AS user_active '+
   'FROM memberships m JOIN users u ON u.id=m.user_id '+
   'WHERE m.organisation_id=$1 AND m.user_id=$2',
   [org,actor]);
  if(membership.rowCount!==1||membership.rows[0]?.role!=='ADMIN'||
     !membership.rows[0]?.member_active||!membership.rows[0]?.user_active)
   throw Error('Current local ADMIN permission is required to view ledgers');
  const integrity=await cx.query(
   'SELECT count(*)::int AS incomplete FROM smd_ledger_postings '+
   'WHERE organisation_id=$1 AND NOT sealed',[org]);
  if(integrity.rows[0]?.incomplete!==0)
   throw Error('Local ledger contains an unsealed posting');
  const imbalance=await cx.query(
   'SELECT p.operation_id FROM smd_ledger_postings p '+
   'LEFT JOIN smd_ledger_lines l ON l.organisation_id=p.organisation_id '+
   'AND l.operation_id=p.operation_id WHERE p.organisation_id=$1 '+
   'GROUP BY p.operation_id HAVING count(l.line_index)<2 OR '+
   'count(l.line_index)>100 OR count(DISTINCT l.unit)=0 OR '+
   'EXISTS(SELECT 1 FROM smd_ledger_lines u '+
   'WHERE u.organisation_id=$1 AND u.operation_id=p.operation_id '+
   'GROUP BY u.unit HAVING sum(u.delta_atoms)<>0) LIMIT 1',[org]);
  if(imbalance.rowCount!==0)
   throw Error('Local ledger posting balance check failed');
  // Zero-sum balances alone cannot prove that the immutable journal agrees
  // with its original command. Refuse to display a seemingly healthy ledger
  // if the business, operator, account, unit or precise atom string differs.
  const contentDrift=await cx.query(
   'SELECT p.operation_id FROM smd_ledger_postings p '+
   'WHERE p.organisation_id=$1 AND ('+
   "jsonb_typeof(p.canonical) IS DISTINCT FROM 'object' OR "+
   "p.canonical->>'schema' IS DISTINCT FROM 'SMD_POSTING_COMMAND_V1' OR "+
   "p.canonical->>'organisationId' IS DISTINCT FROM p.organisation_id::text OR "+
   "p.canonical->>'operationId' IS DISTINCT FROM p.operation_id::text OR "+
   "p.canonical->>'actorId' IS DISTINCT FROM p.actor_id::text OR "+
   "p.canonical->>'deviceId' IS DISTINCT FROM p.device_id::text OR "+
   "p.canonical->>'domain' IS DISTINCT FROM p.domain OR "+
   "p.canonical->>'intent' IS DISTINCT FROM p.intent OR "+
   "CASE WHEN jsonb_typeof(p.canonical->'lines')='array' THEN "+
   "jsonb_array_length(p.canonical->'lines')<>(SELECT count(*) "+
   'FROM smd_ledger_lines cnt WHERE cnt.organisation_id=p.organisation_id '+
   'AND cnt.operation_id=p.operation_id) ELSE true END OR '+
   'EXISTS(SELECT 1 FROM smd_ledger_lines l '+
   'WHERE l.organisation_id=p.organisation_id AND l.operation_id=p.operation_id '+
   'AND ('+
   "(p.canonical->'lines'->(l.line_index::integer))->>'accountId' "+
   'IS DISTINCT FROM l.account_id::text OR '+
   "(p.canonical->'lines'->(l.line_index::integer))->>'unit' "+
   'IS DISTINCT FROM l.unit OR '+
   "(p.canonical->'lines'->(l.line_index::integer))->>'deltaAtoms' "+
   'IS DISTINCT FROM l.delta_atoms::text))'+
   ') LIMIT 1',[org]);
  if(contentDrift.rowCount!==0)
   throw Error('Local ledger source command disagrees with immutable postings');
  const accounts=await cx.query(
   'SELECT a.id,a.account_code,a.account_name,a.account_kind,a.unit,'+
   'a.active,a.row_version,coalesce(sum(l.delta_atoms),0)::text AS balance_atoms '+
   'FROM smd_ledger_accounts a LEFT JOIN smd_ledger_lines l '+
   'ON l.organisation_id=a.organisation_id AND l.account_id=a.id '+
   'WHERE a.organisation_id=$1 '+
   'GROUP BY a.id,a.organisation_id '+
   'ORDER BY a.account_code,a.id',[org]);
  if(!Array.isArray(accounts.rows))throw Error('Local account data unavailable');
  const journal=await cx.query(
   'SELECT operation_id,actor_id,device_id,domain,intent,fingerprint,posted_at '+
   'FROM smd_ledger_postings WHERE organisation_id=$1 AND sealed=true '+
   'ORDER BY posted_at DESC,operation_id DESC LIMIT $2',[org,limit]);
  if(!Array.isArray(journal.rows))throw Error('Local ledger journal unavailable');
  const output={
   organisationId:org,localOnly:true,cloudConfirmed:false,
   status:'LOCAL_LEDGER_SNAPSHOT_ONLY',
   accounts:accounts.rows.map(r=>({
    accountId:r.id,code:r.account_code,name:r.account_name,
    kind:r.account_kind,unit:r.unit,active:r.active,
    rowVersion:r.row_version,balanceAtoms:String(r.balance_atoms)
   })),
   postings:journal.rows.map(r=>({
    operationId:r.operation_id,actorId:r.actor_id,deviceId:r.device_id,
    domain:r.domain,intent:r.intent,fingerprint:r.fingerprint,
    postedAt:r.posted_at
   }))
  };
  await cx.query('ROLLBACK');tx=false;
  return output;
 }catch(error){
  if(tx)await cx.query('ROLLBACK').catch(()=>{});
  throw error;
 }finally{cx.release();}
}
