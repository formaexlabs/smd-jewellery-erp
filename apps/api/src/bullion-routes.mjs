import {z} from 'zod';
import {randomUUID} from 'node:crypto';
import {toMillis,toTenths} from './validation.mjs';

const identifier=z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._/-]{1,63}$/);
const grams=z.string().regex(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,3})?$/)
  .refine(v=>{try{return toMillis(v)>0n}catch{return false}},'Weight must be positive');
const purity=z.string().regex(/^(?:[1-9][0-9]{0,2}|1000)(?:\.[0-9])?$/)
  .refine(v=>{try{return toTenths(v)>0n&&toTenths(v)<=10000n}catch{return false}},'Invalid purity');
const reason=z.string().trim().min(8).max(300);
const receive=z.strictObject({
  lotCode:identifier,
  metal:z.enum(['GOLD','SILVER','PLATINUM']),
  purityPermille:purity,
  weightG:grams,
  location:z.string().trim().min(2).max(120),
  reason
});
const transfer=z.strictObject({
  lotId:z.uuid().transform(v=>v.toLowerCase()),
  expectedLotVersion:z.number().int().positive(),
  expectedItemVersion:z.number().int().positive(),
  weightG:grams,
  reason
});
const listing=z.strictObject({
  metal:z.enum(['GOLD','SILVER','PLATINUM']).optional(),
  purityPermille:purity.optional(),
  availableOnly:z.enum(['true','false']).optional(),
  q:z.string().trim().max(120).optional(),
  limit:z.coerce.number().int().min(1).max(100).default(50),
  cursor:z.string().max(240).optional()
});
const asId=value=>z.uuid().parse(value).toLowerCase();
const mg=v=>toMillis(String(v));
const amount=n=>(n/1000n).toString()+'.'+(n%1000n).toString().padStart(3,'0');
const selectFields=`id,lot_code,metal,purity_permille,received_weight_g,
  available_weight_g,location,note,row_version,created_at,
  to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at`;

