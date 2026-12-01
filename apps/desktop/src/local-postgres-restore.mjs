// Restore only into a fresh, isolated PostgreSQL database.
// The source database is never passed to pg_restore and is never dropped.
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {validateLocalDatabaseUrl,validateLocalPostgresAdminUrl} from './config.mjs';
import {decryptBackupStream,validateBackupPassphrase} from './local-backup-format.mjs';
import {verifyLocalPostgresBackup} from './local-postgres-backup.mjs';
import {verifyCoreLocalSchema} from './schema-preflight.mjs';

function childEnvironment(password){
 const env={
  PATH:process.env.PATH??process.env.Path??'',
  PGSSLMODE:'disable',
  PGCLIENTENCODING:'UTF8',
  LANG:'C',
  LC_ALL:'C'
 };
 if(typeof password==='string')env.PGPASSWORD=password;
 for(const name of ['SystemRoot','WINDIR','TEMP','TMP','USERPROFILE','PATHEXT']){
  if(typeof process.env[name]==='string')env[name]=process.env[name];
 }
 return env;
}
function quoteIdentifier(value){
 if(typeof value!=='string'||!value||value.includes('\0'))
  throw Error('Invalid PostgreSQL role or database identifier');
 return '"'+value.replace(/"/g,'""')+'"';
}
function restoreArguments(url){
 return [
  '--host='+url.hostname,
  '--port='+(url.port||'5432'),
  '--username='+decodeURIComponent(url.username),
  '--dbname='+decodeURIComponent(url.pathname.slice(1)),
  '--no-owner','--no-acl','--no-password','--exit-on-error',
  '--single-transaction'
 ];
}
function completionOf(child,getStderr,isAborting){
 return new Promise((resolve,reject)=>{
  child.once('error',error=>{
   if(isAborting())return resolve({aborted:true});
   reject(Error('PostgreSQL pg_restore could not start ('+
    String(error?.code||'unknown')+
    '). Install PostgreSQL client tools and ensure pg_restore is on PATH.'));
  });
  child.once('close',(code,signal)=>{
   if(code===0)return resolve({exitCode:0});
   if(isAborting())return resolve({aborted:true});
   const detail=getStderr().replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,' ').trim();
   reject(Error('PostgreSQL pg_restore failed ('+
    (Number.isInteger(code)?'exit '+code:'signal '+String(signal||'unknown'))+
    ')'+(detail?': '+detail.slice(-600):'')));
  });
 });
}
function sameEndpoint(a,b){
 return a.hostname===b.hostname&&(a.port||'5432')===(b.port||'5432');
}

/**
 * Restore a verified encrypted archive into a newly-created staging database.
 *
 * adminDatabaseUrl must connect to the local maintenance database "postgres".
 * applicationDatabaseUrl supplies a separate, non-superuser LOGIN role that
 * will own the new database and all restored objects. The admin role must be
 * allowed to create databases and assign ownership to that application role.
 *
 * Dependencies are injectable so this safety boundary can be unit-tested
 * without a running PostgreSQL server. No option permits a source DB target.
 */
