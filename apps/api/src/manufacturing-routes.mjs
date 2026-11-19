import {z} from 'zod';
import {randomUUID} from 'node:crypto';
import {toMillis} from './validation.mjs';

const grams=z.string().regex(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,3})?$/);
const positive=grams.refine(v=>{try{return toMillis(v)>0n}catch{return false}},'Positive metal weight required');
const code=z.string().trim().toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._/-]{1,63}$/);
const reason=z.string().trim().min(12).max(300);
const produceSchema=z.strictObject({
  expectedJobVersion:z.number().int().positive(),
  tagCode:code,
  description:z.string().trim().min(2).max(200),
  category:z.string().trim().min(2).max(64),
  grossWeightG:positive,
  deductionWeightG:grams,
  location:z.string().trim().min(2).max(120),
  scrapWeightG:grams.default('0'),
  scrapCode:code.optional(),
  scrapLocation:z.string().trim().min(2).max(120).optional(),
  lossWeightG:grams.default('0'),
  reason
}).superRefine((v,ctx)=>{
  let g,d,scrap;
  try{g=toMillis(v.grossWeightG);d=toMillis(v.deductionWeightG);scrap=toMillis(v.scrapWeightG);}
  catch{return;} // The Zod regex issue already reports the malformed input.
  if(d>=g)ctx.addIssue({code:'custom',path:['deductionWeightG'],message:'Finished net metal must be positive'});
  if(scrap>0n&&(!v.scrapCode||!v.scrapLocation))
    ctx.addIssue({code:'custom',path:['scrapCode'],message:'Recovered scrap needs a unique code and quarantine location'});
  if(scrap===0n&&(v.scrapCode||v.scrapLocation))
    ctx.addIssue({code:'custom',path:['scrapWeightG'],message:'Scrap code/location only applies when recovered scrap weight is positive'});
});
const releaseSchema=z.strictObject({
  expectedItemVersion:z.number().int().positive(),reason
});
const uuid=s=>z.uuid().parse(s).toLowerCase();
const m=v=>toMillis(String(v));
const grams3=n=>(n/1000n).toString()+'.'+(n%1000n).toString().padStart(3,'0');

