import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Client,Pool} from 'pg';
import {createLocalPostgresBackup} from '../src/local-postgres-backup.mjs';
import {restoreLocalPostgresBackup} from '../src/local-postgres-restore.mjs';
import {validateLocalDatabaseUrl,validateLocalPostgresAdminUrl} from '../src/config.mjs';

const adminInput=process.env.SMD_BACKUP_ACCEPTANCE_ADMIN_URL;
const appInput=process.env.SMD_BACKUP_ACCEPTANCE_APP_URL;
const enabled=process.env.SMD_TEST_MODE==='1'&&!!adminInput&&!!appInput;

function quoteIdentifier(value){
 if(typeof value!=='string'||!value||value.includes('\0'))throw Error('Invalid disposable database identifier');
 return '"'+value.replace(/"/g,'""')+'"';
}
function withDatabase(base,name){
 const url=new URL(base);url.pathname='/'+name;return url.toString();
}
function sumQuery(){
 return `SELECT count(*)::int AS rows,
  sum(gross)::text AS gross,sum(deduction)::text AS deduction,
  sum(net)::text AS net,sum(fine)::text AS fine
  FROM restore_acceptance_ledger`;
}
async function compareRows(pool){
 const total=await pool.query(sumQuery());
 const byMetal=await pool.query(`SELECT metal,count(*)::int AS rows,
  sum(gross)::text AS gross,sum(deduction)::text AS deduction,
  sum(net)::text AS net,sum(fine)::text AS fine
  FROM restore_acceptance_ledger GROUP BY metal ORDER BY metal`);
 return {total:total.rows[0],byMetal:byMetal.rows};
}

if(!enabled){
 test('real staged PostgreSQL restore requires explicit disposable database opt-in',{
  skip:'Set SMD_TEST_MODE=1 plus loopback SMD_BACKUP_ACCEPTANCE_ADMIN_URL and SMD_BACKUP_ACCEPTANCE_APP_URL'
 },()=>{});
}else{
 test('encrypted backup restores to a separate non-superuser-owned database without changing its source',async()=>{
  const adminUrl=validateLocalPostgresAdminUrl(adminInput);
  const appUrl=validateLocalDatabaseUrl(appInput);
  const adminEndpoint=new URL(adminUrl),appEndpoint=new URL(appUrl);
  assert.equal(adminEndpoint.hostname,appEndpoint.hostname,'admin and app URLs must use the same local host');
  assert.equal(adminEndpoint.port||'5432',appEndpoint.port||'5432','admin and app URLs must use the same PostgreSQL port');

  const admin=new Client({connectionString:adminUrl});
  const suffix=randomUUID().replace(/-/g,'');
  const sourceName='smd_restore_accept_src_'+suffix;
  const sourceUrl=withDatabase(adminUrl,sourceName);
  const directory=await mkdtemp(path.join(tmpdir(),'smd-staged-restore-'));
  const backupPath=path.join(directory,'acceptance.smdbackup');
  const phrase='Disposable staged restore acceptance phrase '+suffix;
  let adminConnected=false,sourceCreated=false,stagingName=null;
  let sourceClient=null,stagingPool=null;
  try{
   await admin.connect();adminConnected=true;
   const version=await admin.query("SELECT current_setting('server_version_num')::int AS version");
   assert.ok(Number(version.rows[0].version)>=160000,'PostgreSQL 16 or later is required');
   await admin.query('CREATE DATABASE '+quoteIdentifier(sourceName)+
    ' OWNER '+quoteIdentifier(decodeURIComponent(adminEndpoint.username)));
   sourceCreated=true;

   sourceClient=new Client({connectionString:sourceUrl});
   await sourceClient.connect();
   await sourceClient.query(`CREATE TABLE restore_acceptance_ledger(
    id uuid PRIMARY KEY,metal text NOT NULL,
    gross numeric(20,4) NOT NULL,deduction numeric(20,4) NOT NULL,
    net numeric(20,4) NOT NULL,fine numeric(20,4) NOT NULL
   )`);
   await sourceClient.query(`INSERT INTO restore_acceptance_ledger
    (id,metal,gross,deduction,net,fine) VALUES
    ($1,'GOLD',10.0000,0.1000,9.9000,9.0834),
    ($2,'SILVER',20.0000,0.2000,19.8000,19.8000),
    ($3,'GOLD',5.5000,0.0500,5.4500,5.0000)`,
    [randomUUID(),randomUUID(),randomUUID()]);
   const before=await compareRows(sourceClient);
   assert.deepEqual(before,{
    total:{rows:3,gross:'35.5000',deduction:'0.3500',net:'35.1500',fine:'33.8834'},
    byMetal:[
     {metal:'GOLD',rows:2,gross:'15.5000',deduction:'0.1500',net:'15.3500',fine:'14.0834'},
     {metal:'SILVER',rows:1,gross:'20.0000',deduction:'0.2000',net:'19.8000',fine:'19.8000'}
    ]
   });
   await sourceClient.end();sourceClient=null;

   const created=await createLocalPostgresBackup({
    databaseUrl:sourceUrl,targetPath:backupPath,passphrase:phrase
   });
   assert.equal(created.format,'SMDERP01');
   assert.ok(created.bytes>0);

   const restored=await restoreLocalPostgresBackup({
    adminDatabaseUrl:adminUrl,applicationDatabaseUrl:appUrl,
    backupPath,passphrase:phrase,
    verifySchema:async pool=>{
     const count=await pool.query('SELECT count(*)::int AS rows FROM restore_acceptance_ledger');
     assert.equal(count.rows[0].rows,3);
     return {acceptanceSchemaReady:true,rows:3};
    }
   });
   stagingName=restored.databaseName;
   assert.match(stagingName,/^smd_restore_stage_[0-9a-f]{32}$/);
   assert.equal(restored.schema.acceptanceSchemaReady,true);

   const stagingUrl=withDatabase(appUrl,stagingName);
   stagingPool=new Pool({connectionString:stagingUrl,max:1,connectionTimeoutMillis:5000});
   const after=await compareRows(stagingPool);
   assert.deepEqual(after,before,'restored metal aggregates must match exactly');
   await stagingPool.end();stagingPool=null;

   sourceClient=new Client({connectionString:sourceUrl});
   await sourceClient.connect();
   const sourceAfter=await compareRows(sourceClient);
   assert.deepEqual(sourceAfter,before,'the original source database must remain unchanged');
   await sourceClient.end();sourceClient=null;
  }finally{
   let cleanupError=null;
   if(sourceClient)await sourceClient.end().catch(error=>{cleanupError??=error;});
   if(stagingPool)await stagingPool.end().catch(error=>{cleanupError??=error;});
   if(adminConnected&&stagingName)
    await admin.query('DROP DATABASE IF EXISTS '+quoteIdentifier(stagingName)+' WITH (FORCE)').catch(error=>{cleanupError??=error;});
   if(adminConnected&&sourceCreated)
    await admin.query('DROP DATABASE IF EXISTS '+quoteIdentifier(sourceName)+' WITH (FORCE)').catch(error=>{cleanupError??=error;});
   if(adminConnected)await admin.end().catch(error=>{cleanupError??=error;});
   await rm(directory,{recursive:true,force:true}).catch(error=>{cleanupError??=error;});
   if(cleanupError)throw Error('Staged restore acceptance cleanup failed: '+String(cleanupError.message||cleanupError));
  }
 });
}
