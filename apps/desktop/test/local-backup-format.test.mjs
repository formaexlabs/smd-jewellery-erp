import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Readable,Writable} from 'node:stream';
import {decryptBackupFile,decryptBackupStream,encryptBackupFile,encryptBackupStream,validateBackupPassphrase} from '../src/local-backup-format.mjs';

const passphrase='SMD recovery phrase — shop owner keeps this';
async function fixture(t){
 const directory=await mkdtemp(path.join(tmpdir(),'smd-backup-test-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 return {
  directory,
  source:path.join(directory,'database.dump'),
  encrypted:path.join(directory,'database.smdbackup'),
  restored:path.join(directory,'restored.dump')
 };
}
async function pendingFiles(directory){
 return (await readdir(directory)).filter(name=>name.endsWith('.pending'));
}

test('streams a binary archive into a portable authenticated encrypted file and restores exact bytes',async t=>{
 const f=await fixture(t);
 const input=Buffer.alloc(4*1024*1024);
 for(let i=0;i<input.length;i++)input[i]=(i*31+i>>7)&255;
 await writeFile(f.source,input);
 const saved=await encryptBackupFile(f.source,f.encrypted,passphrase);
 assert.equal(saved.format,'SMDERP01');
 assert.equal(saved.sourceBytes,input.length);
 const sealed=await readFile(f.encrypted);
 assert.equal(sealed.subarray(0,8).toString('ascii'),'SMDERP01');
 assert.notDeepEqual(sealed.subarray(36,-16),input.subarray(0,Math.min(input.length,sealed.length-52)));
 const restored=await decryptBackupFile(f.encrypted,f.restored,passphrase);
 assert.equal(restored.format,'SMDERP01');
 assert.deepEqual(await readFile(f.restored),input);
 assert.deepEqual(await pendingFiles(f.directory),[]);
});

test('wrong recovery passphrase never publishes plaintext or leaves a partial file',async t=>{
 const f=await fixture(t);
 await writeFile(f.source,Buffer.from('private local ledger backup'));
 await encryptBackupFile(f.source,f.encrypted,passphrase);
 await assert.rejects(
  decryptBackupFile(f.encrypted,f.restored,'a different recovery phrase'),
  /authenticate|Unsupported state/i
 );
 await assert.rejects(readFile(f.restored),{code:'ENOENT'});
 assert.deepEqual(await pendingFiles(f.directory),[]);
});

test('ciphertext tampering is detected by the GCM authentication tag',async t=>{
 const f=await fixture(t);
 await writeFile(f.source,Buffer.alloc(128*1024,0x5a));
 await encryptBackupFile(f.source,f.encrypted,passphrase);
 const sealed=await readFile(f.encrypted);
 sealed[Math.floor(sealed.length/2)]^=0x40;
 const corrupted=path.join(f.directory,'corrupted.smdbackup');
 await writeFile(corrupted,sealed);
 await assert.rejects(
  decryptBackupFile(corrupted,f.restored,passphrase),
  /authenticate|Unsupported state/i
 );
 await assert.rejects(readFile(f.restored),{code:'ENOENT'});
 assert.deepEqual(await pendingFiles(f.directory),[]);
});

test('rejects invalid headers and truncated encrypted containers before publication',async t=>{
 const f=await fixture(t);
 await writeFile(f.source,Buffer.from('source archive'));
 const invalidHeader=Buffer.alloc(64,0x21);
 Buffer.from('NOTSMD01').copy(invalidHeader);
 await writeFile(f.encrypted,invalidHeader);
 await assert.rejects(decryptBackupFile(f.encrypted,f.restored,passphrase),/Unsupported SMD backup format/);
 await writeFile(f.encrypted,Buffer.from('SMDERP01'));
 await assert.rejects(decryptBackupFile(f.encrypted,f.restored,passphrase),/truncated or invalid/);
 await assert.rejects(readFile(f.restored),{code:'ENOENT'});
});

test('requires a strong recovery phrase and refuses to overwrite an existing file',async t=>{
 const f=await fixture(t);
 await writeFile(f.source,Buffer.from('local backup data'));
 assert.throws(()=>validateBackupPassphrase('too short'),/16/);
 assert.throws(()=>validateBackupPassphrase('x'.repeat(1025)),/16/);
 await assert.rejects(encryptBackupFile(f.source,f.encrypted,'too short'),/16/);
 await writeFile(f.encrypted,Buffer.from('preserve existing destination'));
 await assert.rejects(encryptBackupFile(f.source,f.encrypted,passphrase),/already exists/);
 assert.equal((await readFile(f.encrypted)).toString(),'preserve existing destination');
 await assert.rejects(encryptBackupFile(f.source,f.source,passphrase),/different files/);
 assert.deepEqual(await pendingFiles(f.directory),[]);
});

test('rejects empty input and directory inputs',async t=>{
 const f=await fixture(t);
 await writeFile(f.source,Buffer.alloc(0));
 await assert.rejects(encryptBackupFile(f.source,f.encrypted,passphrase),/empty/);
 await assert.rejects(encryptBackupFile(f.directory,f.encrypted,passphrase),/regular file/);
 assert.deepEqual(await pendingFiles(f.directory),[]);
});


test('accepts a direct database-dump stream and gates publication on successful producer exit',async t=>{
 const f=await fixture(t),parts=[Buffer.from('PGDMP'),Buffer.alloc(32768,0x7b)];
 let verified=false;
 const saved=await encryptBackupStream(Readable.from(parts),f.encrypted,passphrase,{
  validateComplete:async()=>{verified=true;}
 });
 assert.equal(verified,true);
 assert.equal(saved.sourceBytes,parts.reduce((sum,x)=>sum+x.length,0));
 await decryptBackupFile(f.encrypted,f.restored,passphrase);
 assert.deepEqual(await readFile(f.restored),Buffer.concat(parts));
});
test('does not publish a partial database backup when the producer reports failure',async t=>{
 const f=await fixture(t);
 await assert.rejects(
  encryptBackupStream(Readable.from([Buffer.from('partial dump')]),f.encrypted,passphrase,{
   validateComplete:async()=>{throw Error('pg_dump failed');}
  }),/pg_dump failed/
 );
 await assert.rejects(readFile(f.encrypted),{code:'ENOENT'});
 assert.deepEqual(await pendingFiles(f.directory),[]);
});

test('decrypts an encrypted archive directly into a read-only verification stream',async t=>{
 const f=await fixture(t),input=Buffer.from('PGDMP\u0000verification stream payload');
 await writeFile(f.source,input);
 await encryptBackupFile(f.source,f.encrypted,passphrase);
 const chunks=[];let checked=false;
 const sink=new Writable({write(chunk,encoding,callback){chunks.push(Buffer.from(chunk));callback();}});
 const result=await decryptBackupStream(f.encrypted,passphrase,sink,{
  validateComplete:async()=>{checked=true;}
 });
 assert.equal(checked,true);
 assert.equal(result.format,'SMDERP01');
 assert.equal(result.sourceBytes,input.length);
 assert.deepEqual(Buffer.concat(chunks),input);
 assert.deepEqual(await pendingFiles(f.directory),[]);
});
test('tampered encrypted stream fails authentication before verifier completion',async t=>{
 const f=await fixture(t);
 await writeFile(f.source,Buffer.alloc(4096,0x31));
 await encryptBackupFile(f.source,f.encrypted,passphrase);
 const sealed=await readFile(f.encrypted);sealed[sealed.length-1]^=0x01;
 const damaged=path.join(f.directory,'damaged.smdbackup');await writeFile(damaged,sealed);
 const sink=new Writable({write(chunk,encoding,callback){callback();}});
 let checked=false;
 await assert.rejects(decryptBackupStream(damaged,passphrase,sink,{
  validateComplete:async()=>{checked=true;}
 }),/authenticate|Unsupported state/i);
 assert.equal(checked,false);
 assert.deepEqual(await pendingFiles(f.directory),[]);
});
