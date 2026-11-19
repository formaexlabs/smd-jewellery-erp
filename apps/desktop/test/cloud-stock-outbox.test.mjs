import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePilotCommand,enqueuePilotStock,flushPilotStock} from '../src/cloud-stock-outbox.mjs';

const org='11111111-1111-4111-8111-111111111111';
const user='22222222-2222-4222-8222-222222222222';
const cloudUser='33333333-3333-4333-8333-333333333333';
const device='44444444-4444-4444-8444-444444444444';
const op='55555555-5555-4555-8555-555555555555';
const local={organisation_id:org,user_id:user,email:'operator@example.test'};
const receipt={kind:'RECEIVE',tagCode:'SMD-RNG-0001',
 description:'Measured 22K ring',category:'Rings',metal:'GOLD',
 purityPermille:'916.0',grossWeightG:'10.000',
 deductionWeightG:'2.000',location:'QC counter'};
const binding={
 active:true,role:'STOCK_OPERATOR',user_active:true,email:local.email,
 cloud_user_id:cloudUser,device_id:device,cloud_email:local.email
};
test('exact, strict cloud stock command schema rejects broken metal values',()=>{
 assert.equal(validatePilotCommand(receipt).grossWeightG,'10.000');
 assert.equal(validatePilotCommand({kind:'RELOCATE',itemId:op,
  expectedVersion:2,location:'QC shelf',note:'Physical tag was moved'}).kind,'RELOCATE');
 for(const change of [
  {grossWeightG:10},{grossWeightG:'0'},{deductionWeightG:'10'},
  {purityPermille:'1000.1'},{metal:'COPPER'},{extra:'field'},
  {tagCode:'lowercase'},{grossWeightG:'1.23456'}
 ])assert.throws(()=>validatePilotCommand({...receipt,...change}));
 assert.throws(()=>validatePilotCommand({kind:'RELOCATE',itemId:op,
  expectedVersion:0,location:'QC shelf',note:'Stale version'}));
});

test('an offline command persists as PENDING without modifying physical inventory',async()=>{
 let touchedCloud=false;
 const queries=[];
 const db={query:async(sql,params)=>{
  queries.push({sql,params});
  if(sql.startsWith('SELECT m.active'))return {rows:[binding]};
  if(sql.startsWith('INSERT INTO smd_cloud_stock_command_outbox'))
   return {rowCount:1,rows:[{operation_id:op,state:'PENDING'}]};
  throw Error('Unexpected query '+sql);
 }};
 const result=await enqueuePilotStock({db,local,operationId:op,command:receipt});
 assert.equal(result.state,'PENDING');
 assert.equal(result.localStockAffected,false);
 assert.equal(touchedCloud,false);
 assert.ok(queries.some(q=>q.sql.includes('ON CONFLICT')));
 assert.ok(!queries.some(q=>q.sql.includes('inventory_items')));
 assert.equal(queries.at(-1).params[3],cloudUser);
});

test('offline queue requires local active writer with original cloud pairing',async()=>{
 for(const changed of [
  {...binding,role:'VIEWER'},
  {...binding,active:false},
  {...binding,user_active:false},
  {...binding,cloud_email:'different@example.test'}
 ]){
  const db={query:async()=>({rows:[changed]})};
  await assert.rejects(()=>enqueuePilotStock({db,local,operationId:op,command:receipt}),/authorized cloud pairing/i);
 }
});

