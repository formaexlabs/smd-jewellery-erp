// Durable, local-only requests for the development stock command pilot.
// PENDING means NOT ACCEPTED BY SUPABASE and NEVER affects sellable stock.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GRAMS=/^(0|[1-9][0-9]{0,11})([.][0-9]{1,3})?$/;
const PURITY=/^[0-9]{1,4}([.][0-9])?$/;
const CODE=/^[A-Z0-9][A-Z0-9._/-]{1,63}$/;
const allowedKinds=new Set(['RECEIVE','RELOCATE']);
const DISPATCH_UNCONFIRMED='SMD_OUTCOME_UNCONFIRMED: original operation must be reconciled';
const exactKeys=(value,keys)=>{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const actual=Object.keys(value).sort();
 return actual.length===keys.length&&keys.slice().sort().every((k,i)=>actual[i]===k);
};
const millis=v=>{
 if(typeof v!=='string'||!GRAMS.test(v))throw Error('Invalid exact gram weight');
 const [a,b='']=v.split('.');
 return BigInt(a)*1000n+BigInt((b+'000').slice(0,3));
};
const tenths=v=>{
 if(typeof v!=='string'||!PURITY.test(v))throw Error('Invalid exact assay');
 const [a,b='']=v.split('.');
 return BigInt(a)*10n+BigInt((b+'0').slice(0,1));
};
const goodText=(v,min,max)=>typeof v==='string'&&v===v.trim()&&v.length>=min&&v.length<=max;
const validateLocal=(local)=>{
 if(!local||!UUID.test(local.organisation_id||'')||!UUID.test(local.user_id||'')||
    typeof local.email!=='string')throw Error('Sign in locally before preparing stock');
};
export function validatePilotCommand(command){
 if(!command||typeof command!=='object'||Array.isArray(command)||
    !allowedKinds.has(command.kind))throw Error('Unsupported pilot stock command');
 if(command.kind==='RECEIVE'){
  if(!exactKeys(command,['kind','tagCode','description','category',
     'metal','purityPermille','grossWeightG','deductionWeightG','location']))
    throw Error('Receipt command fields are not exact');
  if(typeof command.tagCode!=='string'||!CODE.test(command.tagCode)||
     !goodText(command.description,2,200)||!goodText(command.category,2,64)||
     !['GOLD','SILVER','PLATINUM'].includes(command.metal)||
     !goodText(command.location,2,120))
    throw Error('Invalid pilot receipt fields');
  const gross=millis(command.grossWeightG);
  const deduction=millis(command.deductionWeightG);
  const purity=tenths(command.purityPermille);
  if(gross<=0n||deduction>=gross||purity<=0n||purity>10000n)
    throw Error('Pilot receipt has invalid gross/net/assay');
 }else{
  if(!exactKeys(command,['kind','itemId','expectedVersion','location','note'])||
    !UUID.test(command.itemId||'')||
    !Number.isSafeInteger(command.expectedVersion)||command.expectedVersion<1||
    command.expectedVersion>999999999||
    !goodText(command.location,2,120)||!goodText(command.note,4,300))
    throw Error('Invalid pilot relocation or stock version');
 }
 if(Buffer.byteLength(JSON.stringify(command),'utf8')>4096)
  throw Error('Pilot command is too large');
 return command;
}

