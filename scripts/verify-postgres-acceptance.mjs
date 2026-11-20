// Strict, explicit PostgreSQL acceptance. Never treats SKIPPED as PASS.
// Runs ONLY against the independently guarded local disposable smd_erp_test.
import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertDisposableDatabaseUrl} from '../apps/api/test/helpers/test-database-url.mjs';

export const POSTGRES_INTEGRATION_FILES=Object.freeze([
 'bootstrap-lock.integration.test.mjs',
 'cloud-stock-outbox.integration.test.mjs',
 'inventory.integration.test.mjs',
 'isolated-local-ledger.integration.test.mjs',
 'manufacturing.integration.test.mjs',
 'materials.integration.test.mjs',
 'stones.integration.test.mjs'
]);

export function assertPostgresTapAccepted(tap,exitCode){
 if(typeof tap!=='string'||!Number.isInteger(exitCode))
  throw Error('Missing PostgreSQL test process result');
 const numbers=new Map();
 for(const [,name,value] of tap.matchAll(/^# (tests|pass|fail|cancelled|skipped|todo) ([0-9]+)\s*$/gm)){
  if(numbers.has(name))throw Error('Duplicated PostgreSQL TAP summary: '+name);
  numbers.set(name,Number(value));
 }
 for(const name of ['tests','pass','fail','cancelled','skipped','todo'])
  if(!numbers.has(name))throw Error('Missing PostgreSQL TAP summary: '+name);
 const tests=numbers.get('tests');
 if(exitCode!==0||tests<POSTGRES_INTEGRATION_FILES.length||
    numbers.get('pass')!==tests||numbers.get('fail')!==0||
    numbers.get('cancelled')!==0||numbers.get('skipped')!==0||
    numbers.get('todo')!==0)
  throw Error('PostgreSQL acceptance FAILED: '+
   [...numbers.entries()].map(([k,v])=>k+'='+v).join(' ')+
   ' exit='+exitCode+'. No skipped/failed/incomplete test is acceptable.');
 return Object.freeze({
  database:'smd_erp_test',total:tests,passed:tests,
  failed:0,skipped:0,cancelled:0,disposableOnly:true
 });
}

export async function runPostgresAcceptance({
 env=process.env,spawnImpl=spawn,timeoutMs=180000
}={}){
 const url=assertDisposableDatabaseUrl(env.SMD_TEST_DATABASE_URL);
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>300000)
  throw Error('Invalid PostgreSQL integration timeout');
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
 const files=POSTGRES_INTEGRATION_FILES.map(name=>
  'apps/api/test/'+name);
 const raw=await new Promise((resolve,reject)=>{
  const child=spawnImpl(process.execPath,[
   '--test','--test-reporter=tap','--test-concurrency=1',...files
  ],{cwd:root,env:{...env,SMD_TEST_DATABASE_URL:url},
    windowsHide:true,timeout:timeoutMs});
  let output='',size=0;
  const collect=chunk=>{
   size+=chunk.length;
   if(size>2*1024*1024){
    child.kill();reject(Error('PostgreSQL test output exceeded safe size'));
    return;
   }
   output+=chunk.toString('utf8');
  };
  child.stdout.on('data',collect);
  child.stderr.on('data',collect);
  child.once('error',reject);
  child.once('close',(code,signal)=>{
   if(signal||!Number.isInteger(code))
    reject(Error('PostgreSQL tests terminated before completion'));
   else resolve({output,exitCode:code});
  });
 });
 try{return assertPostgresTapAccepted(raw.output,raw.exitCode);}
 catch(error){
  // A test failure might expose a connection string or credentials in
  // stack traces. Never print raw test output to the acceptance console.
  throw Error(error.message);
 }
}
if(process.argv[1]&&
 path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 runPostgresAcceptance().then(
  result=>console.log('SMD PostgreSQL integration ACCEPTED:',JSON.stringify(result))
 ).catch(error=>{
  console.error('SMD PostgreSQL integration NOT ACCEPTED:',error.message);
  process.exitCode=1;
 });
}
