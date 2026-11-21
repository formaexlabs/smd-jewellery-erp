import test from 'node:test';
import assert from 'node:assert/strict';
import {auditJangadCustody} from '../src/jangad-reconciliation.mjs';

const organisationId='11111111-1111-4111-8111-111111111111';
const good=()=>({
 issued:'50',returned:'45',outstanding:'5',
 active_count:'5',inconsistent:'0',unsealed:'0',bad_measurements:'0',
 metals:[{metal:'GOLD',pieces:5,
  gross_g:'50.000',net_g:'45.000',fine_g:'41.220'}]
});
const mock=(row,seen=[])=>({query:async(sql,args)=>{
 seen.push({sql,args});
 return {rowCount:1,rows:[row]};
}});

test('custody reconciliation preserves 50/45/5 and exact fine metal',async()=>{
 const calls=[];
 const result=await auditJangadCustody({db:mock(good(),calls),organisationId});
 assert.deepEqual({issued:result.issued,returned:result.returned,
  outstanding:result.outstanding},{issued:50,returned:45,outstanding:5});
 assert.deepEqual(result.metals,[{
  metal:'GOLD',pieces:5,grossWeightG:'50.000',
  netMetalWeightG:'45.000',fineMetalWeightG:'41.220'
 }]);
 assert.equal(result.localOnly,true);
 assert.equal(result.cloudConfirmed,false);
 assert.equal(result.monetaryPosting,false);
 assert.deepEqual(calls[0].args,[organisationId]);
 assert.match(calls[0].sql,/WHERE l\.organisation_id=\$1/);
 assert.match(calls[0].sql,/WHERE organisation_id=\$1/);
 assert.match(calls[0].sql,/r\.voucher_id=l\.voucher_id/);
 assert.doesNotMatch(calls[0].sql,/\bINSERT\b|\bUPDATE\b|\bDELETE\b/i);
});
test('empty committed Jangad register is a genuine zero and not a fake positive fixture',async()=>{
 const result=await auditJangadCustody({db:mock({
  issued:'0',returned:'0',outstanding:'0',active_count:'0',
  inconsistent:'0',unsealed:'0',bad_measurements:'0',metals:[]
 }),organisationId});
 assert.equal(result.outstanding,0);
 assert.deepEqual(result.metals,[]);
});
test('outstanding custody must agree with original issue and immutable return history',async()=>{
 for(const change of [
  {outstanding:'4'},{active_count:'4'},{returned:'46'},
  {inconsistent:'1'},{unsealed:'1'},{bad_measurements:'1'},
  {issued:'9007199254740992'},
  {metals:[{metal:'GOLD',pieces:4,gross_g:'50.000',
   net_g:'45.000',fine_g:'41.220'}]}
 ]){
  await assert.rejects(auditJangadCustody({db:mock({...good(),...change}),
   organisationId}),/Jangad|Invalid/);
 }
});
test('no mixing, duplication or invented metal/weight values is accepted',async()=>{
 const m=good().metals[0];
 for(const metals of [
  [{...m,metal:'COPPER'}],
  [{...m,net_g:'51.000'}],
  [{...m,fine_g:'47.000'}],
  [{...m,gross_g:'50.0049'}],
  [{...m,fine_g:'1e9'}],
  [{...m,pieces:-1}],
  [m,m],
  []
 ]){
  await assert.rejects(auditJangadCustody({db:mock({...good(),metals}),
   organisationId}),/Jangad|Invalid/);
 }
});
test('never issue a database request with an invalid business ID',async()=>{
 let called=false;
 const db={query:()=>{called=true;throw Error('Should not execute')}};
 await assert.rejects(auditJangadCustody({db,organisationId:'invalid'}),
  /Valid organisation/);
 assert.equal(called,false);
});