export async function restoreLocalPostgresBackup({
 adminDatabaseUrl,applicationDatabaseUrl,backupPath,passphrase,
 spawnImpl=spawn,pgModule,verifyBackup=verifyLocalPostgresBackup,
 decryptStream=decryptBackupStream,verifySchema=verifyCoreLocalSchema
}){
 validateBackupPassphrase(passphrase);
 const adminValue=validateLocalPostgresAdminUrl(adminDatabaseUrl);
 const appValue=validateLocalDatabaseUrl(applicationDatabaseUrl);
 const adminUrl=new URL(adminValue),appUrl=new URL(appValue);
 if(!sameEndpoint(adminUrl,appUrl))
  throw Error('Administrator and application connections must use the same local PostgreSQL host and port');
 const archive=await verifyBackup({backupPath,passphrase,spawnImpl});
 if(!archive?.verified||archive.format!=='SMDERP01'||
    !Number.isSafeInteger(archive.entries)||archive.entries<1||
    !Number.isSafeInteger(archive.sourceBytes)||archive.sourceBytes<1)
  throw Error('Encrypted backup archive was not verified');

 const pg=pgModule??await import('pg');
 if(typeof pg.Client!=='function'||typeof pg.Pool!=='function')
  throw Error('PostgreSQL client library is unavailable');
 const admin=new pg.Client({
  connectionString:adminValue,connectionTimeoutMillis:5000,
  statement_timeout:10000,application_name:'SMD local restore staging'
 });
 let connected=false,created=false,pool=null;
 const databaseName='smd_restore_stage_'+randomUUID().replace(/-/g,'');
 const appRole=decodeURIComponent(appUrl.username);
 const targetUrl=new URL(appValue);
 targetUrl.pathname='/'+databaseName;
 try{
  await admin.connect();connected=true;
  const version=await admin.query('SHOW server_version_num');
  const versionNumber=Number(version.rows?.[0]?.server_version_num);
  if(!Number.isSafeInteger(versionNumber)||versionNumber<160000)
   throw Error('SMD restore requires PostgreSQL 16 or later');

  const access=await admin.query(`SELECT admin.rolsuper AS admin_superuser,
    admin.rolcreatedb AS admin_createdb,app.rolname AS app_role,
    app.rolcanlogin AS app_can_login,app.rolsuper AS app_superuser,
    (admin.rolsuper OR pg_catalog.pg_has_role(current_user,app.oid,'MEMBER'))
      AS can_assign_owner
    FROM pg_catalog.pg_roles admin
    JOIN pg_catalog.pg_roles app ON app.rolname=$1
    WHERE admin.rolname=current_user`,[appRole]);
  const role=access.rows?.[0];
  if(!role?.app_role||role.app_can_login!==true||role.app_superuser===true)
   throw Error('Use an existing, non-superuser PostgreSQL LOGIN role for the restored SMD application');
  if(role.admin_superuser!==true&&role.admin_createdb!==true)
   throw Error('The local maintenance account needs CREATEDB permission');
  if(role.admin_superuser!==true&&role.can_assign_owner!==true)
   throw Error('The maintenance account cannot assign the staging database to the application role');

  const exists=await admin.query(
   'SELECT 1 FROM pg_catalog.pg_database WHERE datname=$1',[databaseName]);
  if(exists.rowCount||exists.rows?.length)
   throw Error('A staging database name collision occurred; no existing database was changed');

  try{
   await admin.query('CREATE DATABASE '+quoteIdentifier(databaseName)+
    ' OWNER '+quoteIdentifier(role.app_role)+
    " TEMPLATE template0 ENCODING 'UTF8'");
   created=true;
  }catch(error){
   throw Error('Staging database creation was not confirmed. Check whether '+
    databaseName+' exists before retrying. '+String(error?.message||error));
  }

  const child=spawnImpl('pg_restore',restoreArguments(targetUrl),{
   stdio:['pipe','ignore','pipe'],windowsHide:true,
   env:childEnvironment(decodeURIComponent(targetUrl.password))
  });
  if(!child||!child.stdin||!child.stderr||typeof child.once!=='function')
   throw Error('PostgreSQL restore process could not be started');
  let stderr='';
  child.stderr.on('data',chunk=>{
   stderr=(stderr+Buffer.from(chunk).toString('utf8')).slice(-4096);
  });
  let aborting=false,processFailure=null;
  const completed=completionOf(child,()=>stderr,()=>aborting).catch(error=>{
   processFailure=error;throw error;
  });
  completed.catch(()=>{});
  try{
   const restored=await decryptStream(backupPath,passphrase,child.stdin,{
    validateComplete:()=>completed
   });
   if(restored?.format!=='SMDERP01'||!Number.isSafeInteger(restored.sourceBytes)||restored.sourceBytes<1)
    throw Error('Decrypted restore stream did not pass the SMD backup format check');
   pool=new pg.Pool({
    connectionString:targetUrl.toString(),max:1,
    connectionTimeoutMillis:5000,statement_timeout:15000,
    application_name:'SMD restored database preflight'
   });
   const schema=await verifySchema(pool);
   await pool.end();pool=null;
   return {
    staged:true,databaseName,databaseUrl:targetUrl.toString(),
    entries:archive.entries,sourceBytes:restored.sourceBytes,
    format:restored.format,schema
   };
  }catch(error){
   aborting=true;
   if(!child.killed)child.kill();
   await completed.catch(()=>{});
   throw processFailure||error;
  }finally{
   if(pool){await pool.end().catch(()=>{});pool=null;}
  }
 }catch(error){
  if(created&&connected){
   try{
    await admin.query('DROP DATABASE '+quoteIdentifier(databaseName));
   }catch(cleanupError){
    throw Error('Restore failed and staging database cleanup also failed. Do not use staging database '+
     databaseName+'. Original error: '+String(error?.message||error)+
     '. Cleanup error: '+String(cleanupError?.message||cleanupError));
   }
  }
  throw error;
 }finally{
  if(connected)await admin.end().catch(()=>{});
 }
}
/**
 * Discard only an unactivated SMD staging database. The generated name,
 * expected owner, loopback endpoint and inactive connection are all checked
 * by the caller and this function. No source/previous database is accepted.
 */
