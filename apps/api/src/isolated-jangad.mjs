// Isolated LOCAL-ONLY Jangad custody vertical slice. No HTTP route or cloud writes.
// This does not sell jewellery, issue an invoice, calculate GST, or post ledger lines.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE=/^[A-Z0-9][A-Z0-9._/-]{1,63}$/;
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const object=o=>o&&typeof o==='object'&&!Array.isArray(o)&&
 (Object.getPrototypeOf(o)===Object.prototype||Object.getPrototypeOf(o)===null)&&
 Object.values(Object.getOwnPropertyDescriptors(o)).every(x=>own(x,'value'));
const shape=(o,keys)=>{
 if(!object(o)||Object.keys(o).length!==keys.length||keys.some(k=>!own(o,k)))
  throw Error('Unexpected or missing Jangad command fields');
};
const uuid=(value,label)=>{
 if(typeof value!=='string'||!UUID.test(value)||/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(value))
  throw Error('Invalid '+label+' UUID');
 return value.toLowerCase();
};
const digest=c=>createHash('sha256').update(JSON.stringify(c)).digest('hex');
const compare=(a,b)=>a<b?-1:a>b?1:0;
const plain=(str,min,max,label)=>{
 if(typeof str!=='string'||str.trim()!==str||
   str.length<min||str.length>max||/[\u0000-\u001f\u007f]/.test(str))
  throw Error('Invalid '+label);
 return str;
};
const version=value=>{
 if(!Number.isSafeInteger(value)||value<1||value>2147483647)
  throw Error('Invalid expected stock version');
 return value;
};
const principalId=principal=>{
 if(!object(principal))throw Error('Verified local principal required');
 return {organisationId:uuid(principal.organisation_id,'business'),
  actorId:uuid(principal.user_id,'operator')};
};
const receipt=(canonical,fingerprint,replayed=false)=>Object.freeze({
 operationId:canonical.voucherId??canonical.operationId,
 voucherId:canonical.voucherId,
 organisationId:canonical.organisationId,
 localOnly:true,cloudConfirmed:false,
 revenuePosted:false,ledgerPosted:false,
 fingerprint,replayed
});

