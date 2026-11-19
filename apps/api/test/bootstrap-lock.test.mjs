import test from 'node:test';
import assert from 'node:assert/strict';
import {BOOTSTRAP_LOCK_KEYS,assertEmptyForFirstAdministrator} from '../src/bootstrap-lock.mjs';

test('first-admin bootstrap acquires transaction advisory lock BEFORE counting users',async()=>{
 const queries=[];
 const cx={query:async(sql,args)=>{
  queries.push({sql,args});
  if(sql.includes('count(*)'))return {rows:[{n:0}]};
  return {rows:[{pg_advisory_xact_lock:null}]};
 }};
 await assertEmptyForFirstAdministrator(cx);
 assert.equal(queries.length,2);
 assert.match(queries[0].sql,/pg_advisory_xact_lock/);
 assert.deepEqual(queries[0].args,BOOTSTRAP_LOCK_KEYS);
 assert.match(queries[1].sql,/count\(\*\).*users/);
});
test('a nonempty or unverifiable database always refuses another first administrator',async()=>{
 for(const result of [{rows:[{n:1}]},{rows:[{n:2}]},{rows:[]},
   {rows:[{n:null}]},{rows:[{n:'0'}]},{rows:[{n:-1}]}]){
  await assert.rejects(
   assertEmptyForFirstAdministrator({query:async(sql)=>sql.includes('count(*)')?
     result:{rows:[]}}),/Bootstrap refused/);
 }
 await assert.rejects(assertEmptyForFirstAdministrator(null),/transaction/);
});
