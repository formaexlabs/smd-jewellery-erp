import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough,Readable} from 'node:stream';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createLocalPostgresBackup,verifyLocalPostgresBackup} from '../src/local-postgres-backup.mjs';
import {decryptBackupFile,encryptBackupFile} from '../src/local-backup-format.mjs';

const phrase='SMD local backup recovery phrase — owner copy';
class FakeChild extends EventEmitter{
 constructor({output=Buffer.from('PGDMP\0\u0001test archive'),exitCode=0,stderr=''}={}){
  super();this.stdout=Readable.from([output]);this.stderr=new PassThrough();
  this.killed=false;
  setImmediate(()=>{
   if(stderr)this.stderr.write(stderr);
   this.stderr.end();
   this.emit('close',exitCode,null);
  });
 }
 kill(){this.killed=true;return true;}
}
async function fixture(t){
 const directory=await mkdtemp(path.join(tmpdir(),'smd-pg-backup-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 return {directory,target:path.join(directory,'smd.smdbackup'),restored:path.join(directory,'restore.dump')};
}
const pending=async dir=>(await readdir(dir)).filter(x=>x.endsWith('.pending'));

test('pg_dump is invoked without a password in argv and streams only encrypted output to disk',async t=>{
 const f=await fixture(t),archive=Buffer.concat([Buffer.from('PGDMP'),Buffer.alloc(128*1024,0x39)]);
 let invocation;
 const result=await createLocalPostgresBackup({
  databaseUrl:'postgresql://smd_app:pass%3Aword@127.0.0.1:5433/smd_erp',
  targetPath:f.target,passphrase:phrase,
  spawnImpl:(command,args,options)=>{
   invocation={command,args,options};
   return new FakeChild({output:archive});
  }
 });
 assert.equal(invocation.command,'pg_dump');
 assert.ok(invocation.args.includes('--format=custom'));
 assert.ok(invocation.args.includes('--file=-'));
 assert.ok(invocation.args.includes('--no-owner'));
 assert.ok(invocation.args.includes('--no-acl'));
 assert.ok(!invocation.args.some(x=>x.includes('pass:word')||x.includes('pass%3Aword')));
 assert.equal(invocation.options.env.PGPASSWORD,'pass:word');
 assert.equal(invocation.options.env.PGSSLMODE,'disable');
 assert.equal(invocation.options.env.DATABASE_URL,undefined);
 assert.equal(invocation.options.env.SUPABASE_SERVICE_ROLE_KEY,undefined);
 assert.equal(result.sourceBytes,archive.length);
 await decryptBackupFile(f.target,f.restored,phrase);
 assert.deepEqual(await readFile(f.restored),archive);
 assert.deepEqual(await pending(f.directory),[]);
});

test('nonzero pg_dump exit cannot publish an apparently valid backup',async t=>{
 const f=await fixture(t);
 await assert.rejects(createLocalPostgresBackup({
  databaseUrl:'postgresql://smd_app:local-pass@127.0.0.1:5432/smd_erp',
  targetPath:f.target,passphrase:phrase,
  spawnImpl:()=>new FakeChild({output:Buffer.from('partial PGDMP'),exitCode:1,
   stderr:'pg_dump: error: permission denied for table inventory_items'})
 }),/PostgreSQL pg_dump failed.*permission denied/);
 await assert.rejects(readFile(f.target),{code:'ENOENT'});
 assert.deepEqual(await pending(f.directory),[]);
});

test('remote, test and unsupported database targets are refused before spawning',async t=>{
 const f=await fixture(t);let launches=0;
 const spawnImpl=()=>{launches++;return new FakeChild();};
 for(const databaseUrl of [
  'postgresql://smd_app:pass@db.example.com:5432/smd_erp',
  'postgresql://smd_app:pass@127.0.0.1:5432/smd_erp_test',
  'postgresql://smd_app:pass@127.0.0.1:5432/postgres'
 ]){
  await assert.rejects(createLocalPostgresBackup({
   databaseUrl,targetPath:f.target,passphrase:phrase,spawnImpl
  }));
 }
 assert.equal(launches,0);
 assert.deepEqual(await pending(f.directory),[]);
});


test('invalid recovery phrase is rejected before launching pg_dump',async t=>{
 const f=await fixture(t);let launches=0;
 await assert.rejects(createLocalPostgresBackup({
  databaseUrl:'postgresql://smd_app:local-pass@127.0.0.1:5432/smd_erp',
  targetPath:f.target,passphrase:'too short',
  spawnImpl:()=>{launches++;return new FakeChild();}
 }),/16/);
 assert.equal(launches,0);
 assert.deepEqual(await pending(f.directory),[]);
});
test('missing pg_dump executable produces a clear error and no backup',async t=>{
 const f=await fixture(t);
 class MissingChild extends EventEmitter{
  constructor(){
   super();this.stdout=Readable.from([]);this.stderr=new PassThrough();this.killed=false;
   setImmediate(()=>this.emit('error',Object.assign(Error('spawn pg_dump ENOENT'),{code:'ENOENT'})));
  }
  kill(){this.killed=true;return true;}
 }
 await assert.rejects(createLocalPostgresBackup({
  databaseUrl:'postgresql://smd_app:local-pass@127.0.0.1:5432/smd_erp',
  targetPath:f.target,passphrase:phrase,
  spawnImpl:()=>new MissingChild()
 }),/PostgreSQL backup could not start \(ENOENT\)/);
 await assert.rejects(readFile(f.target),{code:'ENOENT'});
 assert.deepEqual(await pending(f.directory),[]);
});

class FakeRestoreChild extends EventEmitter{
 constructor({exitCode=0,stderr='',entries=2}={}){
  super();this.stdin=new PassThrough();this.stdout=new PassThrough();
  this.stderr=new PassThrough();this.killed=false;this.receivedBytes=0;
  this.stdin.on('data',chunk=>{this.receivedBytes+=chunk.length;});
  this.stdin.on('end',()=>{
   const lines=['; Archive created by pg_dump','; TOC Entries: '+entries];
   for(let i=1;i<=entries;i++)lines.push(i+'; 1259 16386 TABLE public backup_test_'+i+' owner');
   this.stdout.end(lines.join('\n')+'\n');
   if(stderr)this.stderr.write(stderr);
   this.stderr.end();
   this.emit('close',exitCode,null);
  });
 }
 kill(){
  if(this.killed)return false;
  this.killed=true;this.stdin.destroy();this.stdout.destroy();this.stderr.end();
  this.emit('close',null,'SIGTERM');return true;
 }
}

test('verifies a backup through pg_restore --list without a database connection',async t=>{
 const f=await fixture(t);
 await writeFile(path.join(f.directory,'archive.dump'),Buffer.concat([
  Buffer.from('PGDMP'),Buffer.alloc(64,0x42)
 ]));
 await encryptBackupFile(path.join(f.directory,'archive.dump'),f.target,phrase);
 let invocation;
 const result=await verifyLocalPostgresBackup({
  backupPath:f.target,passphrase:phrase,
  spawnImpl:(command,args,options)=>{
   invocation={command,args,options};
   return new FakeRestoreChild({entries:3});
  }
 });
 assert.equal(invocation.command,'pg_restore');
 assert.deepEqual(invocation.args,['--list']);
 assert.equal(invocation.options.env.PGPASSWORD,undefined);
 assert.equal(invocation.options.env.PGDATABASE,undefined);
 assert.equal(invocation.options.env.DATABASE_URL,undefined);
 assert.equal(result.verified,true);
 assert.equal(result.entries,3);
 assert.equal(result.format,'SMDERP01');
});

test('wrong recovery phrase never reports an archive as verified',async t=>{
 const f=await fixture(t),dump=path.join(f.directory,'archive.dump');
 await writeFile(dump,Buffer.concat([Buffer.from('PGDMP'),Buffer.alloc(64,0x42)]));
 await encryptBackupFile(dump,f.target,phrase);
 await assert.rejects(verifyLocalPostgresBackup({
  backupPath:f.target,passphrase:'a different recovery phrase',
  spawnImpl:()=>new FakeRestoreChild()
 }),/authenticate|Unsupported state/i);
});

test('pg_restore errors and empty archive contents fail closed',async t=>{
 const f=await fixture(t),dump=path.join(f.directory,'archive.dump');
 await writeFile(dump,Buffer.concat([Buffer.from('PGDMP'),Buffer.alloc(64,0x42)]));
 await encryptBackupFile(dump,f.target,phrase);
 await assert.rejects(verifyLocalPostgresBackup({
  backupPath:f.target,passphrase:phrase,
  spawnImpl:()=>new FakeRestoreChild({exitCode:1,stderr:'pg_restore: error: unsupported archive version'})
 }),/pg_restore failed.*unsupported archive version/);
 await assert.rejects(verifyLocalPostgresBackup({
  backupPath:f.target,passphrase:phrase,
  spawnImpl:()=>new FakeRestoreChild({entries:0})
 }),/no restorable objects/);
});

test('invalid phrase is rejected before launching pg_restore',async t=>{
 const f=await fixture(t);let launches=0;
 await assert.rejects(verifyLocalPostgresBackup({
  backupPath:f.target,passphrase:'too short',
  spawnImpl:()=>{launches++;return new FakeRestoreChild();}
 }),/16/);
 assert.equal(launches,0);
});
