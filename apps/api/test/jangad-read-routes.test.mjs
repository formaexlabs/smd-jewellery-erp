import test from 'node:test';
import assert from 'node:assert/strict';
import {registerJangadReadRoutes} from '../src/jangad-read-routes.mjs';

const org='11111111-1111-4111-8111-111111111111';
const actor='22222222-2222-4222-8222-222222222222';
const voucher='44444444-4444-4444-8444-444444444444';
class HttpError extends Error{
 constructor(status,message){super(message);this.status=status;}
}
const principal={organisation_id:org,user_id:actor,role:'VIEWER'};
const capture=db=>{
 const handlers=new Map();
 const app={get:(path,opts,handler)=>{
  assert.equal(typeof opts.preHandler,'function');
  handlers.set(path,handler);
 }};
 registerJangadReadRoutes(app,{db,authenticate:async()=>{},HttpError});
 assert.equal(handlers.size,3);
 return handlers;
};
const issueRow={
 id:voucher,voucher_code:'JA-0001',purpose:'EXHIBITION',
 issued_at:'2026-11-20T10:00:00Z',
 cursor_issued_at:'2026-11-20T10:00:00.000000Z',
 party_name:'Synthetic jeweller',issued:50,returned:45,outstanding:5,due_at:null
};
test('Jangad register is tenant-scoped, read-only and financially unposted',async()=>{
 const calls=[];
 const db={query:async(sql,params)=>{
  calls.push({sql,params});return {rows:[issueRow]};
 }};
 const get=capture(db).get('/v1/jangad/vouchers');
 const result=await get({principal,query:{state:'OPEN',limit:'25'}});
 assert.equal(result.items.length,1);
 assert.equal(result.items[0].outstanding,5);
 assert.equal(result.cloudConfirmed,false);
 assert.equal(result.salesPosted,false);
 assert.equal(result.localOnly,true);
 assert.equal(result.nextCursor,null);
 assert.deepEqual(calls[0].params,[org,null,'OPEN',null,null,26]);
 assert.match(calls[0].sql,/v\.organisation_id=\$1/);
 assert.match(calls[0].sql,/r\.organisation_id=l\.organisation_id/);
 assert.match(calls[0].sql,/v\.sealed=true/);
 assert.match(calls[0].sql,/issued>returned/);
 assert.doesNotMatch(calls[0].sql,/\bINSERT\b|\bUPDATE\b|\bDELETE\b/i);
});
test('Jangad search escapes SQL wildcards and rejects forged cursors',async()=>{
 const calls=[],db={query:async(sql,params)=>{
  calls.push(params);return {rows:[]};
 }};
 const get=capture(db).get('/v1/jangad/vouchers');
 await get({principal,query:{q:'Party_%!',state:'ALL'}});
 assert.equal(calls[0][1],'%Party!_!%!!%');
 await assert.rejects(get({principal,query:{cursor:'invalid!'}}),
  e=>e.status===400);
 assert.equal(calls.length,1);
});
test('Jangad rejects inconsistent read-side issue/return balances',async()=>{
 const db={query:async()=>({rows:[{...issueRow,returned:51,outstanding:-1}]})};
 const get=capture(db).get('/v1/jangad/vouchers');
 await assert.rejects(get({principal,query:{}}),e=>e.status===409);
});
test('Jangad detail reads voucher and tagged measurements in one read-only snapshot',async()=>{
 const queries=[],line={item_id:'55555555-5555-4555-8555-555555555555',
  tag_code:'TAG-A',stock_snapshot:{metal:'GOLD',fineMetalWeightG:'8.244'},
  returned_at:null,custody_state:'OUTSTANDING'};
 let released=false;
 const cx={query:async(sql)=>{
  queries.push(sql);
  if(sql.startsWith('BEGIN')||sql==='COMMIT')return {rows:[]};
  if(sql.includes('FROM smd_jangad_vouchers v'))
   return {rowCount:1,rows:[{id:voucher,voucher_code:'JA-0001',
    issued:1,returned:0,outstanding:1,party_name:'Synthetic jeweller'}]};
  if(sql.includes('FROM smd_jangad_issue_lines l'))
   return {rows:[line]};
  throw Error('Unexpected SQL in read-only transaction');
 },release:()=>{released=true;}};
 const db={connect:async()=>cx};
 const get=capture(db).get('/v1/jangad/vouchers/:id');
 const result=await get({principal,params:{id:voucher}});
 assert.equal(result.voucher.issued,1);
 assert.equal(result.lines[0].stock_snapshot.fineMetalWeightG,'8.244');
 assert.equal(result.salesPosted,false);
 assert.equal(queries[0],'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
 assert.equal(queries.at(-1),'COMMIT');
 assert.equal(released,true);
});
test('Cross-tenant Jangad detail denial rolls back and releases its client',async()=>{
 let released=false;
 const queries=[];
 const cx={query:async sql=>{
  queries.push(sql);
  if(sql.includes('FROM smd_jangad_vouchers v'))return {rowCount:0,rows:[]};
  return {rows:[]};
 },release:()=>{released=true;}};
 const get=capture({connect:async()=>cx}).get('/v1/jangad/vouchers/:id');
 await assert.rejects(get({principal,params:{id:voucher}}),e=>e.status===404);
 assert.equal(queries.at(-1),'ROLLBACK');
 assert.equal(released,true);
});

test('Jangad reconciliation route uses the authenticated organisation and exact totals',async()=>{
 const calls=[],db={query:async(sql,params)=>{
  calls.push({sql,params});
  return {rowCount:1,rows:[{
   issued:'50',returned:'45',outstanding:'5',active_count:'5',
   inconsistent:'0',unsealed:'0',bad_measurements:'0',
   metals:[{metal:'GOLD',pieces:5,
    gross_g:'50.000',net_g:'45.000',fine_g:'41.220'}]
  }]};
 }};
 const reconcile=capture(db).get('/v1/jangad/reconciliation');
 const result=await reconcile({principal});
 assert.deepEqual([result.issued,result.returned,result.outstanding],[50,45,5]);
 assert.equal(result.metals[0].fineMetalWeightG,'41.220');
 assert.equal(result.cloudConfirmed,false);
 assert.deepEqual(calls[0].params,[org]);
 assert.ok(calls[0].sql.includes('WHERE l.organisation_id=$1'))
});