export async function enqueuePilotStock({db,local,operationId,command}){
 validateLocal(local);
 if(!UUID.test(operationId||''))throw Error('Invalid operation ID');
 validatePilotCommand(command);
 // Binding and current local permission come ONLY from local PostgreSQL,
 // not from caller-supplied cloud identifiers or cached UI roles.
 const access=(await db.query(
  'SELECT m.active,m.role,u.active AS user_active,u.email,'+
  'b.cloud_user_id,b.device_id,b.cloud_email '+
  'FROM memberships m JOIN users u ON u.id=m.user_id '+
  'JOIN smd_sync_bindings b ON b.organisation_id=m.organisation_id '+
  'AND b.local_user_id=m.user_id '+
  'WHERE m.organisation_id=$1 AND m.user_id=$2',
  [local.organisation_id,local.user_id])).rows[0];
 if(!access?.active||!access?.user_active||
    !['ADMIN','STOCK_OPERATOR'].includes(access.role)||
    access.email.toLowerCase()!==local.email.toLowerCase()||
    access.cloud_email!==local.email.toLowerCase())
   throw Error('Operator must have an authorized cloud pairing before preparing stock');
 const args=[local.organisation_id,operationId,local.user_id,
   access.cloud_user_id,access.device_id,JSON.stringify(command)];
 const receipt=await db.query(
  'INSERT INTO smd_cloud_stock_command_outbox '+
  '(organisation_id,operation_id,local_user_id,cloud_user_id,device_id,command) '+
  'VALUES($1,$2,$3,$4,$5,$6::jsonb) '+
  'ON CONFLICT(organisation_id,operation_id) DO NOTHING '+
  'RETURNING operation_id,state,cloud_sequence',args);
 if(receipt.rowCount===1)return {operationId,state:'PENDING',
    localStockAffected:false,pilotOnly:true};
 // Lost UI response: the same operation ID can be retried safely, but never
 // overwritten with another body or a different employee/device.
 const existing=(await db.query(
  'SELECT operation_id,state,cloud_sequence FROM smd_cloud_stock_command_outbox '+
  'WHERE organisation_id=$1 AND operation_id=$2 AND local_user_id=$3 '+
  'AND cloud_user_id=$4 AND device_id=$5 AND command=$6::jsonb',args)).rows[0];
 if(!existing)throw Error('Operation ID already belongs to another command or operator');
 return {operationId,state:existing.state,cloudSequence:existing.cloud_sequence,
  localStockAffected:false,pilotOnly:true,replayed:true};
}
const transient=error=>{
 const status=Number(error?.status||0);
 return status===0||status===408||status===425||status===429||status>=500;
};
export async function flushPilotStock({db,cloud,session,isActive=()=>true,limit=12}){
 if(!session||!UUID.test(session.organisationId||'')||
   !UUID.test(session.localUserId||'')||
   !UUID.test(session.cloudUserId||'')||
   !UUID.test(session.deviceId||''))
  throw Error('Paired identity required to send stock requests');
 const actor=[session.organisationId,session.localUserId,
    session.cloudUserId,session.deviceId];
 const pending=(await db.query(
  'SELECT operation_id,command,attempts,last_error,(next_attempt_at<=now()) AS ready '+ 
  'FROM smd_cloud_stock_command_outbox '+
  "WHERE organisation_id=$1 AND local_user_id=$2 AND cloud_user_id=$3 AND device_id=$4 "+
  "AND state='PENDING' "+
  'ORDER BY created_at,operation_id LIMIT $5',
  [...actor,Math.min(25,Math.max(1,limit))])).rows;
 let acked=0,blocked=0,retried=0;
 for(const item of pending){
  if(!isActive())return {interrupted:true,acked,blocked,retried};
  // This marker was committed LOCALLY before an earlier network request.
  // A process crash, a malformed HTTP 200, or a lost ACK cannot clear it.
  // A NULL cloud lookup must not cause this operation to be resent.
  if(typeof item.last_error==='string'&&item.last_error.startsWith('SMD_OUTCOME_UNCONFIRMED:'))
   return {suspended:true,reason:'UNCONFIRMED_CLOUD_OUTCOME',
    operationId:item.operation_id,acked,blocked,retried,pilotOnly:true};
  // Order is defined by creation time+operation ID across ALL pending rows.
  // A previously dispatched request waiting for its retry window must
  // prevent subsequent unconfirmed commands from overtaking it.
  if(item.ready===false)return {deferred:true,
    operationId:item.operation_id,acked,blocked,retried,pilotOnly:true};
  try{
   // Recheck local membership immediately before EACH outgoing command.
   // A role decision made at the start of a sync cycle can become stale
   // while previous network requests or audit transfers are in flight.
   const permission=(await db.query(
    'SELECT m.active AS member_active,m.role,u.active AS user_active,u.email,'+
    'b.cloud_email FROM memberships m JOIN users u ON u.id=m.user_id '+
    'JOIN smd_sync_bindings b ON b.organisation_id=m.organisation_id '+
    'AND b.local_user_id=m.user_id '+
    'WHERE m.organisation_id=$1 AND m.user_id=$2 '+
    'AND b.cloud_user_id=$3 AND b.device_id=$4',actor)).rows[0];
   if(!isActive())return {interrupted:true,acked,blocked,retried};
   if(!permission?.member_active||!permission?.user_active||
     !['ADMIN','STOCK_OPERATOR'].includes(permission.role)||
     typeof permission.email!=='string'||
     permission.email!==permission.cloud_email){
    // The remote command might already have committed before an earlier
    // acknowledgement was lost. This local downgrade proves NOTHING about
    // remote acceptance, so never reclassify PENDING as a cloud rejection.
    // Keep the original operation_id for later authorized reconciliation.
    return {suspended:true,reason:'LOCAL_ACCESS_CHANGED',operationId:item.operation_id,
      acked,blocked,retried,pilotOnly:true};
   }
   try{validatePilotCommand(item.command);}
   catch(error){
    // Local data corruption is not a cloud rejection. Keep the immutable
    // operation unresolved instead of hiding a potentially committed entry.
    return {suspended:true,reason:'LOCAL_COMMAND_INVALID',
      operationId:item.operation_id,acked,blocked,retried,pilotOnly:true};
   }
   // Write-ahead safety marker. If Windows crashes after Supabase commits
   // but before ACK, the next process must reconcile instead of dispatching.
   const dispatch=await db.query(
    'UPDATE smd_cloud_stock_command_outbox SET last_error=$6 '+
    'WHERE organisation_id=$1 AND local_user_id=$2 AND cloud_user_id=$3 '+
    "AND device_id=$4 AND operation_id=$5 AND state='PENDING' "+
    "AND next_attempt_at<=now() "+
    "AND (last_error IS NULL OR last_error NOT LIKE 'SMD_OUTCOME_UNCONFIRMED:%')",
    [...actor,item.operation_id,DISPATCH_UNCONFIRMED]);
   if(dispatch.rowCount!==1)return {suspended:true,reason:'LOCAL_OUTBOX_CHANGED',
    operationId:item.operation_id,acked,blocked,retried,pilotOnly:true};
   if(!isActive())return {interrupted:true,acked,blocked,retried};
   const receipt=await cloud.stockCommand(session.organisationId,session.deviceId,
     item.operation_id,item.command);
   if(!isActive())return {interrupted:true,acked,blocked,retried};
   if(receipt.organisationId!==session.organisationId||
      receipt.operationId!==item.operation_id||
      !Number.isSafeInteger(receipt.sequence)||receipt.sequence<1||
      !receipt.pilotOnly)
    return {suspended:true,reason:'AMBIGUOUS_CLOUD_RECEIPT',
      operationId:item.operation_id,acked,blocked,retried,pilotOnly:true};
   const response=await db.query(
    'UPDATE smd_cloud_stock_command_outbox '+
    "SET state='ACKED',cloud_sequence=$6,cloud_response=$7::jsonb,"+
    'acked_at=now(),attempts=attempts+1,last_error=NULL '+
    "WHERE organisation_id=$1 AND local_user_id=$2 AND cloud_user_id=$3 "+
    "AND device_id=$4 AND operation_id=$5 AND state='PENDING'",
    [...actor,item.operation_id,receipt.sequence,JSON.stringify(receipt)]);
   if(response.rowCount!==1){
    // Another local sync loop might have stored the identical cloud ACK.
    // Re-read that exact operation before treating the race as a failure.
    const existing=(await db.query(
     'SELECT state,cloud_sequence FROM smd_cloud_stock_command_outbox '+
     'WHERE organisation_id=$1 AND local_user_id=$2 AND cloud_user_id=$3 '+
     'AND device_id=$4 AND operation_id=$5',
     [...actor,item.operation_id])).rows[0];
    if(existing?.state!=='ACKED'||Number(existing.cloud_sequence)!==receipt.sequence)
     throw Error('Queued operation changed during cloud acknowledgement');
   }
   acked++;
  }catch(error){
   if(!isActive())return {interrupted:true,acked,blocked,retried};
   // The cloud server might already have committed. The HTTP client
   // explicitly tags malformed receipts so an unknown outcome cannot
   // be mistaken for a retryable network failure or a cloud rejection.
   if(error?.code==='AMBIGUOUS_CLOUD_RECEIPT')
    return {suspended:true,reason:'AMBIGUOUS_CLOUD_RECEIPT',
      operationId:item.operation_id,acked,blocked,retried,pilotOnly:true};
   if([401,403,404].includes(Number(error?.status))){
    // A lost ACK followed by account revocation or a missing RPC cannot
    // establish whether the original command was committed. Preserve it
    // without claiming cloud rejection; do not keep dispatching this batch.
    return {suspended:true,reason:'CLOUD_ACCESS_UNAVAILABLE',
      operationId:item.operation_id,acked,blocked,retried,pilotOnly:true};
   }
   if(transient(error)){
    // A timeout / connection loss may happen AFTER Supabase COMMIT.
    // The durable SMD_OUTCOME_UNCONFIRMED marker must survive untouched.
    // Automatic resubmission (even with the same operation ID) is forbidden
    // until the original receipt is confirmed by read-only reconciliation.
    return {suspended:true,reason:'UNCONFIRMED_CLOUD_OUTCOME',
     operationId:item.operation_id,acked,blocked,retried,pilotOnly:true};
   }
   // A definite 4xx rejection (not authentication or ambiguous transport)
   // is recorded for operator review. 409 is a confirmed version conflict.
   const seconds=Math.min(900,2**Math.min(10,Number(item.attempts||0)+1));
   const result=await db.query(
    'UPDATE smd_cloud_stock_command_outbox SET attempts=attempts+1,'+
    'state=$6,last_error=$7,next_attempt_at=now()+($8::int*interval \'1 second\') '+
    'WHERE organisation_id=$1 AND local_user_id=$2 AND cloud_user_id=$3 '+
    "AND device_id=$4 AND operation_id=$5 AND state='PENDING' "+
    "AND last_error LIKE 'SMD_OUTCOME_UNCONFIRMED:%'",
    [...actor,item.operation_id,'BLOCKED',
      String(error?.message||'Cloud command rejected').slice(0,400),seconds]);
   if(result.rowCount!==1)throw Error('Queued pilot command changed while recording rejection');
   blocked++;
  }
 }
 return {acked,blocked,retried,pilotOnly:true};
}


