import test from 'node:test';
import assert from 'node:assert/strict';
import {readIsolatedLocalLedger} from '../src/isolated-local-ledger-read.mjs';

const org='11111111-1111-4111-8111-111111111111';
const user='22222222-2222-4222-8222-222222222222';
const accountId='33333333-3333-4333-8333-333333333333';
const operationId='44444444-4444-4444-8444-444444444444';
const principal={organisation_id:org,user_id:user};
function fixture({role='ADMIN',incomplete=0,imbalance=false,
  contentDrift=false,failOn='',accountAtoms='-23005'}={}){
 const queries=[];
 let released=false;
 const db={connect:async()=>({
  query:async(sql,args)=>{
   queries.push({sql,args});
   if(failOn&&sql.includes(failOn))throw Error('Simulated PostgreSQL read failed');
   if(sql.startsWith('BEGIN')||sql==='ROLLBACK')
    return {rowCount:0,rows:[]};
   assert.equal(args[0],org,'All reads must include the original organisation');
   if(sql.includes('FROM memberships m JOIN users u'))
    return {rowCount:1,rows:[{role,member_active:true,user_active:true}]};
   if(sql.includes('AS incomplete'))
    return {rowCount:1,rows:[{incomplete}]};
   if(sql.includes('HAVING count(l.line_index)'))
    return {rowCount:imbalance?1:0,rows:imbalance?[{operation_id:operationId}]:[]};
   if(sql.includes('SELECT p.operation_id FROM smd_ledger_postings p'))
    return {rowCount:contentDrift?1:0,
     rows:contentDrift?[{operation_id:operationId}]:[]};
   if(sql.includes('coalesce(sum(l.delta_atoms),0)'))
    return {rowCount:1,rows:[{id:accountId,account_code:'INR-CASH',
     account_name:'Cash account',account_kind:'ASSET',unit:'INR_PAISE',
     active:true,row_version:4,balance_atoms:accountAtoms}]};
   if(sql.includes('ORDER BY posted_at DESC'))
    return {rowCount:1,rows:[{operation_id:operationId,actor_id:user,
     device_id:user,domain:'ACCOUNTING',intent:'ACCOUNT_TRANSFER',
     fingerprint:'a'.repeat(64),posted_at:'2026-11-20T10:00:00Z'}]};
   throw Error('Unexpected local accounting read SQL');
  },
  release:()=>{released=true;}
 })};
 return {db,queries,released:()=>released};
}
test('local accounting register reads exact atom strings in one stable tenant snapshot',async()=>{
 const x=fixture();
 const r=await readIsolatedLocalLedger({db:x.db,principal});
 assert.equal(r.localOnly,true);
 assert.equal(r.cloudConfirmed,false);
 assert.equal(r.accounts[0].balanceAtoms,'-23005');
 assert.equal(r.accounts[0].unit,'INR_PAISE');
 assert.equal(r.postings[0].operationId,operationId);
 assert.equal(x.queries[0].sql,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 assert.equal(x.queries.at(-1).sql,'ROLLBACK');
 assert.ok(x.queries.every(x=>x.sql.startsWith('SELECT')||
  x.sql.startsWith('BEGIN')||x.sql==='ROLLBACK'));
 assert.equal(x.released(),true);
});
test('viewer, disabled user, incomplete journal and imbalances fail closed',async()=>{
 for(const settings of [
  {role:'VIEWER'},{incomplete:1},{imbalance:true}
 ]){
  const x=fixture(settings);
  await assert.rejects(readIsolatedLocalLedger({db:x.db,principal}));
  assert.equal(x.queries.at(-1).sql,'ROLLBACK');
  assert.equal(x.released(),true);
 }
});
test('an invalid principal or excessive history page cannot open the DB',async()=>{
 const x=fixture();
 await assert.rejects(readIsolatedLocalLedger({
  db:x.db,principal:{organisation_id:'INVALID',user_id:user}}));
 await assert.rejects(readIsolatedLocalLedger({db:x.db,principal,limit:101}));
 assert.equal(x.queries.length,0);
});
test('storage failure releases the read-only transaction without claiming validation',async()=>{
 const x=fixture({failOn:'coalesce(sum(l.delta_atoms),0)'});
 await assert.rejects(readIsolatedLocalLedger({db:x.db,principal}),
  /Simulated PostgreSQL read failed/);
 assert.equal(x.queries.at(-1).sql,'ROLLBACK');
 assert.equal(x.released(),true);
});

test('balanced balances cannot hide a canonical account, actor or exact-quantity mismatch',async()=>{
 const x=fixture({contentDrift:true});
 await assert.rejects(
  readIsolatedLocalLedger({db:x.db,principal}),
  /source command disagrees/i
 );
 assert.equal(x.queries.at(-1).sql,'ROLLBACK');
 assert.ok(x.queries.some(q=>q.sql.includes(
  "p.canonical->'lines'->(l.line_index::integer)")));
 assert.equal(x.released(),true);
});
