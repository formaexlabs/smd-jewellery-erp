import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePilotCommand,enqueuePilotStock,flushPilotStock,reconcilePilotStock} from '../src/cloud-stock-outbox.mjs';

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

test('network loss AFTER possible commit holds the durable operation instead of retrying',async()=>{
 for(const error of [Error('Cloud unavailable'),Object.assign(Error('Timeout'),{status:408}),
    Object.assign(Error('Rate limited'),{status:429}),
    Object.assign(Error('Gateway failed'),{status:503})]){
  const fixture=flushFixture({error});
  const r=await flushPilotStock({
   db:fixture.db,cloud:fixture.cloud,session:fixture.session});
  assert.equal(r.suspended,true);
  assert.equal(r.reason,'UNCONFIRMED_CLOUD_OUTCOME');
  assert.equal(r.retried,0);
  assert.equal(r.blocked,0);
  assert.equal(r.operationId,op);
  assert.equal(fixture.cloudCalls.length,1);
  const updates=fixture.queries.filter(x=>x.sql.startsWith('UPDATE smd_cloud_stock_command_outbox'));
  assert.equal(updates.length,1,'Only write-ahead uncertainty marker may be stored');
  assert.ok(updates[0].sql.includes('SET last_error=$6'));
  assert.ok(String(updates[0].params[5]).startsWith('SMD_OUTCOME_UNCONFIRMED:'));
 }
});
test('failed local ACK after a valid cloud commit never causes an automatic resend',async()=>{
 const fixture=flushFixture();
 fixture.db.query=async(sql,params)=>{
  fixture.queries.push({sql,params});
  if(sql.includes('SELECT operation_id,command,attempts'))
   return {rows:[{operation_id:op,command:receipt,attempts:0,ready:true}]};
  if(sql.includes('SELECT m.active AS member_active'))
   return {rows:[{member_active:true,role:'STOCK_OPERATOR',
    user_active:true,email:local.email,cloud_email:local.email}]};
  if(sql.includes("SET state='ACKED'"))
   throw Error('Local disk unavailable after cloud commit');
  return {rowCount:1,rows:[]};
 };
 const r=await flushPilotStock({db:fixture.db,cloud:fixture.cloud,
  session:fixture.session});
 assert.equal(r.suspended,true);
 assert.equal(r.reason,'UNCONFIRMED_CLOUD_OUTCOME');
 assert.equal(r.retried,0);
 assert.equal(fixture.cloudCalls.length,1);
 assert.ok(fixture.queries.some(x=>x.sql.includes('SET last_error=$6')));
 assert.ok(!fixture.queries.some(x=>x.sql.includes("SET state='BLOCKED'")));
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


function lookupFixture({cloudReceipt=true,role='VIEWER',fail=null}={}){
 const statements=[],calls=[];
 const eventId='77777777-7777-4777-8777-777777777777';
 const db={query:async(sql,params)=>{
  statements.push({sql,params});
  if(sql.includes('SELECT m.active AS member_active'))
    return {rows:[{member_active:true,user_active:true,role,
     email:local.email,cloud_email:local.email}]};
  if(sql.includes('SELECT operation_id,created_at::text AS cursor_created_at'))
    return {rows:[{operation_id:op,cursor_created_at:'2026-11-19 16:00:00+00'}]};
  if(sql.startsWith('UPDATE smd_cloud_stock_command_outbox'))
    return {rowCount:1,rows:[]};
  throw Error('Unexpected database query '+sql);
 }};
 const cloud={
  async stockOperationStatus(...args){
   calls.push({kind:'lookup',args});
   if(fail)throw fail;
   return cloudReceipt?{organisationId:org,operationId:op,
     eventId,sequence:9,pilotOnly:true}:null;
  },
  async stockCommand(){calls.push({kind:'write'});throw Error('Never send stock while reconciling');}
 };
 const session={organisationId:org,localUserId:user,
  cloudUserId:cloudUser,deviceId:device};
 return {db,cloud,session,calls,statements};
}
test('read-only lookup resolves a lost ACK for a viewer without resubmitting stock',async()=>{
 const fixture=lookupFixture();
 const result=await reconcilePilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(result.acknowledged,1);
 assert.equal(result.unknown,0);
 assert.equal(fixture.calls.length,1);
 assert.equal(fixture.calls[0].kind,'lookup');
 assert.equal(fixture.calls[0].args[2],op);
 assert.ok(fixture.statements.some(x=>x.sql.includes("state='ACKED'")));
 assert.ok(!fixture.statements.some(x=>x.sql.includes('inventory_items')));
});
test('no cloud record visible leaves original queued operation unresolved',async()=>{
 const fixture=lookupFixture({cloudReceipt:false});
 const result=await reconcilePilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(result.acknowledged,0);
 assert.equal(result.unknown,1);
 assert.ok(!fixture.statements.some(x=>x.sql.startsWith('UPDATE')));
});
test('cloud status lookup failure never becomes a confirmed rejection',async()=>{
 const fixture=lookupFixture({
  fail:Object.assign(Error('Session revoked'),{status:403})
 });
 const result=await reconcilePilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(result.suspended,true);
 assert.equal(result.reason,'CLOUD_LOOKUP_UNAVAILABLE');
 assert.equal(result.operationId,op);
 assert.ok(!fixture.statements.some(x=>x.sql.startsWith('UPDATE')));
 assert.equal(fixture.calls.some(x=>x.kind==='write'),false);
});
test('cross-business recovery receipts cannot mark local commands ACKED',async()=>{
 const fixture=lookupFixture();
 fixture.cloud.stockOperationStatus=async()=>({
  organisationId:'99999999-9999-4999-8999-999999999999',
  operationId:op,eventId:'77777777-7777-4777-8777-777777777777',
  sequence:9,pilotOnly:true
 });
 const result=await reconcilePilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(result.suspended,true);
 assert.equal(result.reason,'AMBIGUOUS_CLOUD_RECEIPT');
 assert.ok(!fixture.statements.some(x=>x.sql.startsWith('UPDATE')));
});
test('concurrent identical ACK is idempotent during read-only recovery',async()=>{
 const fixture=lookupFixture();
 fixture.db.query=async(sql,params)=>{
  fixture.statements.push({sql,params});
  if(sql.includes('SELECT m.active AS member_active'))
   return {rows:[{member_active:true,user_active:true,email:local.email,cloud_email:local.email}]};
  if(sql.includes('SELECT operation_id,created_at::text AS cursor_created_at'))
   return {rows:[{operation_id:op,cursor_created_at:'2026-11-19 16:00:00+00'}]};
  if(sql.startsWith('UPDATE smd_cloud_stock_command_outbox'))
   return {rowCount:0,rows:[]};
  if(sql.startsWith('SELECT state,cloud_sequence FROM smd_cloud_stock_command_outbox'))
   return {rows:[{state:'ACKED',cloud_sequence:'9'}]};
  throw Error('Unexpected database query '+sql);
 };
 const result=await reconcilePilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(result.acknowledged,1);
});

test('older pending command in backoff blocks later due stock commands',async()=>{
 const fixture=flushFixture();
 const later='66666666-6666-4666-8666-666666666666';
 fixture.db.query=async(sql,params)=>{
  fixture.queries.push({sql,params});
  if(sql.includes('SELECT operation_id,command,attempts'))
   return {rows:[
    {operation_id:op,command:receipt,attempts:1,ready:false},
    {operation_id:later,command:receipt,attempts:0,ready:true}
   ]};
  return {rowCount:1,rows:[]};
 };
 const result=await flushPilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(result.deferred,true);
 assert.equal(result.operationId,op);
 assert.equal(fixture.cloudCalls.length,0);
 assert.ok(!fixture.queries.some(x=>x.sql.includes('UPDATE smd_cloud_stock_command_outbox')));
});

test('client-tagged ambiguous receipt suspends without a retry or rejection write',async()=>{
 const fixture=flushFixture({
  error:Object.assign(Error('Invalid authoritative stock command receipt'),
    {code:'AMBIGUOUS_CLOUD_RECEIPT'})
 });
 const result=await flushPilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(result.suspended,true);
 assert.equal(result.reason,'AMBIGUOUS_CLOUD_RECEIPT');
 assert.equal(result.operationId,op);
 assert.equal(result.blocked,0);
 assert.equal(result.retried,0);
 assert.ok(fixture.queries.some(x=>x.sql.startsWith('UPDATE smd_cloud_stock_command_outbox')&&
  x.sql.includes('SET last_error=$6')));
 assert.ok(!fixture.queries.some(x=>x.sql.includes("state='ACKED'")||
   x.sql.includes("state='BLOCKED'")));
});

test('thirteenth committed operation is recovered after twelve unknown receipts',async()=>{
 const event='77777777-7777-4777-8777-777777777777';
 const makeId=i=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(i).padStart(12,'0');
 const rows=Array.from({length:13},(_,i)=>({
  operation_id:makeId(i+1),
  cursor_created_at:'2026-11-19 16:00:'+String(i+1).padStart(2,'0')+'+00'
 }));
 const calls=[],statements=[];
 const db={query:async(sql,params)=>{
  statements.push({sql,params});
  if(sql.includes('SELECT m.active AS member_active'))
   return {rows:[{member_active:true,user_active:true,
    email:local.email,cloud_email:local.email}]};
  if(sql.includes('SELECT operation_id,created_at::text AS cursor_created_at'))
   return {rows:params[4]===null?rows.slice(0,12):rows.slice(12)};
  if(sql.startsWith('UPDATE smd_cloud_stock_command_outbox'))
   return {rowCount:1,rows:[]};
  throw Error('Unexpected local SQL '+sql);
 }};
 const cloud={stockOperationStatus:async(_,__,operationId)=>{
  calls.push(operationId);
  if(operationId!==rows[12].operation_id)return null;
  return {organisationId:org,operationId,
    eventId:event,sequence:13,pilotOnly:true};
 }};
 const session={organisationId:org,localUserId:user,
  cloudUserId:cloudUser,deviceId:device};
 const first=await reconcilePilotStock({
  db,cloud,session,limit:12});
 assert.equal(first.unknown,12);
 assert.equal(first.acknowledged,0);
 assert.equal(first.nextCursor.operation_id,rows[11].operation_id);
 const second=await reconcilePilotStock({
  db,cloud,session,limit:12,cursor:first.nextCursor});
 assert.equal(second.acknowledged,1);
 assert.equal(second.unknown,0);
 assert.equal(second.nextCursor,null);
 assert.equal(calls.length,13);
 assert.ok(statements.some(x=>x.sql.includes("state='ACKED'")));
 assert.ok(!statements.some(x=>x.sql.includes('inventory_items')));
});

test('concurrent identical local ACK is safe when another worker won the update',async()=>{
 const fixture=flushFixture();
 fixture.db.query=async(sql,params)=>{
  fixture.queries.push({sql,params});
  if(sql.includes('SELECT operation_id,command,attempts'))
   return {rows:[{operation_id:op,command:receipt,attempts:0,ready:true}]};
  if(sql.includes('SELECT m.active AS member_active'))
   return {rows:[{member_active:true,role:'STOCK_OPERATOR',
    user_active:true,email:local.email,cloud_email:local.email}]};
  if(sql.startsWith('UPDATE smd_cloud_stock_command_outbox')&&sql.includes('SET last_error=$6'))
   return {rowCount:1,rows:[]};
  if(sql.startsWith('UPDATE smd_cloud_stock_command_outbox'))
   return {rowCount:0,rows:[]};
  if(sql.startsWith('SELECT state,cloud_sequence FROM smd_cloud_stock_command_outbox'))
   return {rows:[{state:'ACKED',cloud_sequence:'1'}]};
  throw Error('Unexpected SQL '+sql);
 };
 const result=await flushPilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(result.acked,1);
 assert.equal(result.blocked,0);
 assert.equal(fixture.cloudCalls.length,1);
});

test('ambiguous HTTP success remains held across restart and NULL cloud lookup',async()=>{
 let originalStatus='PENDING',lastError=null;
 const sent=[],queries=[];
 const db={query:async(sql,params)=>{
  queries.push({sql,params});
  if(sql.includes('SELECT operation_id,command,attempts,last_error'))
   return {rows:originalStatus==='PENDING'?[{operation_id:op,command:receipt,
    attempts:0,last_error:lastError,ready:true}]:[]};
  if(sql.includes('SELECT m.active AS member_active'))
   return {rows:[{member_active:true,role:'STOCK_OPERATOR',
    user_active:true,email:local.email,cloud_email:local.email}]};
  if(sql.startsWith('UPDATE smd_cloud_stock_command_outbox')&&
     sql.includes('SET last_error=$6')){
    lastError=params[5];
    return {rowCount:1,rows:[]};
  }
  throw Error('Unexpected database operation: '+sql);
 }};
 const session={organisationId:org,localUserId:user,
  cloudUserId:cloudUser,deviceId:device};
 const cloud={stockCommand:async(...args)=>{
  sent.push(args);
  throw Object.assign(Error('Undecodable HTTP 200'),
   {code:'AMBIGUOUS_CLOUD_RECEIPT'});
 }};
 const first=await flushPilotStock({db,cloud,session});
 assert.equal(first.suspended,true);
 assert.equal(first.reason,'AMBIGUOUS_CLOUD_RECEIPT');
 assert.equal(sent.length,1);
 assert.ok(lastError.startsWith('SMD_OUTCOME_UNCONFIRMED:'));
 // A second coordinator / process loads the same durable outbox record.
 const second=await flushPilotStock({db,cloud,session});
 assert.equal(second.suspended,true);
 assert.equal(second.reason,'UNCONFIRMED_CLOUD_OUTCOME');
 assert.equal(sent.length,1,'Unknown acceptance must not auto-resubmit');
 assert.equal(originalStatus,'PENDING');
 assert.ok(!queries.some(x=>x.sql.includes("state='BLOCKED'")||
   x.sql.includes("state='ACKED'")));
});

test('concurrent worker cannot dispatch when another process already marked uncertainty',async()=>{
 const fixture=flushFixture();
 fixture.db.query=async(sql,params)=>{
  fixture.queries.push({sql,params});
  if(sql.includes('SELECT operation_id,command,attempts'))
   return {rows:[{operation_id:op,command:receipt,
    attempts:0,ready:true,last_error:null}]};
  if(sql.includes('SELECT m.active AS member_active'))
   return {rows:[{member_active:true,role:'STOCK_OPERATOR',user_active:true,
    email:local.email,cloud_email:local.email}]};
  if(sql.startsWith('UPDATE smd_cloud_stock_command_outbox')&&
     sql.includes('SET last_error=$6')){
   assert.ok(sql.includes("last_error NOT LIKE 'SMD_OUTCOME_UNCONFIRMED:%'"));
   assert.ok(sql.includes('next_attempt_at<=now()'));
   return {rowCount:0,rows:[]};
  }
  throw Error('Concurrent worker unexpectedly reached '+sql);
 };
 const result=await flushPilotStock({
  db:fixture.db,cloud:fixture.cloud,session:fixture.session});
 assert.equal(result.suspended,true);
 assert.equal(result.reason,'LOCAL_OUTBOX_CHANGED');
 assert.equal(fixture.cloudCalls.length,0);
 assert.ok(!fixture.queries.some(x=>x.sql.includes("state='ACKED'")));
});
