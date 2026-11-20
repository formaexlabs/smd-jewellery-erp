import {z} from 'zod';
import {randomUUID} from 'node:crypto';
import {toMillis} from './validation.mjs';

const code=z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._/-]{1,63}$/);
const grams=z.string().regex(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,3})?$/)
  .refine(v=>{try{return toMillis(v)>0n}catch{return false}},'Weight must be positive');
const reason=z.string().trim().min(8).max(300);
const createKarigar=z.strictObject({karigarCode:code,name:z.string().trim().min(2).max(160)});
const createJob=z.strictObject({
  jobCode:code,karigarId:z.uuid().transform(v=>v.toLowerCase()),
  description:z.string().trim().min(4).max(240)
});
const issueSchema=z.strictObject({
  lotId:z.uuid().transform(v=>v.toLowerCase()),
  expectedJobVersion:z.number().int().positive(),
  expectedLotVersion:z.number().int().positive(),
  weightG:grams,reason
});
const returnSchema=z.strictObject({
  expectedJobVersion:z.number().int().positive(),
  weightG:grams,reason,sameAssayConfirmed:z.literal(true)
});
const closeSchema=z.strictObject({expectedJobVersion:z.number().int().positive(),reason});
const listing=z.strictObject({
  status:z.enum(['OPEN','RECONCILED']).optional(),
  limit:z.coerce.number().int().min(1).max(100).default(50),
  cursor:z.string().max(240).optional()
});
const asId=s=>z.uuid().parse(s).toLowerCase();
const mill=v=>toMillis(String(v));
const format=n=>(n/1000n).toString()+'.'+(n%1000n).toString().padStart(3,'0');
export function registerKarigarRoutes(app,{db,tx,once,authenticate,canWrite,requestKey,HttpError}){
  const org=req=>req.principal.organisation_id,user=req=>req.principal.user_id;

  // Filter and paginate BEFORE limiting the register. Shops with 201+
  // karigars must still be able to assign a job to every craftsperson.
  app.get('/v1/karigars',{preHandler:authenticate},async req=>{
    const p=z.strictObject({
      q:z.string().trim().max(120).optional(),
      limit:z.coerce.number().int().min(1).max(200).default(100),
      activeOnly:z.enum(['true','false']).optional(),
      cursor:z.uuid().optional()
    }).parse(req.query);
    const pattern=p.q?'%'+p.q.replace(/[!%_]/g,c=>'!'+c)+'%':null;
    const rows=(await db.query(`SELECT id,karigar_code,name,active,created_at
      FROM karigars
      WHERE organisation_id=$1
        AND ($5::boolean IS NOT TRUE OR active=true)
        AND ($2::text IS NULL OR name ILIKE $2 ESCAPE '!'
          OR karigar_code ILIKE $2 ESCAPE '!')
        AND ($3::uuid IS NULL OR EXISTS (
          SELECT 1 FROM karigars anchor
          WHERE anchor.organisation_id=$1 AND anchor.id=$3
            AND (karigars.name,karigars.id)>(anchor.name,anchor.id)
        ))
      ORDER BY name ASC,id ASC LIMIT $4`,
      [org(req),pattern,p.cursor??null,p.limit+1,p.activeOnly==='true'])).rows;
    const more=rows.length>p.limit,items=rows.slice(0,p.limit);
    return {items,nextCursor:more?items.at(-1)?.id??null:null};
  });
  app.post('/v1/karigars',{preHandler:authenticate},async(req,reply)=>{
    canWrite(req);const data=createKarigar.parse(req.body),key=requestKey(req);
    const result=await tx(cx=>once(cx,req.principal,key,{type:'KARIGAR_CREATE',...data},async()=>{
      const id=randomUUID();
      await cx.query(`INSERT INTO karigars
        (id,organisation_id,karigar_code,name,created_by)
        VALUES($1,$2,$3,$4,$5)`,
        [id,org(req),data.karigarCode,data.name,user(req)]);
      return {karigarId:id};
    }));
    reply.code(201);return result;
  });
  app.get('/v1/karigar/jobs',{preHandler:authenticate},async req=>{
    const p=listing.parse(req.query),params=[org(req)];
    let where='j.organisation_id=$1';
    if(p.status){params.push(p.status);where+=' AND j.status=$'+params.length;}
    if(p.cursor){
      let decoded;
      try{
        if(!/^[A-Za-z0-9_-]+$/.test(p.cursor))throw Error('bad cursor');
        decoded=z.strictObject({created_at:z.iso.datetime({offset:true}),id:z.uuid()}).parse(
          JSON.parse(Buffer.from(p.cursor,'base64url').toString('utf8')));
      }catch{throw new HttpError(400,'Invalid job cursor');}
      params.push(decoded.created_at,decoded.id);
      where+=` AND (j.created_at,j.id)<($${params.length-1}::timestamptz,$${params.length}::uuid)`;
    }
    params.push(p.limit+1);
    const all=(await db.query(`SELECT j.id,j.job_code,j.description,j.status,j.row_version,
      j.created_at,k.name AS karigar_name,k.karigar_code,
      to_char(j.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at
      FROM karigar_jobs j JOIN karigars k
        ON k.organisation_id=j.organisation_id AND k.id=j.karigar_id
      WHERE ${where} ORDER BY j.created_at DESC,j.id DESC LIMIT $${params.length}`,params)).rows;
    const more=all.length>p.limit,items=all.slice(0,p.limit),last=items.at(-1);
    return {items,nextCursor:more&&last?Buffer.from(
      JSON.stringify({created_at:last.cursor_created_at,id:last.id})).toString('base64url'):null};
  });
  app.post('/v1/karigar/jobs',{preHandler:authenticate},async(req,reply)=>{
    canWrite(req);const data=createJob.parse(req.body),key=requestKey(req);
    const result=await tx(cx=>once(cx,req.principal,key,{type:'KARIGAR_JOB_CREATE',...data},async()=>{
      const k=(await cx.query(`SELECT id FROM karigars
        WHERE organisation_id=$1 AND id=$2 AND active=true`,[org(req),data.karigarId])).rows[0];
      if(!k)throw new HttpError(404,'Active karigar not found');
      const id=randomUUID();
      await cx.query(`INSERT INTO karigar_jobs
        (id,organisation_id,job_code,karigar_id,description,created_by)
        VALUES($1,$2,$3,$4,$5,$6)`,
        [id,org(req),data.jobCode,data.karigarId,data.description,user(req)]);
      return {jobId:id};
    }));
    reply.code(201);return result;
  });
  app.get('/v1/karigar/jobs/:id/reconciliation',{preHandler:authenticate},async req=>{
    const id=asId(req.params.id),cx=await db.connect();
    try{
      await cx.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const job=(await cx.query(`SELECT j.id,j.job_code,j.description,j.status,
        j.row_version,j.created_at,j.closed_at,k.name AS karigar_name
        FROM karigar_jobs j JOIN karigars k
          ON k.organisation_id=j.organisation_id AND k.id=j.karigar_id
        WHERE j.organisation_id=$1 AND j.id=$2`,[org(req),id])).rows[0];
      if(!job)throw new HttpError(404,'Karigar job not found');
      // All figures use the same repeatable-read snapshot, including production
      // consumed from issues, so WIP is never double counted.
      const issues=(await cx.query(`SELECT i.id,i.weight_g,i.reason,i.occurred_at,
        b.id AS lot_id,b.lot_code,b.metal,b.purity_permille,
        COALESCE(r.returned_g,0)::text AS returned_g,
        COALESCE(p.produced_g,0)::text AS produced_g,
        (i.weight_g-COALESCE(r.returned_g,0)-COALESCE(p.produced_g,0))::text AS outstanding_g,
        round((i.weight_g-COALESCE(r.returned_g,0)-COALESCE(p.produced_g,0))*b.purity_permille/1000,3)::text
          AS outstanding_fine_g
        FROM karigar_issues i JOIN bullion_lots b
          ON b.organisation_id=i.organisation_id AND b.id=i.lot_id
        LEFT JOIN LATERAL (SELECT sum(weight_g) AS returned_g
          FROM karigar_returns WHERE organisation_id=i.organisation_id AND issue_id=i.id) r ON true
        LEFT JOIN LATERAL (SELECT sum(consumed_weight_g) AS produced_g
          FROM karigar_production_vouchers
          WHERE organisation_id=i.organisation_id AND issue_id=i.id) p ON true
        WHERE i.organisation_id=$1 AND i.job_id=$2
        ORDER BY i.occurred_at DESC,i.id DESC`,[org(req),id])).rows;
      const amounts=(await cx.query(`SELECT b.metal,
        COALESCE(sum(i.weight_g),0)::text AS issued_g,
        COALESCE(sum(COALESCE(r.returned_g,0)),0)::text AS returned_g,
        COALESCE(sum(COALESCE(p.produced_g,0)),0)::text AS produced_g,
        COALESCE(sum(i.weight_g-COALESCE(r.returned_g,0)-COALESCE(p.produced_g,0)),0)::text AS outstanding_g
        FROM karigar_issues i JOIN bullion_lots b
          ON b.organisation_id=i.organisation_id AND b.id=i.lot_id
        LEFT JOIN LATERAL (SELECT sum(weight_g) AS returned_g
          FROM karigar_returns WHERE organisation_id=i.organisation_id AND issue_id=i.id) r ON true
        LEFT JOIN LATERAL (SELECT sum(consumed_weight_g) AS produced_g
          FROM karigar_production_vouchers
          WHERE organisation_id=i.organisation_id AND issue_id=i.id) p ON true
        WHERE i.organisation_id=$1 AND i.job_id=$2
        GROUP BY b.metal ORDER BY b.metal`,[org(req),id])).rows;
      const outputs=(await cx.query(`SELECT v.id AS voucher_id,v.issue_id,v.consumed_weight_g,
        v.finished_net_weight_g,v.scrap_weight_g,v.loss_weight_g,
        v.reason,v.posted_at,v.loss_approved_by,
        x.id AS output_item_id,x.tag_code,x.description,x.gross_weight_g,
        x.deduction_weight_g,x.net_metal_weight_g,x.status AS qc_status,x.row_version,
        b.metal,b.purity_permille,b.lot_code,
        s.scrap_code,s.location AS scrap_location
        FROM karigar_production_vouchers v
        JOIN inventory_items x ON x.organisation_id=v.organisation_id AND x.id=v.output_item_id
        JOIN karigar_issues i ON i.organisation_id=v.organisation_id AND i.id=v.issue_id
        JOIN bullion_lots b ON b.organisation_id=i.organisation_id AND b.id=i.lot_id
        LEFT JOIN manufacturing_scrap s ON s.organisation_id=v.organisation_id AND s.id=v.scrap_id
        WHERE v.organisation_id=$1 AND v.job_id=$2
        ORDER BY v.posted_at DESC,v.id DESC`,[org(req),id])).rows;
      await cx.query('COMMIT');
      return {job,issues,metals:amounts,outputs};
    }catch(e){await cx.query('ROLLBACK');throw e;}
    finally{cx.release();}
  });
  app.post('/v1/karigar/jobs/:id/issues',{preHandler:authenticate},async req=>{
    canWrite(req);const id=asId(req.params.id),data=issueSchema.parse(req.body),key=requestKey(req);
    return tx(cx=>once(cx,req.principal,key,{type:'KARIGAR_ISSUE',id,...data},async()=>{
      // Job then lot, consistently. Close and returns lock the job first.
      const job=(await cx.query(`SELECT id,status,row_version FROM karigar_jobs
        WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,[org(req),id])).rows[0];
      if(!job)throw new HttpError(404,'Job not found');
      if(job.status!=='OPEN'||job.row_version!==data.expectedJobVersion)
        throw new HttpError(409,'Job changed; refresh before issuing material');
      const lot=(await cx.query(`SELECT id,available_weight_g,row_version FROM bullion_lots
        WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,[org(req),data.lotId])).rows[0];
      if(!lot)throw new HttpError(404,'Bullion source lot not found');
      if(lot.row_version!==data.expectedLotVersion)
        throw new HttpError(409,'Metal lot changed; refresh before issuing');
      if(mill(data.weightG)>mill(lot.available_weight_g))
        throw new HttpError(409,'Insufficient available metal for karigar issue');
      const issueId=randomUUID(),op=randomUUID();
      await cx.query(`INSERT INTO karigar_issues
        (id,organisation_id,job_id,lot_id,operation_id,weight_g,reason,actor_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
        [issueId,org(req),id,lot.id,op,data.weightG,data.reason,user(req)]);
      await cx.query(`UPDATE bullion_lots SET available_weight_g=available_weight_g-$3::numeric,
        row_version=row_version+1,updated_at=now() WHERE organisation_id=$1 AND id=$2`,
        [org(req),lot.id,data.weightG]);
      await cx.query(`UPDATE karigar_jobs SET row_version=row_version+1
        WHERE organisation_id=$1 AND id=$2`,[org(req),id]);
      await cx.query(`INSERT INTO bullion_events
        (organisation_id,lot_id,operation_id,event_type,weight_delta_g,reason,actor_id)
        VALUES($1,$2,$3,'KARIGAR_ISSUE',$4,$5,$6)`,
        [org(req),lot.id,op,'-'+data.weightG,data.reason,user(req)]);
      return {issueId,operationId:op,jobId:id};
    }));
  });
  app.post('/v1/karigar/issues/:id/returns',{preHandler:authenticate},async req=>{
    canWrite(req);const id=asId(req.params.id),data=returnSchema.parse(req.body),key=requestKey(req);
    return tx(cx=>once(cx,req.principal,key,{type:'KARIGAR_RETURN',id,...data},async()=>{
      const pointer=(await cx.query('SELECT job_id FROM karigar_issues WHERE organisation_id=$1 AND id=$2',
        [org(req),id])).rows[0];
      if(!pointer)throw new HttpError(404,'Metal issue not found');
      const job=(await cx.query(`SELECT id,status,row_version FROM karigar_jobs
        WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,[org(req),pointer.job_id])).rows[0];
      if(!job||job.status!=='OPEN'||job.row_version!==data.expectedJobVersion)
        throw new HttpError(409,'Job changed or already reconciled');
      const issue=(await cx.query(`SELECT id,lot_id,weight_g FROM karigar_issues
        WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,[org(req),id])).rows[0];
      if(!issue)throw new HttpError(404,'Issue not found');
      const already=(await cx.query(`SELECT
        (SELECT COALESCE(sum(weight_g),0) FROM karigar_returns
          WHERE organisation_id=$1 AND issue_id=$2)::text AS returned,
        (SELECT COALESCE(sum(consumed_weight_g),0) FROM karigar_production_vouchers
          WHERE organisation_id=$1 AND issue_id=$2)::text AS produced`,
        [org(req),id])).rows[0];
      if(mill(already.returned)+mill(already.produced)+mill(data.weightG)>mill(issue.weight_g))
        throw new HttpError(409,'Return exceeds unprocessed metal still outstanding with this issue');
      const lot=(await cx.query(`SELECT id,received_weight_g,available_weight_g FROM bullion_lots
        WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,[org(req),issue.lot_id])).rows[0];
      if(!lot)throw new HttpError(404,'Original metal lot no longer exists');
      const operationId=randomUUID(),returnId=randomUUID();
      await cx.query(`INSERT INTO karigar_returns
        (id,organisation_id,issue_id,operation_id,weight_g,reason,actor_id)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [returnId,org(req),id,operationId,data.weightG,data.reason,user(req)]);
      await cx.query(`UPDATE bullion_lots SET available_weight_g=available_weight_g+$3::numeric,
        row_version=row_version+1,updated_at=now() WHERE organisation_id=$1 AND id=$2`,
        [org(req),issue.lot_id,data.weightG]);
      await cx.query(`UPDATE karigar_jobs SET row_version=row_version+1
        WHERE organisation_id=$1 AND id=$2`,[org(req),job.id]);
      await cx.query(`INSERT INTO bullion_events
        (organisation_id,lot_id,operation_id,event_type,weight_delta_g,reason,actor_id)
        VALUES($1,$2,$3,'KARIGAR_RETURN',$4,$5,$6)`,
        [org(req),issue.lot_id,operationId,data.weightG,data.reason,user(req)]);
      return {returnId,operationId,jobId:job.id};
    }));
  });
  // RECONCILED means each issued gram has a recorded disposition (raw return
  // or manufactured finished metal/scrap/approved loss), and output QC is clear.
// No INR journal, labour cost or stock revaluation is posted here.
  app.post('/v1/karigar/jobs/:id/reconcile',{preHandler:authenticate},async req=>{
    canWrite(req);const id=asId(req.params.id),data=closeSchema.parse(req.body),key=requestKey(req);
    return tx(cx=>once(cx,req.principal,key,{type:'KARIGAR_RECONCILE',id,...data},async()=>{
      const job=(await cx.query(`SELECT status,row_version FROM karigar_jobs
        WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,[org(req),id])).rows[0];
      if(!job)throw new HttpError(404,'Job not found');
      if(job.status!=='OPEN'||job.row_version!==data.expectedJobVersion)
        throw new HttpError(409,'Job changed or already reconciled');
      const result=await cx.query(`SELECT count(*)::int AS issue_count,
        COALESCE(sum(i.weight_g-COALESCE(r.returned_g,0)-COALESCE(p.produced_g,0)),0)::text
          AS outstanding
        FROM karigar_issues i
        LEFT JOIN LATERAL (SELECT sum(weight_g) AS returned_g FROM karigar_returns
          WHERE organisation_id=i.organisation_id AND issue_id=i.id) r ON true
        LEFT JOIN LATERAL (SELECT sum(consumed_weight_g) AS produced_g
          FROM karigar_production_vouchers
          WHERE organisation_id=i.organisation_id AND issue_id=i.id) p ON true
        WHERE i.organisation_id=$1 AND i.job_id=$2`,[org(req),id]);
      if(result.rows[0].issue_count===0||mill(result.rows[0].outstanding)!==0n)
        throw new HttpError(409,'Cannot reconcile: raw metal is still outstanding with this karigar');
      const qc=await cx.query(`SELECT count(*)::int AS pending
        FROM karigar_production_vouchers v
        JOIN inventory_items x ON x.organisation_id=v.organisation_id AND x.id=v.output_item_id
        WHERE v.organisation_id=$1 AND v.job_id=$2 AND x.status='QC_HOLD'`,[org(req),id]);
      if(qc.rows[0].pending>0)
        throw new HttpError(409,'Cannot close job while produced jewellery awaits quality-control release');
      await cx.query(`UPDATE karigar_jobs SET status='RECONCILED',closed_at=now(),
        row_version=row_version+1 WHERE organisation_id=$1 AND id=$2`,[org(req),id]);
      await cx.query(`INSERT INTO karigar_job_events(organisation_id,job_id,event_type,reason,actor_id)
        VALUES($1,$2,'RECONCILED',$3,$4)`,[org(req),id,data.reason,user(req)]);
      return {jobId:id,status:'RECONCILED'};
    }));
  });
}