export function registerBullionRoutes(app,{db,tx,once,authenticate,canWrite,requestKey,HttpError}){
  const org=r=>r.principal.organisation_id;
  const user=r=>r.principal.user_id;
  async function movement(cx,req,lotId,op,type,delta,note){
    await cx.query(`INSERT INTO bullion_events
      (organisation_id,lot_id,operation_id,event_type,weight_delta_g,reason,actor_id)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [org(req),lotId,op,type,delta,note,user(req)]);
  }

  app.get('/v1/bullion/summary',{preHandler:authenticate},async req=>{
    const r=await db.query(`SELECT metal,count(*)::int AS lots,
      COALESCE(sum(received_weight_g),0)::text AS received_weight_g,
      COALESCE(sum(available_weight_g),0)::text AS available_weight_g,
      COALESCE(sum(round(received_weight_g*purity_permille/1000,3)),0)::text AS received_fine_g,
      COALESCE(sum(round(available_weight_g*purity_permille/1000,3)),0)::text AS available_fine_g
      FROM bullion_lots WHERE organisation_id=$1
      GROUP BY metal ORDER BY metal`,[org(req)]);
    return {groups:r.rows};
  });

  app.get('/v1/bullion/lots',{preHandler:authenticate},async req=>{
    const q=listing.parse(req.query),params=[org(req)];
    let where='organisation_id=$1';
    if(q.metal){params.push(q.metal);where+=' AND metal=$'+params.length;}
    if(q.purityPermille){
      params.push(q.purityPermille);
      where+=' AND purity_permille=$'+params.length+'::numeric';
    }
    if(q.availableOnly==='true')where+=' AND available_weight_g>0';
    if(q.q){
      params.push('%'+q.q.replace(/[!%_]/g,c=>'!'+c)+'%');
      where+=` AND (lot_code ILIKE $${params.length} ESCAPE '!' OR location ILIKE $${params.length} ESCAPE '!')`;
    }
    if(q.cursor){
      let decoded;
      try{
        if(!/^[A-Za-z0-9_-]+$/.test(q.cursor))throw Error('bad cursor');
        decoded=z.strictObject({created_at:z.iso.datetime({offset:true}),id:z.uuid()}).parse(
          JSON.parse(Buffer.from(q.cursor,'base64url').toString('utf8')));
      }catch{throw new HttpError(400,'Invalid bullion pagination cursor');}
      params.push(decoded.created_at,decoded.id);
      where+=` AND (created_at,id)<($${params.length-1}::timestamptz,$${params.length}::uuid)`;
    }
    params.push(q.limit+1);
    const rows=(await db.query(`SELECT ${selectFields} FROM bullion_lots WHERE ${where}
      ORDER BY created_at DESC,id DESC LIMIT $${params.length}`,params)).rows;
    const more=rows.length>q.limit,items=rows.slice(0,q.limit),last=items.at(-1);
    return {items,nextCursor:more&&last?Buffer.from(
      JSON.stringify({created_at:last.cursor_created_at,id:last.id})).toString('base64url'):null};
  });

  app.get('/v1/bullion/lots/:id/history',{preHandler:authenticate},async req=>{
    const id=asId(req.params.id);
    const lot=(await db.query('SELECT id FROM bullion_lots WHERE organisation_id=$1 AND id=$2',
      [org(req),id])).rows[0];
    if(!lot)throw new HttpError(404,'Lot not found');
    const rows=(await db.query(`SELECT e.event_type,e.weight_delta_g,e.reason,
      e.occurred_at,e.operation_id,u.email AS operator FROM bullion_events e
      JOIN users u ON u.id=e.actor_id
      WHERE e.organisation_id=$1 AND e.lot_id=$2
      ORDER BY e.occurred_at DESC,e.id DESC LIMIT 100`,[org(req),id])).rows;
    return {events:rows};
  });

  app.post('/v1/bullion/lots',{preHandler:authenticate},async(req,reply)=>{
    canWrite(req);
    const data=receive.parse(req.body),key=requestKey(req);
    const result=await tx(cx=>once(cx,req.principal,key,{type:'BULLION_RECEIPT',...data},async()=>{
      const id=randomUUID(),op=randomUUID();
      await cx.query(`INSERT INTO bullion_lots
        (id,organisation_id,lot_code,metal,purity_permille,received_weight_g,
         available_weight_g,location,note,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$6,$7,$8,$9)`,
        [id,org(req),data.lotCode,data.metal,data.purityPermille,data.weightG,
         data.location,data.reason,user(req)]);
      await movement(cx,req,id,op,'RECEIVED',data.weightG,data.reason);
      return {lotId:id,operationId:op};
    }));
    reply.code(201);return result;
  });

  // Moves measured, same-metal, same-purity bullion into a measured jewellery tag.
  // The provenance link is permanent; return/rework is a separate future workflow.
  app.post('/v1/jewellery/:id/bom/metal',{preHandler:authenticate},async req=>{
    canWrite(req);
    const id=asId(req.params.id),data=transfer.parse(req.body),key=requestKey(req);
    return tx(cx=>once(cx,req.principal,key,{type:'BULLION_TO_JEWELLERY',id,...data},async()=>{
      // All code paths that touch a tagged item lock the item before source lots.
      const item=(await cx.query(`SELECT id,metal,purity_permille,net_metal_weight_g,
        status,row_version FROM inventory_items
        WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,[org(req),id])).rows[0];
      if(!item)throw new HttpError(404,'Jewellery tag not found');
      if(item.status!=='AVAILABLE'||item.row_version!==data.expectedItemVersion)
        throw new HttpError(409,'Jewellery changed; refresh before tracing its metal');
      // Produced pieces already consumed bullion when issued to the karigar.
      // A second manual debit would spend the same original metal twice.
      const made=await cx.query(`SELECT 1 FROM karigar_production_vouchers
        WHERE organisation_id=$1 AND output_item_id=$2 LIMIT 1`,[org(req),id]);
      if(made.rowCount)throw new HttpError(409,'Manufactured jewellery already has source metal provenance');
      const lot=(await cx.query(`SELECT id,metal,purity_permille,available_weight_g,row_version
        FROM bullion_lots WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,
        [org(req),data.lotId])).rows[0];
      if(!lot)throw new HttpError(404,'Source metal lot not found');
      if(lot.row_version!==data.expectedLotVersion)
        throw new HttpError(409,'Bullion lot changed; refresh before allocating');
      if(item.metal!==lot.metal || toTenths(String(item.purity_permille))!==toTenths(String(lot.purity_permille)))
        throw new HttpError(409,'Metal and measured purity must match exactly; refining/blending requires a separate audited workflow');
      const weight=mg(data.weightG);
      if(weight>mg(lot.available_weight_g))
        throw new HttpError(409,'Insufficient available metal in source lot');
      const aggregate=await cx.query(`SELECT COALESCE(sum(weight_g),0)::text AS allocated
        FROM bullion_jewellery_allocations WHERE organisation_id=$1 AND jewellery_item_id=$2`,
        [org(req),id]);
      if(mg(aggregate.rows[0].allocated)+weight>mg(item.net_metal_weight_g))
        throw new HttpError(409,'Metal provenance exceeds the jewellery piece\'s net metal weight');
      const op=randomUUID(),allocation=randomUUID();
      await cx.query(`INSERT INTO bullion_jewellery_allocations
        (id,organisation_id,lot_id,jewellery_item_id,operation_id,weight_g,reason,actor_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
        [allocation,org(req),lot.id,id,op,data.weightG,data.reason,user(req)]);
      await cx.query(`UPDATE bullion_lots SET available_weight_g=available_weight_g-$3::numeric,
        row_version=row_version+1,updated_at=now() WHERE organisation_id=$1 AND id=$2`,
        [org(req),lot.id,data.weightG]);
      await cx.query(`UPDATE inventory_items SET row_version=row_version+1,updated_at=now()
        WHERE organisation_id=$1 AND id=$2`,[org(req),id]);
      await movement(cx,req,lot.id,op,'JEWELLERY_ALLOCATED','-'+data.weightG,data.reason);
      return {allocationId:allocation,operationId:op,itemId:id,sourceLotId:lot.id};
    }));
  });
}
