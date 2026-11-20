import test from 'node:test';
import assert from 'node:assert/strict';
import {auditShadowStock} from '../src/shadow-stock-integrity.mjs';

const organisationId='11111111-1111-4111-8111-111111111111';
const anotherOrg='22222222-2222-4222-8222-222222222222';
function fixture({cursor='2',events='2',first='1',last='2',
 history='0',drift='0',items='1',empty=false,failOn=null}={}){
 const calls=[];
 let released=false;
 const db={connect:async()=>({
  query:async(sql,params)=>{
   calls.push({sql,params});
   if(failOn&&sql.includes(failOn))throw Error('Simulated storage failure');
   if(sql.startsWith('BEGIN')||sql==='ROLLBACK')return {rows:[]};
   assert.deepEqual(params,[organisationId],
     'Every read must be scoped by the authenticated organisation');
   if(sql.includes('SELECT last_sequence::text'))
    return {rows:empty?[]:[{cursor}]};
   if(sql.includes('coalesce(min(sequence)'))
    return {rows:[{events:empty?'0':events,
      first_seq:empty?'0':first,last_seq:empty?'0':last}]};
   if(sql.includes('row_number() OVER'))
    return {rows:[{broken:history}]};
   if(sql.includes('WITH newest AS'))
    return {rows:[{broken:drift}]};
   if(sql.includes('FROM smd_cloud_stock_projection')&&
     sql.includes('AS items'))
    return {rows:[{items:empty?'0':items}]};
   throw Error('Unexpected SQL: '+sql.slice(0,90));
  },
  release:()=>{released=true;}
 })};
 return {db,calls,released:()=>released};
}
test('valid shadow journal and current stock projection reconcile in read-only snapshot',async()=>{
 const x=fixture();
 const r=await auditShadowStock({db:x.db,organisationId});
 assert.deepEqual(r,{consistent:true,status:'SHADOW_VERIFIED',cursor:2,
  events:2,items:1,pilotOnly:true,realInventoryAffected:false,
  disclaimer:'Only the separate development cloud stock cache was checked'});
 assert.equal(x.calls[0].sql,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 assert.equal(x.calls.at(-1).sql,'ROLLBACK');
 assert.ok(x.calls.every(q=>q.sql.startsWith('SELECT')||
   q.sql.startsWith('WITH')||q.sql.startsWith('BEGIN')||q.sql==='ROLLBACK'));
 assert.equal(x.released(),true);
});
test('empty shadow journal reports empty, never genuine stock verification',async()=>{
 const x=fixture({empty:true});
 const r=await auditShadowStock({db:x.db,organisationId});
 assert.equal(r.status,'EMPTY_SHADOW');
 assert.equal(r.events,0);
 assert.equal(r.pilotOnly,true);
});
test('missing cloud event sequences, unexpected versions and snapshot drift fail closed',async()=>{
 for(const params of [
  {cursor:'3',events:'2'},
  {first:'2'},
  {last:'3'},
  {history:'1'},
  {drift:'1'},
  {items:'3'},
  {events:'9007199254740992'}
 ]){
  const x=fixture(params);
  await assert.rejects(auditShadowStock({db:x.db,organisationId}));
  assert.equal(x.released(),true);
  assert.equal(x.calls.at(-1).sql,'ROLLBACK');
 }
});
test('database failure rolls back and releases the pooled client',async()=>{
 const x=fixture({failOn:'WITH newest AS'});
 await assert.rejects(auditShadowStock({db:x.db,organisationId}),
  /Simulated storage failure/);
 assert.equal(x.calls.at(-1).sql,'ROLLBACK');
 assert.equal(x.released(),true);
});
test('invalid business identity cannot even connect to the local database',async()=>{
 const x=fixture();
 await assert.rejects(auditShadowStock({db:x.db,organisationId:'invalid'}),
  /Valid organisation ID/);
 assert.equal(x.calls.length,0);
 assert.equal(x.released(),false);
 await assert.rejects(auditShadowStock({db:x.db,organisationId:anotherOrg}),
  /Every read must be scoped/);
});

test('snapshot comparison verifies immutable original item and business identity',async()=>{
 const x=fixture();
 await auditShadowStock({db:x.db,organisationId});
 const sql=x.calls.find(q=>q.sql.includes('WITH newest AS'))?.sql;
 assert.ok(sql,'Missing snapshot reconciliation query');
 assert.match(sql,/e\.snapshot->>'id' IS DISTINCT FROM e\.item_id::text/);
 assert.match(sql,/e\.snapshot->>'organisation_id' IS DISTINCT FROM e\.organisation_id::text/);
 assert.match(sql,/p\.organisation_id IS DISTINCT FROM e\.organisation_id/);
 assert.equal(x.released(),true);
});
