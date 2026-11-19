import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCloudStockEvent,pullCloudStock} from '../src/cloud-stock-projection.mjs';
import {createCloudClient} from '../src/cloud-client.mjs';

const org='11111111-1111-4111-8111-111111111111';
const other='99999999-9999-4999-8999-999999999999';
const user='22222222-2222-4222-8222-222222222222';
const device='33333333-3333-4333-8333-333333333333';
const id='44444444-4444-4444-8444-444444444444';
const op1='55555555-5555-4555-8555-555555555555';
const op2='66666666-6666-4666-8666-666666666666';
const ev1='77777777-7777-4777-8777-777777777777';
const ev2='88888888-8888-4888-8888-888888888888';
const date='2026-11-19T12:00:00Z';
const item={
 organisation_id:org,id,
 tag_code:'SMD-RNG-0001',description:'Measured 22K gold ring',category:'Rings',
 metal:'GOLD',purity_permille:'916.0',gross_weight_g:'10.000',
 deduction_weight_g:'2.000',net_metal_weight_g:'8.000',fine_metal_weight_g:'7.328',
 location:'QC counter',status:'QC_HOLD',row_version:1,
 created_at:date,updated_at:date
};
const incoming={
 organisation_id:org,sequence:1,event_id:ev1,operation_id:op1,
 item_id:id,kind:'RECEIVED',row_version:1,item_snapshot:item,
 actor_user_id:user,device_id:device,created_at:date
};
const moving={
 ...incoming,sequence:2,event_id:ev2,operation_id:op2,kind:'RELOCATED',
 row_version:2,item_snapshot:{...item,location:'QC shelf',row_version:2}
};
test('cloud stock pilot validates exact fine-metal and versioned snapshots',()=>{
 assert.equal(validateCloudStockEvent(incoming,org,1).sequence,1);
 assert.equal(validateCloudStockEvent(moving,org,2).kind,'RELOCATED');
 const bad=[
  {...incoming,organisation_id:other},
  {...incoming,sequence:3},
  {...incoming,kind:'VOIDED'},
  {...incoming,item_snapshot:{...item,organisation_id:other}},
  {...incoming,item_snapshot:{...item,fine_metal_weight_g:'7.329'}},
  {...incoming,item_snapshot:{...item,gross_weight_g:10}},
  {...incoming,item_snapshot:{...item,purity_permille:'1000.1'}},
  {...incoming,item_snapshot:{...item,status:'AVAILABLE'}},
  {...incoming,item_snapshot:{...item,row_version:2}},
  {...moving,kind:'RECEIVED'}
 ];
 for(const record of bad)assert.throws(()=>validateCloudStockEvent(record,org,1));
});

