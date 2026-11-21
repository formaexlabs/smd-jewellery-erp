import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import pg from 'pg';
import argon2 from 'argon2';
import { z } from 'zod';
import { randomBytes, createHash } from 'node:crypto';
import { receiveSchema, relocateSchema, voidSchema, loginSchema, validateWeights } from './validation.mjs';
import { registerStoneRoutes } from './stone-routes.mjs';
import { registerBOMRoutes } from './bom-routes.mjs';
import { registerBullionRoutes } from './bullion-routes.mjs';
import { registerKarigarRoutes } from './karigar-routes.mjs';
import { registerManufacturingRoutes } from './manufacturing-routes.mjs';
import {auditShadowStock} from './shadow-stock-integrity.mjs';
import {registerJangadReadRoutes} from './jangad-read-routes.mjs';
import {registerLocalLedgerReadRoutes} from './local-ledger-read-routes.mjs';
import {resolveLoginOrganisation} from './login-organisation.mjs';
import {registerJangadMutationPilotRoutes} from './jangad-mutation-pilot-routes.mjs';

if (!process.env.DATABASE_URL || !process.env.SMD_ALLOWED_ORIGIN) {
  throw new Error('DATABASE_URL and SMD_ALLOWED_ORIGIN are required');
}
const db = new pg.Pool({connectionString:process.env.DATABASE_URL,max:15,statement_timeout:12000});
const app = Fastify({logger:{redact:['req.headers.authorization','req.body.password']},bodyLimit:65536,trustProxy:false});
await app.register(cors,{origin:process.env.SMD_ALLOWED_ORIGIN,credentials:false});
await app.register(rateLimit,{max:120,timeWindow:'1 minute'});
const dummyHash = await argon2.hash('invalid-credentials-placeholder',{type:argon2.argon2id});