function flushFixture({error=null,active=()=>true}={}){
 const queries=[],cloudCalls=[];
 const db={query:async(sql,params)=>{
  queries.push({sql,params});
  if(sql.includes('SELECT operation_id,command,attempts'))
   return {rows:[{operation_id:op,command:receipt,attempts:0}]};
  if(sql.includes('SELECT m.active AS member_active'))
   return {rows:[{member_active:true,role:'STOCK_OPERATOR',
    user_active:true,email:local.email,cloud_email:local.email}]};
  return {rowCount:1,rows:[]};
 }};
 const cloud={stockCommand:async(...args)=>{
  cloudCalls.push(args);
  if(error)throw error;
  return {organisationId:org,operationId:op,sequence:1,pilotOnly:true};
 }};
 const session={organisationId:org,localUserId:user,
  cloudUserId:cloudUser,deviceId:device};
 return {db,cloud,session,queries,cloudCalls,active};
}
test('confirmed command uses stable operation ID and is ACKED only after cloud approval',async()=>{
 const fixture=flushFixture();
 const result=await flushPilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(result.acked,1);
 assert.equal(result.blocked,0);
 assert.equal(fixture.cloudCalls[0][2],op);
 assert.equal(fixture.queries.at(-1).params[5],1);
 assert.ok(fixture.queries.at(-1).sql.includes("state='ACKED'"));
 assert.ok(!fixture.queries.some(q=>q.sql.includes('UPDATE inventory_items')));
});

test('cloud conflicts become visible BLOCKED requests, not silent last-write-wins',async()=>{
 const fixture=flushFixture({error:Object.assign(Error('Stale item version'),{status:409})});
 const r=await flushPilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(r.blocked,1);
 assert.equal(r.acked,0);
 assert.equal(fixture.queries.at(-1).params[5],'BLOCKED');
});

test('offline network errors leave the same command PENDING for exponential retry',async()=>{
 const fixture=flushFixture({error:Error('Cloud unavailable')});
 const r=await flushPilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(r.retried,1);
 assert.equal(r.acked,0);
 assert.equal(fixture.queries.at(-1).params[5],'PENDING');
 assert.equal(fixture.queries.at(-1).params[7],2);
});

test('logout during in-flight cloud acknowledgement never writes local ACK',async()=>{
 let releaseCloud,signalCloudStarted;
 const started=new Promise(resolve=>{signalCloudStarted=resolve;});
 const pending=new Promise(resolve=>{releaseCloud=resolve;});
 let active=true;
 const fixture=flushFixture();
 fixture.cloud.stockCommand=async()=>{
  signalCloudStarted();
  await pending;
  return {organisationId:org,operationId:op,sequence:1,pilotOnly:true};
 };
 const inFlight=flushPilotStock({db:fixture.db,cloud:fixture.cloud,
  session:fixture.session,isActive:()=>active});
 await started;
 active=false;releaseCloud();
 const r=await inFlight;
 assert.equal(r.interrupted,true);
 assert.ok(!fixture.queries.some(q=>q.sql.includes("SET state='ACKED'")));
});

test('a mismatched cloud identity or operation ID is never acknowledged',async()=>{
 const fixture=flushFixture();
 fixture.cloud.stockCommand=async()=>({
  organisationId:'99999999-9999-4999-8999-999999999999',
  operationId:op,sequence:1,pilotOnly:true
 });
 const r=await flushPilotStock({db:fixture.db,cloud:fixture.cloud,
  session:fixture.session});
 assert.equal(r.acked,0);
 assert.equal(r.blocked,0);
 assert.equal(r.suspended,true);
 assert.equal(r.reason,'AMBIGUOUS_CLOUD_RECEIPT');
 assert.equal(r.operationId,op);
 assert.ok(!fixture.queries.some(q=>q.sql.includes("SET state='BLOCKED'")));
});

test('a local role downgrade before pilot send prevents any cloud command',async()=>{
 const fixture=flushFixture();
 fixture.db.query=async(sql,params)=>{
  fixture.queries.push({sql,params});
  if(sql.includes('SELECT operation_id,command,attempts'))
   return {rows:[{operation_id:op,command:receipt,attempts:0}]};
  if(sql.includes('SELECT m.active AS member_active'))
   return {rows:[{member_active:true,role:'VIEWER',user_active:true,
     email:local.email,cloud_email:local.email}]};
  return {rowCount:1,rows:[]};
 };
 const result=await flushPilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(fixture.cloudCalls.length,0);
 assert.equal(result.blocked,0);
 assert.equal(result.suspended,true);
 assert.equal(result.operationId,op);
 assert.ok(!fixture.queries.some(q=>q.sql.includes("state='BLOCKED'")));
 assert.ok(!fixture.queries.some(q=>q.sql.includes("state='ACKED'")));
});