// Resolve a possibly committed request WITHOUT posting a second command.
// A cloud NULL means "unknown", not rejection. Active VIEWER operators may
// reconcile their own original cloud operation, but cannot send new writes.
export async function reconcilePilotStock({db,cloud,session,isActive=()=>true,limit=12,cursor=null}){
 if(!session||!UUID.test(session.organisationId||'')||
   !UUID.test(session.localUserId||'')||
   !UUID.test(session.cloudUserId||'')||
   !UUID.test(session.deviceId||''))
   throw Error('Original cloud pairing is required for reconciliation');
 const actor=[session.organisationId,session.localUserId,
   session.cloudUserId,session.deviceId];
 const permission=(await db.query(
  'SELECT m.active AS member_active,u.active AS user_active,u.email,b.cloud_email '+
  'FROM memberships m JOIN users u ON u.id=m.user_id '+
  'JOIN smd_sync_bindings b ON b.organisation_id=m.organisation_id '+
  'AND b.local_user_id=m.user_id '+
  'WHERE m.organisation_id=$1 AND m.user_id=$2 '+
  'AND b.cloud_user_id=$3 AND b.device_id=$4',actor)).rows[0];
 if(!isActive())return {interrupted:true,pilotOnly:true};
 if(!permission?.member_active||!permission?.user_active||
    typeof permission.email!=='string'||
    permission.email!==permission.cloud_email)
   return {suspended:true,reason:'LOCAL_ACCESS_CHANGED',pilotOnly:true};
 // A bounded, rotating keyset scan prevents UNKNOWN operations in the
 // first page from starving later cloud-confirmed receipts. A cursor is
 // local in-memory ordering metadata, never an authority for financial state.
 if(cursor!==null&&(!cursor||typeof cursor.created_at!=='string'||
    !UUID.test(cursor.operation_id||'')||
    Number.isNaN(Date.parse(cursor.created_at))))
  throw Error('Invalid pilot reconciliation cursor');
 const size=Math.min(25,Math.max(1,limit));
 const pending=(await db.query(
   'SELECT operation_id,created_at::text AS cursor_created_at '+
   'FROM smd_cloud_stock_command_outbox '+
   'WHERE organisation_id=$1 AND local_user_id=$2 AND cloud_user_id=$3 '+
   "AND device_id=$4 AND state='PENDING' "+
   'AND ($5::timestamptz IS NULL OR (created_at,operation_id)>($5::timestamptz,$6::uuid)) '+
   'ORDER BY created_at,operation_id LIMIT $7',
   [...actor,cursor?.created_at??null,cursor?.operation_id??null,size])).rows;
 let acknowledged=0,unknown=0;
 for(const entry of pending){
  if(!isActive())return {interrupted:true,acknowledged,unknown,pilotOnly:true};
  let original;
  try{
   original=await cloud.stockOperationStatus(
     session.organisationId,session.deviceId,entry.operation_id);
  }catch(error){
   if(!isActive())return {interrupted:true,acknowledged,unknown,pilotOnly:true};
   // Neither a failed read nor revoked access is evidence of rejection.
   return {suspended:true,reason:'CLOUD_LOOKUP_UNAVAILABLE',
     operationId:entry.operation_id,acknowledged,unknown,pilotOnly:true};
  }
  if(!isActive())return {interrupted:true,acknowledged,unknown,pilotOnly:true};
  if(original===null){unknown++;continue;}
  if(!original||original.organisationId!==session.organisationId||
     original.operationId!==entry.operation_id||original.pilotOnly!==true||
     !UUID.test(original.eventId||'')||
     !Number.isSafeInteger(original.sequence)||original.sequence<1)
   return {suspended:true,reason:'AMBIGUOUS_CLOUD_RECEIPT',
     operationId:entry.operation_id,acknowledged,unknown,pilotOnly:true};
  const args=[...actor,entry.operation_id,original.sequence,JSON.stringify(original)];
  const updated=await db.query(
    'UPDATE smd_cloud_stock_command_outbox SET '+
    "state='ACKED',cloud_sequence=$6,cloud_response=$7::jsonb,"+
    'acked_at=now(),attempts=attempts+1,last_error=NULL '+
    'WHERE organisation_id=$1 AND local_user_id=$2 AND cloud_user_id=$3 '+
    "AND device_id=$4 AND operation_id=$5 AND state='PENDING'",args);
  if(updated.rowCount!==1){
   // A concurrent cycle may have already committed the identical ACK.
   const existing=(await db.query(
     'SELECT state,cloud_sequence FROM smd_cloud_stock_command_outbox '+
     'WHERE organisation_id=$1 AND local_user_id=$2 AND cloud_user_id=$3 '+
     'AND device_id=$4 AND operation_id=$5',actor.concat(entry.operation_id)
   )).rows[0];
   if(existing?.state!=='ACKED'||
      Number(existing.cloud_sequence)!==original.sequence)
     throw Error('Cloud operation changed during local reconciliation');
  }
  acknowledged++;
 }
 // The next cycle scans the next page even if earlier rows still return
 // UNKNOWN. When this page is shorter than the limit, restart from head.
 const last=pending.at(-1);
 const nextCursor=pending.length===size&&last?
   {created_at:last.cursor_created_at,operation_id:last.operation_id}:null;
 if(nextCursor&&(typeof nextCursor.created_at!=='string'||
    Number.isNaN(Date.parse(nextCursor.created_at))))
   throw Error('Cloud recovery cursor missing database timestamp');
 return {acknowledged,unknown,nextCursor,pilotOnly:true};
}
