import {assertDisposableDatabaseUrl} from './helpers/test-database-url.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {toMillis} from '../src/validation.mjs';

const url=process.env.SMD_TEST_DATABASE_URL;
// Guard even when the integration suite is run directly, bypassing PowerShell.
if(url)assertDisposableDatabaseUrl(url);
if(!url){
 test('Manufacturing integration needs disposable PostgreSQL test database',
   {skip:'Apply migrations 001-005 to isolated smd_erp_test first'},()=>{});
}else{
 let parsed;
 try{parsed=new URL(url);}catch{throw Error('Invalid test database URL');}
 if(!['postgres:','postgresql:'].includes(parsed.protocol)||parsed.pathname!=='/smd_erp_test')
   throw Error('Refusing manufacturing integration outside exact smd_erp_test database');
 process.env.DATABASE_URL=url;
 process.env.SMD_ALLOWED_ORIGIN='http://localhost:5173';
 process.env.SMD_TEST_MODE='1';
 const [{app,db},{default:argon2}]=await Promise.all([
   import('../src/server.mjs'),import('argon2')]);
 const uid=()=>randomUUID();
 async function account(existingOrg=null,role='ADMIN'){
   const org=existingOrg??(await db.query('INSERT INTO organisations(name) VALUES($1) RETURNING id',
     ['SMD manufacturing E2E '+uid()])).rows[0].id;
   const email='manufacturing-'+uid()+'@example.invalid',password='isolated-manufacturing-test-123';
   const user=(await db.query('INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id',
     [email,await argon2.hash(password)])).rows[0].id;
   await db.query('INSERT INTO memberships(organisation_id,user_id,role) VALUES($1,$2,$3)',[org,user,role]);
   const login=await app.inject({method:'POST',url:'/v1/auth/login',payload:{email,password}});
   assert.equal(login.statusCode,200,login.body);
   return {org,user,token:login.json().token};
 }
 const call=(who,method,url,payload,key)=>app.inject({
   method,url,payload,
   headers:{...(who?{authorization:'Bearer '+who.token}:{}),
     ...(key?{'idempotency-key':key}:{})}
 });
 const must=async(who,method,url,payload,key,status=200)=>{
   const r=await call(who,method,url,payload,key);
   assert.equal(r.statusCode,status,r.body);
   return r.json();
 };
 test('manufacturing: conserved source grams, quarantined scrap, admin variance and QC gate',async()=>{
  try{
   const dbname=await db.query('SELECT current_database() AS name');
   assert.equal(dbname.rows[0].name,'smd_erp_test');
   const admin=await account(),staff=await account(admin.org,'STOCK_OPERATOR');
   const other=await account();
   const code=uid().slice(0,10).toUpperCase();
   const bullion=await must(admin,'POST','/v1/bullion/lots',{
     lotCode:'SOURCE-'+code,metal:'GOLD',purityPermille:'916.0',
     weightG:'50.000',location:'Main vault',
     reason:'Isolated test source assay physically verified'
   },uid(),201);
   const craft=await must(admin,'POST','/v1/karigars',{
     karigarCode:'K-'+code,name:'Test craft unit'
   },uid(),201);
   const job=await must(admin,'POST','/v1/karigar/jobs',{
     jobCode:'ORDER-'+code,karigarId:craft.karigarId,
     description:'Measured single-source metal manufacturing'
   },uid(),201);
   const currentLot=await must(admin,'GET','/v1/bullion/lots?limit=100');
   const lot=currentLot.items.find(x=>x.id===bullion.lotId);
   const issue=await must(admin,'POST','/v1/karigar/jobs/'+job.jobId+'/issues',{
     lotId:bullion.lotId,expectedLotVersion:lot.row_version,
     expectedJobVersion:1,weightG:'20.000',reason:'Twenty grams handed to test karigar'
   },uid());
   const rawReturn=await must(admin,'POST','/v1/karigar/issues/'+issue.issueId+'/returns',{
     expectedJobVersion:2,weightG:'2.000',reason:'Unchanged source metal physically returned',
     sameAssayConfirmed:true
   },uid());
   assert.ok(rawReturn.returnId);
   const current=await must(admin,'GET','/v1/karigar/jobs/'+job.jobId+'/reconciliation');
   assert.equal(current.issues[0].outstanding_g,'18.000');

   const productionBody={
     expectedJobVersion:current.job.row_version,
     tagCode:'PRODUCT-'+code,description:'Measured gold jewellery awaiting QC',
     category:'Rings',grossWeightG:'16.000',deductionWeightG:'1.000',
     location:'QC counter',scrapWeightG:'2.000',
     scrapCode:'SCRAP-'+code,scrapLocation:'Assay hold tray',
     lossWeightG:'1.000',reason:'Independent weight measurements and approved process variance'
   };
   const denied=await call(staff,'POST','/v1/manufacturing/issues/'+issue.issueId+'/produce',
     productionBody,uid());
   assert.equal(denied.statusCode,403);
   const idempotency=uid();
   const produced=await must(admin,'POST','/v1/manufacturing/issues/'+issue.issueId+'/produce',
     productionBody,idempotency);
   const replay=await must(admin,'POST','/v1/manufacturing/issues/'+issue.issueId+'/produce',
     productionBody,idempotency);
   assert.equal(replay.voucherId,produced.voucherId);
   assert.equal(produced.status,'QC_HOLD');
   assert.equal(produced.finishedNetG,'15.000');
   assert.equal(produced.scrapG,'2.000');
   assert.equal(produced.varianceG,'1.000');
   assert.equal(produced.consumedWeightG,'18.000');
   const after=await must(admin,'GET','/v1/karigar/jobs/'+job.jobId+'/reconciliation');
   assert.equal(after.issues[0].outstanding_g,'0.000');
   assert.equal(after.issues[0].produced_g,'18.000');
   assert.equal(after.outputs.length,1);
   assert.equal(after.outputs[0].qc_status,'QC_HOLD');
   assert.equal((await must(admin,'GET','/v1/inventory/summary')).totals.item_count,0);
   const composition=await must(admin,'GET','/v1/jewellery/'+produced.outputItemId+'/bom');
   assert.equal(composition.metalTotals.allocated_weight_g,'15.000');
   assert.equal(composition.metalSources.length,1);
   assert.equal(composition.metalSources[0].origin,'MANUFACTURED');
   assert.equal((await must(admin,'GET','/v1/inventory?status=QC_HOLD')).items
     .filter(x=>x.id===produced.outputItemId).length,1);

   // A job cannot close while its physical finished output has not passed QC.
   assert.equal((await call(admin,'POST','/v1/karigar/jobs/'+job.jobId+'/reconcile',{
     expectedJobVersion:after.job.row_version,
     reason:'All metal counted but the finished tag is still in QC'
   },uid())).statusCode,409);
   assert.equal((await call(staff,'POST','/v1/manufacturing/outputs/'+produced.outputItemId+'/qc-release',{
     expectedItemVersion:1,reason:'Unapproved staff QC should be rejected'
   },uid())).statusCode,403);

   const qcData={expectedItemVersion:1,reason:'Full measured finish and source tag independently inspected'};
   const qcKey=uid();
   await must(admin,'POST','/v1/manufacturing/outputs/'+produced.outputItemId+'/qc-release',qcData,qcKey);
   await must(admin,'POST','/v1/manufacturing/outputs/'+produced.outputItemId+'/qc-release',qcData,qcKey);
   assert.equal((await must(admin,'GET','/v1/inventory/summary')).totals.item_count,1);
   const afterQC=await must(admin,'GET','/v1/karigar/jobs/'+job.jobId+'/reconciliation');
   assert.equal(afterQC.outputs[0].qc_status,'AVAILABLE');
   const forbiddenVoid=await call(admin,'POST','/v1/inventory/'+produced.outputItemId+'/void',{
     expectedVersion:2,
     reason:'Manufactured item cannot be voided without compensating voucher'
   },uid());
   assert.equal(forbiddenVoid.statusCode,409,forbiddenVoid.body);

   // A manufactured tag already spent its source through the karigar issue.
   const available=(await must(admin,'GET','/v1/bullion/lots?limit=100')).items
     .find(x=>x.id===bullion.lotId);
   assert.equal(available.available_weight_g,'32.000');
   assert.equal((await call(admin,'POST','/v1/jewellery/'+produced.outputItemId+'/bom/metal',{
     lotId:bullion.lotId,expectedLotVersion:available.row_version,
     expectedItemVersion:2,weightG:'1.000',reason:'This must not double debit the source metal'
   },uid())).statusCode,409);
   await must(admin,'POST','/v1/karigar/jobs/'+job.jobId+'/reconcile',{
     expectedJobVersion:afterQC.job.row_version,
     reason:'All raw source metal disposition and QC fully reconciled'
   },uid());
   assert.equal((await must(admin,'GET','/v1/karigar/jobs/'+job.jobId+'/reconciliation')).job.status,'RECONCILED');

   const saved=await db.query(`SELECT v.consumed_weight_g,v.finished_net_weight_g,
     v.scrap_weight_g,v.loss_weight_g,v.loss_approved_by,x.status,
     s.source_voucher_id,s.status AS scrap_status,s.weight_g AS scrap_mass
     FROM karigar_production_vouchers v
     JOIN inventory_items x ON x.organisation_id=v.organisation_id AND x.id=v.output_item_id
     JOIN manufacturing_scrap s ON s.organisation_id=v.organisation_id AND s.id=v.scrap_id
     WHERE v.organisation_id=$1 AND v.id=$2`,[admin.org,produced.voucherId]);
   assert.equal(saved.rowCount,1);
   const v=saved.rows[0];
   assert.equal(v.loss_approved_by,admin.user);
   assert.equal(v.scrap_status,'QUARANTINED');
   assert.equal(v.source_voucher_id,produced.voucherId);
   assert.equal(v.scrap_mass,'2.000');
   assert.equal(toMillis(v.finished_net_weight_g)+toMillis(v.scrap_weight_g)+toMillis(v.loss_weight_g),
     toMillis(v.consumed_weight_g));
   // Available source + finished metal + quarantined scrap + loss is conserved.
   assert.equal(toMillis(available.available_weight_g)+toMillis(v.finished_net_weight_g)+
     toMillis(v.scrap_weight_g)+toMillis(v.loss_weight_g),toMillis('50.000'));

   assert.equal((await call(other,'GET','/v1/karigar/jobs/'+job.jobId+'/reconciliation')).statusCode,404);
   assert.equal((await call(other,'POST','/v1/manufacturing/issues/'+issue.issueId+'/produce',
     productionBody,uid())).statusCode,404);
   assert.equal((await call(other,'POST','/v1/manufacturing/outputs/'+produced.outputItemId+
     '/qc-release',qcData,uid())).statusCode,404);
   await assert.rejects(db.query('DELETE FROM karigar_production_vouchers WHERE organisation_id=$1',
     [admin.org]),/immutable/i);
   await assert.rejects(db.query('DELETE FROM manufacturing_scrap WHERE organisation_id=$1',
     [admin.org]),/immutable/i);
   await assert.rejects(db.query('DELETE FROM manufacturing_qc_events WHERE organisation_id=$1',
     [admin.org]),/immutable/i);
   // Two production submissions attempting the same job version cannot
   // both consume the same outstanding weight.
   const secondJob=await must(admin,'POST','/v1/karigar/jobs',{
     jobCode:'NEXT-'+uid().slice(0,10).toUpperCase(),karigarId:craft.karigarId,
     description:'Concurrent partial manufacturing verification'
   },uid(),201);
   const availableNow=(await must(admin,'GET','/v1/bullion/lots?limit=100')).items
     .find(x=>x.id===bullion.lotId);
   await must(admin,'POST','/v1/karigar/jobs/'+secondJob.jobId+'/issues',{
     lotId:bullion.lotId,expectedLotVersion:availableNow.row_version,
     expectedJobVersion:1,weightG:'6.000',
     reason:'Source metal for parallel conversion attempt'
   },uid());
   const secondIssue=(await must(admin,'GET','/v1/karigar/jobs/'+secondJob.jobId+'/reconciliation')).issues[0];
   const body={
     expectedJobVersion:2,description:'Two gram verified finished ring',
     category:'Rings',grossWeightG:'2.000',deductionWeightG:'0',
     location:'QC counter',scrapWeightG:'0',lossWeightG:'0',
     reason:'Partial production with exact same source measurements'
   };
   const [firstAttempt,secondAttempt]=await Promise.all([
     call(admin,'POST','/v1/manufacturing/issues/'+secondIssue.id+'/produce',
       {...body,tagCode:'RACEA-'+uid().slice(0,10).toUpperCase()},uid()),
     call(admin,'POST','/v1/manufacturing/issues/'+secondIssue.id+'/produce',
       {...body,tagCode:'RACEB-'+uid().slice(0,10).toUpperCase()},uid())
   ]);
   assert.deepEqual([firstAttempt.statusCode,secondAttempt.statusCode].sort((a,b)=>a-b),[200,409]);
   const afterRace=await must(admin,'GET','/v1/karigar/jobs/'+secondJob.jobId+'/reconciliation');
   assert.equal(afterRace.outputs.length,1);
   assert.equal(afterRace.issues[0].produced_g,'2.000');
   assert.equal(afterRace.issues[0].outstanding_g,'4.000');
   assert.equal((await call(admin,'POST','/v1/karigar/issues/'+secondIssue.id+'/returns',{
     expectedJobVersion:afterRace.job.row_version,weightG:'5.000',
     reason:'Deliberate over-return after partial manufacturing',
     sameAssayConfirmed:true
   },uid())).statusCode,409);
   const finalLot=(await must(admin,'GET','/v1/bullion/lots?limit=100')).items
     .find(x=>x.id===bullion.lotId);
   // Original source balance: warehouse + manufactured + quarantined +
   // variance + still-in-process, with raw returns already in warehouse.
   assert.equal(toMillis(finalLot.available_weight_g)+toMillis('15.000')+
     toMillis('2.000')+toMillis('1.000')+toMillis('2.000')+toMillis('4.000'),
     toMillis('50.000'));

  }finally{
   await app.close();await db.end();
  }
 });
}
