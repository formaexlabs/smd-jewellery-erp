// Preliminary LOCAL-ONLY accounting register, never a posting API.
// The source reader verifies ADMIN membership and journal integrity
// in one repeatable-read PostgreSQL snapshot.
import {z} from 'zod';
import {readIsolatedLocalLedger} from './isolated-local-ledger-read.mjs';

export function registerLocalLedgerReadRoutes(app,{db,authenticate,HttpError}){
 app.get('/v1/accounting/local-ledger',{preHandler:authenticate},async req=>{
  if(req.principal?.role!=='ADMIN')
   throw new HttpError(403,'Administrator permission is required for local accounting');
  const p=z.strictObject({
   limit:z.coerce.number().int().min(1).max(100).default(50)
  }).parse(req.query);
  try{
   const result=await readIsolatedLocalLedger({
    db,principal:req.principal,limit:p.limit
   });
   if(result.localOnly!==true||result.cloudConfirmed!==false||
     result.status!=='LOCAL_LEDGER_SNAPSHOT_ONLY')
    throw new HttpError(409,'Local accounting evidence is incomplete');
   return {...result,salesPostedByThisRoute:false,
    stockLinked:false,gstCertified:false,readOnly:true};
  }catch(error){
   if(error instanceof HttpError)throw error;
   if(/ADMIN permission/i.test(error?.message??''))
    throw new HttpError(403,'Local administrator permission has changed');
   if(/ledger|posting|account data|accounting read/i.test(error?.message??''))
    throw new HttpError(409,'Local accounting register requires reconciliation');
   throw error;
  }
 });
}
