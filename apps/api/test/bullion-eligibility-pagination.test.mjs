import test from 'node:test';
import assert from 'node:assert/strict';
import {registerBullionRoutes} from '../src/bullion-routes.mjs';

const organisationId='11111111-1111-4111-8111-111111111111';
const id='22222222-2222-4222-8222-222222222222';
const createdAt='2026-11-20T00:00:00.000000Z';
class HttpError extends Error{constructor(status,message){super(message);this.status=status;}}
function setup(rows){
 const handlers=new Map(),calls=[];
 const db={query:async(sql,params)=>{calls.push({sql,params});return {rows};}};
 const app={get:(path,opts,fn)=>handlers.set('GET '+path,fn),
  post:(path,opts,fn)=>handlers.set('POST '+path,fn)};
 registerBullionRoutes(app,{db,tx:null,once:null,authenticate:()=>{},
  canWrite:()=>{},requestKey:()=>{},HttpError});
 return {get:handlers.get('GET /v1/bullion/lots'),calls};
}
test('same-assay, positive-quantity sources are selected before pagination',async()=>{
 const row={id,lot_code:'GOLD-TEST',metal:'GOLD',purity_permille:'916.0',
  available_weight_g:'10.000',created_at:createdAt,cursor_created_at:createdAt};
 const {get,calls}=setup([row]);
 const result=await get({principal:{organisation_id:organisationId},
  query:{metal:'GOLD',purityPermille:'916.0',availableOnly:'true',limit:'50'}});
 assert.equal(result.items.length,1);
 assert.equal(result.items[0].id,id);
 assert.deepEqual(calls[0].params,[organisationId,'GOLD','916.0',51]);
 assert.ok(calls[0].sql.includes('purity_permille=$3::numeric'));
 assert.ok(calls[0].sql.includes('available_weight_g>0'));
 assert.ok(calls[0].sql.includes('WHERE organisation_id=$1'));
 assert.ok(calls[0].sql.indexOf('available_weight_g>0')<
  calls[0].sql.indexOf('LIMIT $4'),'Eligibility must be evaluated before the limit');
});
test('search and cursor preserve all metal and assay filters',async()=>{
 const cursor=Buffer.from(JSON.stringify({created_at:createdAt,id})).toString('base64url');
 const {get,calls}=setup([]);
 const result=await get({principal:{organisation_id:organisationId},
  query:{metal:'GOLD',purityPermille:'916.0',availableOnly:'true',
   q:'Tray_%!',cursor}});
 assert.equal(result.nextCursor,null);
 assert.equal(calls[0].params[3],'%Tray!_!%!!%');
 assert.equal(calls[0].params[4],createdAt);
 assert.equal(calls[0].params[5],id);
 assert.equal(calls[0].params[6],51);
 assert.match(calls[0].sql,/ORDER BY created_at DESC,id DESC/);
});
test('bad purity and availability filters fail before SQL executes',async()=>{
 const {get,calls}=setup([]);
 for(const invalid of [
  {purityPermille:'bad'},{purityPermille:'1001.0'},
  {availableOnly:'perhaps'},{cursor:'bad??'}
 ]){
  await assert.rejects(get({principal:{organisation_id:organisationId},query:invalid}));
 }
 assert.equal(calls.length,0);
});
