import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {
 canonicalJangadIssue,canonicalJangadReturn,
 issueIsolatedJangad,returnIsolatedJangadItem
} from '../src/isolated-jangad.mjs';

const org='11111111-1111-4111-8111-111111111111';
const actor='22222222-2222-4222-8222-222222222222';
const party='33333333-3333-4333-8333-333333333333';
const voucher='44444444-4444-4444-8444-444444444444';
const itemA='55555555-5555-4555-8555-555555555555';
const itemB='66666666-6666-4666-8666-666666666666';
const principal={organisation_id:org,user_id:actor};
const issue=(over={})=>({
 schema:'SMD_JANGAD_ISSUE_V1',organisationId:org,
 voucherId:voucher,voucherCode:'J-10001',actorId:actor,partyId:party,
 purpose:'SAMPLE',dueAt:null,note:'Sample for a jeweller without a charge',
 lines:[{itemId:itemB,tagCode:'J-B',expectedVersion:3},
        {itemId:itemA,tagCode:'J-A',expectedVersion:1}],
 ...over
});
const ret=(over={})=>({
 schema:'SMD_JANGAD_RETURN_V1',organisationId:org,
 operationId:randomUUID(),voucherId:voucher,itemId:itemA,
 actorId:actor,condition:'GOOD',note:'Returned with inspection recorded',
 ...over
});

test('issue source is canonically ordered and preserves exact tagged versions',()=>{
 const one=canonicalJangadIssue(issue());
 const reverse=canonicalJangadIssue(issue({lines:[...issue().lines].reverse()}));
 assert.deepEqual(one,reverse);
 assert.equal(one.canonical.lines[0].itemId,itemA);
 assert.equal(one.canonical.lines[1].itemId,itemB);
 assert.equal(one.canonical.lines[0].expectedVersion,1);
 assert.match(one.fingerprint,/^[a-f0-9]{64}$/);
});

test('Jangad issues forbid duplicate tags, sparse input, invalid version and cross-scope data',()=>{
 for(const lines of [
  [{itemId:itemA,tagCode:'J-A',expectedVersion:1},
   {itemId:itemA,tagCode:'J-A',expectedVersion:1}],
  new Array(2),
  [{itemId:itemA,tagCode:'J-A',expectedVersion:0}],
  [{itemId:itemA,tagCode:'J-A',expectedVersion:1.5}]
 ])assert.throws(()=>canonicalJangadIssue(issue({lines})));
 for(const changes of [
  {organisationId:'not-a-uuid'},
  {actorId:'00000000-0000-0000-0000-000000000000'},
  {voucherCode:'bad lower case'},
  {voucherCode:1234},
  {voucherCode:false},
  {purpose:'SALE'},
  {note:'short'},
  {dueAt:'not-a-date'},
  {dueAt:'2026-02-30T10:00:00Z'},
  {lines:[]},
  {costPaise:'0'}
 ])assert.throws(()=>canonicalJangadIssue(issue(changes)));
});

test('Jangad return is a strict, immutable-source event, not a payment or QC shortcut',()=>{
 const one=ret({operationId:'77777777-7777-4777-8777-777777777777'});
 const {canonical,fingerprint}=canonicalJangadReturn(one);
 assert.deepEqual(canonical,one);
 assert.match(fingerprint,/^[a-f0-9]{64}$/);
 for(const changes of [
  {condition:'DAMAGED'},
  {condition:'QC_HOLD'},
  {note:'bad'},
  {revenuePaise:'1'},
  {itemId:'not-a-uuid'}
 ])assert.throws(()=>canonicalJangadReturn({...one,...changes}));
});

test('operator/tenant mismatches are rejected before creating transactions',async()=>{
 let connections=0;
 const db={connect:async()=>{connections++;throw Error('should not connect')}};
 await assert.rejects(issueIsolatedJangad({
  db,principal:{...principal,user_id:party},command:issue()
 }),/actor or business mismatch/);
 await assert.rejects(returnIsolatedJangadItem({
  db,principal:{...principal,organisation_id:party},command:ret()
 }),/actor or business mismatch/);
 assert.equal(connections,0);
});

test('an untrusted or inactive local operator rolls back without creating custody',async()=>{
 const queries=[],db={connect:async()=>({
  query:async sql=>{
   queries.push(sql);
   if(sql==='BEGIN'||sql==='ROLLBACK')return {rows:[],rowCount:0};
   if(sql.startsWith('SELECT id FROM organisations'))
    return {rowCount:1,rows:[{id:org}]};
   if(sql.startsWith('SELECT m.role'))
    return {rowCount:1,rows:[{role:'VIEWER',member_active:true,user_active:true}]};
   throw Error('An untrusted operator reached a custody write');
  },
  release:()=>queries.push('RELEASE')
 })};
 await assert.rejects(issueIsolatedJangad({db,principal,command:issue()}),
  /Active local stock-operator permission/);
 assert.equal(queries.at(-2),'ROLLBACK');
 assert.equal(queries.at(-1),'RELEASE');
 assert.equal(queries.some(x=>x.includes('INSERT INTO smd_jangad_vouchers')),false);
});