export async function discardLocalPostgresRestore({
 adminDatabaseUrl,stagedDatabaseUrl,pgModule
}){
 const adminValue=validateLocalPostgresAdminUrl(adminDatabaseUrl);
 const stagedValue=validateLocalDatabaseUrl(stagedDatabaseUrl);
 const adminUrl=new URL(adminValue),stagedUrl=new URL(stagedValue);
 if(!sameEndpoint(adminUrl,stagedUrl))
  throw Error('Administrator and staging connections must use the same local PostgreSQL host and port');
 const databaseName=decodeURIComponent(stagedUrl.pathname.slice(1));
 if(!/^smd_restore_stage_[0-9a-f]{32}$/.test(databaseName))
  throw Error('Only a generated SMD staging database can be discarded');
 const appRole=decodeURIComponent(stagedUrl.username);
 const pg=pgModule??await import('pg');
 if(typeof pg.Client!=='function')throw Error('PostgreSQL client library is unavailable');
 const admin=new pg.Client({
  connectionString:adminValue,connectionTimeoutMillis:5000,
  statement_timeout:10000,application_name:'SMD discard unused restore staging'
 });
 let connected=false;
 try{
  await admin.connect();connected=true;
  const found=await admin.query(`SELECT d.datname,
   pg_catalog.pg_get_userbyid(d.datdba) AS owner
   FROM pg_catalog.pg_database d WHERE d.datname=$1`,[databaseName]);
  const row=found.rows?.[0];
  if(!row)return {discarded:false,missing:true,databaseName};
  if(row.owner!==appRole)
   throw Error('Staging database owner does not match the saved SMD application role; it was not dropped');
  const access=await admin.query(`SELECT admin.rolsuper AS admin_superuser,
   pg_catalog.pg_has_role(current_user,app.oid,'MEMBER') AS can_drop
   FROM pg_catalog.pg_roles admin
   JOIN pg_catalog.pg_roles app ON app.rolname=$1
   WHERE admin.rolname=current_user`,[appRole]);
  const permission=access.rows?.[0];
  if(permission?.admin_superuser!==true&&permission?.can_drop!==true)
   throw Error('The maintenance account cannot drop this staging database');
  await admin.query('DROP DATABASE '+quoteIdentifier(databaseName));
  return {discarded:true,missing:false,databaseName};
 }finally{
  if(connected)await admin.end().catch(()=>{});
 }
}

