import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough,Readable} from 'node:stream';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createLocalPostgresBackup} from '../src/local-postgres-backup.mjs';
import {decryptBackupFile} from '../src/local-backup-format.mjs';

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
 }),/PostgreSQL backup failed.*permission denied/);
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
