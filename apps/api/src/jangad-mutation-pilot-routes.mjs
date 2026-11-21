// Test-harness-only Jangad mutations. Not enabled in a packaged Windows app.
// Photo evidence, signing, accounting, and cloud authority are NOT integrated.
// Never use these routes with customer stock or a non-disposable database.
import {z} from 'zod';
import {randomUUID} from 'node:crypto';
import {issueIsolatedJangad,returnIsolatedJangadItem} from './isolated-jangad.mjs';

const code=/^[A-Z0-9][A-Z0-9._/-]{1,63}$/;
const partySchema=z.strictObject({
 partyCode:z.string().regex(code),displayName:z.string().trim().min(2).max(160)
});
const itemSchema=z.strictObject({
 itemId:z.uuid(),tagCode:z.string().min(1).max(64),
 expectedVersion:z.number().int().min(1).max(2147483647)
});
const issueSchema=z.strictObject({
 voucherId:z.uuid(),voucherCode:z.string().regex(code),
 partyId:z.uuid(),purpose:z.enum(['SAMPLE','EXHIBITION','APPROVAL']),
 dueAt:z.string().nullable(),note:z.string().min(8).max(300),
 lines:z.array(itemSchema).min(1).max(100)
});
const returnSchema=z.strictObject({
 operationId:z.uuid(),itemId:z.uuid(),
 condition:z.literal('GOOD'),note:z.string().min(8).max(300)
});

export function requireDisposableJangadMutationPilot(env,HttpError){
 // Never allow customer installs, a listening standalone API, or ordinary
 // development preview to enable this source-only integration pathway.
 if(env.SMD_TEST_MODE!=='1'||
    env.SMD_ENABLE_JANGAD_MUTATION_PILOT!=='1'||
    env.SMD_EMBEDDED_MODE==='1'||
    !env.DATABASE_URL||env.DATABASE_URL!==env.SMD_TEST_DATABASE_URL)
  throw new HttpError(404,'Jangad mutation pilot is unavailable');
 let parsed;
 try{parsed=new URL(env.DATABASE_URL);}catch{
  throw new HttpError(404,'Jangad mutation pilot requires a disposable database');
 }
 // A connection-string query or fragment can override the apparent
 // hostname or database through PostgreSQL client connection settings.
 if(!['postgres:','postgresql:'].includes(parsed.protocol)||
   !['127.0.0.1','localhost','[::1]'].includes(parsed.hostname)||
   parsed.pathname!=='/smd_erp_test'||parsed.search!==''||parsed.hash!=='')
  throw new HttpError(404,'Jangad mutation pilot requires local smd_erp_test');
}
function mustBeWriter(principal,HttpError){
 if(!principal||!['ADMIN','STOCK_OPERATOR'].includes(principal.role))
  throw new HttpError(403,'Local stock operator access is required');
}
function sameOriginalKey(req,operationId,requestKey,HttpError){
 const key=requestKey(req);
 if(key.toLowerCase()!==operationId.toLowerCase())
  throw new HttpError(400,'Idempotency-Key must be the original operation UUID');
}
function translateCustodyError(error,HttpError){
 if(error?.code==='23503'||error?.code==='23505')
  return new HttpError(409,'Jangad source reference or reservation conflicts with current stock');
 if(error instanceof HttpError)return error;
 if(error?.message==='Active local stock-operator permission required')
  return new HttpError(403,'Operator permission was revoked; no Jangad was posted');
 if(/Jangad|stock|source|Duplicate item|verified GOOD|operator or business mismatch/i
    .test(error?.message??''))
  return new HttpError(409,'Jangad source changed or cannot be verified; refresh and review');
 return error;
}
export function registerJangadMutationPilotRoutes(app,{db,tx,once,
 authenticate,requestKey,HttpError,env=process.env}){
 app.post('/v1/jangad/pilot/parties',{preHandler:authenticate},async(req,reply)=>{
  requireDisposableJangadMutationPilot(env,HttpError);
  mustBeWriter(req.principal,HttpError);
  const p=partySchema.parse(req.body);
  const key=requestKey(req);
  try{
   const result=await tx(cx=>once(cx,req.principal,key,{
    action:'JANGAD_PARTY',partyCode:p.partyCode,displayName:p.displayName
   },async()=>{
    const id=randomUUID();
    const rows=await cx.query(`INSERT INTO smd_jangad_parties
     (organisation_id,id,party_code,display_name,created_by)
     VALUES($1,$2,$3,$4,$5) RETURNING id,party_code,display_name`,
     [req.principal.organisation_id,id,p.partyCode,p.displayName,
      req.principal.user_id]);
    return {party:rows.rows[0],localOnly:true,cloudConfirmed:false};
   }));
   reply.code(201);return result;
  }catch(error){throw translateCustodyError(error,HttpError);}
 });
 app.post('/v1/jangad/pilot/issue',{preHandler:authenticate},async(req,reply)=>{
  requireDisposableJangadMutationPilot(env,HttpError);
  mustBeWriter(req.principal,HttpError);
  const p=issueSchema.parse(req.body);
  sameOriginalKey(req,p.voucherId,requestKey,HttpError);
  const command={
   schema:'SMD_JANGAD_ISSUE_V1',
   organisationId:req.principal.organisation_id,
   voucherId:p.voucherId,voucherCode:p.voucherCode,
   actorId:req.principal.user_id,partyId:p.partyId,
   purpose:p.purpose,dueAt:p.dueAt,note:p.note,lines:p.lines
  };
  try{
   const result=await issueIsolatedJangad({db,principal:req.principal,command});
   reply.code(result.replayed?200:201);
   return {...result,photoEvidenceVerified:false,signedVoucher:false,
    accountingPosted:false,pilotOnly:true};
  }catch(error){throw translateCustodyError(error,HttpError);}
 });
 app.post('/v1/jangad/pilot/vouchers/:id/return',{
  preHandler:authenticate
 },async(req,reply)=>{
  requireDisposableJangadMutationPilot(env,HttpError);
  mustBeWriter(req.principal,HttpError);
  const voucherId=z.uuid().parse(req.params.id);
  const p=returnSchema.parse(req.body);
  sameOriginalKey(req,p.operationId,requestKey,HttpError);
  const command={
   schema:'SMD_JANGAD_RETURN_V1',
   organisationId:req.principal.organisation_id,
   operationId:p.operationId,voucherId,itemId:p.itemId,
   actorId:req.principal.user_id,condition:p.condition,note:p.note
  };
  try{
   const result=await returnIsolatedJangadItem({db,principal:req.principal,command});
   reply.code(result.replayed?200:201);
   return {...result,photoEvidenceVerified:false,signedVoucher:false,
    accountingPosted:false,pilotOnly:true};
  }catch(error){throw translateCustodyError(error,HttpError);}
 });
}
