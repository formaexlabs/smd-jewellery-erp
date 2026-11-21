// Read-only, BOUNDED local-vs-cloud comparison for the isolated QC stock pilot.
// Never mutates customer inventory, accounts, or local shadow tables.
import {isDeepStrictEqual} from 'node:util';
import {validateCloudStockEvent} from './cloud-stock-projection.mjs';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const counter=(input)=>{
 if(typeof input!=='string'||!/^(0|[1-9][0-9]*)$/.test(input))
  throw Error('Invalid exact local cloud-stock sequence');
 const value=Number(input);
 if(!integer(value))throw Error('Cloud-stock sequence exceeds safe JavaScript precision');
 return value;
};
const dateMs=(input)=>{
 if(!(input instanceof Date)&&typeof input!=='string')
  throw Error('Invalid shadow event timestamp');
 const t=new Date(input).getTime();
 if(!Number.isFinite(t))throw Error('Invalid shadow event timestamp');
 return t;
};

export async function verifyPilotCloudMirror({
 db,cloud,organisationId,pageSize=50,maxEvents=500
}){
 if(!uuid.test(organisationId||'')||!db?.connect||
   typeof cloud?.stockChanges!=='function')
  throw Error('Authenticated cloud reader and local business pool required');
 if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100||
    !Number.isSafeInteger(maxEvents)||maxEvents<1||maxEvents>1000)
  throw Error('Pilot audit page bounds are invalid');

 const cx=await db.connect();
 let tx=false;
 try{
  // The local snapshot is fixed while this bounded comparison runs.
  await cx.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  tx=true;
  const cursors=(await cx.query(
   'SELECT last_sequence::text AS last_sequence FROM smd_cloud_stock_cursor '+
   'WHERE organisation_id=$1',[organisationId])).rows;
  if(!Array.isArray(cursors)||cursors.length>1)
   throw Error('Invalid local shadow cursor shape');
  const localCursor=cursors.length?counter(cursors[0].last_sequence):0;
  if(localCursor>maxEvents){
   return {verified:false,reason:'AUDIT_BOUND_EXCEEDED',
    localCursor,checkedEvents:0,maxEvents,pilotOnly:true,
    realInventoryAffected:false};
  }

  let checked=0;
  while(checked<localCursor){
   const take=Math.min(pageSize,localCursor-checked);
   const events=await cloud.stockChanges(organisationId,checked,take);
   if(!Array.isArray(events)||events.length!==take)
    throw Error('Cloud event history is incomplete or unreadable');
   for(let i=0;i<events.length;i++)
    validateCloudStockEvent(events[i],organisationId,checked+i+1);
   const rows=(await cx.query(
    'SELECT sequence::text AS sequence,event_id,operation_id,item_id,kind,'+
    'row_version,snapshot,actor_cloud_user_id,device_id,occurred_at '+
    'FROM smd_cloud_stock_inbox WHERE organisation_id=$1 '+
    'AND sequence>$2::bigint AND sequence<=$3::bigint ORDER BY sequence',
    [organisationId,String(checked),String(checked+take)])).rows;
   if(!Array.isArray(rows)||rows.length!==take)
    throw Error('Local cloud-stock shadow event history is incomplete');
   for(let i=0;i<take;i++){
    const original=events[i],saved=rows[i],expected=checked+i+1;
    if(counter(saved.sequence)!==expected||
       saved.event_id!==original.event_id||
       saved.operation_id!==original.operation_id||
       saved.item_id!==original.item_id||
       saved.kind!==original.kind||
       saved.row_version!==original.row_version||
       saved.actor_cloud_user_id!==original.actor_user_id||
       saved.device_id!==original.device_id||
       !isDeepStrictEqual(saved.snapshot,original.item_snapshot)||
       dateMs(saved.occurred_at)!==dateMs(original.created_at))
     throw Error('Cloud event and local immutable shadow record disagree at sequence '+expected);
   }
   checked+=take;
  }

  // If the cloud has newer events, the local cache is still behind.
  // An empty result is only a point-in-time observation, not a permanent guarantee.
  const ahead=await cloud.stockChanges(organisationId,localCursor,1);
  if(!Array.isArray(ahead)||ahead.length>1)
   throw Error('Invalid cloud stock head probe');
  if(ahead.length){
   validateCloudStockEvent(ahead[0],organisationId,localCursor+1);
   return {verified:false,reason:'CLOUD_AHEAD',localCursor,
    nextSequence:localCursor+1,checkedEvents:checked,pilotOnly:true,
    realInventoryAffected:false};
  }
  return {verified:localCursor>0,reason:localCursor===0?'EMPTY_PILOT':'MIRROR_MATCHED_AT_SNAPSHOT',
   localCursor,checkedEvents:checked,pilotOnly:true,
   realInventoryAffected:false,
   disclaimer:'Read-only point-in-time check of development QC pilot, not business stock'};
 }finally{
  if(tx)await cx.query('ROLLBACK').catch(()=>{});
  cx.release();
 }
}
