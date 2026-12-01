// Portable, password-encrypted container for local PostgreSQL backup archives.
// This module does not restore a live database. The production stream API
// encrypts pg_dump output directly without writing a plaintext dump file.
// The file helper is only for callers that already hold a restricted archive.
import {createCipheriv,createDecipheriv,randomBytes,randomUUID,scrypt as scryptCallback} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {link,lstat,open,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {promisify} from 'node:util';

const scrypt=promisify(scryptCallback);
const MAGIC=Buffer.from('SMDERP01','ascii');
const SALT_BYTES=16;
const NONCE_BYTES=12;
const TAG_BYTES=16;
const HEADER_BYTES=MAGIC.length+SALT_BYTES+NONCE_BYTES;
const KEY_BYTES=32;
const SCRYPT_OPTIONS=Object.freeze({N:32768,r:8,p:1,maxmem:64*1024*1024});
const MIN_PASSPHRASE_BYTES=16;
const MAX_PASSPHRASE_BYTES=1024;

export function validateBackupPassphrase(passphrase){
 if(typeof passphrase!=='string')throw Error('A recovery passphrase is required');
 const bytes=Buffer.byteLength(passphrase,'utf8');
 if(bytes<MIN_PASSPHRASE_BYTES||bytes>MAX_PASSPHRASE_BYTES)
  throw Error('Recovery passphrase must be 16–1024 UTF-8 bytes');
 return passphrase;
}
async function deriveKey(passphrase,salt){
 validateBackupPassphrase(passphrase);
 const secret=Buffer.from(passphrase,'utf8');
 try{return await scrypt(secret,salt,KEY_BYTES,SCRYPT_OPTIONS);}
 finally{secret.fill(0);}
}
function encryptedStream(key,salt,nonce){
 const cipher=createCipheriv('aes-256-gcm',key,nonce);
 return new class extends Transform{
  constructor(){super();this.push(Buffer.concat([MAGIC,salt,nonce]));}
  _transform(chunk,encoding,callback){
   try{const out=cipher.update(chunk);if(out.length)this.push(out);callback();}
   catch(error){callback(error);}
  }
  _flush(callback){
   try{
    const final=cipher.final();if(final.length)this.push(final);
    this.push(cipher.getAuthTag());callback();
   }catch(error){callback(error);}
  }
 }();
}
function absoluteDistinctPaths(sourcePath,targetPath){
 if(typeof sourcePath!=='string'||!sourcePath||typeof targetPath!=='string'||!targetPath)
  throw Error('A source and destination file are required');
 const source=resolve(sourcePath),target=resolve(targetPath);
 if(source===target)throw Error('Backup source and destination must be different files');
 return {source,target};
}
async function assertRegularSource(source){
 const info=await lstat(source);
 if(!info.isFile()||info.isSymbolicLink())
  throw Error('Backup input must be a regular file, not a link or directory');
 if(info.size===0)throw Error('Backup input is empty');
 return info;
}
async function assertTargetMissing(target){
 try{await lstat(target);throw Error('Backup destination already exists; choose a new filename');}
 catch(error){if(error.code!=='ENOENT')throw error;}
}
async function syncFile(path){
 const file=await open(path,'r+');
 try{await file.sync();}finally{await file.close();}
}
async function publishWithoutOverwrite(temp,target){
 // Both files are created in the same directory. A hard-link publish is atomic
 // and refuses an existing target on Windows/NTFS and POSIX filesystems.
 // If the filesystem does not support this operation, fail closed.
 await link(temp,target);
 await rm(temp,{force:true});
}

export async function encryptBackupStream(readable,targetPath,passphrase,{validateComplete}={}){
 if(!readable||typeof readable.pipe!=='function')
  throw Error('A readable backup stream is required');
 if(validateComplete!==undefined&&typeof validateComplete!=='function')
  throw Error('Backup completion check must be a function');
 if(typeof targetPath!=='string'||!targetPath)
  throw Error('A backup destination file is required');
 const target=resolve(targetPath);
 await assertTargetMissing(target);
 const salt=randomBytes(SALT_BYTES),nonce=randomBytes(NONCE_BYTES);
 const key=await deriveKey(passphrase,salt);
 const temp=target+'.'+randomUUID()+'.pending';
 let sourceBytes=0;
 const counter=new Transform({
  transform(chunk,encoding,callback){
   sourceBytes+=chunk.length;
   callback(null,chunk);
  }
 });
 try{
  await pipeline(
   readable,counter,encryptedStream(key,salt,nonce),
   createWriteStream(temp,{flags:'wx',mode:0o600})
  );
  if(sourceBytes===0)throw Error('Backup input is empty');
  // For child-process backups, do not publish a successful-looking file until
  // pg_dump has also exited successfully.
  if(validateComplete)await validateComplete();
  await syncFile(temp);
  await publishWithoutOverwrite(temp,target);
  const output=await lstat(target);
  return {path:target,bytes:output.size,sourceBytes,format:'SMDERP01'};
 }finally{
  key.fill(0);
  await rm(temp,{force:true}).catch(()=>{});
 }
}

export async function encryptBackupFile(sourcePath,targetPath,passphrase){
 const {source,target}=absoluteDistinctPaths(sourcePath,targetPath);
 await assertRegularSource(source);
 return encryptBackupStream(createReadStream(source),target,passphrase);
}

export async function decryptBackupFile(sourcePath,targetPath,passphrase){
 const {source,target}=absoluteDistinctPaths(sourcePath,targetPath);
 const sourceInfo=await assertRegularSource(source);
 if(sourceInfo.size<=HEADER_BYTES+TAG_BYTES)
  throw Error('Encrypted backup is truncated or invalid');
 await assertTargetMissing(target);
 const handle=await open(source,'r');
 let header,tag;
 try{
  header=Buffer.alloc(HEADER_BYTES);tag=Buffer.alloc(TAG_BYTES);
  const h=await handle.read(header,0,HEADER_BYTES,0);
  const t=await handle.read(tag,0,TAG_BYTES,sourceInfo.size-TAG_BYTES);
  if(h.bytesRead!==HEADER_BYTES||t.bytesRead!==TAG_BYTES)
   throw Error('Encrypted backup is truncated or invalid');
 }finally{await handle.close();}
 if(!header.subarray(0,MAGIC.length).equals(MAGIC))
  throw Error('Unsupported SMD backup format');
 const salt=header.subarray(MAGIC.length,MAGIC.length+SALT_BYTES);
 const nonce=header.subarray(MAGIC.length+SALT_BYTES,HEADER_BYTES);
 const key=await deriveKey(passphrase,salt);
 const decipher=createDecipheriv('aes-256-gcm',key,nonce);
 decipher.setAuthTag(tag);
 const temp=target+'.'+randomUUID()+'.pending';
 try{
  await pipeline(
   createReadStream(source,{start:HEADER_BYTES,end:sourceInfo.size-TAG_BYTES-1}),
   decipher,
   createWriteStream(temp,{flags:'wx',mode:0o600})
  );
  await syncFile(temp);
  await publishWithoutOverwrite(temp,target);
  const output=await lstat(target);
  return {path:target,bytes:output.size,format:'SMDERP01'};
 }finally{
  key.fill(0);
  await rm(temp,{force:true}).catch(()=>{});
 }
}

export async function decryptBackupStream(sourcePath,passphrase,writable,{validateComplete}={}){
 if(!writable||typeof writable.write!=='function'||typeof writable.end!=='function')
  throw Error('A writable verification stream is required');
 if(validateComplete!==undefined&&typeof validateComplete!=='function')
  throw Error('Backup completion check must be a function');
 const source=resolve(sourcePath);
 const sourceInfo=await assertRegularSource(source);
 if(sourceInfo.size<=HEADER_BYTES+TAG_BYTES)
  throw Error('Encrypted backup is truncated or invalid');
 const handle=await open(source,'r');
 let header,tag;
 try{
  header=Buffer.alloc(HEADER_BYTES);tag=Buffer.alloc(TAG_BYTES);
  const h=await handle.read(header,0,HEADER_BYTES,0);
  const t=await handle.read(tag,0,TAG_BYTES,sourceInfo.size-TAG_BYTES);
  if(h.bytesRead!==HEADER_BYTES||t.bytesRead!==TAG_BYTES)
   throw Error('Encrypted backup is truncated or invalid');
 }finally{await handle.close();}
 if(!header.subarray(0,MAGIC.length).equals(MAGIC))
  throw Error('Unsupported SMD backup format');
 const salt=header.subarray(MAGIC.length,MAGIC.length+SALT_BYTES);
 const nonce=header.subarray(MAGIC.length+SALT_BYTES,HEADER_BYTES);
 const key=await deriveKey(passphrase,salt);
 const decipher=createDecipheriv('aes-256-gcm',key,nonce);
 decipher.setAuthTag(tag);
 let plaintextBytes=0;
 const counter=new Transform({
  transform(chunk,encoding,callback){
   plaintextBytes+=chunk.length;
   callback(null,chunk);
  }
 });
 try{
  await pipeline(
   createReadStream(source,{start:HEADER_BYTES,end:sourceInfo.size-TAG_BYTES-1}),
   decipher,counter,writable
  );
  if(plaintextBytes===0)throw Error('Encrypted backup contains no archive data');
  if(validateComplete)await validateComplete();
  return {sourceBytes:plaintextBytes,format:'SMDERP01'};
 }finally{key.fill(0);}
}
