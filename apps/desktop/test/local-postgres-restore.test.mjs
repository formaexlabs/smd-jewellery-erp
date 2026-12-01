import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {restoreLocalPostgresBackup,discardLocalPostgresRestore} from '../src/local-postgres-restore.mjs';

const phrase='SMD local restore acceptance phrase — owner copy';
const adminUrl='postgresql://restore_admin:admin%3Asecret@127.0.0.1:5432/postgres';
const appUrl='postgresql://smd_app:app%3Asecret@127.0.0.1:5432/smd_erp';

class RestoreChild extends EventEmitter{
 constructor({exitCode=0,stderr=''}={}){
  super();this.stdin=new PassThrough();this.stderr=new PassThrough();
  this.killed=false;this.received=Buffer.alloc(0);this.closed=false;
  this.stdin.on('data',chunk=>{this.received=Buffer.concat([this.received,chunk]);});
  this.stdin.on('finish',()=>{
   if(stderr)this.stderr.write(stderr);
   this.stderr.end();this.closed=true;this.emit('close',exitCode,null);
  });
 }
 kill(){
  if(this.killed||this.closed)return false;
  this.killed=true;this.stdin.destroy();this.stderr.end();
  this.closed=true;this.emit('close',null,'SIGTERM');return true;
 }
}
function postgresFixture({role={},version='160004',dropError=null,restoreExitCode=0}={}){
 const statements=[],children=[],pools=[];
 const roleRow={
  admin_superuser:true,admin_createdb:true,app_role:'smd_app',
  app_can_login:true,app_superuser:false,can_assign_owner:true,...role
 };
 class Client{
  constructor(options){this.options=options;this.connected=false;}
  async connect(){this.connected=true;}
  async query(sql,params=[]){
   statements.push({sql,params});
   if(sql==='SHOW server_version_num')return {rows:[{server_version_num:version}],rowCount:1};
   if(sql.includes('FROM pg_catalog.pg_roles admin'))return {rows:[roleRow],rowCount:1};
   if(sql.startsWith('SELECT 1 FROM pg_catalog.pg_database'))return {rows:[],rowCount:0};
   if(sql.startsWith('CREATE DATABASE'))return {rows:[],rowCount:0};
   if(sql.startsWith('DROP DATABASE')){
    if(dropError)throw dropError;
    return {rows:[],rowCount:0};
   }
   throw Error('Unexpected admin query: '+sql);
  }
  async end(){this.connected=false;}
 }
 class Pool{
  constructor(options){this.options=options;pools.push(this);}
  async end(){this.ended=true;}
 }
 const pgModule={Client,Pool};
 const spawnImpl=(command,args,options)=>{
  const child=new RestoreChild({exitCode:restoreExitCode});
  children.push({command,args,options,child});
  return child;
 };
 const verifyBackup=async()=>({verified:true,entries:7,sourceBytes:128,format:'SMDERP01'});
 const decryptStream=async(_path,_phrase,writable,{validateComplete})=>{
  writable.end(Buffer.from('PGDMP test archive payload'));
  await validateComplete();
  return {sourceBytes:27,format:'SMDERP01'};
 };
 const verifySchema=async pool=>{
  assert.ok(pool.options.connectionString.includes('smd_restore_stage_'));
  return {coreReady:true,minimumMigration:10,tablesChecked:27};
 };
 return {statements,children,pools,pgModule,spawnImpl,verifyBackup,decryptStream,verifySchema};
}
function run(fixture,overrides={}){
 return restoreLocalPostgresBackup({
  adminDatabaseUrl:adminUrl,applicationDatabaseUrl:appUrl,
  backupPath:'C:/private/smd.smdbackup',passphrase:phrase,
  ...fixture,...overrides
 });
}