test('issue requires an atomic seal; a failed seal rolls the reservation back',async()=>{
 const queries=[];
 const db={connect:async()=>({
  query:async(sql,params)=>{
   queries.push(sql);
   if(sql==='BEGIN'||sql==='ROLLBACK')return {rows:[],rowCount:0};
   if(sql.startsWith('SELECT id FROM organisations'))
    return {rowCount:1,rows:[{id:org}]};
   if(sql.startsWith('SELECT m.role'))
    return {rowCount:1,rows:[{role:'ADMIN',member_active:true,user_active:true}]};
   if(sql.startsWith('INSERT INTO smd_jangad_vouchers'))
    return {rowCount:1,rows:[{id:voucher}]};
   if(sql.startsWith('SELECT id,tag_code,row_version,status FROM inventory_items'))
    return {rowCount:2,rows:[
     {id:itemA,tag_code:'J-A',row_version:1,status:'AVAILABLE'},
     {id:itemB,tag_code:'J-B',row_version:3,status:'AVAILABLE'}
    ]};
   if(sql.startsWith('INSERT INTO smd_jangad_issue_lines'))
    return {rowCount:1,rows:[]};
   if(sql.startsWith('UPDATE smd_jangad_vouchers SET sealed'))
    return {rowCount:0,rows:[]};
   throw Error('Unexpected SQL '+sql);
  },
  release:()=>queries.push('RELEASE')
 })};
 await assert.rejects(issueIsolatedJangad({db,principal,command:issue()}),
  /did not seal/);
 assert.equal(queries.at(-2),'ROLLBACK');
 assert.equal(queries.some(x=>x==='COMMIT'),false);
});

test('a Jangad command cannot fabricate a sale by passing extra financial fields',()=>{
 assert.throws(()=>canonicalJangadIssue({...issue(),invoiceId:randomUUID()}));
 assert.throws(()=>canonicalJangadReturn({...ret(),gstRate:'18'}));
});


test('due timestamps must be exact real UTC calendar instants',()=>{
 const c=canonicalJangadIssue(issue({dueAt:'2026-12-15T15:30:00Z'}));
 assert.equal(c.canonical.dueAt,'2026-12-15T15:30:00.000Z');
 assert.throws(()=>canonicalJangadIssue(
  issue({dueAt:'2026-02-30T10:00:00Z'})),/Invalid calendar date/);
});


test('successful isolated issue seals two sorted tags atomically, without ledger posting',async()=>{
 const queries=[];
 const db={connect:async()=>({
  query:async(sql,params)=>{
   queries.push(sql);
   if(sql==='BEGIN'||sql==='COMMIT')return {rowCount:0,rows:[]};
   if(sql.startsWith('SELECT id FROM organisations'))
    return {rowCount:1,rows:[{id:org}]};
   if(sql.startsWith('SELECT m.role'))
    return {rowCount:1,rows:[{role:'STOCK_OPERATOR',
     member_active:true,user_active:true}]};
   if(sql.startsWith('INSERT INTO smd_jangad_vouchers'))
    return {rowCount:1,rows:[{id:voucher}]};
   if(sql.startsWith('SELECT id,tag_code,row_version,status FROM inventory_items'))
    return {rowCount:2,rows:[
     {id:itemA,tag_code:'J-A',row_version:1,status:'AVAILABLE'},
     {id:itemB,tag_code:'J-B',row_version:3,status:'AVAILABLE'}
    ]};
   if(sql.startsWith('INSERT INTO smd_jangad_issue_lines'))
    return {rowCount:1,rows:[]};
   if(sql.startsWith('UPDATE smd_jangad_vouchers SET sealed'))
    return {rowCount:1,rows:[{sealed:true}]};
   throw Error('Unexpected SQL '+sql);
  },
  release:()=>{}
 })};
 const result=await issueIsolatedJangad({db,principal,command:issue()});
 assert.equal(result.issued,2);
 assert.equal(result.replayed,false);
 assert.equal(result.ledgerPosted,false);
 assert.equal(result.revenuePosted,false);
 assert.equal(result.cloudConfirmed,false);
 assert.equal(queries.filter(q=>q.startsWith('INSERT INTO smd_jangad_issue_lines')).length,2);
 assert.equal(queries.at(-1),'COMMIT');
 assert.equal(queries.some(q=>q.includes('smd_ledger_postings')),false);
});

test('an isolated GOOD return is one atomic event without financial side effects',async()=>{
 const queries=[];
 const db={connect:async()=>({
  query:async sql=>{
   queries.push(sql);
   if(sql==='BEGIN'||sql==='COMMIT')return {rowCount:0,rows:[]};
   if(sql.startsWith('SELECT id FROM organisations'))
    return {rowCount:1,rows:[{id:org}]};
   if(sql.startsWith('SELECT m.role'))
    return {rowCount:1,rows:[{role:'ADMIN',member_active:true,user_active:true}]};
   if(sql.startsWith('SELECT id FROM inventory_items'))
    return {rowCount:1,rows:[{id:itemA}]};
   if(sql.startsWith('INSERT INTO smd_jangad_returns'))
    return {rowCount:1,rows:[{operation_id:'77777777-7777-4777-8777-777777777777'}]};
   throw Error('Unexpected SQL '+sql);
  },
  release:()=>{}
 })};
 const command=ret({operationId:'77777777-7777-4777-8777-777777777777'});
 const result=await returnIsolatedJangadItem({db,principal,command});
 assert.equal(result.returned,1);
 assert.equal(result.replayed,false);
 assert.equal(result.revenuePosted,false);
 assert.equal(result.ledgerPosted,false);
 assert.equal(result.cloudConfirmed,false);
 assert.equal(queries.at(-1),'COMMIT');
});
