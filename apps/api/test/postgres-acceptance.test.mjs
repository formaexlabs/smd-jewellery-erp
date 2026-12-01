import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFile} from 'node:fs/promises';
import {
 POSTGRES_INTEGRATION_FILES,POSTGRES_REQUIRED_CASES,
 assertPostgresTapAccepted,runPostgresAcceptance
} from '../../../scripts/verify-postgres-acceptance.mjs';

const acceptedProof=async()=>({
 database:'smd_erp_test',loopbackVerified:true,requiredSchemaPresent:true
});
const tap=(values={},fileName=POSTGRES_INTEGRATION_FILES[0])=>{
 const counts={tests:8,pass:8,fail:0,cancelled:0,skipped:0,todo:0,
  ...values};
 return 'TAP version 13\n# Subtest: '+POSTGRES_REQUIRED_CASES[fileName]+
  '\nok 1 - '+POSTGRES_REQUIRED_CASES[fileName]+'\n'+
  Object.entries(counts).map(([name,n])=>'# '+name+' '+n).join('\n')+'\n';
};

test('Jangad PostgreSQL acceptance requires the same-item concurrent issue race',()=>{
 assert.match(POSTGRES_REQUIRED_CASES['jangad.integration.test.mjs'],
  /concurrent issue serialization and non-GOOD return rejection/);
});
test('strict database gate approves a complete zero-skip result only',()=>{
 const result=assertPostgresTapAccepted(tap(),0,POSTGRES_INTEGRATION_FILES[0]);
 assert.deepEqual(result,{
  database:'smd_erp_test',total:8,passed:8,failed:0,skipped:0,
  cancelled:0,disposableOnly:true
 });
 assert.equal(POSTGRES_INTEGRATION_FILES.length,8);
});

test('skipped, todo, failed, missing and partial databases can never pass',()=>{
 for(const [name,output,exit] of [
  ['skip',tap({pass:7,skipped:1}),0],
  ['todo',tap({pass:7,todo:1}),0],
  ['fail',tap({pass:7,fail:1}),1],
  ['no test executed',tap({tests:0,pass:0}),0],
  ['missing summary','ok 1 - test but no TAP totals',0],
  ['missing one field',tap().replace('# cancelled 0\n',''),0],
  ['double summary',tap()+'# tests 8\n',0],
  ['aborted process',tap(),1],
  ['cancelled',tap({pass:7,cancelled:1}),0],
  ['numeric mismatch',tap({pass:9}),0]
 ]){
  assert.throws(()=>assertPostgresTapAccepted(output,exit,POSTGRES_INTEGRATION_FILES[0]),
   undefined,name);
 }
});

test('Node 22 empty file false-pass is rejected even with tests=1, pass=1',()=>{
 const name=POSTGRES_INTEGRATION_FILES[0];
 const sourcePath='/tmp/smd/apps/api/test/'+name;
 const output=[
  'TAP version 13',
  '# Subtest: '+sourcePath,
  'ok 1 - '+sourcePath,
  '1..1','# tests 1','# suites 0','# pass 1','# fail 0',
  '# cancelled 0','# skipped 0','# todo 0'
 ].join('\n')+'\n';
 assert.throws(()=>assertPostgresTapAccepted(output,0,name),
  /Required database integration case did not execute/);
 assert.throws(()=>assertPostgresTapAccepted(
  tap({tests:1,pass:1},POSTGRES_INTEGRATION_FILES[1]),0,name
 ),/Required database integration case/);
 // Legitimate registered single-test suites remain supported.
 const legit=assertPostgresTapAccepted(tap({tests:1,pass:1},name),0,name);
 assert.equal(legit.passed,1);
});

