import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Client} from 'pg';
import {createLocalPostgresBackup,verifyLocalPostgresBackup} from '../../desktop/src/local-postgres-backup.mjs';
import {decryptBackupStream} from '../../desktop/src/local-backup-format.mjs';

const adminUrl=process.env.SMD_BACKUP_ACCEPTANCE_ADMIN_URL;
function parseDisposableAdminUrl(value){
 if(typeof value!=='string'||value.length>2048)
  throw Error('Set SMD_BACKUP_ACCEPTANCE_ADMIN_URL to a local disposable PostgreSQL admin URL');
 const url=new URL(value);
 if(!['postgres:','postgresql:'].includes(url.protocol)||
    !['127.0.0.1','localhost'].includes(url.hostname)||
    !url.username||!url.password||url.search||url.hash||
    decodeURIComponent(url.pathname.slice(1))!=='postgres')
  throw Error('Backup acceptance requires a loopback PostgreSQL admin URL connected to the postgres maintenance database');
 const username=decodeURIComponent(url.username);
 if(!/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(username))
  throw Error('The disposable PostgreSQL admin role name is not supported');
 return {url,username};
}
function withDatabase(base,name){
 const url=new URL(base);url.pathname='/'+name;return url.toString();
}
function quoteIdentifier(value){return '"'+value.replaceAll('"','""')+'"';}
function childEnvironment(url){
 const env={
  PATH:process.env.PATH??process.env.Path??'',
  PGPASSWORD:decodeURIComponent(url.password),
  PGSSLMODE:'disable',PGCLIENTENCODING:'UTF8',LANG:'C',LC_ALL:'C'
 };
 for(const name of ['SystemRoot','WINDIR','TEMP','TMP','USERPROFILE'])
  if(typeof process.env[name]==='string')env[name]=process.env[name];
 return env;
}
async function restoreToIsolatedDatabase(backupPath,passphrase,targetUrl){
 const url=new URL(targetUrl);
 const args=[
  '--host='+url.hostname,'--port='+(url.port||'5432'),
  '--username='+decodeURIComponent(url.username),
  '--dbname='+decodeURIComponent(url.pathname.slice(1)),
  '--no-owner','--no-acl','--no-password',
  '--exit-on-error','--single-transaction'
 ];
 const child=spawn('pg_restore',args,{
  stdio:['pipe','ignore','pipe'],windowsHide:true,env:childEnvironment(url)
 });
 let stderr='';
 child.stderr.on('data',chunk=>{stderr=(stderr+chunk.toString('utf8')).slice(-4096);});
 let aborting=false,processFailure=null;
 const completed=new Promise((resolve,reject)=>{
  child.once('error',error=>reject(Error('pg_restore could not start: '+String(error?.code||'unknown'))));
  child.once('close',(code,signal)=>{
   if(code===0)return resolve();
   if(aborting)return resolve();
   reject(Error('Isolated pg_restore failed ('+
    (Number.isInteger(code)?'exit '+code:'signal '+String(signal||'unknown'))+
    '): '+stderr.trim().slice(-600)));
  });
 }).catch(error=>{processFailure=error;throw error;});
 completed.catch(()=>{});
 try{
  return await decryptBackupStream(backupPath,passphrase,child.stdin,{
   validateComplete:()=>completed
  });
 }catch(error){
  aborting=true;
  if(!child.killed)child.kill();
  await completed.catch(()=>{});
  throw processFailure||error;
 }
}