function fakeDb({lockedCursor=0,updateRowCount=1}={}){
 const statements=[];
 const query=async(sql,values)=>{
  statements.push({sql,values});
  if(sql.includes('last_sequence')&&sql.includes('SELECT'))
   return {rows:[{last_sequence:sql.includes('FOR UPDATE')?lockedCursor:0}],rowCount:1};
  if(sql.includes('UPDATE smd_cloud_stock_projection'))return {rows:[],rowCount:updateRowCount};
  return {rows:[],rowCount:1};
 };
 return {statements,query,connect:async()=>({query,release:()=>{}})};
}
test('verified cloud receipts/relocations are projected atomically in a separate register',async()=>{
 const db=fakeDb();
 const cloud={stockChanges:async(organisationId,cursor,limit)=>{
  assert.equal(organisationId,org);assert.equal(cursor,0);assert.equal(limit,100);
  return [incoming,moving];
 }};
 const result=await pullCloudStock({db,cloud,organisationId:org});
 assert.deepEqual(result,{received:2,cursor:2,pilotOnly:true});
 assert.ok(db.statements.some(s=>s.sql.includes('INSERT INTO smd_cloud_stock_projection')));
 assert.ok(db.statements.some(s=>s.sql.includes('UPDATE smd_cloud_stock_projection')));
 assert.ok(db.statements.some(s=>s.sql.includes('INSERT INTO smd_cloud_stock_inbox')));
 assert.ok(db.statements.some(s=>s.sql==='COMMIT'));
 assert.ok(!db.statements.some(s=>s.sql.includes('inventory_items')));
});
test('cloud sequence gaps reject before local transaction starts',async()=>{
 const db=fakeDb();
 const cloud={stockChanges:async()=>[moving]};
 await assert.rejects(()=>pullCloudStock({db,cloud,organisationId:org}),/out of order/i);
 assert.ok(!db.statements.some(s=>s.sql==='BEGIN'));
});
test('concurrent projection cursor changes cause transaction rollback',async()=>{
 const db=fakeDb({lockedCursor:1});
 const cloud={stockChanges:async()=>[incoming]};
 await assert.rejects(()=>pullCloudStock({db,cloud,organisationId:org}),/cursor changed/i);
 assert.ok(db.statements.some(s=>s.sql==='ROLLBACK'));
 assert.ok(!db.statements.some(s=>s.sql==='COMMIT'));
});
test('a stale relocation version rolls back rather than overwriting projection',async()=>{
 const db=fakeDb({updateRowCount:0});
 const cloud={stockChanges:async()=>[incoming,moving]};
 await assert.rejects(()=>pullCloudStock({db,cloud,organisationId:org}),/previous stock version/i);
 assert.ok(db.statements.some(s=>s.sql==='ROLLBACK'));
});
test('the pilot client sends one scoped, idempotent command and ordered event reads',async()=>{
 const calls=[];
 const config={url:'https://smdpilottest.supabase.co',
  publishableKey:'sb_publishable_'+('a'.repeat(35))};
 const mock=async(url,options)=>{
  const u=new URL(url);
  const payload=options.body?JSON.parse(options.body):null;
  calls.push({path:u.pathname,query:u.searchParams,body:payload});
  let response=null;
  if(u.pathname==='/auth/v1/token')response={
   access_token:'valid',refresh_token:'refresh',expires_in:3600,
   user:{id:user,email:'operator@example.test'}};
  if(u.pathname==='/auth/v1/user')response={id:user,email:'operator@example.test'};
  if(u.pathname==='/rest/v1/rpc/smd_pilot_stock_command')response={
   organisationId:org,operationId:op1,eventId:ev1,sequence:1,
   kind:'RECEIVED',item,pilotOnly:true};
  if(u.pathname==='/rest/v1/smd_pilot_stock_events')response=[incoming];
  return new Response(JSON.stringify(response),
   {status:200,headers:{'content-type':'application/json'}});
 };
 const client=createCloudClient(config,{fetchImpl:mock});
 await client.signIn('operator@example.test','test');
 const receipt=await client.stockCommand(org,device,op1,{
  kind:'RECEIVE',tagCode:item.tag_code,description:item.description,
  category:item.category,metal:item.metal,purityPermille:item.purity_permille,
  grossWeightG:item.gross_weight_g,deductionWeightG:item.deduction_weight_g,
  location:item.location
 });
 assert.equal(receipt.operationId,op1);
 assert.equal((await client.stockChanges(org,0))[0].sequence,1);
 const cmd=calls.find(c=>c.path==='/rest/v1/rpc/smd_pilot_stock_command');
 assert.equal(cmd.body.p_organisation_id,org);
 assert.equal(cmd.body.p_device_id,device);
 assert.equal(cmd.body.p_operation_id,op1);
 const read=calls.find(c=>c.path==='/rest/v1/smd_pilot_stock_events');
 assert.equal(read.query.get('organisation_id'),'eq.'+org);
 assert.equal(read.query.get('sequence'),'gt.0');
 assert.ok(!calls.some(c=>c.path==='/rest/v1/smd_pilot_stock_items'));
});


