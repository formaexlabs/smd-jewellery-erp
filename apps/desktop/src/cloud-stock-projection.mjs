// Server-validated pilot stock events into a separate read-only local projection.
// Never writes authoritative local inventory_items or any financial ledger.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const mass=/^(0|[1-9][0-9]{0,11})([.][0-9]{1,3})?$/;
const assay=/^[0-9]{1,4}([.][0-9])?$/;
const sql=(...lines)=>lines.join(' ');
const integer=v=>Number.isSafeInteger(v)&&v>0;
const millis=value=>{
 if(typeof value!=='string'||!mass.test(value))throw Error('Invalid cloud gram precision');
 const [whole,part='']=value.split('.');
 return BigInt(whole)*1000n+BigInt((part+'000').slice(0,3));
};
const tenths=value=>{
 if(typeof value!=='string'||!assay.test(value))throw Error('Invalid cloud assay precision');
 const [whole,part='']=value.split('.');
 return BigInt(whole)*10n+BigInt((part+'0').slice(0,1));
};
export function validateCloudStockEvent(e,org,expected){
 if(!e||e.organisation_id!==org||e.sequence!==expected||!integer(e.sequence)||
   !uuid.test(e.event_id||'')||!uuid.test(e.operation_id||'')||
   !uuid.test(e.item_id||'')||!uuid.test(e.actor_user_id||'')||
   !uuid.test(e.device_id||'')||!['RECEIVED','RELOCATED'].includes(e.kind)||
   !integer(e.row_version)||!e.item_snapshot||
   typeof e.item_snapshot!=='object'||Array.isArray(e.item_snapshot)||
   typeof e.created_at!=='string'||Number.isNaN(Date.parse(e.created_at)))
   throw Error('Cloud stock event is invalid or out of order');
 const s=e.item_snapshot;
 if(s.organisation_id!==org||s.id!==e.item_id||s.row_version!==e.row_version||
   (e.kind==='RECEIVED'&&e.row_version!==1)||
   (e.kind==='RELOCATED'&&e.row_version<2)||
   typeof s.tag_code!=='string'||!/^[A-Z0-9][A-Z0-9._/-]{1,63}$/.test(s.tag_code)||
   typeof s.description!=='string'||s.description.trim().length<2||s.description.length>200||
   typeof s.category!=='string'||s.category.trim().length<2||s.category.length>64||
   !['GOLD','SILVER','PLATINUM'].includes(s.metal)||
   typeof s.location!=='string'||s.location.trim().length<2||s.location.length>120||
   s.status!=='QC_HOLD'||typeof s.created_at!=='string'||
   typeof s.updated_at!=='string'||Number.isNaN(Date.parse(s.created_at))||
   Number.isNaN(Date.parse(s.updated_at)))
   throw Error('Invalid cloud stock snapshot');
 const gross=millis(s.gross_weight_g),deduct=millis(s.deduction_weight_g);
 const net=millis(s.net_metal_weight_g),fine=millis(s.fine_metal_weight_g);
 const purity=tenths(s.purity_permille);
 if(gross<=0n||deduct>=gross||net!==gross-deduct||
    purity<=0n||purity>10000n||fine!==(net*purity+5000n)/10000n)
   throw Error('Cloud weight/assay reconciliation failed');
 return e;
}
export async function pullCloudStock({db,cloud,organisationId,limit=100}){
 if(!uuid.test(organisationId))throw Error('Invalid SMD organisation');
 const read=(await db.query(
   'SELECT last_sequence FROM smd_cloud_stock_cursor WHERE organisation_id=$1',
   [organisationId])).rows[0];
 const start=Number(read?.last_sequence??0);
 if(!Number.isSafeInteger(start)||start<0)throw Error('Invalid pilot stock cursor');
 // Fetch over HTTPS BEFORE starting the local SQL transaction.
 const events=await cloud.stockChanges(organisationId,start,Math.min(100,Math.max(1,limit)));
 if(!Array.isArray(events)||events.length>100)throw Error('Invalid cloud stock event page');
 let cursor=start;
 for(const e of events)validateCloudStockEvent(e,organisationId,++cursor);
 if(!events.length)return {received:0,cursor:start,pilotOnly:true};
 const cx=await db.connect();
 try{
  await cx.query('BEGIN');
  await cx.query(sql(
    'INSERT INTO smd_cloud_stock_cursor(organisation_id)',
    'VALUES($1) ON CONFLICT(organisation_id) DO NOTHING'),[organisationId]);
  const locked=(await cx.query(sql(
    'SELECT last_sequence FROM smd_cloud_stock_cursor',
    'WHERE organisation_id=$1 FOR UPDATE'),[organisationId])).rows[0];
  if(Number(locked?.last_sequence)!==start)
   throw Error('Cloud stock projection cursor changed');
  for(const e of events){
   const s=e.item_snapshot;
   if(e.kind==='RECEIVED'){
    const made=await cx.query(sql(
     'INSERT INTO smd_cloud_stock_projection(',
     'organisation_id,item_id,tag_code,description,category,metal,purity_permille,',
     'gross_weight_g,deduction_weight_g,location,status,row_version,cloud_sequence,',
     'source_created_at,source_updated_at)',
     'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
     'ON CONFLICT(organisation_id,item_id) DO NOTHING RETURNING item_id'),[
      organisationId,s.id,s.tag_code,s.description,s.category,s.metal,
      s.purity_permille,s.gross_weight_g,s.deduction_weight_g,
      s.location,s.status,s.row_version,e.sequence,s.created_at,s.updated_at
    ]);
    if(made.rowCount!==1)throw Error('Cloud receipt conflicts with existing local projection');
   }else{
    const moved=await cx.query(sql(
     'UPDATE smd_cloud_stock_projection SET location=$3,row_version=$4,',
     'cloud_sequence=$5,source_updated_at=$6,projected_at=now()',
     'WHERE organisation_id=$1 AND item_id=$2 AND row_version=$7',
     'AND tag_code=$8 AND description=$9 AND category=$10 AND metal=$11',
     'AND purity_permille=$12 AND gross_weight_g=$13 AND deduction_weight_g=$14',
     "AND status='QC_HOLD' RETURNING item_id"),[
      organisationId,s.id,s.location,s.row_version,e.sequence,
      s.updated_at,s.row_version-1,s.tag_code,s.description,s.category,
      s.metal,s.purity_permille,s.gross_weight_g,s.deduction_weight_g
    ]);
    if(moved.rowCount!==1)throw Error('Cloud relocation does not follow previous stock version');
   }
   const saved=await cx.query(sql(
    'INSERT INTO smd_cloud_stock_inbox(',
    'organisation_id,sequence,event_id,operation_id,item_id,kind,row_version,',
    'snapshot,actor_cloud_user_id,device_id,occurred_at)',
    'VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11)',
    'RETURNING sequence'),[
     organisationId,e.sequence,e.event_id,e.operation_id,
     e.item_id,e.kind,e.row_version,JSON.stringify(s),
     e.actor_user_id,e.device_id,e.created_at
   ]);
   if(saved.rowCount!==1)throw Error('Cloud event journal write failed');
  }
  const result=await cx.query(sql(
   'UPDATE smd_cloud_stock_cursor SET last_sequence=$2,last_success_at=now()',
   'WHERE organisation_id=$1 AND last_sequence=$3 RETURNING last_sequence'),
   [organisationId,cursor,start]);
  if(result.rowCount!==1)throw Error('Cloud stock cursor changed during projection');
  await cx.query('COMMIT');
  return {received:events.length,cursor,pilotOnly:true};
 }catch(error){await cx.query('ROLLBACK');throw error;}
 finally{cx.release();}
}
