import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyPilotCloudMirror} from '../src/cloud-mirror-verification.mjs';

const org='11111111-1111-4111-8111-111111111111';
const other='99999999-9999-4999-8999-999999999999';
const id='22222222-2222-4222-8222-222222222222';
const user='33333333-3333-4333-8333-333333333333';
const device='44444444-4444-4444-8444-444444444444';
const date='2026-11-19T10:00:00Z';
const snapshot={
 organisation_id:org,id,tag_code:'SMD-RING-1',description:'Measured ring',
 category:'Rings',metal:'GOLD',purity_permille:'916.0',
 gross_weight_g:'10.000',deduction_weight_g:'2.000',
 net_metal_weight_g:'8.000',fine_metal_weight_g:'7.328',
 location:'QC counter',status:'QC_HOLD',row_version:1,
 created_at:date,updated_at:date
};
const first={
 organisation_id:org,sequence:1,
 event_id:'55555555-5555-4555-8555-555555555555',
 operation_id:'66666666-6666-4666-8666-666666666666',
 item_id:id,kind:'RECEIVED',row_version:1,
 item_snapshot:snapshot,actor_user_id:user,device_id:device,
 created_at:date
};
const second={...first,sequence:2,
 event_id:'77777777-7777-4777-8777-777777777777',
 operation_id:'88888888-8888-4888-8888-888888888888',
 kind:'RELOCATED',row_version:2,
 item_snapshot:{...snapshot,row_version:2,location:'QC shelf'}};
const events=[first,second];
const row=e=>({
 sequence:String(e.sequence),event_id:e.event_id,
 operation_id:e.operation_id,item_id:e.item_id,kind:e.kind,
 row_version:e.row_version,snapshot:e.item_snapshot,
 actor_cloud_user_id:e.actor_user_id,device_id:e.device_id,
 occurred_at:new Date(e.created_at)
});
function setup({cursor=2,source=events,local=events.map(row),failOn=null}={}){
 const queries=[],calls=[];
 let released=false;
 const db={connect:async()=>({
  query:async(sql,params)=>{
   queries.push({sql,params});
   if(failOn&&sql.includes(failOn))throw Error('Simulated database outage');
   if(sql.startsWith('BEGIN')||sql==='ROLLBACK')return {rows:[]};
   assert.equal(params[0],org,'Never read from a different business');
   if(sql.includes('SELECT last_sequence::text'))
    return {rows:cursor===0?[]:[{last_sequence:String(cursor)}]};
   if(sql.includes('FROM smd_cloud_stock_inbox')){
    const start=Number(params[1]),end=Number(params[2]);
    return {rows:local.filter(e=>Number(e.sequence)>start&&Number(e.sequence)<=end)};
   }
   throw Error('Unexpected SQL');
  },
  release(){released=true;}
 })};
 const cloud={stockChanges:async(business,cursor,limit)=>{
  calls.push({business,cursor,limit});
  assert.equal(business,org);
  return source.filter(e=>e.sequence>cursor).slice(0,limit);
 }};
 return {db,cloud,queries,calls,released:()=>released};
}
test('same cloud and local event journal verify in bounded read-only snapshot',async()=>{
 const x=setup();
 const result=await verifyPilotCloudMirror({
  db:x.db,cloud:x.cloud,organisationId:org,pageSize:1,maxEvents:2});
 assert.equal(result.verified,true);
 assert.equal(result.reason,'MIRROR_MATCHED_AT_SNAPSHOT');
 assert.equal(result.checkedEvents,2);
 assert.equal(result.realInventoryAffected,false);
 assert.deepEqual(x.calls.map(x=>[x.cursor,x.limit]),[[0,1],[1,1],[2,1]]);
 assert.equal(x.queries[0].sql,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 assert.equal(x.queries.at(-1).sql,'ROLLBACK');
 assert.ok(x.queries.every(q=>q.sql.startsWith('SELECT')||
  q.sql.startsWith('BEGIN')||q.sql==='ROLLBACK'));
 assert.equal(x.released(),true);
});
test('no events cannot claim production synchronization',async()=>{
 const x=setup({cursor:0,source:[],local:[]});
 const r=await verifyPilotCloudMirror({db:x.db,cloud:x.cloud,organisationId:org});
 assert.equal(r.verified,false);
 assert.equal(r.reason,'EMPTY_PILOT');
});
test('remote stock ahead prevents verification of current local completeness',async()=>{
 const x=setup({cursor:1,local:[row(first)]});
 const result=await verifyPilotCloudMirror({db:x.db,cloud:x.cloud,organisationId:org});
 assert.equal(result.verified,false);
 assert.equal(result.reason,'CLOUD_AHEAD');
 assert.equal(result.nextSequence,2);
 assert.equal(x.released(),true);
});
test('changed local weights, missing cloud history or wrong tenant fail closed',async()=>{
 const bad=[
  setup({local:[{...row(first),snapshot:{...snapshot,fine_metal_weight_g:'7.329'}},row(second)]}),
  setup({source:[first]}),
  setup({source:[{...first,organisation_id:other},second]})
 ];
 for(const x of bad){
  await assert.rejects(verifyPilotCloudMirror({
   db:x.db,cloud:x.cloud,organisationId:org}));
  assert.equal(x.queries.at(-1).sql,'ROLLBACK');
  assert.equal(x.released(),true);
 }
});
test('the audit cannot falsely pass when the journal exceeds the review bound',async()=>{
 const x=setup({cursor:501});
 const r=await verifyPilotCloudMirror({db:x.db,cloud:x.cloud,
  organisationId:org,maxEvents:500});
 assert.equal(r.verified,false);
 assert.equal(r.reason,'AUDIT_BOUND_EXCEEDED');
 assert.equal(x.calls.length,0);
});
test('transport and database errors release local read-only transaction',async()=>{
 const x=setup({failOn:'FROM smd_cloud_stock_inbox'});
 await assert.rejects(verifyPilotCloudMirror({
  db:x.db,cloud:x.cloud,organisationId:org}),/outage/);
 assert.equal(x.queries.at(-1).sql,'ROLLBACK');
 assert.equal(x.released(),true);
});
test('malformed organisation or scan bounds fail before database access',async()=>{
 const x=setup();
 await assert.rejects(verifyPilotCloudMirror({db:x.db,cloud:x.cloud,
  organisationId:'not-a-uuid'}));
 await assert.rejects(verifyPilotCloudMirror({db:x.db,cloud:x.cloud,
  organisationId:org,pageSize:101}));
 assert.equal(x.queries.length,0);
});