if(!adminUrl||process.env.SMD_TEST_MODE!=='1'){
 test('local encrypted backup/restore acceptance requires explicit disposable database opt-in',{
  skip:'Set SMD_TEST_MODE=1 and SMD_BACKUP_ACCEPTANCE_ADMIN_URL to a loopback postgres admin URL'
 },()=>{});
}else{
 test('local PostgreSQL backup verifies and restores into a separate empty database without altering source',async()=>{
  const {url:parsedAdmin,username}=parseDisposableAdminUrl(adminUrl);
  const admin=new Client({connectionString:parsedAdmin.toString()});
  const suffix=randomUUID().replaceAll('-','');
  const sourceName='smd_backup_acceptance_src_'+suffix;
  const targetName='smd_backup_acceptance_restore_'+suffix;
  const sourceUrl=withDatabase(parsedAdmin,sourceName);
  const targetUrl=withDatabase(parsedAdmin,targetName);
  const directory=await mkdtemp(join(tmpdir(),'smd-backup-restore-'));
  const backupPath=join(directory,'acceptance.smdbackup');
  const phrase='Disposable SMD backup acceptance phrase '+suffix;
  let adminConnected=false,sourceCreated=false,targetCreated=false;
  let sourceClient=null,targetClient=null;
  try{
   await admin.connect();adminConnected=true;
   const server=await admin.query("SELECT current_setting('server_version_num')::int AS version");
   assert.ok(Number(server.rows[0].version)>=160000,'PostgreSQL 16 or newer is required');
   await admin.query('CREATE DATABASE '+quoteIdentifier(sourceName)+' OWNER '+quoteIdentifier(username));
   sourceCreated=true;
   sourceClient=new Client({connectionString:sourceUrl});
   await sourceClient.connect();
   await sourceClient.query(`CREATE TABLE backup_acceptance_ledger(
    id uuid PRIMARY KEY,organisation_id uuid NOT NULL,metal text NOT NULL,
    gross numeric(20,4) NOT NULL,deduction numeric(20,4) NOT NULL,
    net numeric(20,4) NOT NULL,fine numeric(20,4) NOT NULL
   )`);
   await sourceClient.query(`INSERT INTO backup_acceptance_ledger
    (id,organisation_id,metal,gross,deduction,net,fine) VALUES
    ($1,$2,'GOLD',10.0000,0.1000,9.9000,9.0834),
    ($3,$2,'SILVER',20.0000,0.2000,19.8000,19.8000)`,
    [randomUUID(),'11111111-1111-4111-8111-111111111111',randomUUID()]);
   const before=await sourceClient.query(`SELECT count(*)::int AS rows,
    sum(gross)::text AS gross,sum(deduction)::text AS deduction,
    sum(net)::text AS net,sum(fine)::text AS fine
    FROM backup_acceptance_ledger`);
   const metalBefore=await sourceClient.query(`SELECT metal,count(*)::int AS rows,
    sum(gross)::text AS gross,sum(deduction)::text AS deduction,
    sum(net)::text AS net,sum(fine)::text AS fine
    FROM backup_acceptance_ledger GROUP BY metal ORDER BY metal`);
   assert.deepEqual(before.rows[0],{
    rows:2,gross:'30.0000',deduction:'0.3000',net:'29.7000',fine:'28.8834'
   });
   assert.deepEqual(metalBefore.rows,[
    {metal:'GOLD',rows:1,gross:'10.0000',deduction:'0.1000',net:'9.9000',fine:'9.0834'},
    {metal:'SILVER',rows:1,gross:'20.0000',deduction:'0.2000',net:'19.8000',fine:'19.8000'}
   ]);
   await sourceClient.end();sourceClient=null;

   const created=await createLocalPostgresBackup({
    databaseUrl:sourceUrl,targetPath:backupPath,passphrase:phrase
   });
   assert.ok(created.bytes>0);
   assert.equal(created.format,'SMDERP01');
   const verified=await verifyLocalPostgresBackup({backupPath,passphrase:phrase});
   assert.equal(verified.verified,true);
   assert.ok(verified.entries>0);
   await assert.rejects(
    verifyLocalPostgresBackup({backupPath,passphrase:'incorrect acceptance phrase'}),
    /authenticate|Unsupported state/i
   );
   assert.deepEqual(await readdir(directory),['acceptance.smdbackup'],
    'the source dump must not be written as a plaintext temporary file');

   await admin.query('CREATE DATABASE '+quoteIdentifier(targetName)+' OWNER '+quoteIdentifier(username));
   targetCreated=true;
   await restoreToIsolatedDatabase(backupPath,phrase,targetUrl);
   targetClient=new Client({connectionString:targetUrl});
   await targetClient.connect();
   const after=await targetClient.query(`SELECT count(*)::int AS rows,
    sum(gross)::text AS gross,sum(deduction)::text AS deduction,
    sum(net)::text AS net,sum(fine)::text AS fine
    FROM backup_acceptance_ledger`);
   const metalAfter=await targetClient.query(`SELECT metal,count(*)::int AS rows,
    sum(gross)::text AS gross,sum(deduction)::text AS deduction,
    sum(net)::text AS net,sum(fine)::text AS fine
    FROM backup_acceptance_ledger GROUP BY metal ORDER BY metal`);
   assert.deepEqual(after.rows[0],before.rows[0]);
   assert.deepEqual(metalAfter.rows,metalBefore.rows);
   await targetClient.end();targetClient=null;

   sourceClient=new Client({connectionString:sourceUrl});
   await sourceClient.connect();
   const sourceAfter=await sourceClient.query(`SELECT count(*)::int AS rows,
    sum(gross)::text AS gross,sum(deduction)::text AS deduction,
    sum(net)::text AS net,sum(fine)::text AS fine
    FROM backup_acceptance_ledger`);
   assert.deepEqual(sourceAfter.rows[0],before.rows[0],
    'the original source database must remain unchanged');
   await sourceClient.end();sourceClient=null;
  }finally{
   let cleanupError=null;
   if(sourceClient)await sourceClient.end().catch(error=>{cleanupError??=error;});
   if(targetClient)await targetClient.end().catch(error=>{cleanupError??=error;});
   if(adminConnected&&targetCreated)
    await admin.query('DROP DATABASE IF EXISTS '+quoteIdentifier(targetName)+' WITH (FORCE)').catch(error=>{cleanupError??=error;});
   if(adminConnected&&sourceCreated)
    await admin.query('DROP DATABASE IF EXISTS '+quoteIdentifier(sourceName)+' WITH (FORCE)').catch(error=>{cleanupError??=error;});
   if(adminConnected)await admin.end().catch(error=>{cleanupError??=error;});
   await rm(directory,{recursive:true,force:true}).catch(error=>{cleanupError??=error;});
   if(cleanupError)throw Error('Disposable backup acceptance cleanup failed: '+cleanupError.message);
  }
 });
}