test('restores only into a new staging database owned by the non-superuser app role',async()=>{
 const f=postgresFixture();
 const result=await run(f);
 assert.equal(result.staged,true);
 assert.match(result.databaseName,/^smd_restore_stage_[0-9a-f]{32}$/);
 assert.ok(result.databaseUrl.endsWith('/'+result.databaseName));
 assert.equal(result.entries,7);
 assert.equal(result.schema.coreReady,true);
 const create=f.statements.find(x=>x.sql.startsWith('CREATE DATABASE'));
 assert.ok(create.sql.includes('OWNER "smd_app"'));
 assert.ok(create.sql.includes('TEMPLATE template0'));
 assert.equal(f.statements.some(x=>x.sql.startsWith('DROP DATABASE')),false);
 assert.equal(f.children.length,1);
 const child=f.children[0];
 assert.equal(child.command,'pg_restore');
 assert.ok(child.args.includes('--exit-on-error'));
 assert.ok(child.args.includes('--single-transaction'));
 assert.ok(child.args.includes('--no-owner'));
 assert.ok(child.args.includes('--no-acl'));
 assert.ok(child.args.some(x=>x==='--dbname='+result.databaseName));
 assert.ok(!child.args.some(x=>x==='--clean'||x==='--create'||x.includes('app:secret')));
 assert.equal(child.options.env.PGPASSWORD,'app:secret');
 assert.equal(child.options.env.DATABASE_URL,undefined);
 assert.equal(f.pools.length,1);
 assert.equal(f.pools[0].ended,true);
});

test('archive verification happens before PostgreSQL is contacted',async()=>{
 const f=postgresFixture();let verified=0;
 await assert.rejects(run(f,{verifyBackup:async()=>{verified++;throw Error('wrong phrase');}}),/wrong phrase/);
 assert.equal(verified,1);
 assert.equal(f.statements.length,0);
 assert.equal(f.children.length,0);
});

test('rejects remote or mismatched database endpoints before archive verification',async()=>{
 const f=postgresFixture();let verified=0;
 await assert.rejects(run(f,{
  applicationDatabaseUrl:'postgresql://smd_app:app%3Asecret@localhost:5432/smd_erp',
  verifyBackup:async()=>{verified++;return {verified:true,entries:1};}
 }),/same local PostgreSQL host and port/);
 assert.equal(verified,0);
 await assert.rejects(run(f,{
  adminDatabaseUrl:'postgresql://restore_admin:secret@db.example.com:5432/postgres',
  verifyBackup:async()=>{verified++;return {verified:true,entries:1};}
 }));
 assert.equal(verified,0);
});

test('rejects superuser app roles and maintenance roles without CREATEDB',async()=>{
 const superuser=postgresFixture({role:{app_superuser:true}});
 await assert.rejects(run(superuser),/non-superuser PostgreSQL LOGIN role/);
 assert.equal(superuser.statements.some(x=>x.sql.startsWith('CREATE DATABASE')),false);
 const noCreate=postgresFixture({role:{admin_superuser:false,admin_createdb:false}});
 await assert.rejects(run(noCreate),/CREATEDB permission/);
 assert.equal(noCreate.statements.some(x=>x.sql.startsWith('CREATE DATABASE')),false);
 const noOwner=postgresFixture({role:{admin_superuser:false,admin_createdb:true,can_assign_owner:false}});
 await assert.rejects(run(noOwner),/cannot assign the staging database/);
});

test('rejects PostgreSQL versions older than 16 without creating a database',async()=>{
 const f=postgresFixture({version:'150009'});
 await assert.rejects(run(f),/PostgreSQL 16 or later/);
 assert.equal(f.statements.some(x=>x.sql.startsWith('CREATE DATABASE')),false);
});

test('restore process failure drops only the newly-created staging database',async()=>{
 const f=postgresFixture({restoreExitCode:1});
 await assert.rejects(run(f),/pg_restore failed/);
 const create=f.statements.find(x=>x.sql.startsWith('CREATE DATABASE'));
 const drop=f.statements.find(x=>x.sql.startsWith('DROP DATABASE'));
 assert.ok(create);
 assert.ok(drop);
 assert.ok(drop.sql.includes(create.sql.match(/smd_restore_stage_[0-9a-f]{32}/)?.[0]));
 assert.equal(f.pools.length,0);
});

test('schema preflight failure closes the staging pool and drops the staging database',async()=>{
 const f=postgresFixture();
 await assert.rejects(run(f,{verifySchema:async()=>{throw Error('missing custody trigger');}}),/missing custody trigger/);
 assert.ok(f.statements.some(x=>x.sql.startsWith('DROP DATABASE')));
 assert.equal(f.pools[0].ended,true);
});

