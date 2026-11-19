import {z} from 'zod';
import {randomUUID} from 'node:crypto';
import {toMillis} from './validation.mjs';

const allocateSchema=z.strictObject({
  packetId:z.uuid().transform(v=>v.toLowerCase()),
  expectedItemVersion:z.number().int().positive(),
  expectedPacketVersion:z.number().int().positive(),
  pieces:z.number().int().min(1).max(10000000),
  carats:z.string().regex(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,3})?$/)
    .refine(v=>toMillis(v)>0n && toMillis(v)<=999999999999000n,'Invalid carat quantity'),
  reason:z.string().trim().min(8).max(300)
});

// Stone content is accounted once: available loose packet quantity decreases as
// jewellery BOM quantity increases. This is NOT purchase cost or title transfer.
export function registerBOMRoutes(app,{db,tx,once,authenticate,canWrite,requestKey,HttpError}){
  const org=req=>req.principal.organisation_id;
  const actor=req=>req.principal.user_id;
  const parseId=s=>z.uuid().parse(s).toLowerCase();

  app.get('/v1/jewellery/:id/bom',{preHandler:authenticate},async req=>{
    const id=parseId(req.params.id);
    const cx=await db.connect();
    try{
      await cx.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const item=(await cx.query(`SELECT id,tag_code,description,metal,purity_permille,
        gross_weight_g,deduction_weight_g,net_metal_weight_g,fine_metal_weight_g,
        location,status,row_version FROM inventory_items
        WHERE organisation_id=$1 AND id=$2`,[org(req),id])).rows[0];
      if(!item)throw new HttpError(404,'Jewellery item not found');
      const allocations=(await cx.query(`SELECT a.id,a.operation_id,a.pieces,a.carats,a.reason,a.created_at,
        p.packet_code,p.family,p.stone_type,p.shape,p.color_grade,p.clarity_grade,
        p.cut_grade,p.certificate_number,u.email AS operator
        FROM jewellery_stone_allocations a
        JOIN stone_packets p ON p.organisation_id=a.organisation_id AND p.id=a.source_packet_id
        JOIN users u ON u.id=a.created_by
        WHERE a.organisation_id=$1 AND a.jewellery_item_id=$2
        ORDER BY a.created_at ASC,a.id ASC`,[org(req),id])).rows;
      const aggregate=(await cx.query(`SELECT count(*)::int AS allocations,
        COALESCE(sum(pieces),0)::bigint::text AS stone_pieces,
        COALESCE(sum(carats),0)::text AS stone_carats,
        (COALESCE(sum(carats),0)*0.2)::text AS stone_mass_g
        FROM jewellery_stone_allocations
        WHERE organisation_id=$1 AND jewellery_item_id=$2`,[org(req),id])).rows[0];
      // Manual provenance and direct karigar-produced provenance are mutually
      // exclusive. A produced piece has already consumed issued bullion.
      const metalSources=(await cx.query(`SELECT source.id,source.weight_g,source.reason,
        source.occurred_at,source.lot_code,source.metal,source.purity_permille,
        source.lot_id,source.operator,source.origin
        FROM (
          SELECT a.id,a.weight_g,a.reason,a.occurred_at,
            b.lot_code,b.metal,b.purity_permille,b.id AS lot_id,
            u.email AS operator,'DIRECT'::text AS origin
          FROM bullion_jewellery_allocations a
          JOIN bullion_lots b ON b.organisation_id=a.organisation_id AND b.id=a.lot_id
          JOIN users u ON u.id=a.actor_id
          WHERE a.organisation_id=$1 AND a.jewellery_item_id=$2
          UNION ALL
          SELECT v.id,v.finished_net_weight_g AS weight_g,v.reason,
            v.posted_at AS occurred_at,b.lot_code,b.metal,b.purity_permille,
            b.id AS lot_id,u.email AS operator,'MANUFACTURED'::text AS origin
          FROM karigar_production_vouchers v
          JOIN karigar_issues i ON i.organisation_id=v.organisation_id AND i.id=v.issue_id
          JOIN bullion_lots b ON b.organisation_id=i.organisation_id AND b.id=i.lot_id
          JOIN users u ON u.id=v.posted_by
          WHERE v.organisation_id=$1 AND v.output_item_id=$2
        ) source ORDER BY source.occurred_at ASC,source.id ASC`,
        [org(req),id])).rows;
      const metalTotals=(await cx.query(`SELECT
        ((SELECT COALESCE(sum(weight_g),0) FROM bullion_jewellery_allocations
          WHERE organisation_id=$1 AND jewellery_item_id=$2)
         +(SELECT COALESCE(sum(finished_net_weight_g),0) FROM karigar_production_vouchers
           WHERE organisation_id=$1 AND output_item_id=$2))::text AS allocated_weight_g`,
        [org(req),id])).rows[0];
      await cx.query('COMMIT');
      return {item,allocations,aggregate,metalSources,metalTotals};
    }catch(e){await cx.query('ROLLBACK');throw e;}
    finally{cx.release();}
  });

  app.post('/v1/jewellery/:id/bom/stones',{preHandler:authenticate},async req=>{
    canWrite(req);
    const id=parseId(req.params.id),data=allocateSchema.parse(req.body),key=requestKey(req);
    return tx(cx=>once(cx,req.principal,key,{op:'BOM_STONE_ALLOCATION',id,...data},async()=>{
      // Always lock finished jewellery first and loose packet second.
      // Void and relocation operations also take the jewellery lock.
      const item=(await cx.query(`SELECT id,status,row_version,deduction_weight_g
        FROM inventory_items WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,
        [org(req),id])).rows[0];
      if(!item)throw new HttpError(404,'Jewellery item not found');
      if(item.status!=='AVAILABLE'||item.row_version!==data.expectedItemVersion)
        throw new HttpError(409,'Jewellery changed; refresh before allocating stones');
      const packet=(await cx.query(`SELECT id,packet_code,status,row_version,pieces,carats,
        certificate_number,location FROM stone_packets
        WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,
        [org(req),data.packetId])).rows[0];
      if(!packet)throw new HttpError(404,'Stone packet not found');
      if(packet.status!=='AVAILABLE'||packet.row_version!==data.expectedPacketVersion)
        throw new HttpError(409,'Stone packet changed; refresh before allocating');
      const leftPieces=packet.pieces-data.pieces;
      const leftCarats=toMillis(String(packet.carats))-toMillis(data.carats);
      if(leftPieces<0||leftCarats<0n||(leftPieces===0)!==(leftCarats===0n))
        throw new HttpError(400,'Allocation must leave both positive pieces and carats, or transfer the complete packet');
      if(packet.certificate_number&&(data.pieces!==packet.pieces||leftCarats!==0n))
        throw new HttpError(409,'Certified stones must be allocated as one complete piece');

      // 1 carat = 0.2 grams; compare in PostgreSQL NUMERIC with no JS floats.
      // The current piece's non-metal deduction includes these stone masses.
      const fits=(await cx.query(`SELECT
        (COALESCE(sum(carats),0)+$3::numeric)*0.2 <= $4::numeric AS allowed
        FROM jewellery_stone_allocations
        WHERE organisation_id=$1 AND jewellery_item_id=$2`,
        [org(req),id,data.carats,item.deduction_weight_g])).rows[0].allowed;
      if(!fits)throw new HttpError(409,'Stone mass exceeds the piece\'s recorded non-metal deductions. Correct the physical measurements before allocating.');
      const operationId=randomUUID(),allocationId=randomUUID();
      await cx.query(`INSERT INTO jewellery_stone_allocations
        (id,organisation_id,jewellery_item_id,source_packet_id,operation_id,
        pieces,carats,reason,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [allocationId,org(req),id,packet.id,operationId,data.pieces,data.carats,
         data.reason,actor(req)]);
      await cx.query(`UPDATE stone_packets SET pieces=$3,carats=$4::numeric,
        status=$5,row_version=row_version+1,updated_at=now()
        WHERE organisation_id=$1 AND id=$2`,
        [org(req),packet.id,leftPieces,(leftCarats/1000n).toString()+'.'+(leftCarats%1000n).toString().padStart(3,'0'),
         leftPieces===0?'ALLOCATED':'AVAILABLE']);
      await cx.query(`UPDATE inventory_items SET row_version=row_version+1,updated_at=now()
        WHERE organisation_id=$1 AND id=$2`,[org(req),id]);
      await cx.query(`INSERT INTO stone_packet_events
        (organisation_id,packet_id,operation_id,event_type,pieces_delta,
        carats_delta,location_before,location_after,reason,actor_id)
        VALUES ($1,$2,$3,'BOM_OUT',$4,$5,$6,$6,$7,$8)`,
        [org(req),packet.id,operationId,-data.pieces,'-'+data.carats,
         packet.location,data.reason,actor(req)]);
      return {allocationId,operationId,itemId:id,packetId:packet.id,
        remainingPieces:leftPieces,
        remainingCarats:(leftCarats/1000n).toString()+'.'+(leftCarats%1000n).toString().padStart(3,'0')};
    }));
  });
}
