import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { toMillis } from './validation.mjs';

const grams=z.string().regex(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,3})?$/);
const code=z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._/-]{1,63}$/);
const pieces=z.number().int().min(1).max(10000000);
const required=z.string().trim().min(2).max(120);
const optionalMax=max=>z.string().trim().min(1).max(max).nullable().optional();
const carats=grams.refine(v=>{try{return toMillis(v)>0n && toMillis(v)<=999999999999000n}catch{return false}},'Carats must be positive and within the supported range');
const reason=z.string().trim().min(4).max(300);
const receipt=z.strictObject({
  packetCode:code,
  family:z.enum(['NATURAL_DIAMOND','LAB_GROWN_DIAMOND','GEMSTONE','SIMULANT']),
  stoneType:z.string().trim().min(2).max(60),
  shape:z.string().trim().min(2).max(40),
  sieveSize:optionalMax(40),
  colorGrade:optionalMax(30),
  clarityGrade:optionalMax(30),
  cutGrade:optionalMax(30),
  certificateNumber:optionalMax(100),
  pieces,
  carats,
  location:required
});
const split=z.strictObject({
  expectedVersion:z.number().int().min(1),
  newPacketCode:code,
  pieces,
  carats,
  reason
});
const merge=z.strictObject({
  targetId:z.uuid().transform(v=>v.toLowerCase()),
  targetVersion:z.number().int().positive(),
  sourceId:z.uuid().transform(v=>v.toLowerCase()),
  sourceVersion:z.number().int().positive(),
  reason
}).refine(v=>v.targetId!==v.sourceId,'Choose two distinct packets');
const relocate=z.strictObject({
  expectedVersion:z.number().int().positive(),
  location:required,
  reason
});
const query=z.strictObject({
  q:z.string().trim().max(120).optional(),
  family:z.enum(['NATURAL_DIAMOND','LAB_GROWN_DIAMOND','GEMSTONE','SIMULANT']).optional(),
  status:z.enum(['AVAILABLE','MERGED','ALLOCATED']).default('AVAILABLE'),
  limit:z.coerce.number().int().min(1).max(100).default(50),
  cursor:z.string().max(220).optional()
});
const fields=`id,packet_code,family,stone_type,shape,sieve_size,color_grade,
  clarity_grade,cut_grade,certificate_number,pieces,carats,location,status,row_version,created_at,
  to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at`;

