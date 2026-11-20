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
 // Every subprocess runs EXACTLY one pinned file. Requiring at least one
 // real test prevents a missing, empty, or silently disabled file from
 // inheriting success from unrelated integration files.
 if(exitCode!==0||tests<1||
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
 // Node's TAP reporter shows test names, not necessarily the source
 // filename. A combined test process cannot prove that all seven pinned
 // files actually executed if six files happen to contain >=7 tests.
 // Run each pinned file separately and reject an empty/skipped result.
 let total=0,verifiedSuites=0;
 for(const name of POSTGRES_INTEGRATION_FILES){
  const file='apps/api/test/'+name;
  const raw=await new Promise((resolve,reject)=>{
   let settled=false;
   const stopWith=error=>{
    if(settled)return;
    settled=true;
    try{child.kill();}catch{}
    reject(error);
   };
   let child;
   try{
    child=spawnImpl(process.execPath,[
     '--test','--test-reporter=tap','--test-concurrency=1',file
    ],{cwd:root,env:{...env,SMD_TEST_DATABASE_URL:url},
      windowsHide:true,timeout:timeoutMs});
   }catch(error){reject(Error('PostgreSQL test process could not start'));return;}
   let output='',size=0;
   const collect=chunk=>{
    size+=chunk.length;
    if(size>2*1024*1024){
     stopWith(Error('PostgreSQL test output exceeded safe size'));
     return;
    }
    if(!settled)output+=chunk.toString('utf8');
   };
   child.stdout.on('data',collect);
   child.stderr.on('data',collect);
   child.once('error',()=>stopWith(Error('PostgreSQL test process failed')));
   child.once('close',(code,signal)=>{
    if(settled)return;
    settled=true;
    if(signal||!Number.isInteger(code))
     reject(Error('PostgreSQL tests terminated before completion'));
    else resolve({output,exitCode:code});
   });
  });
  try{
   const result=assertPostgresTapAccepted(raw.output,raw.exitCode);
   total+=result.total;
   verifiedSuites++;
  }catch(error){
   // Never print TAP output: a database client may include connection
   // metadata or credentials in a rejected query's stack trace.
   throw Error('PostgreSQL suite '+name+' NOT ACCEPTED: '+error.message);
  }
 }
 return Object.freeze({
  database:'smd_erp_test',total,passed:total,failed:0,skipped:0,
  cancelled:0,verifiedSuites,disposableOnly:true
 });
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
