import test from 'node:test';
import assert from 'node:assert/strict';
import {
 POSTGRES_INTEGRATION_FILES,assertPostgresTapAccepted,runPostgresAcceptance
} from '../../../scripts/verify-postgres-acceptance.mjs';

const tap=(values={})=>{
 const counts={tests:7,pass:7,fail:0,cancelled:0,skipped:0,todo:0,
  ...values};
 return 'TAP version 13\nok 1 - local PostgreSQL run\n'+
  Object.entries(counts).map(([name,n])=>'# '+name+' '+n).join('\n')+'\n';
};

test('strict database gate approves a complete zero-skip result only',()=>{
 const result=assertPostgresTapAccepted(tap(),0);
 assert.deepEqual(result,{
  database:'smd_erp_test',total:7,passed:7,failed:0,skipped:0,
  cancelled:0,disposableOnly:true
 });
 assert.equal(POSTGRES_INTEGRATION_FILES.length,7);
});

test('skipped, todo, failed, missing and partial databases can never pass',()=>{
 for(const [name,output,exit] of [
  ['skip',tap({pass:6,skipped:1}),0],
  ['todo',tap({pass:6,todo:1}),0],
  ['fail',tap({pass:6,fail:1}),1],
  ['incomplete',tap({tests:6,pass:6}),0],
  ['missing summary','ok 1 - test but no TAP totals',0],
  ['missing one field',tap().replace('# cancelled 0\n',''),0],
  ['double summary',tap()+'# tests 7\n',0],
  ['aborted process',tap(),1],
  ['cancelled',tap({pass:6,cancelled:1}),0],
  ['numeric mismatch',tap({pass:8}),0]
 ]){
  assert.throws(()=>assertPostgresTapAccepted(output,exit),
   undefined,name);
 }
});

test('the gate rejects customer and remote database URLs before spawning tests',async()=>{
 const urls=[
  'postgres://example.com/smd_erp_test',
  'postgres://127.0.0.1/customer',
  'postgres://localhost/smd_erp_test?host=example.com',
  'postgres://localhost/smd_erp_test#insecure',
  undefined
 ];
 let invoked=0;
 for(const url of urls){
  await assert.rejects(runPostgresAcceptance({
   env:{SMD_TEST_DATABASE_URL:url},
   spawnImpl:()=>{invoked++;throw Error('Should not run');}
  }));
 }
 assert.equal(invoked,0);
});

test('the gate checks bounds before attempting any child process',async()=>{
 let started=false;
 await assert.rejects(runPostgresAcceptance({
  env:{SMD_TEST_DATABASE_URL:'postgres://localhost/smd_erp_test'},
  timeoutMs:0,
  spawnImpl:()=>{started=true;throw Error('Unexpected process');}
 }),/timeout/);
 assert.equal(started,false);
});

test('the integration list has unique pinned files; no arbitrary globs',()=>{
 assert.equal(new Set(POSTGRES_INTEGRATION_FILES).size,
  POSTGRES_INTEGRATION_FILES.length);
 for(const file of POSTGRES_INTEGRATION_FILES){
  assert.match(file,/^[a-z-]+\.integration\.test\.mjs$/);
  assert.doesNotMatch(file,/\.\.|[\\/*?]/);
 }
});
