import test from 'node:test';
import assert from 'node:assert/strict';
import {registerKarigarRoutes} from '../src/karigar-routes.mjs';

const org='11111111-1111-4111-8111-111111111111';
class HttpError extends Error{constructor(status,message){super(message);this.status=status;}}
const fixture=rows=>{
 const handlers=new Map(),calls=[];
 const db={query:async(sql,args)=>{calls.push({sql,args});return {rows};}};
 const app={
  get:(path,opts,handler)=>handlers.set('GET '+path,handler),
  post:(path,opts,handler)=>handlers.set('POST '+path,handler)
 };
 registerKarigarRoutes(app,{db,tx:null,once:null,authenticate:()=>{},
  canWrite:()=>{},requestKey:()=>{},HttpError});
 const get=handlers.get('GET /v1/karigars');
 assert.equal(typeof get,'function');
 return {get,calls};
};
const ids=Array.from({length:201},(_,i)=>'00000000-0000-4000-8000-'+
 String(i+1).padStart(12,'0'));
const row=(id,name)=>({id,karigar_code:'KAR-'+id.slice(-4),
 name,active:true,created_at:'2026-11-20T00:00:00Z'});

test('karigar register paginates past 200 without losing the last craftsperson',async()=>{
 const rows=ids.map((id,i)=>row(id,'Artisan '+String(i+1).padStart(4,'0')));
 const {get,calls}=fixture(rows);
 const result=await get({principal:{organisation_id:org},query:{limit:'200',activeOnly:'true'}});
 assert.equal(result.items.length,200);
 assert.equal(result.nextCursor,ids[199]);
 assert.deepEqual(calls[0].args,[org,null,null,201,true]);
 assert.ok(calls[0].sql.includes('active=true'));
 assert.match(calls[0].sql,/ORDER BY name ASC,id ASC LIMIT \$4/);
 assert.match(calls[0].sql,/organisation_id=\$1/);
 const second=fixture([rows[200]]);
 const next=await second.get({principal:{organisation_id:org},
  query:{limit:'200',cursor:result.nextCursor}});
 assert.equal(next.items.length,1);
 assert.equal(next.nextCursor,null);
 assert.equal(second.calls[0].args[2],ids[199]);
 assert.equal(second.calls[0].args[4],false);
});
test('karigar name and code search escapes SQL LIKE metacharacters',async()=>{
 const {get,calls}=fixture([]);
 await get({principal:{organisation_id:org},
  query:{q:'Worker_%!',limit:'50'}});
 assert.equal(calls[0].args[1],'%Worker!_!%!!%');
 assert.equal(calls[0].args[4],false);
 assert.ok(calls[0].sql.includes("karigar_code ILIKE $2 ESCAPE '!'"));
});
test('invalid cursor cannot access another business register',async()=>{
 const {get,calls}=fixture([]);
 await assert.rejects(get({principal:{organisation_id:org},
  query:{cursor:'not-an-id'}}));
 assert.equal(calls.length,0);
});