test('real disposable PostgreSQL readiness is mandatory before any suite spawns',async()=>{
 let starts=0;
 const spawnImpl=()=>{starts++;throw Error('Must not run');};
 for(const probeImpl of [
  async()=>null,
  async()=>({database:'customer',loopbackVerified:true,requiredSchemaPresent:true}),
  async()=>({database:'smd_erp_test',loopbackVerified:false,requiredSchemaPresent:true}),
  async()=>({database:'smd_erp_test',loopbackVerified:true,requiredSchemaPresent:false}),
  async()=>{throw Error('PostgreSQL connection unavailable');}
 ]){
  await assert.rejects(runPostgresAcceptance({
   env:{SMD_TEST_DATABASE_URL:'postgres://localhost/smd_erp_test'},
   spawnImpl,probeImpl
  }));
 }
 assert.equal(starts,0);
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

test('the process runner calls all pinned test files with serial Node TAP execution',async()=>{
 const invocations=[];
 const spawnImpl=(node,args,opts)=>{
  invocations.push({node,args,opts});
  const child=new EventEmitter();
  child.stdout=new EventEmitter();
  child.stderr=new EventEmitter();
  child.kill=()=>{throw Error('Unexpected test kill');};
  queueMicrotask(()=>{
   child.stdout.emit('data',Buffer.from(tap({},POSTGRES_INTEGRATION_FILES[invocations.length-1])));
   child.emit('close',0,null);
  });
  return child;
 };
 const env={SMD_TEST_DATABASE_URL:'postgres://127.0.0.1:5432/smd_erp_test'};
 const receipt=await runPostgresAcceptance({env,spawnImpl,probeImpl:acceptedProof});
 assert.equal(receipt.passed,8*POSTGRES_INTEGRATION_FILES.length);
 assert.equal(receipt.verifiedSuites,POSTGRES_INTEGRATION_FILES.length);
 assert.equal(invocations.length,POSTGRES_INTEGRATION_FILES.length);
 for(const [index,invocation] of invocations.entries()){
  assert.equal(invocation.node,process.execPath);
  assert.deepEqual(invocation.args,[
   '--test','--test-reporter=tap','--test-concurrency=1',
   'apps/api/test/'+POSTGRES_INTEGRATION_FILES[index]
  ]);
  assert.equal(invocation.opts.env.SMD_TEST_DATABASE_URL,env.SMD_TEST_DATABASE_URL);
 }
});

test('the process runner rejects a successful exit with skipped database tests',async()=>{
 const spawnImpl=()=>{
  const child=new EventEmitter();
  child.stdout=new EventEmitter();
  child.stderr=new EventEmitter();
  child.kill=()=>{};
  queueMicrotask(()=>{
   child.stdout.emit('data',Buffer.from(tap({pass:7,skipped:1})));
   child.emit('close',0,null);
  });
  return child;
 };
 await assert.rejects(runPostgresAcceptance({
  env:{SMD_TEST_DATABASE_URL:'postgres://localhost/smd_erp_test'},
  spawnImpl,probeImpl:acceptedProof
 }),/skipped=1/);
});

test('one skipped or empty pinned PostgreSQL file stops the entire release gate',async()=>{
 for(const faulty of ['skipped','empty']){
  let calls=0;
  const spawnImpl=()=>{
   const index=calls++;
   const child=new EventEmitter();
   child.stdout=new EventEmitter();
   child.stderr=new EventEmitter();
   child.kill=()=>{};
   queueMicrotask(()=>{
    const out=index===2
     ?faulty==='skipped'?tap({tests:1,pass:0,skipped:1},POSTGRES_INTEGRATION_FILES[index]):
      tap({tests:0,pass:0},POSTGRES_INTEGRATION_FILES[index])
     :tap({tests:1,pass:1},POSTGRES_INTEGRATION_FILES[index]);
    child.stdout.emit('data',Buffer.from(out));
    child.emit('close',0,null);
   });
   return child;
  };
  await assert.rejects(runPostgresAcceptance({
   env:{SMD_TEST_DATABASE_URL:'postgres://localhost/smd_erp_test'},
   spawnImpl,probeImpl:acceptedProof
  }),/PostgreSQL suite.*NOT ACCEPTED/);
  assert.equal(calls,3,'Must not run later suites after a bad file');
 }
});


test('direct npm desktop:win must enforce the same strict acceptance gate before staging',async()=>{
 const pkg=JSON.parse(await readFile(new URL('../../../package.json',import.meta.url),'utf8'));
 assert.equal(pkg.scripts['test:postgres:acceptance'],
  'node scripts/verify-postgres-acceptance.mjs');
 assert.match(pkg.scripts['desktop:win'],
  /^npm run test:postgres:acceptance\s*&&\s*npm run desktop:stage\s*&&/);
});
