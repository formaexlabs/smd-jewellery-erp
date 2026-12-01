// Local-only PostgreSQL backup orchestration.
// The database dump is streamed directly into the encrypted SMD container;
// no plaintext .dump file is created on disk.
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {validateLocalDatabaseUrl} from './config.mjs';
import {decryptBackupStream,encryptBackupStream,validateBackupPassphrase} from './local-backup-format.mjs';

function childEnvironment(password){
 const env={
  PATH:process.env.PATH??process.env.Path??'',
  PGSSLMODE:'disable',
  PGCLIENTENCODING:'UTF8',
  LANG:'C',
  LC_ALL:'C'
 };
 if(typeof password==='string')env.PGPASSWORD=password;
 for(const name of ['SystemRoot','WINDIR','TEMP','TMP','USERPROFILE']){
  if(typeof process.env[name]==='string')env[name]=process.env[name];
 }
 return env;
}
function dumpArguments(url){
 return [
  '--host='+url.hostname,
  '--port='+(url.port||'5432'),
  '--username='+decodeURIComponent(url.username),
  '--dbname='+decodeURIComponent(url.pathname.slice(1)),
  '--format=custom','--no-owner','--no-acl','--no-password','--file=-'
 ];
}
function completionOf(child,executable,getStderr,isAborting){
 return new Promise((resolve,reject)=>{
  child.once('error',error=>{
   if(isAborting())return resolve({aborted:true});
   reject(Error('PostgreSQL '+executable+' could not start ('+
    String(error?.code||'unknown')+
    '). Install PostgreSQL client tools and ensure '+executable+' is on PATH.'));
  });
  child.once('close',(code,signal)=>{
   if(code===0)return resolve({exitCode:0});
   if(isAborting())return resolve({aborted:true});
   const detail=getStderr().replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,' ').trim();
   reject(Error('PostgreSQL '+executable+' failed ('+
    (Number.isInteger(code)?'exit '+code:'signal '+String(signal||'unknown'))+
    ')'+(detail?': '+detail.slice(-600):'')));
  });
 });
}

export async function createLocalPostgresBackup({
 databaseUrl,targetPath,passphrase,spawnImpl=spawn
}){
 validateBackupPassphrase(passphrase);
 const validated=validateLocalDatabaseUrl(databaseUrl);
 const url=new URL(validated);
 const args=dumpArguments(url);
 const child=spawnImpl('pg_dump',args,{
  stdio:['ignore','pipe','pipe'],windowsHide:true,
  env:childEnvironment(decodeURIComponent(url.password))
 });
 if(!child||!child.stdout||!child.stderr||typeof child.once!=='function')
  throw Error('PostgreSQL backup process could not be started');
 let stderr='';
 child.stderr.on('data',chunk=>{
  stderr=(stderr+Buffer.from(chunk).toString('utf8')).slice(-4096);
 });
 let aborting=false,processFailure=null;
 const completed=completionOf(child,'pg_dump',()=>stderr,()=>aborting).catch(error=>{
  processFailure=error;throw error;
 });
 // Mark the promise handled immediately. The stream pipeline may fail first.
 completed.catch(()=>{});
 try{
  return await encryptBackupStream(child.stdout,targetPath,passphrase,{
   validateComplete:()=>completed
  });
 }catch(error){
  aborting=true;
  if(!child.killed)child.kill();
  await completed.catch(()=>{});
  throw processFailure||error;
 }
}

export async function verifyLocalPostgresBackup({
 backupPath,passphrase,spawnImpl=spawn
}){
 validateBackupPassphrase(passphrase);
 const child=spawnImpl('pg_restore',['--list'],{
  stdio:['pipe','pipe','pipe'],windowsHide:true,
  env:childEnvironment()
 });
 if(!child||!child.stdin||!child.stdout||!child.stderr||
    typeof child.once!=='function')
  throw Error('PostgreSQL archive verifier could not be started');
 let stderr='',entries=0;
 child.stderr.on('data',chunk=>{
  stderr=(stderr+Buffer.from(chunk).toString('utf8')).slice(-4096);
 });
 const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
 const outputComplete=new Promise(resolve=>lines.once('close',resolve));
 lines.on('line',line=>{
  const value=line.trim();
  if(value&&!value.startsWith(';'))entries++;
 });
 let aborting=false,processFailure=null;
 const completed=completionOf(child,'pg_restore',()=>stderr,()=>aborting).catch(error=>{
  processFailure=error;throw error;
 });
 completed.catch(()=>{});
 try{
  const archive=await decryptBackupStream(backupPath,passphrase,child.stdin,{
   validateComplete:async()=>{await completed;await outputComplete;}
  });
  if(entries===0)throw Error('PostgreSQL archive contains no restorable objects');
  return {verified:true,entries,sourceBytes:archive.sourceBytes,format:archive.format};
 }catch(error){
  aborting=true;
  if(!child.killed)child.kill();
  await completed.catch(()=>{});
  throw processFailure||error;
 }finally{lines.close();}
}
