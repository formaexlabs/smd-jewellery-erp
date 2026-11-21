import test from 'node:test';
import assert from 'node:assert/strict';
import {registerLocalLedgerReadRoutes} from '../src/local-ledger-read-routes.mjs';

const org='11111111-1111-4111-8111-111111111111';
const actor='22222222-2222-4222-8222-222222222222';
class HttpError extends Error{constructor(status,message){super(message);this.status=status;}}
const principal=role=>({organisation_id:org,user_id:actor,role});
const route=db=>{
 let handler;
 registerLocalLedgerReadRoutes({get:(path,opts,fn)=>{
  assert.equal(path,'/v1/accounting/local-ledger');
  assert.equal(typeof opts.preHandler,'function');
  handler=fn;
 }},{db,authenticate:async()=>{},HttpError});
 return handler;
};
function fixture({role='ADMIN',incomplete=0,imbalance=false,sourceDrift=false}={}){
 const statements=[];let released=false,connected=0;
 const db={connect:async()=>{
  connected++;
  return {release:()=>{released=true;},query:async(sql,args=[])=>{
   statements.push({sql,args});
   if(sql.startsWith('BEGIN')||sql==='ROLLBACK')return {rows:[],rowCount:0};
   assert.equal(args[0],org,'All ledger reads must remain inside this organisation');
   if(sql.includes('FROM memberships m JOIN users u'))
    return {rows:[{role,member_active:true,user_active:true}],rowCount:1};
   if(sql.includes('AS incomplete'))
    return {rows:[{incomplete}],rowCount:1};
   if(sql.includes('HAVING count(l.line_index)'))
    return {rows:imbalance?[{operation_id:actor}]:[],rowCount:imbalance?1:0};
   if(sql.includes('SELECT p.operation_id FROM smd_ledger_postings p'))
    return {rows:sourceDrift?[{operation_id:actor}]:[],rowCount:sourceDrift?1:0};
   if(sql.includes('coalesce(sum(l.delta_atoms),0)'))
    return {rows:[],rowCount:0};
   if(sql.includes('ORDER BY posted_at DESC'))
    return {rows:[],rowCount:0};
   throw Error('Unexpected ledger read query');
  }};
 }};
 return {db,statements,connected:()=>connected,released:()=>released};
}
test('accounting HTTP route exposes only read-only local evidence',async()=>{
 const x=fixture();
 const output=await route(x.db)({principal:principal('ADMIN'),query:{limit:'25'}});
 assert.equal(output.localOnly,true);
 assert.equal(output.cloudConfirmed,false);
 assert.equal(output.readOnly,true);
 assert.equal(output.stockLinked,false);
 assert.equal(output.gstCertified,false);
 assert.equal(output.salesPostedByThisRoute,false);
 assert.deepEqual(output.accounts,[]);
 assert.deepEqual(output.postings,[]);
 assert.equal(x.connected(),1);
 assert.equal(x.released(),true);
 assert.equal(x.statements[0].sql,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 assert.equal(x.statements.at(-1).sql,'ROLLBACK');
});
test('non-admin accounting access is denied before opening PostgreSQL',async()=>{
 const x=fixture();
 await assert.rejects(route(x.db)({principal:principal('VIEWER'),query:{}}),
  e=>e.status===403);
 assert.equal(x.connected(),0);
});
test('a revoked admin role inside the snapshot is denied and rolled back',async()=>{
 const x=fixture({role:'VIEWER'});
 await assert.rejects(route(x.db)({principal:principal('ADMIN'),query:{}}),
  e=>e.status===403);
 assert.equal(x.released(),true);
 assert.equal(x.statements.at(-1).sql,'ROLLBACK');
});
test('broken journal integrity returns conflict without fabricated accounting totals',async()=>{
 for(const settings of [{incomplete:1},{imbalance:true},{sourceDrift:true}]){
  const x=fixture(settings);
  await assert.rejects(route(x.db)({principal:principal('ADMIN'),query:{}}),
   e=>e.status===409);
  assert.equal(x.statements.at(-1).sql,'ROLLBACK');
  assert.equal(x.released(),true);
 }
});
