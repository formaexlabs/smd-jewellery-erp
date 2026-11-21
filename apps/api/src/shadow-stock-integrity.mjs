// Read-only consistency audit of a cloud-canonical SHADOW stock projection.
// Does not certify or mutate the real jewellery inventory or finance ledgers.
// The audited local PostgreSQL transaction uses a stable repeatable-read snapshot.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const whole=value=>{
 if(!(typeof value==='string'&&/^(0|[1-9][0-9]*)$/.test(value))&&
   !(Number.isSafeInteger(value)&&value>=0))
  throw Error('Invalid shadow sync database counter');
 const n=Number(value);
 if(!Number.isSafeInteger(n)||n<0)
  throw Error('Cloud shadow cursor exceeded safe numeric precision');
 return n;
};
const verifyRow=(row,key)=>whole(row?.[key]);
export async function auditShadowStock({db,organisationId}){
 if(!uuid.test(organisationId||''))throw Error('Valid organisation ID is required');
 if(!db||typeof db.connect!=='function')throw Error('Local PostgreSQL pool required');
 const cx=await db.connect();
 let inTransaction=false;
 try{
  await cx.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  inTransaction=true;
  const counter=(await cx.query(
   'SELECT last_sequence::text AS cursor FROM smd_cloud_stock_cursor '+
   'WHERE organisation_id=$1',[organisationId])).rows;
  if(counter.length>1)throw Error('Duplicate cloud shadow cursor');
  const cursor=counter.length?verifyRow(counter[0],'cursor'):0;
  const totals=(await cx.query(
   'SELECT count(*)::text AS events, '+
   'coalesce(min(sequence),0)::text AS first_seq, '+
   'coalesce(max(sequence),0)::text AS last_seq '+
   'FROM smd_cloud_stock_inbox WHERE organisation_id=$1',[organisationId])).rows[0];
  const events=verifyRow(totals,'events');
  const first=verifyRow(totals,'first_seq');
  const last=verifyRow(totals,'last_seq');
  if((events===0&&(cursor!==0||first!==0||last!==0))||
     (events>0&&(cursor!==events||first!==1||last!==cursor)))
   throw Error('Shadow sync journal has a missing or advanced sequence');
  // The i-th event of a given item must have exactly row_version=i. This
  // rejects version jumps and duplicate receptions even if row totals agree.
  const history=(await cx.query(
   'SELECT count(*)::text AS broken FROM ('+
   'SELECT kind,row_version,row_number() OVER ('+
   'PARTITION BY item_id ORDER BY sequence) AS position '+
   'FROM smd_cloud_stock_inbox WHERE organisation_id=$1'+
   ') journal WHERE row_version<>position OR '+
   "(position=1 AND kind<>'RECEIVED') OR "+
   "(position>1 AND kind<>'RELOCATED')",[organisationId])).rows[0];
  if(verifyRow(history,'broken')!==0)
   throw Error('Shadow sync item version history is inconsistent');

  const current=(await cx.query(
   'WITH newest AS ('+
   ' SELECT DISTINCT ON (item_id) organisation_id,item_id,sequence,row_version,snapshot '+
   ' FROM smd_cloud_stock_inbox WHERE organisation_id=$1 '+
   ' ORDER BY item_id,sequence DESC'+
   '), projected AS ('+
   ' SELECT * FROM smd_cloud_stock_projection WHERE organisation_id=$1'+
   ') SELECT count(*)::text AS broken FROM projected p '+
   ' FULL OUTER JOIN newest e USING (item_id) '+
   ' WHERE p.item_id IS NULL OR e.item_id IS NULL '+
   ' OR p.organisation_id IS DISTINCT FROM e.organisation_id '+
   " OR e.snapshot->>'id' IS DISTINCT FROM e.item_id::text"+
   " OR e.snapshot->>'organisation_id' IS DISTINCT FROM e.organisation_id::text"+
   ' OR p.cloud_sequence<>e.sequence OR p.row_version<>e.row_version '+
   " OR p.tag_code IS DISTINCT FROM e.snapshot->>'tag_code'"+
   " OR p.description IS DISTINCT FROM e.snapshot->>'description'"+
   " OR p.category IS DISTINCT FROM e.snapshot->>'category'"+
   " OR p.metal IS DISTINCT FROM e.snapshot->>'metal'"+
   " OR p.location IS DISTINCT FROM e.snapshot->>'location'"+
   " OR p.status IS DISTINCT FROM e.snapshot->>'status'"+
   " OR p.purity_permille::text IS DISTINCT FROM e.snapshot->>'purity_permille'"+
   " OR p.gross_weight_g::text IS DISTINCT FROM e.snapshot->>'gross_weight_g'"+
   " OR p.deduction_weight_g::text IS DISTINCT FROM e.snapshot->>'deduction_weight_g'"+
   " OR p.net_metal_weight_g::text IS DISTINCT FROM e.snapshot->>'net_metal_weight_g'"+
   " OR p.fine_metal_weight_g::text IS DISTINCT FROM (e.snapshot->>'fine_metal_weight_g')"+
   " OR p.source_created_at IS DISTINCT FROM (e.snapshot->>'created_at')::timestamptz"+
   " OR p.source_updated_at IS DISTINCT FROM (e.snapshot->>'updated_at')::timestamptz",
   [organisationId])).rows[0];
  if(verifyRow(current,'broken')!==0)
   throw Error('Shadow sync projection does not match its latest cloud events');

  const items=(await cx.query(
   'SELECT count(*)::text AS items FROM smd_cloud_stock_projection '+
   'WHERE organisation_id=$1',[organisationId])).rows[0];
  const totalItems=verifyRow(items,'items');
  if(totalItems>events)throw Error('Shadow sync contains stock without source events');
  await cx.query('ROLLBACK');
  inTransaction=false;
  return {consistent:true,status:events===0?'EMPTY_SHADOW':'SHADOW_VERIFIED',
   cursor,events,items:totalItems,pilotOnly:true,realInventoryAffected:false,
   disclaimer:'Only the separate development cloud stock cache was checked'};
 }catch(err){
  if(inTransaction)await cx.query('ROLLBACK').catch(()=>{});
  throw err;
 }finally{cx.release();}
}