test('recheck permissions for every queued operation in the same flush',async()=>{
 const fixture=flushFixture();
 const second='66666666-6666-4666-8666-666666666666';
 let checks=0;
 fixture.db.query=async(sql,params)=>{
  fixture.queries.push({sql,params});
  if(sql.includes('SELECT operation_id,command,attempts'))
   return {rows:[{operation_id:op,command:receipt,attempts:0},
     {operation_id:second,command:receipt,attempts:0}]};
  if(sql.includes('SELECT m.active AS member_active')){
   checks++;
   return {rows:[{member_active:true,role:checks===1?'ADMIN':'VIEWER',
    user_active:true,email:local.email,cloud_email:local.email}]};
  }
  return {rowCount:1,rows:[]};
 };
 const result=await flushPilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(checks,2);
 assert.equal(fixture.cloudCalls.length,1);
 assert.equal(result.acked,1);
 assert.equal(result.blocked,0);
 assert.equal(result.suspended,true);
 assert.equal(result.operationId,second);
 assert.ok(!fixture.queries.some(q=>q.sql.includes("state='BLOCKED'")));
});

test('lost cloud acknowledgement followed by local downgrade leaves same request unresolved',async()=>{
 const fixture=flushFixture();
 let attempts=0;
 fixture.db.query=async(sql,params)=>{
  fixture.queries.push({sql,params});
  if(sql.includes('SELECT operation_id,command,attempts'))
   return {rows:[{operation_id:op,command:receipt,attempts:3}]};
  if(sql.includes('SELECT m.active AS member_active'))
   return {rows:[{member_active:true,role:'VIEWER',user_active:true,
    email:local.email,cloud_email:local.email}]};
  attempts++;return {rowCount:1,rows:[]};
 };
 const result=await flushPilotStock({
   db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(result.suspended,true);
 assert.equal(result.reason,'LOCAL_ACCESS_CHANGED');
 assert.equal(result.operationId,op);
 assert.equal(fixture.cloudCalls.length,0);
 assert.equal(attempts,0,'Do not overwrite possibly committed operation');
});

test('cloud auth revocation leaves a possibly committed operation PENDING',async()=>{
 const fixture=flushFixture({
   error:Object.assign(Error('Session expired'),{status:403})
 });
 const result=await flushPilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(result.suspended,true);
 assert.equal(result.reason,'CLOUD_ACCESS_UNAVAILABLE');
 assert.equal(result.operationId,op);
 assert.equal(result.blocked,0);
 assert.equal(fixture.cloudCalls.length,1);
 assert.ok(!fixture.queries.some(q=>q.sql.includes("SET state='BLOCKED'")));
 assert.ok(!fixture.queries.some(q=>q.sql.includes("SET state='ACKED'")));
});

test('corrupted local queued payload is held, never reported as Supabase-rejected',async()=>{
 const fixture=flushFixture();
 fixture.db.query=async(sql,params)=>{
  fixture.queries.push({sql,params});
  if(sql.includes('SELECT operation_id,command,attempts'))
   return {rows:[{operation_id:op,command:{...receipt,grossWeightG:9},attempts:2}]};
  if(sql.includes('SELECT m.active AS member_active'))
   return {rows:[{member_active:true,role:'STOCK_OPERATOR',
     user_active:true,email:local.email,cloud_email:local.email}]};
  return {rowCount:1,rows:[]};
 };
 const result=await flushPilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(result.suspended,true);
 assert.equal(result.reason,'LOCAL_COMMAND_INVALID');
 assert.equal(result.operationId,op);
 assert.equal(fixture.cloudCalls.length,0);
 assert.ok(!fixture.queries.some(q=>q.sql.includes('UPDATE smd_cloud_stock_command_outbox')));
});
