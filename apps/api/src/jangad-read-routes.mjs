// Read-only LOCAL Jangad history. No issuance, sales or cloud confirmation.
// Dedicated snapshot reads never turn custody into financial stock.
import {z} from 'zod';
import {readIsolatedJangadVoucher} from './isolated-jangad.mjs';
import {auditJangadCustody} from './jangad-reconciliation.mjs';

const paramsSchema=z.strictObject({
 q:z.string().trim().max(120).optional(),
 state:z.enum(['OPEN','CLOSED','ALL']).default('OPEN'),
 limit:z.coerce.number().int().min(1).max(100).default(25),
 cursor:z.string().min(1).max(240).optional()
});
function decodeCursor(value,HttpError){
 if(!value)return null;
 try{
  if(!/^[A-Za-z0-9_-]+$/.test(value))throw Error('Invalid characters');
  const x=z.strictObject({issued_at:z.iso.datetime({offset:true}),
   id:z.uuid()}).parse(JSON.parse(Buffer.from(value,'base64url').toString('utf8')));
  if(!Number.isFinite(Date.parse(x.issued_at)))throw Error('Invalid timestamp');
  return x;
 }catch{throw new HttpError(400,'Invalid Jangad page cursor');}
}
export function registerJangadReadRoutes(app,{db,authenticate,HttpError}){
 app.get('/v1/jangad/reconciliation',{preHandler:authenticate},async req=>
  auditJangadCustody({db,organisationId:req.principal.organisation_id}));
 app.get('/v1/jangad/vouchers',{preHandler:authenticate},async req=>{
  const p=paramsSchema.parse(req.query);
  const cursor=decodeCursor(p.cursor,HttpError);
  const pattern=p.q?'%'+p.q.replace(/[!%_]/g,c=>'!'+c)+'%':null;
  const rows=(await db.query(`WITH balances AS (
   SELECT v.id,v.voucher_code,v.purpose,v.issued_at,v.due_at,
    p.display_name AS party_name,
    count(l.item_id)::int AS issued,
    count(r.operation_id)::int AS returned
   FROM smd_jangad_vouchers v
   JOIN smd_jangad_parties p
    ON p.organisation_id=v.organisation_id AND p.id=v.party_id
   JOIN smd_jangad_issue_lines l
    ON l.organisation_id=v.organisation_id AND l.voucher_id=v.id
   LEFT JOIN smd_jangad_returns r
    ON r.organisation_id=l.organisation_id
      AND r.voucher_id=l.voucher_id AND r.item_id=l.item_id
   WHERE v.organisation_id=$1 AND v.sealed=true
   GROUP BY v.organisation_id,v.id,p.display_name
  )
  SELECT id,voucher_code,purpose,issued_at,due_at,party_name,
   issued,returned,(issued-returned)::int AS outstanding,
   to_char(issued_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    AS cursor_issued_at
  FROM balances
  WHERE ($2::text IS NULL OR voucher_code ILIKE $2 ESCAPE '!'
    OR party_name ILIKE $2 ESCAPE '!')
   AND ($3::text='ALL'
    OR ($3='OPEN' AND issued>returned)
    OR ($3='CLOSED' AND issued=returned))
   AND ($4::timestamptz IS NULL
    OR (issued_at,id)<($4::timestamptz,$5::uuid))
  ORDER BY issued_at DESC,id DESC LIMIT $6`,
   [req.principal.organisation_id,pattern,p.state,
    cursor?.issued_at??null,cursor?.id??null,p.limit+1])).rows;
  const hasMore=rows.length>p.limit,items=rows.slice(0,p.limit);
  if(items.some(x=>x.issued<1||x.returned<0||x.outstanding<0||
   x.returned+x.outstanding!==x.issued))
   throw new HttpError(409,'Jangad custody history requires reconciliation');
  const last=items.at(-1);
  const nextCursor=hasMore&&last
   ?Buffer.from(JSON.stringify({issued_at:last.cursor_issued_at,
      id:last.id})).toString('base64url')
   :null;
  return {items,nextCursor,localOnly:true,cloudConfirmed:false,
   salesPosted:false};
 });
 app.get('/v1/jangad/vouchers/:id',{preHandler:authenticate},async req=>{
  const id=z.uuid().parse(req.params.id);
  const cx=await db.connect();let opened=false;
  try{
   await cx.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
   opened=true;
   const voucher=await readIsolatedJangadVoucher({db:cx,
    principal:req.principal,voucherId:id});
   if(!voucher)throw new HttpError(404,'Jangad voucher not found');
   const lines=(await cx.query(`SELECT l.item_id,l.tag_code,l.source_version,
    l.stock_snapshot,r.returned_at,
    CASE WHEN r.operation_id IS NULL THEN 'OUTSTANDING' ELSE 'RETURNED' END AS custody_state
    FROM smd_jangad_issue_lines l
    LEFT JOIN smd_jangad_returns r
     ON r.organisation_id=l.organisation_id AND r.voucher_id=l.voucher_id
      AND r.item_id=l.item_id
    WHERE l.organisation_id=$1 AND l.voucher_id=$2
    ORDER BY l.line_index ASC`,
    [req.principal.organisation_id,id])).rows;
   if(lines.length!==voucher.issued||
    lines.filter(x=>x.custody_state==='RETURNED').length!==voucher.returned)
    throw new HttpError(409,'Jangad detail does not reconcile with its voucher');
   await cx.query('COMMIT');opened=false;
   return {voucher,lines,localOnly:true,cloudConfirmed:false,
    salesPosted:false};
  }catch(error){
   if(opened)await cx.query('ROLLBACK').catch(()=>{});
   throw error;
  }finally{cx.release();}
 });
}