test('cleanup failure is reported and never described as a successful restore',async()=>{
 const f=postgresFixture({restoreExitCode:1,dropError:Error('permission denied')});
 await assert.rejects(run(f),/cleanup also failed.*permission denied/i);
});

test('invalid recovery phrase is rejected before archive verification or database access',async()=>{
 const f=postgresFixture();let verified=0;
 await assert.rejects(run(f,{passphrase:'too short',
  verifyBackup:async()=>{verified++;return {verified:true,entries:1};}}),/16/);
 assert.equal(verified,0);
 assert.equal(f.statements.length,0);
});


const stagingUrl='postgresql://smd_app:app%3Asecret@127.0.0.1:5432/smd_restore_stage_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
function discardFixture({owner='smd_app',missing=false,superuser=true,member=true}={}){
 const statements=[];
 class Client{
  async connect(){}
  async query(sql,params=[]){
   statements.push({sql,params});
   if(sql.includes('FROM pg_catalog.pg_database d'))
    return {rows:missing?[]:[{datname:params[0],owner}],rowCount:missing?0:1};
   if(sql.includes('FROM pg_catalog.pg_roles admin'))
    return {rows:[{admin_superuser:superuser,can_drop:member}],rowCount:1};
   if(sql.startsWith('DROP DATABASE'))return {rows:[],rowCount:0};
   throw Error('Unexpected discard query: '+sql);
  }
  async end(){}
 }
 return {statements,pgModule:{Client}};
}
test('discard removes only a generated staging database owned by the SMD app role',async()=>{
 const f=discardFixture();
 const result=await discardLocalPostgresRestore({
  adminDatabaseUrl:adminUrl,stagedDatabaseUrl:stagingUrl,pgModule:f.pgModule
 });
 assert.equal(result.discarded,true);
 assert.equal(result.databaseName,'smd_restore_stage_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
 assert.ok(f.statements.some(x=>x.sql.startsWith('DROP DATABASE')));
});
test('discard refuses a database whose owner does not match the saved app role',async()=>{
 const f=discardFixture({owner:'other_role'});
 await assert.rejects(discardLocalPostgresRestore({
  adminDatabaseUrl:adminUrl,stagedDatabaseUrl:stagingUrl,pgModule:f.pgModule
 }),/owner does not match/);
 assert.equal(f.statements.some(x=>x.sql.startsWith('DROP DATABASE')),false);
});
test('discard refuses non-generated or remote database targets before connecting',async()=>{
 const f=discardFixture();
 await assert.rejects(discardLocalPostgresRestore({
  adminDatabaseUrl:adminUrl,
  stagedDatabaseUrl:'postgresql://smd_app:app%3Asecret@127.0.0.1:5432/smd_erp',
  pgModule:f.pgModule
 }),/generated SMD staging database/);
 await assert.rejects(discardLocalPostgresRestore({
  adminDatabaseUrl:adminUrl,
  stagedDatabaseUrl:'postgresql://smd_app:app%3Asecret@localhost:5432/smd_restore_stage_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  pgModule:f.pgModule
 }),/same local PostgreSQL host and port/);
 assert.equal(f.statements.length,0);
});
test('discard clears a pending reference when the staging database is already missing',async()=>{
 const f=discardFixture({missing:true});
 const result=await discardLocalPostgresRestore({
  adminDatabaseUrl:adminUrl,stagedDatabaseUrl:stagingUrl,pgModule:f.pgModule
 });
 assert.equal(result.discarded,false);
 assert.equal(result.missing,true);
 assert.equal(f.statements.some(x=>x.sql.startsWith('DROP DATABASE')),false);
});
test('discard requires maintenance ownership or superuser permission',async()=>{
 const f=discardFixture({superuser:false,member:false});
 await assert.rejects(discardLocalPostgresRestore({
  adminDatabaseUrl:adminUrl,stagedDatabaseUrl:stagingUrl,pgModule:f.pgModule
 }),/cannot drop this staging database/);
 assert.equal(f.statements.some(x=>x.sql.startsWith('DROP DATABASE')),false);
});