export function canonicalJangadIssue(input){
 shape(input,['schema','organisationId','voucherId','voucherCode',
  'actorId','partyId','purpose','dueAt','note','lines']);
 if(input.schema!=='SMD_JANGAD_ISSUE_V1')
  throw Error('Unsupported Jangad issue protocol');
 if(typeof input.voucherCode!=='string'||!CODE.test(input.voucherCode))
  throw Error('Invalid Jangad voucher code');
 if(!['SAMPLE','EXHIBITION','APPROVAL'].includes(input.purpose))
  throw Error('Invalid Jangad purpose');
 if(input.dueAt!==null){
  if(typeof input.dueAt!=='string'||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(input.dueAt)||
    Number.isNaN(Date.parse(input.dueAt)))
   throw Error('Invalid Jangad due timestamp');
  const normalized=new Date(input.dueAt).toISOString();
  const supplied=input.dueAt.replace(/(?:\.(\d{1,3}))?Z$/,
   (_,ms='')=>'.'+ms.padEnd(3,'0')+'Z');
  if(supplied!==normalized)
   throw Error('Invalid calendar date or non-canonical Jangad due timestamp');
 }
 if(!Array.isArray(input.lines)||input.lines.length<1||input.lines.length>100)
  throw Error('Jangad requires 1–100 tagged pieces');
 const seen=new Set(),lines=[];
 for(let index=0;index<input.lines.length;index++){
  if(!own(input.lines,index))throw Error('Sparse Jangad line array');
  const l=input.lines[index];
  shape(l,['itemId','tagCode','expectedVersion']);
  const itemId=uuid(l.itemId,'tagged item');
  if(seen.has(itemId))throw Error('Duplicate item in Jangad');
  seen.add(itemId);
  lines.push({itemId,tagCode:plain(l.tagCode,1,64,'tag'),
   expectedVersion:version(l.expectedVersion)});
 }
 lines.sort((a,b)=>compare(a.itemId,b.itemId));
 const canonical=Object.freeze({
  schema:'SMD_JANGAD_ISSUE_V1',
  organisationId:uuid(input.organisationId,'business'),
  voucherId:uuid(input.voucherId,'voucher'),
  voucherCode:input.voucherCode,
  actorId:uuid(input.actorId,'operator'),
  partyId:uuid(input.partyId,'party'),
  purpose:input.purpose,
  dueAt:input.dueAt===null?null:new Date(input.dueAt).toISOString(),
  note:plain(input.note,8,300,'voucher note'),
  lines:Object.freeze(lines.map(x=>Object.freeze(x)))
 });
 return Object.freeze({canonical,fingerprint:digest(canonical)});
}
export function canonicalJangadReturn(input){
 shape(input,['schema','organisationId','operationId','voucherId',
  'itemId','actorId','condition','note']);
 if(input.schema!=='SMD_JANGAD_RETURN_V1'||input.condition!=='GOOD')
  throw Error('Only a verified GOOD return is supported; discrepancies require QC');
 const canonical=Object.freeze({
  schema:'SMD_JANGAD_RETURN_V1',
  organisationId:uuid(input.organisationId,'business'),
  operationId:uuid(input.operationId,'return operation'),
  voucherId:uuid(input.voucherId,'voucher'),
  itemId:uuid(input.itemId,'tagged item'),
  actorId:uuid(input.actorId,'operator'),
  condition:'GOOD',note:plain(input.note,8,300,'return note')
 });
 return Object.freeze({canonical,fingerprint:digest(canonical)});
}
async function verifiedOperator(cx,canonical,principal){
 const id=principalId(principal);
 if(canonical.organisationId!==id.organisationId||
    canonical.actorId!==id.actorId)
  throw Error('Jangad operator or business mismatch');
 const org=await cx.query('SELECT id FROM organisations WHERE id=$1 FOR SHARE',
  [id.organisationId]);
 if(org.rowCount!==1)throw Error('Jangad business not found');
 const access=await cx.query(
  'SELECT m.role,m.active AS member_active,u.active AS user_active '+
  'FROM memberships m JOIN users u ON u.id=m.user_id '+
  'WHERE m.organisation_id=$1 AND m.user_id=$2 FOR SHARE OF m,u',
  [id.organisationId,id.actorId]);
 if(access.rowCount!==1||!access.rows[0]?.member_active||
    !access.rows[0]?.user_active||
    !['ADMIN','STOCK_OPERATOR'].includes(access.rows[0]?.role))
  throw Error('Active local stock-operator permission required');
}
async function transaction(db,body){
 if(!db||typeof db.connect!=='function')throw Error('Local PostgreSQL pool required');
 const cx=await db.connect();
 let open=false;
 try{
  await cx.query('BEGIN');open=true;
  const result=await body(cx);
  await cx.query('COMMIT');open=false;
  return result;
 }catch(error){
  if(open)await cx.query('ROLLBACK').catch(()=>{});
  throw error;
 }finally{cx.release();}
}
function matching(row,canonical,fingerprint){
 return row?.fingerprint===fingerprint&&
   isDeepStrictEqual(row?.canonical,canonical);
}
export async function issueIsolatedJangad({db,principal,command}){
 const {canonical:c,fingerprint}=canonicalJangadIssue(command);
 // Reject mismatched principals even on operation replay.
 const id=principalId(principal);
 if(id.organisationId!==c.organisationId||id.actorId!==c.actorId)
  throw Error('Jangad actor or business mismatch');
 return transaction(db,async cx=>{
  await verifiedOperator(cx,c,principal);
  const inserted=await cx.query(
   'INSERT INTO smd_jangad_vouchers('+
   'organisation_id,id,voucher_code,party_id,purpose,due_at,note,actor_id,'+
   'fingerprint,canonical) '+
   'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb) '+
   'ON CONFLICT(organisation_id,id) DO NOTHING RETURNING id',
   [c.organisationId,c.voucherId,c.voucherCode,c.partyId,c.purpose,
    c.dueAt,c.note,c.actorId,fingerprint,JSON.stringify(c)]);
  if(inserted.rowCount!==1){
   const previous=await cx.query(
    'SELECT canonical,fingerprint,sealed FROM smd_jangad_vouchers '+
    'WHERE organisation_id=$1 AND id=$2 FOR SHARE',
    [c.organisationId,c.voucherId]);
   if(previous.rowCount!==1||!previous.rows[0].sealed||
      !matching(previous.rows[0],c,fingerprint))
    throw Error('Jangad voucher ID reused with different source or unsealed receipt');
   return {...receipt(c,fingerprint,true),issued:c.lines.length};
  }
  const available=await cx.query(
   'SELECT id,tag_code,row_version,status FROM inventory_items '+
   'WHERE organisation_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE',
   [c.organisationId,c.lines.map(l=>l.itemId)]);
  if(available.rowCount!==c.lines.length)
   throw Error('Jangad includes missing or cross-business stock');
  for(let i=0;i<c.lines.length;i++){
   const want=c.lines[i],got=available.rows[i];
   if(got.id!==want.itemId||got.status!=='AVAILABLE'||
      got.tag_code!==want.tagCode||
      Number(got.row_version)!==want.expectedVersion)
    throw Error('Jangad item was modified or is unavailable; refresh stock');
  }
  for(let i=0;i<c.lines.length;i++){
   const l=c.lines[i];
   // The SQL trigger ALSO locks the item and reserves its unique custody.
   await cx.query(
    'INSERT INTO smd_jangad_issue_lines('+
    'organisation_id,voucher_id,item_id,line_index,tag_code,source_version) '+
    'VALUES($1,$2,$3,$4,$5,$6)',
    [c.organisationId,c.voucherId,l.itemId,i,l.tagCode,l.expectedVersion]);
  }
  const seal=await cx.query(
   'UPDATE smd_jangad_vouchers SET sealed=true '+
   'WHERE organisation_id=$1 AND id=$2 RETURNING sealed',
   [c.organisationId,c.voucherId]);
  if(seal.rowCount!==1||seal.rows[0]?.sealed!==true)
   throw Error('Jangad issue did not seal');
  return {...receipt(c,fingerprint),issued:c.lines.length};
 });
}
export async function returnIsolatedJangadItem({db,principal,command}){
 const {canonical:c,fingerprint}=canonicalJangadReturn(command);
 const id=principalId(principal);
 if(id.organisationId!==c.organisationId||id.actorId!==c.actorId)
  throw Error('Jangad return actor or business mismatch');
 return transaction(db,async cx=>{
  await verifiedOperator(cx,c,principal);
  // Lock item before checking active reservation: prevents an issue/return
  // race from seeing a partially transferred custody state.
  const item=await cx.query(
   'SELECT id FROM inventory_items WHERE organisation_id=$1 AND id=$2 FOR UPDATE',
   [c.organisationId,c.itemId]);
  if(item.rowCount!==1)throw Error('Jangad return item not found');
  const inserted=await cx.query(
   'INSERT INTO smd_jangad_returns('+
   'organisation_id,operation_id,voucher_id,item_id,actor_id,condition,note,'+
   'fingerprint,canonical) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) '+
   'ON CONFLICT(organisation_id,operation_id) DO NOTHING RETURNING operation_id',
   [c.organisationId,c.operationId,c.voucherId,c.itemId,c.actorId,c.condition,
    c.note,fingerprint,JSON.stringify(c)]);
  if(inserted.rowCount!==1){
   const prior=await cx.query(
    'SELECT fingerprint,canonical FROM smd_jangad_returns '+
    'WHERE organisation_id=$1 AND operation_id=$2 FOR SHARE',
    [c.organisationId,c.operationId]);
   if(prior.rowCount!==1||!matching(prior.rows[0],c,fingerprint))
    throw Error('Jangad return operation ID reused with different source');
   return {...receipt(c,fingerprint,true),returned:1};
  }
  // Trigger verifies the active voucher/issued item and releases reservation.
  return {...receipt(c,fingerprint),returned:1};
 });
}
export async function readIsolatedJangadVoucher({db,principal,voucherId}){
 const {organisationId,actorId}=principalId(principal);
 const voucher=uuid(voucherId,'voucher');
 if(!db||typeof db.query!=='function')throw Error('Local PostgreSQL pool required');
 const result=await db.query(
  'SELECT v.id,v.voucher_code,v.purpose,v.party_id,v.issued_at,v.due_at,'+
  'p.display_name AS party_name,count(l.item_id)::int AS issued,'+
  'count(r.item_id)::int AS returned,'+
  '(count(l.item_id)-count(r.item_id))::int AS outstanding '+
  'FROM smd_jangad_vouchers v '+
  'JOIN smd_jangad_parties p ON p.organisation_id=v.organisation_id AND p.id=v.party_id '+
  'JOIN smd_jangad_issue_lines l ON l.organisation_id=v.organisation_id AND l.voucher_id=v.id '+
  'LEFT JOIN smd_jangad_returns r ON r.organisation_id=l.organisation_id '+
  'AND r.voucher_id=l.voucher_id AND r.item_id=l.item_id '+
  'JOIN memberships m ON m.organisation_id=v.organisation_id AND m.user_id=$3 '+
  'JOIN users u ON u.id=m.user_id '+
  'WHERE v.organisation_id=$1 AND v.id=$2 AND v.sealed=true '+
  'AND m.active=true AND u.active=true '+
  'GROUP BY v.id,v.voucher_code,v.purpose,v.party_id,v.issued_at,v.due_at,p.display_name',
  [organisationId,voucher,actorId]);
 if(result.rowCount!==1)return null;
 const r=result.rows[0];
 if(r.issued<1||r.returned<0||r.outstanding<0||
   r.returned+r.outstanding!==r.issued)
  throw Error('Jangad custody source cannot be reconciled safely');
 return {...r,localOnly:true,cloudConfirmed:false};
}