export function registerManufacturingRoutes(app,{db,tx,once,authenticate,canWrite,requestKey,HttpError}){
 const org=req=>req.principal.organisation_id;
 const actor=req=>req.principal.user_id;

 app.post('/v1/manufacturing/issues/:id/produce',{preHandler:authenticate},async req=>{
  canWrite(req);
  const issueId=uuid(req.params.id),data=produceSchema.parse(req.body);
  const net=m(data.grossWeightG)-m(data.deductionWeightG);
  const scrap=m(data.scrapWeightG),loss=m(data.lossWeightG);
  const total=net+scrap+loss;
  const isLoss=loss>0n,request=requestKey(req);
  if(total<=0n)throw new HttpError(400,'No material was converted');
  if(isLoss&&req.principal.role!=='ADMIN')
    throw new HttpError(403,'Only an administrator may approve nonzero process variance');
  return tx(cx=>once(cx,req.principal,request,
    {type:'KARIGAR_PRODUCTION',issueId,...data},
    async()=>{
      const pointer=(await cx.query(`SELECT job_id FROM karigar_issues
        WHERE organisation_id=$1 AND id=$2`,[org(req),issueId])).rows[0];
      if(!pointer)throw new HttpError(404,'Source issue not found');
      // Same lock order as issue/return/reconciliation: job then issue.
      const job=(await cx.query(`SELECT id,status,row_version FROM karigar_jobs
        WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,
        [org(req),pointer.job_id])).rows[0];
      if(!job||job.status!=='OPEN'||job.row_version!==data.expectedJobVersion)
        throw new HttpError(409,'Karigar job changed; reload before posting production');
      const issue=(await cx.query(`SELECT i.id,i.job_id,i.weight_g,i.lot_id,
        b.metal,b.purity_permille,b.lot_code
        FROM karigar_issues i JOIN bullion_lots b
          ON b.organisation_id=i.organisation_id AND b.id=i.lot_id
        WHERE i.organisation_id=$1 AND i.id=$2 FOR UPDATE OF i`,
        [org(req),issueId])).rows[0];
      if(!issue||issue.job_id!==job.id)throw new HttpError(409,'Issue/job mismatch');
      const settled=(await cx.query(`SELECT
        (SELECT COALESCE(sum(weight_g),0) FROM karigar_returns
         WHERE organisation_id=$1 AND issue_id=$2)::text AS raw_returned_g,
        (SELECT COALESCE(sum(consumed_weight_g),0) FROM karigar_production_vouchers
         WHERE organisation_id=$1 AND issue_id=$2)::text AS already_produced_g`,
        [org(req),issueId])).rows[0];
      const outstanding=m(issue.weight_g)-m(settled.raw_returned_g)-m(settled.already_produced_g);
      if(outstanding<total)
        throw new HttpError(409,'Production exceeds metal outstanding with this karigar issue');
      const itemId=randomUUID(),voucherId=randomUUID(),operationId=randomUUID();
      const scrapId=scrap>0n?randomUUID():null;
      // Finished pieces are on QC hold and therefore excluded from available stock.
      const item=(await cx.query(`INSERT INTO inventory_items
        (id,organisation_id,tag_code,description,category,metal,purity_permille,
         gross_weight_g,deduction_weight_g,location,status,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'QC_HOLD',$11)
        RETURNING id,tag_code,net_metal_weight_g,row_version,status`,
        [itemId,org(req),data.tagCode,data.description,data.category,
         issue.metal,String(issue.purity_permille),data.grossWeightG,
         data.deductionWeightG,data.location,actor(req)])).rows[0];
      if(m(item.net_metal_weight_g)!==net)
        throw new HttpError(409,'Finished net metal measurement did not match voucher input');

      if(scrapId){
        // Scrap cannot be used like bullion before its separately verified assay.
        // The FK to the voucher is deferred; no immutable row needs updating.
        await cx.query(`INSERT INTO manufacturing_scrap
          (id,organisation_id,scrap_code,metal,source_purity_permille,weight_g,
           location,source_voucher_id,recorded_by)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [scrapId,org(req),data.scrapCode,issue.metal,String(issue.purity_permille),
           data.scrapWeightG,data.scrapLocation,voucherId,actor(req)]);
      }
      await cx.query(`INSERT INTO karigar_production_vouchers
        (id,organisation_id,job_id,issue_id,output_item_id,scrap_id,operation_id,
         consumed_weight_g,finished_net_weight_g,scrap_weight_g,loss_weight_g,
         loss_approved_by,reason,posted_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [voucherId,org(req),job.id,issueId,itemId,scrapId,operationId,grams3(total),
         grams3(net),data.scrapWeightG,data.lossWeightG,
         isLoss?actor(req):null,data.reason,actor(req)]);
      await cx.query(`INSERT INTO inventory_events
        (organisation_id,item_id,type,location_after,note,actor_id)
        VALUES($1,$2,'PRODUCED',$3,$4,$5)`,
        [org(req),itemId,data.location,'Karigar production voucher '+voucherId,actor(req)]);
      await cx.query(`UPDATE karigar_jobs SET row_version=row_version+1
        WHERE organisation_id=$1 AND id=$2`,[org(req),job.id]);
      return {voucherId,operationId,outputItemId:itemId,scrapId,
        status:'QC_HOLD',consumedWeightG:grams3(total),
        finishedNetG:grams3(net),scrapG:grams3(scrap),varianceG:grams3(loss)};
    },isLoss?'ADMIN':null));
 });

 app.post('/v1/manufacturing/outputs/:id/qc-release',{preHandler:authenticate},async req=>{
  if(req.principal.role!=='ADMIN')
    throw new HttpError(403,'Only an administrator may release finished stock from QC');
  const id=uuid(req.params.id),data=releaseSchema.parse(req.body),key=requestKey(req);
  return tx(cx=>once(cx,req.principal,key,
    {type:'QC_RELEASE',itemId:id,...data},async()=>{
      const item=(await cx.query(`SELECT id,tag_code,status,row_version,location
        FROM inventory_items WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,
        [org(req),id])).rows[0];
      if(!item)throw new HttpError(404,'Manufactured item not found');
      if(item.row_version!==data.expectedItemVersion||item.status!=='QC_HOLD')
        throw new HttpError(409,'Manufactured item is not pending QC at the expected version');
      const voucher=(await cx.query(`SELECT id FROM karigar_production_vouchers
        WHERE organisation_id=$1 AND output_item_id=$2`,
        [org(req),id])).rows[0];
      if(!voucher)throw new HttpError(409,'Only measured manufacturing vouchers can be QC-released');
      await cx.query(`INSERT INTO manufacturing_qc_events
        (organisation_id,voucher_id,output_item_id,action,reason,actor_id)
        VALUES($1,$2,$3,'RELEASED',$4,$5)`,
        [org(req),voucher.id,id,data.reason,actor(req)]);
      await cx.query(`UPDATE inventory_items SET status='AVAILABLE',
        row_version=row_version+1,updated_at=now()
        WHERE organisation_id=$1 AND id=$2`,[org(req),id]);
      await cx.query(`INSERT INTO inventory_events
        (organisation_id,item_id,type,location_before,location_after,note,actor_id)
        VALUES($1,$2,'QC_RELEASED',$3,$3,$4,$5)`,
        [org(req),id,item.location,data.reason,actor(req)]);
      return {itemId:id,status:'AVAILABLE',qcEvent:'RELEASED'};
    },'ADMIN'));
 });
}