export function registerStoneRoutes(app,{db,tx,once,authenticate,canWrite,requestKey,HttpError}) {
  const org=req=>req.principal.organisation_id;
  const actor=req=>req.principal.user_id;
  const needWriter=req=>canWrite(req);
  const asUuid=value=>z.uuid().parse(value).toLowerCase();
  async function event(cx,req,{packetId,operationId,eventType,piecesDelta,caratsDelta,before=null,after,why}){
    await cx.query(`INSERT INTO stone_packet_events
      (organisation_id,packet_id,operation_id,event_type,pieces_delta,carats_delta,
      location_before,location_after,reason,actor_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [org(req),packetId,operationId,eventType,piecesDelta,caratsDelta,before,after,why,actor(req)]);
  }
  app.get('/v1/stones/summary',{preHandler:authenticate},async(req)=>{
    const result=await db.query(`SELECT family,stone_type,count(*)::int AS packets,
      COALESCE(sum(pieces),0)::text AS pieces,
      COALESCE(sum(carats),0)::text AS carats
      FROM stone_packets WHERE organisation_id=$1 AND status='AVAILABLE'
      GROUP BY family,stone_type ORDER BY family,stone_type`,[org(req)]);
    return {groups:result.rows};
  });
  app.get('/v1/stones/packets',{preHandler:authenticate},async(req)=>{
    const p=query.parse(req.query);
    const values=[org(req),p.status];
    let where='organisation_id=$1 AND status=$2';
    if(p.q){
      const pattern='%'+p.q.replace(/[!%_]/g,c=>'!'+c)+'%';
      values.push(pattern);
      const i=values.length;
      where+=` AND (packet_code ILIKE $${i} ESCAPE '!' OR stone_type ILIKE $${i} ESCAPE '!' OR location ILIKE $${i} ESCAPE '!')`;
    }
    if(p.family){values.push(p.family);where+=' AND family=$'+values.length;}
    if(p.cursor){
      let parsed;
      try{
        if(!/^[a-zA-Z0-9_-]+$/.test(p.cursor))throw Error('bad cursor');
        parsed=z.strictObject({created_at:z.iso.datetime({offset:true}),id:z.uuid()})
          .parse(JSON.parse(Buffer.from(p.cursor,'base64url').toString('utf8')));
      }catch{throw new HttpError(400,'Invalid packet cursor');}
      values.push(parsed.created_at,parsed.id);
      where+=` AND (created_at,id)<($${values.length-1}::timestamptz,$${values.length}::uuid)`;
    }
    values.push(p.limit+1);
    const rows=(await db.query(`SELECT ${fields} FROM stone_packets WHERE ${where}
      ORDER BY created_at DESC,id DESC LIMIT $${values.length}`,values)).rows;
    const hasMore=rows.length>p.limit,items=rows.slice(0,p.limit),last=items.at(-1);
    return {items,nextCursor:hasMore&&last
      ?Buffer.from(JSON.stringify({created_at:last.cursor_created_at,id:last.id})).toString('base64url')
      :null};
  });
  app.get('/v1/stones/packets/:id/history',{preHandler:authenticate},async(req)=>{
    const id=asUuid(req.params.id);
    const rows=(await db.query(`SELECT event_type,pieces_delta,carats_delta,location_before,
      location_after,reason,occurred_at,operation_id,u.email AS operator
      FROM stone_packet_events e JOIN users u ON u.id=e.actor_id
      WHERE e.organisation_id=$1 AND e.packet_id=$2
      ORDER BY e.occurred_at DESC,e.id DESC LIMIT 100`,[org(req),id])).rows;
    return {events:rows};
  });
  app.post('/v1/stones/packets',{preHandler:authenticate},async(req,reply)=>{
    needWriter(req);const data=receipt.parse(req.body);
    if(data.certificateNumber && data.pieces!==1)
      throw new HttpError(400,'Certificates must identify an individually tracked stone');
    const key=requestKey(req);
    const result=await tx(cx=>once(cx,req.principal,key,{op:'STONE_RECEIVE',...data},async()=>{
      const id=randomUUID(),op=randomUUID();
      await cx.query(`INSERT INTO stone_packets
        (id,organisation_id,packet_code,family,stone_type,shape,sieve_size,color_grade,
        clarity_grade,cut_grade,certificate_number,pieces,carats,location,created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [id,org(req),data.packetCode,data.family,data.stoneType,data.shape,data.sieveSize??null,
         data.colorGrade??null,data.clarityGrade??null,data.cutGrade??null,data.certificateNumber??null,
         data.pieces,data.carats,data.location,actor(req)]);
      await event(cx,req,{packetId:id,operationId:op,eventType:'RECEIVED',
        piecesDelta:data.pieces,caratsDelta:data.carats,after:data.location,why:'Physical packet receipt'});
      return {packetId:id,operationId:op};
    }));
    reply.code(201);return result;
  });
  app.post('/v1/stones/packets/:id/split',{preHandler:authenticate},async(req)=>{
    needWriter(req);const id=asUuid(req.params.id), data=split.parse(req.body), key=requestKey(req);
    return tx(cx=>once(cx,req.principal,key,{op:'STONE_SPLIT',id,...data},async()=>{
      const prior=(await cx.query(`SELECT ${fields} FROM stone_packets
        WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,[org(req),id])).rows[0];
      if(!prior)throw new HttpError(404,'Packet not found');
      if(prior.status!=='AVAILABLE'||prior.row_version!==data.expectedVersion)
        throw new HttpError(409,'Packet changed; refresh before splitting');
      if(prior.certificate_number)throw new HttpError(409,'Certified single stones cannot be split');
      if(data.pieces>=prior.pieces||toMillis(data.carats)>=toMillis(String(prior.carats)))
        throw new HttpError(400,'Split must leave positive residual carats and pieces');
      const childId=randomUUID(), op=randomUUID();
      await cx.query(`UPDATE stone_packets SET pieces=pieces-$3,carats=carats-$4::numeric,
        row_version=row_version+1,updated_at=now()
        WHERE organisation_id=$1 AND id=$2`,[org(req),id,data.pieces,data.carats]);
      await cx.query(`INSERT INTO stone_packets
        (id,organisation_id,packet_code,family,stone_type,shape,sieve_size,color_grade,
        clarity_grade,cut_grade,certificate_number,pieces,carats,location,created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULL,$11,$12,$13,$14)`,
        [childId,org(req),data.newPacketCode,prior.family,prior.stone_type,prior.shape,
         prior.sieve_size,prior.color_grade,prior.clarity_grade,prior.cut_grade,
         data.pieces,data.carats,prior.location,actor(req)]);
      await event(cx,req,{packetId:id,operationId:op,eventType:'SPLIT_OUT',
        piecesDelta:-data.pieces,caratsDelta:'-'+data.carats,before:prior.location,after:prior.location,why:data.reason});
      await event(cx,req,{packetId:childId,operationId:op,eventType:'SPLIT_IN',
        piecesDelta:data.pieces,caratsDelta:data.carats,after:prior.location,why:data.reason});
      return {parentId:id,childId,operationId:op};
    }));
  });
  app.post('/v1/stones/packets/merge',{preHandler:authenticate},async(req)=>{
    needWriter(req);const data=merge.parse(req.body),key=requestKey(req);
    return tx(cx=>once(cx,req.principal,key,{op:'STONE_MERGE',...data},async()=>{
      const sorted=[data.targetId,data.sourceId].sort();
      const locked=(await cx.query(`SELECT ${fields} FROM stone_packets
        WHERE organisation_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
        [org(req),sorted])).rows;
      if(locked.length!==2)throw new HttpError(404,'Packet not found');
      const target=locked.find(p=>p.id===data.targetId),source=locked.find(p=>p.id===data.sourceId);
      if(target.status!=='AVAILABLE'||source.status!=='AVAILABLE'||
         target.row_version!==data.targetVersion||source.row_version!==data.sourceVersion)
        throw new HttpError(409,'Packet changed; refresh before merging');
      const dimensions=['family','stone_type','shape','sieve_size','color_grade',
        'clarity_grade','cut_grade','location'];
      if(dimensions.some(k=>target[k]!==source[k])||target.certificate_number||source.certificate_number)
        throw new HttpError(409,'Packets require matching classification and location without individual certificates');
      if(target.pieces+source.pieces>10000000)throw new HttpError(400,'Merged piece count exceeds supported maximum');
      const op=randomUUID();
      await cx.query(`UPDATE stone_packets
        SET pieces=pieces+$3,carats=carats+$4::numeric,row_version=row_version+1,updated_at=now()
        WHERE organisation_id=$1 AND id=$2`,
        [org(req),target.id,source.pieces,String(source.carats)]);
      await cx.query(`UPDATE stone_packets
        SET pieces=0,carats=0,status='MERGED',row_version=row_version+1,updated_at=now()
        WHERE organisation_id=$1 AND id=$2`,[org(req),source.id]);
      await event(cx,req,{packetId:source.id,operationId:op,eventType:'MERGE_OUT',
        piecesDelta:-source.pieces,caratsDelta:'-'+String(source.carats),
        before:source.location,after:source.location,why:data.reason});
      await event(cx,req,{packetId:target.id,operationId:op,eventType:'MERGE_IN',
        piecesDelta:source.pieces,caratsDelta:String(source.carats),
        before:target.location,after:target.location,why:data.reason});
      return {targetId:target.id,mergedSourceId:source.id,operationId:op};
    }));
  });
  app.post('/v1/stones/packets/:id/relocate',{preHandler:authenticate},async(req)=>{
    needWriter(req);const id=asUuid(req.params.id),data=relocate.parse(req.body),key=requestKey(req);
    return tx(cx=>once(cx,req.principal,key,{op:'STONE_RELOCATE',id,...data},async()=>{
      const item=(await cx.query(`SELECT location,status,row_version FROM stone_packets
        WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,[org(req),id])).rows[0];
      if(!item)throw new HttpError(404,'Packet not found');
      if(item.status!=='AVAILABLE'||item.row_version!==data.expectedVersion)
        throw new HttpError(409,'Packet changed; refresh before relocation');
      if(item.location===data.location)throw new HttpError(400,'Choose a different location');
      await cx.query(`UPDATE stone_packets SET location=$3,row_version=row_version+1,updated_at=now()
        WHERE organisation_id=$1 AND id=$2`,[org(req),id,data.location]);
      const op=randomUUID();
      await event(cx,req,{packetId:id,operationId:op,eventType:'RELOCATED',
        piecesDelta:0,caratsDelta:'0',before:item.location,after:data.location,why:data.reason});
      return {packetId:id,operationId:op};
    }));
  });
}