test('read-only operation lookup is scoped by authenticated cloud user and original device',async()=>{
 const config={url:'https://pilotlookup.supabase.co',
  publishableKey:'sb_publishable_'+('x'.repeat(35))};
 const calls=[];
 let status='committed';
 const fetchImpl=async(url,options)=>{
  const u=new URL(url);
  const body=options.body?JSON.parse(options.body):null;
  calls.push({path:u.pathname,body,headers:options.headers});
  let value=null;
  if(u.pathname==='/auth/v1/token')value={
   access_token:'verified-user-token',refresh_token:'refresh',expires_in:3600,
   user:{id:user,email:'operator@example.test'}};
  if(u.pathname==='/auth/v1/user')value={id:user,email:'operator@example.test'};
  if(u.pathname==='/rest/v1/rpc/smd_pilot_stock_operation_status'){
   value=status==='unknown'?null:{
    organisationId:status==='cross-org'?other:org,
    operationId:op1,eventId:ev1,sequence:1,pilotOnly:true,
    kind:'RECEIVED',item
   };
  }
  return new Response(JSON.stringify(value),{status:200,
   headers:{'content-type':'application/json'}});
 };
 const cloud=createCloudClient(config,{fetchImpl});
 await cloud.signIn('operator@example.test','test');
 const existing=await cloud.stockOperationStatus(org,device,op1);
 assert.equal(existing.operationId,op1);
 assert.equal(existing.sequence,1);
 const rpc=calls.find(x=>x.path==='/rest/v1/rpc/smd_pilot_stock_operation_status');
 assert.equal(rpc.body.p_organisation_id,org);
 assert.equal(rpc.body.p_device_id,device);
 assert.equal(rpc.body.p_operation_id,op1);
 assert.equal(rpc.headers.Authorization,'Bearer verified-user-token');
 status='unknown';
 assert.equal(await cloud.stockOperationStatus(org,device,op1),null);
 status='cross-org';
 await assert.rejects(()=>cloud.stockOperationStatus(org,device,op1),
  /Ambiguous cloud operation lookup receipt/i);
 assert.equal(calls.some(x=>x.path==='/rest/v1/rpc/smd_pilot_stock_command'),false);
});

test('malformed stock command receipt is explicitly ambiguous, not a retryable network fault',async()=>{
 const config={url:'https://pilotmalformed.supabase.co',
  publishableKey:'sb_publishable_'+('x'.repeat(35))};
 const mock=async(url,options)=>{
  const p=new URL(url).pathname;
  const body=p==='/auth/v1/token'?{
   access_token:'valid',refresh_token:'refresh',expires_in:3600,
   user:{id:user,email:'operator@example.test'}
  }:p==='/auth/v1/user'?{id:user,email:'operator@example.test'}:
   p==='/rest/v1/rpc/smd_pilot_stock_command'?{
    organisationId:other,operationId:op1,eventId:ev1,sequence:1,pilotOnly:true
   }:null;
  return new Response(JSON.stringify(body),{status:200,
   headers:{'content-type':'application/json'}});
 };
 const client=createCloudClient(config,{fetchImpl:mock});
 await client.signIn('operator@example.test','test');
 await assert.rejects(()=>client.stockCommand(org,device,op1,{
  kind:'RECEIVE',tagCode:item.tag_code
 }),error=>error.code==='AMBIGUOUS_CLOUD_RECEIPT');
});

test('undecodable HTTP 200 stock response is AMBIGUOUS, not transient',async()=>{
 const config={url:'https://invalidbody.supabase.co',
  publishableKey:'sb_publishable_'+('x'.repeat(35))};
 const mock=async(url,options)=>{
  const p=new URL(url).pathname;
  if(p==='/rest/v1/rpc/smd_pilot_stock_command')
   return new Response('NOT-VALID-JSON',{status:200,
    headers:{'content-type':'application/json'}});
  const data=p==='/auth/v1/token'?{
   access_token:'verified-user-token',refresh_token:'refresh',
   expires_in:3600,user:{id:user,email:'operator@example.test'}
  }:p==='/auth/v1/user'?{id:user,email:'operator@example.test'}:null;
  return new Response(JSON.stringify(data),{status:200,
   headers:{'content-type':'application/json'}});
 };
 const client=createCloudClient(config,{fetchImpl:mock});
 await client.signIn('operator@example.test','valid-test-only');
 await assert.rejects(()=>client.stockCommand(org,device,op1,{
  kind:'RECEIVE',tagCode:item.tag_code
 }),error=>error.code==='AMBIGUOUS_CLOUD_RECEIPT');
});