class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
async function tx(fn) {
  const cx=await db.connect();
  try { await cx.query('BEGIN'); const result=await fn(cx); await cx.query('COMMIT'); return result; }
  catch(e) { await cx.query('ROLLBACK'); throw e; }
  finally {cx.release();}
}
function requestKey(req) {
  const value=req.headers['idempotency-key'];
  if (typeof value!=='string' || !/^[a-zA-Z0-9_-]{12,128}$/.test(value)) throw new HttpError(400,'Idempotency-Key (12-128 characters) required');
  return value;
}
async function once(cx,principal,key,payload,fn,requiredRole=null) {
  // Protect all idempotent stock writes against mid-flight permission revocation.
  // Admin role changes lock this organisation FOR UPDATE.
  await cx.query('SELECT id FROM organisations WHERE id=$1 FOR SHARE',[principal.organisation_id]);
  const membership=await cx.query(`SELECT m.role,m.active,u.active AS user_active
    FROM memberships m JOIN users u ON u.id=m.user_id
    WHERE m.organisation_id=$1 AND m.user_id=$2`,
    [principal.organisation_id,principal.user_id]);
  const identity=membership.rows[0];
  if(!identity||!identity.active||!identity.user_active||
     !['ADMIN','STOCK_OPERATOR'].includes(identity.role)||
     (requiredRole&&identity.role!==requiredRole))
    throw new HttpError(403,'Current operator permissions do not allow this operation');
  const requestHash=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const args=[principal.organisation_id,principal.user_id,key,requestHash];
  const inserted=await cx.query("INSERT INTO operation_receipts(organisation_id,actor_id,request_key,request_sha256,response) VALUES ($1,$2,$3,$4,'{}'::jsonb) ON CONFLICT DO NOTHING RETURNING request_key",args);
  if (!inserted.rowCount) {
    const prior=await cx.query('SELECT request_sha256,response FROM operation_receipts WHERE organisation_id=$1 AND actor_id=$2 AND request_key=$3',args.slice(0,3));
    if (prior.rows[0]?.request_sha256!==requestHash) throw new HttpError(409,'Idempotency key was already used for another operation');
    return prior.rows[0].response;
  }
  const response=await fn();
  await cx.query('UPDATE operation_receipts SET response=$5::jsonb WHERE organisation_id=$1 AND actor_id=$2 AND request_key=$3 AND request_sha256=$4',[...args,JSON.stringify(response)]);
  return response;
}
async function authenticate(req) {
  const auth=req.headers.authorization ?? '';
  const match=/^Bearer ([a-f0-9]{64})$/.exec(auth);
  if (!match) throw new HttpError(401,'Authentication required');
  const hash=createHash('sha256').update(match[1]).digest('hex');
  const result=await db.query(`SELECT s.user_id,s.organisation_id,u.email,m.role,
      o.name AS organisation_name
    FROM sessions s
    JOIN users u ON u.id=s.user_id
    JOIN memberships m ON m.user_id=s.user_id AND m.organisation_id=s.organisation_id
    JOIN organisations o ON o.id=s.organisation_id
    WHERE s.token_hash=$1 AND s.expires_at > now() AND u.active=true AND m.active=true`,[hash]);
  if (!result.rowCount) throw new HttpError(401,'Session expired or invalid');
  req.principal=result.rows[0];
}
function canWrite(req) {
  if (!['ADMIN','STOCK_OPERATOR'].includes(req.principal.role)) throw new HttpError(403,'Inventory write access required');
}
app.setErrorHandler((error,req,reply)=>{
  if (error instanceof z.ZodError) return reply.code(400).send({error:'Invalid fields',details:error.issues.map(i=>({field:i.path.join('.'),message:i.message}))});
  if (error instanceof HttpError) return reply.code(error.status).send({error:error.message});
  if (error.code==='SMD01') return reply.code(409).send({error:'This piece is issued on Jangad; reconcile custody before moving or voiding it'});
  if (error.code==='23505') return reply.code(409).send({error:'Duplicate item or conflicting reference'});
  if (error.code==='23514') return reply.code(400).send({error:'Quantity or status violates a database constraint'});
  if (Number.isInteger(error.statusCode) && error.statusCode >= 400 && error.statusCode < 500) {
    const message=error.statusCode===429?'Too many requests':
      error.statusCode===413?'Request body too large':'Request rejected';
    return reply.code(error.statusCode).send({error:message});
  }
  req.log.error(error);
  return reply.code(500).send({error:'Internal error'});
});
app.get('/v1/health',async()=>({status:'running'}));
app.post('/v1/auth/login',{config:{rateLimit:{max:5,timeWindow:'1 minute'}}},async(req,reply)=>{
  const input=loginSchema.parse(req.body);
  // Resolve the password first, independent of the number of memberships.
  // Unknown emails always verify the dummy hash to avoid account enumeration.
  const user=await db.query(`SELECT id,password_hash FROM users
    WHERE email=$1 AND active=true LIMIT 1`,[input.email]);
  const identity=user.rows[0];
  const valid=await argon2.verify(identity?.password_hash ?? dummyHash,input.password)
    .catch(()=>false);
  if(!identity||!valid)throw new HttpError(401,'Invalid credentials');
  const memberships=await db.query(`SELECT m.organisation_id,
      o.name AS organisation_name
    FROM memberships m
    JOIN organisations o ON o.id=m.organisation_id
    WHERE m.user_id=$1 AND m.active=true
    ORDER BY o.name,m.organisation_id`,[identity.id]);
  const choice=resolveLoginOrganisation(memberships.rows,input.organisationId);
  reply.header('Cache-Control','no-store');
  if(choice.kind==='deny')throw new HttpError(401,'Invalid credentials');
  if(choice.kind==='choice')return {
    organisationSelectionRequired:true,
    organisations:choice.organisations
  };
  const organisationId=choice.organisationId;
  const token=randomBytes(32).toString('hex');
  const tokenHash=createHash('sha256').update(token).digest('hex');
  await tx(async cx=>{
    // Password rotation, membership revocation and authentication must
    // agree in the SAME transaction before a business-bound session exists.
    const latest=await cx.query(`SELECT u.password_hash,u.active,m.active AS member_active
      FROM users u JOIN memberships m ON m.user_id=u.id
      WHERE u.id=$1 AND m.organisation_id=$2 FOR NO KEY UPDATE OF u,m`,
      [identity.id,organisationId]);
    if(!latest.rowCount||!latest.rows[0].active||!latest.rows[0].member_active||
       latest.rows[0].password_hash!==identity.password_hash)
      throw new HttpError(401,'Invalid credentials');
    await cx.query("INSERT INTO sessions(token_hash,user_id,organisation_id,expires_at) VALUES ($1,$2,$3,now()+interval '8 hours')",
      [tokenHash,identity.id,organisationId]);
  });
  return {token,expiresInSeconds:28800,organisationId};
});
app.get('/v1/auth/me',{preHandler:authenticate},async(req)=>({
  email:req.principal.email,role:req.principal.role,
  user_id:req.principal.user_id,organisation_id:req.principal.organisation_id,
  organisation_name:req.principal.organisation_name
}));
app.get('/v1/sync/inbox',{preHandler:authenticate},async req=>{
  const q=z.strictObject({limit:z.coerce.number().int().min(1).max(100).default(20)}).parse(req.query);
  const items=(await db.query(`SELECT remote_sequence,event_id,kind,
    payload->>'source' AS source,payload->>'event_type' AS event_type,occurred_at
    FROM smd_sync_inbox WHERE organisation_id=$1
    ORDER BY remote_sequence DESC LIMIT $2`,[req.principal.organisation_id,q.limit])).rows;
  return {items};
});
// Pilot records are NOT active local stock and cannot be sold/issued here.
// Development-only, authenticated and read-only consistency verification.
// It checks the separately projected PILOT cloud stock, not actual inventory.
app.get('/v1/sync/pilot-integrity',{preHandler:authenticate},async(req)=>{
  if(process.env.SMD_EMBEDDED_MODE!=='1'||
     process.env.SMD_ENABLE_CLOUD_STOCK_PILOT!=='1')
    throw new HttpError(404,'Cloud stock pilot is disabled');
  if(req.principal.role!=='ADMIN')
    throw new HttpError(403,'Only an administrator may audit pilot integrity');
  return auditShadowStock({db,organisationId:req.principal.organisation_id});
});
app.get('/v1/sync/pilot-stock',{preHandler:authenticate},async req=>{
  const q=z.strictObject({limit:z.coerce.number().int().min(1).max(50).default(20)}).parse(req.query);
  const items=(await db.query(
    `SELECT item_id,tag_code,description,category,metal,
      purity_permille::text,gross_weight_g::text,deduction_weight_g::text,
      net_metal_weight_g::text,fine_metal_weight_g::text,
      location,status,row_version,cloud_sequence
      FROM smd_cloud_stock_projection WHERE organisation_id=$1
      ORDER BY cloud_sequence DESC,item_id DESC LIMIT $2`,
    [req.principal.organisation_id,q.limit])).rows;
  return {items,pilotOnly:true,localStockAffected:false};
});
// This endpoint is restricted to the development-only embedded stock pilot.
// Pending commands are NOT posted to business inventory or accounting.
app.get('/v1/sync/pilot-requests',{preHandler:authenticate},async req=>{
  if(process.env.SMD_EMBEDDED_MODE!=='1'||
    process.env.SMD_ENABLE_CLOUD_STOCK_PILOT!=='1')
    throw new HttpError(404,'Pilot requests not available');
  const q=z.strictObject({
    limit:z.coerce.number().int().min(1).max(50).default(25),
    offset:z.coerce.number().int().min(0).max(1000000).default(0),
    state:z.enum(['PENDING','ACKED','BLOCKED']).optional()
  }).parse(req.query);
  // State-filtered pagination keeps older rejected commands available for
  // review independently of the most recently created successful commands.
  const result=(await db.query(`SELECT operation_id,state,
    command->>'kind' AS kind,
    COALESCE(command->>'tagCode',command->>'itemId') AS reference,
    attempts,last_error,cloud_sequence,created_at,acked_at
    FROM smd_cloud_stock_command_outbox
    WHERE organisation_id=$1 AND local_user_id=$2
      AND ($3::text IS NULL OR state=$3)
    ORDER BY created_at DESC,operation_id DESC LIMIT $4 OFFSET $5`,
    [req.principal.organisation_id,req.principal.user_id,
     q.state??null,q.limit+1,q.offset])).rows;
  return {items:result.slice(0,q.limit),hasMore:result.length>q.limit,
    offset:q.offset,state:q.state??null,
    pilotOnly:true,localStockAffected:false};
});
app.post('/v1/auth/logout',{preHandler:authenticate},async(req)=>{
  const token=req.headers.authorization.slice(7);
  await db.query('DELETE FROM sessions WHERE token_hash=$1',[createHash('sha256').update(token).digest('hex')]);
  return {ok:true};
});


const newOperatorSchema=z.strictObject({
  email:z.email().max(254).transform(v=>v.toLowerCase().trim()),
  password:z.string().min(12).max(256),
  role:z.enum(['ADMIN','STOCK_OPERATOR','VIEWER'])
});
const operatorChangeSchema=z.strictObject({
  role:z.enum(['ADMIN','STOCK_OPERATOR','VIEWER']).optional(),
  active:z.boolean().optional()
}).refine(x=>x.role!==undefined||x.active!==undefined,'Choose at least one change');
const ownPasswordSchema=z.strictObject({
  currentPassword:z.string().min(1).max(1024),
  newPassword:z.string().min(12).max(256)
});
function requireAdmin(req){
  if(req.principal.role!=='ADMIN')throw new HttpError(403,'Administrator access required');
}

app.get('/v1/admin/operators',{preHandler:authenticate},async(req)=>{
  requireAdmin(req);
  const result=await db.query(`SELECT u.id,u.email,m.role,m.active,u.created_at
    FROM memberships m JOIN users u ON u.id=m.user_id
    WHERE m.organisation_id=$1 ORDER BY u.created_at ASC,u.id ASC`,[req.principal.organisation_id]);
  return {operators:result.rows};
});

app.post('/v1/admin/operators',{preHandler:authenticate,config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async(req,reply)=>{
  requireAdmin(req);
  const data=newOperatorSchema.parse(req.body);
  const hash=await argon2.hash(data.password,{type:argon2.argon2id});
  const result=await tx(async cx=>{
    // Serialize operator creation with role and deactivation mutations.
    await cx.query('SELECT id FROM organisations WHERE id=$1 FOR UPDATE',[req.principal.organisation_id]);
    const actor=await cx.query(`SELECT 1 FROM memberships
      WHERE organisation_id=$1 AND user_id=$2 AND active=true AND role='ADMIN' FOR UPDATE`,
      [req.principal.organisation_id,req.principal.user_id]);
    if(!actor.rowCount)throw new HttpError(403,'Administrator access revoked');
    const user=await cx.query('INSERT INTO users(email,password_hash) VALUES ($1,$2) RETURNING id,email',[data.email,hash]);
    const id=user.rows[0].id;
    await cx.query('INSERT INTO memberships(organisation_id,user_id,role) VALUES ($1,$2,$3)',[req.principal.organisation_id,id,data.role]);
    await cx.query(`INSERT INTO operator_events(organisation_id,target_user_id,actor_user_id,action,detail)
      VALUES ($1,$2,$3,'CREATED',$4::jsonb)`,
      [req.principal.organisation_id,id,req.principal.user_id,JSON.stringify({role:data.role})]);
    return {operator:{id,email:user.rows[0].email,role:data.role,active:true}};
  });
  reply.code(201);return result;
});

app.patch('/v1/admin/operators/:id',{preHandler:authenticate},async(req)=>{
  requireAdmin(req);
  const target=z.uuid().parse(req.params.id);
  const data=operatorChangeSchema.parse(req.body);
  return tx(async cx=>{
    // Serialise changes to administrator membership so two concurrent demotions cannot remove the last admin.
    await cx.query('SELECT id FROM organisations WHERE id=$1 FOR UPDATE',[req.principal.organisation_id]);
    const actor=await cx.query(`SELECT 1 FROM memberships
      WHERE organisation_id=$1 AND user_id=$2 AND active=true AND role='ADMIN' FOR UPDATE`,
      [req.principal.organisation_id,req.principal.user_id]);
    if(!actor.rowCount)throw new HttpError(403,'Administrator access revoked');
    const existing=await cx.query('SELECT role,active FROM memberships WHERE organisation_id=$1 AND user_id=$2 FOR UPDATE',[req.principal.organisation_id,target]);
    if(!existing.rowCount)throw new HttpError(404,'Operator not found');
    const prior=existing.rows[0], nextRole=data.role??prior.role, nextActive=data.active??prior.active;
    if(prior.role===nextRole&&prior.active===nextActive)throw new HttpError(400,'No change to record');
    if(prior.active&&prior.role==='ADMIN'&&(!nextActive||nextRole!=='ADMIN')){
      const other=await cx.query(`SELECT count(*)::int AS n FROM memberships
        WHERE organisation_id=$1 AND role='ADMIN' AND active=true`,[req.principal.organisation_id]);
      if(other.rows[0].n<=1)throw new HttpError(409,'Cannot remove the final active administrator');
    }
    await cx.query('UPDATE memberships SET role=$3,active=$4 WHERE organisation_id=$1 AND user_id=$2',
      [req.principal.organisation_id,target,nextRole,nextActive]);
    if(!nextActive)await cx.query('DELETE FROM sessions WHERE organisation_id=$1 AND user_id=$2',[req.principal.organisation_id,target]);
    await cx.query(`INSERT INTO operator_events(organisation_id,target_user_id,actor_user_id,action,detail)
      VALUES ($1,$2,$3,'UPDATED',$4::jsonb)`,
      [req.principal.organisation_id,target,req.principal.user_id,JSON.stringify({fromRole:prior.role,toRole:nextRole,fromActive:prior.active,toActive:nextActive})]);
    return {operator:{id:target,role:nextRole,active:nextActive}};
  });
});
app.post('/v1/auth/change-password',{preHandler:authenticate,config:{rateLimit:{max:5,timeWindow:'1 minute'}}},async(req)=>{
  const data=ownPasswordSchema.parse(req.body);
  if(data.newPassword===data.currentPassword)throw new HttpError(400,'Choose a different password');
  const current=await db.query('SELECT password_hash FROM users WHERE id=$1',[req.principal.user_id]);
  if(!current.rowCount||!await argon2.verify(current.rows[0].password_hash,data.currentPassword))throw new HttpError(401,'Current password is incorrect');
  const hash=await argon2.hash(data.newPassword,{type:argon2.argon2id});
  const tokenHash=createHash('sha256').update(req.headers.authorization.slice(7)).digest('hex');
  return tx(async cx=>{
    // Guard against concurrent password changes with the same old credential.
    const locked=await cx.query('SELECT password_hash FROM users WHERE id=$1 FOR UPDATE',[req.principal.user_id]);
    if(locked.rows[0].password_hash!==current.rows[0].password_hash)throw new HttpError(409,'Password changed; sign in again');
    await cx.query('UPDATE users SET password_hash=$2 WHERE id=$1',[req.principal.user_id,hash]);
    await cx.query('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2',[req.principal.user_id,tokenHash]);
    await cx.query(`INSERT INTO operator_events(organisation_id,target_user_id,actor_user_id,action,detail)
      VALUES ($1,$2,$2,'PASSWORD_CHANGED','{}'::jsonb)`,[req.principal.organisation_id,req.principal.user_id]);
    return {ok:true};
  });
});

app.get('/v1/inventory/summary',{preHandler:authenticate},async(req)=>{
  // Both dashboard aggregates share a single PostgreSQL statement snapshot.
  const result=await db.query(`WITH available AS MATERIALIZED (
    SELECT i.category,i.metal,i.gross_weight_g,i.fine_metal_weight_g
    FROM inventory_items i
    WHERE i.organisation_id=$1 AND i.status='AVAILABLE'
      AND NOT EXISTS (
        SELECT 1 FROM smd_jangad_active_items custody
        WHERE custody.organisation_id=i.organisation_id
          AND custody.item_id=i.id
      )
  ), custody AS (
    SELECT count(*)::int AS item_count
    FROM smd_jangad_active_items j
    WHERE j.organisation_id=$1
  ), totals AS (
    SELECT count(*)::int AS item_count,
      COALESCE(sum(gross_weight_g) FILTER (WHERE metal='GOLD'),0)::text AS gold_gross_g,
      COALESCE(sum(gross_weight_g) FILTER (WHERE metal='SILVER'),0)::text AS silver_gross_g,
      COALESCE(sum(gross_weight_g) FILTER (WHERE metal='PLATINUM'),0)::text AS platinum_gross_g,
      COALESCE(sum(fine_metal_weight_g) FILTER (WHERE metal='GOLD'),0)::text AS gold_fine_g,
      COALESCE(sum(fine_metal_weight_g) FILTER (WHERE metal='SILVER'),0)::text AS silver_fine_g,
      COALESCE(sum(fine_metal_weight_g) FILTER (WHERE metal='PLATINUM'),0)::text AS platinum_fine_g,
      count(*) FILTER (WHERE metal='GOLD')::int AS gold_pieces,
      count(*) FILTER (WHERE metal='SILVER')::int AS silver_pieces,
      count(*) FILTER (WHERE metal='PLATINUM')::int AS platinum_pieces
    FROM available
  ), top_categories AS (
    SELECT category,count(*)::int AS pieces
    FROM available GROUP BY category ORDER BY pieces DESC,category LIMIT 8
  )
  SELECT to_jsonb(totals.*) AS totals,
    (SELECT coalesce(jsonb_agg(to_jsonb(c.*) ORDER BY c.pieces DESC,c.category),'[]'::jsonb)
     FROM top_categories c) AS categories,
    (SELECT to_jsonb(custody.*) FROM custody) AS on_jangad
  FROM totals`,[req.principal.organisation_id]);
  return result.rows[0];
});
app.get('/v1/inventory',{preHandler:authenticate},async(req)=>{
  const params=z.strictObject({
    q:z.string().trim().max(120).optional(),
    category:z.string().trim().max(64).optional(),
    metal:z.enum(['GOLD','SILVER','PLATINUM']).optional(),
    status:z.enum(['AVAILABLE','ON_JANGAD','VOIDED','QC_HOLD']).default('AVAILABLE'),
    limit:z.coerce.number().int().min(1).max(100).default(50),
    cursor:z.string().max(220).optional()
  }).parse(req.query);
  const values=[req.principal.organisation_id,
    params.status==='ON_JANGAD'?'AVAILABLE':params.status];
  let where='organisation_id=$1 AND status=$2';
  // Custody is a physical availability overlay, not a change of ownership
  // or a fabricated inventory status mutation.
  const custodyPredicate=`EXISTS (
    SELECT 1 FROM smd_jangad_active_items j
    WHERE j.organisation_id=inventory_items.organisation_id
      AND j.item_id=inventory_items.id
  )`;
  if(params.status==='AVAILABLE')where+=' AND NOT '+custodyPredicate;
  if(params.status==='ON_JANGAD')where+=' AND '+custodyPredicate;
  if(params.q){
    const term='%'+params.q.replace(/[!%_]/g,c=>'!'+c)+'%';
    values.push(term);
    const i=values.length;
    where+=` AND (tag_code ILIKE $${i} ESCAPE '!' OR description ILIKE $${i} ESCAPE '!' OR location ILIKE $${i} ESCAPE '!')`;
  }
  if(params.category){values.push(params.category);where+=' AND category=$'+values.length;}
  if(params.metal){values.push(params.metal);where+=' AND metal=$'+values.length;}
  if(params.cursor){
    let parsed;
    try{
      if(!/^[a-zA-Z0-9_-]+$/.test(params.cursor))throw Error('Invalid cursor');
      parsed=z.strictObject({created_at:z.iso.datetime({offset:true}),id:z.uuid()})
        .parse(JSON.parse(Buffer.from(params.cursor,'base64url').toString('utf8')));
    }catch{throw new HttpError(400,'Invalid inventory cursor');}
    values.push(parsed.created_at,parsed.id);
    where+=` AND (created_at,id)<($${values.length-1}::timestamptz,$${values.length}::uuid)`;
  }
  values.push(params.limit+1);
  const result=await db.query(`SELECT id,tag_code,description,category,metal,purity_permille,
    gross_weight_g,deduction_weight_g,net_metal_weight_g,fine_metal_weight_g,
    location,
    CASE WHEN ${custodyPredicate} THEN 'ON_JANGAD' ELSE status END AS status,
    row_version,created_at,
    to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at
    FROM inventory_items
    WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT $${values.length}`,values);
  const hasMore=result.rows.length>params.limit,items=result.rows.slice(0,params.limit),last=items.at(-1);
  return {items,nextCursor:hasMore&&last
    ?Buffer.from(JSON.stringify({created_at:last.cursor_created_at,id:last.id})).toString('base64url')
    :null};
});
// Operator history is one tenant-scoped read across two distinct, immutable
// domains: physical stock movements and custody. Custody is NOT a sale or
// ownership transfer. Never imply a Jangad return is a new stock receipt.
app.get('/v1/inventory/:id/history',{preHandler:authenticate},async(req)=>{
  const id=z.uuid().parse(req.params.id);
  const params=z.strictObject({
    limit:z.coerce.number().int().min(1).max(100).default(50),
    cursor:z.string().min(1).max(240).optional()
  }).parse(req.query);
  let cursor=null;
  if(params.cursor){
    try{
      if(!/^[A-Za-z0-9_-]+$/.test(params.cursor))
        throw Error('Invalid cursor encoding');
      cursor=z.strictObject({
        occurred_at:z.iso.datetime({offset:true}),
        source_rank:z.number().int().min(1).max(3),
        id:z.uuid()
      }).parse(JSON.parse(Buffer.from(params.cursor,'base64url').toString('utf8')));
    }catch{throw new HttpError(400,'Invalid stock history cursor');}
  }
  // Every immutable source keeps its original actor, timestamp and UUID.
  // A deterministic composite key prevents omission/duplication when
  // independent source types share exactly the same transaction timestamp.
  const result=await db.query(`WITH evidence AS (
    SELECT e.id AS event_id,1::int AS source_rank,
      e.type::text AS type,e.location_before,e.location_after,e.note,
      e.occurred_at,u.email AS operator,
      NULL::text AS voucher_code,NULL::text AS party_name
    FROM inventory_events e
    JOIN users u ON u.id=e.actor_id
    WHERE e.organisation_id=$1 AND e.item_id=$2
    UNION ALL
    SELECT v.id AS event_id,2::int AS source_rank,
      'JANGAD_ISSUED'::text AS type,
      l.stock_snapshot->>'location' AS location_before,
      NULL::text AS location_after,v.note,v.issued_at AS occurred_at,
      u.email AS operator,v.voucher_code,p.display_name AS party_name
    FROM smd_jangad_issue_lines l
    JOIN smd_jangad_vouchers v ON v.organisation_id=l.organisation_id
      AND v.id=l.voucher_id AND v.sealed=true
    JOIN smd_jangad_parties p ON p.organisation_id=v.organisation_id
      AND p.id=v.party_id
    JOIN users u ON u.id=v.actor_id
    WHERE l.organisation_id=$1 AND l.item_id=$2
    UNION ALL
    SELECT ret.operation_id AS event_id,3::int AS source_rank,
      'JANGAD_RETURNED'::text AS type,
      NULL::text AS location_before,
      l.stock_snapshot->>'location' AS location_after,
      ret.note,ret.returned_at AS occurred_at,
      u.email AS operator,v.voucher_code,p.display_name AS party_name
    FROM smd_jangad_returns ret
    JOIN smd_jangad_issue_lines l ON l.organisation_id=ret.organisation_id
      AND l.voucher_id=ret.voucher_id AND l.item_id=ret.item_id
    JOIN smd_jangad_vouchers v ON v.organisation_id=ret.organisation_id
      AND v.id=ret.voucher_id AND v.sealed=true
    JOIN smd_jangad_parties p ON p.organisation_id=v.organisation_id
      AND p.id=v.party_id
    JOIN users u ON u.id=ret.actor_id
    WHERE ret.organisation_id=$1 AND ret.item_id=$2
  )
  SELECT event_id,source_rank,type,location_before,location_after,note,
    occurred_at,operator,voucher_code,party_name,
    to_char(occurred_at AT TIME ZONE 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_occurred_at
  FROM evidence
  WHERE ($3::timestamptz IS NULL OR
    (occurred_at,source_rank,event_id)<($3::timestamptz,$4::int,$5::uuid))
  ORDER BY occurred_at DESC,source_rank DESC,event_id DESC LIMIT $6`,
    [req.principal.organisation_id,id,cursor?.occurred_at??null,
      cursor?.source_rank??null,cursor?.id??null,params.limit+1]);
  const hasMore=result.rows.length>params.limit;
  const events=result.rows.slice(0,params.limit);
  const last=events.at(-1);
  const nextCursor=hasMore&&last?Buffer.from(JSON.stringify({
    occurred_at:last.cursor_occurred_at,
    source_rank:last.source_rank,id:last.event_id
  })).toString('base64url'):null;
  return {events,nextCursor,localOnly:true,cloudConfirmed:false};
});
app.post('/v1/inventory/receive',{preHandler:authenticate},async(req,reply)=>{
  canWrite(req);
  const data=receiveSchema.parse(req.body);
  try { validateWeights(data); } catch(e) { throw new HttpError(400,e.message); }
  const key=requestKey(req);
  const result=await tx(cx=>once(cx,req.principal,key,{op:'RECEIVE',...data},async()=>{
    const item=await cx.query(`INSERT INTO inventory_items
      (organisation_id,tag_code,description,category,metal,purity_permille,gross_weight_g,deduction_weight_g,location,created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      RETURNING id,tag_code,row_version`,[req.principal.organisation_id,data.tagCode,data.description,data.category,data.metal,data.purityPermille,data.grossWeightG,data.deductionWeightG,data.location,req.principal.user_id]);
    await cx.query(`INSERT INTO inventory_events(organisation_id,item_id,type,location_after,note,actor_id)
      VALUES ($1,$2,'RECEIVED',$3,'Manual physical stock receipt',$4)`,[req.principal.organisation_id,item.rows[0].id,data.location,req.principal.user_id]);
    return {item:item.rows[0]};
  }));
  reply.code(201);return result;
});
app.post('/v1/inventory/:id/relocate',{preHandler:authenticate},async(req)=>{
  canWrite(req);
  const id=z.uuid().parse(req.params.id);
  const data=relocateSchema.parse(req.body);
  const key=requestKey(req);
  return tx(cx=>once(cx,req.principal,key,{op:'RELOCATE',id,...data},async()=>{
    const current=await cx.query('SELECT id,location,row_version,status FROM inventory_items WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[req.principal.organisation_id,id]);
    if (!current.rowCount) throw new HttpError(404,'Stock item not found');
    const prior=current.rows[0];
    if (prior.row_version!==data.expectedVersion) throw new HttpError(409,'Stock changed; reload and try again');
    if (prior.status!=='AVAILABLE') throw new HttpError(409,'This item cannot be relocated in its current state');
    if (prior.location===data.location) throw new HttpError(400,'Destination must differ from the current location');
    const updated=await cx.query(`UPDATE inventory_items SET location=$1,row_version=row_version+1,updated_at=now()
      WHERE organisation_id=$2 AND id=$3 RETURNING id,tag_code,location,row_version`,[data.location,req.principal.organisation_id,id]);
    await cx.query(`INSERT INTO inventory_events(organisation_id,item_id,type,location_before,location_after,note,actor_id)
      VALUES ($1,$2,'RELOCATED',$3,$4,$5,$6)`,[req.principal.organisation_id,id,prior.location,data.location,data.note,req.principal.user_id]);
    return {item:updated.rows[0]};
  }));
});
// A void corrects an erroneous, unvalued physical receipt; it is not a sale, return or accounting reversal.
app.post('/v1/inventory/:id/void',{preHandler:authenticate},async(req)=>{
  if(req.principal.role!=='ADMIN')throw new HttpError(403,'Administrator access required');
  const id=z.uuid().parse(req.params.id),data=voidSchema.parse(req.body),key=requestKey(req);
  return tx(cx=>once(cx,req.principal,key,{op:'VOID',id,...data},async()=>{
    const before=(await cx.query(`SELECT id,location,status,row_version FROM inventory_items
      WHERE organisation_id=$1 AND id=$2 FOR UPDATE`,[req.principal.organisation_id,id])).rows[0];
    if(!before)throw new HttpError(404,'Item not found');
    if(before.status!=='AVAILABLE'||before.row_version!==data.expectedVersion)
      throw new HttpError(409,'Item changed; reload before voiding');
    const linked=await cx.query(`SELECT EXISTS (
      SELECT 1 FROM jewellery_stone_allocations
        WHERE organisation_id=$1 AND jewellery_item_id=$2
    ) OR EXISTS (
      SELECT 1 FROM bullion_jewellery_allocations
        WHERE organisation_id=$1 AND jewellery_item_id=$2
    ) OR EXISTS (
      SELECT 1 FROM karigar_production_vouchers
        WHERE organisation_id=$1 AND output_item_id=$2
    ) AS has_materials`,[req.principal.organisation_id,id]);
    if(linked.rows[0].has_materials)
      throw new HttpError(409,'This jewellery piece has allocated materials or manufacturing provenance. Use an audited reversal workflow before voiding.');
    const changed=(await cx.query(`UPDATE inventory_items SET status='VOIDED',
      row_version=row_version+1,updated_at=now() WHERE organisation_id=$1 AND id=$2
      RETURNING id,tag_code,status,row_version`,[req.principal.organisation_id,id])).rows[0];
    await cx.query(`INSERT INTO inventory_events(organisation_id,item_id,type,
      location_before,location_after,note,actor_id) VALUES($1,$2,'VOIDED',$3,$3,$4,$5)`,
      [req.principal.organisation_id,id,before.location,data.reason,req.principal.user_id]);
    return {item:changed};
  },'ADMIN'));
});
registerStoneRoutes(app,{db,tx,once,authenticate,canWrite,requestKey,HttpError});
registerBOMRoutes(app,{db,tx,once,authenticate,canWrite,requestKey,HttpError});
registerBullionRoutes(app,{db,tx,once,authenticate,canWrite,requestKey,HttpError});
registerKarigarRoutes(app,{db,tx,once,authenticate,canWrite,requestKey,HttpError});
registerManufacturingRoutes(app,{db,tx,once,authenticate,canWrite,requestKey,HttpError});
registerJangadReadRoutes(app,{db,authenticate,HttpError});
registerLocalLedgerReadRoutes(app,{db,authenticate,HttpError});
registerJangadMutationPilotRoutes(app,{db,tx,once,authenticate,requestKey,HttpError});
export {app,db};
if(process.env.SMD_TEST_MODE!=='1'&&process.env.SMD_EMBEDDED_MODE!=='1'){
  const port=Number(process.env.SMD_API_PORT || '4300');
  if (!Number.isInteger(port)||port<1||port>65535) throw new Error('Invalid API port');
  try {await app.listen({port,host:'127.0.0.1'});} catch(e){app.log.error(e);process.exit(1);}
}
