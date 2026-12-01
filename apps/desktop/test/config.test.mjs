import test from 'node:test';
import assert from 'node:assert/strict';
import {validateLocalDatabaseUrl,validateLocalPostgresAdminUrl,validateDesktopRequest,isLocalAuthTransitionPath} from '../src/config.mjs';

test('only dedicated loopback PostgreSQL URLs are accepted',()=>{
 const good='postgresql://smd_app:secret@127.0.0.1:5432/smd_erp';
 assert.equal(validateLocalDatabaseUrl(good),good);
 assert.equal(validateLocalDatabaseUrl('postgres://smd_app:secret@localhost/smd_accounts'),'postgres://smd_app:secret@localhost/smd_accounts');
 for(const invalid of [
  'https://example.com','postgresql://smd_app:pass@cloud.example.com:5432/smd_erp',
  'postgresql://smd_app:pass@192.168.1.10/smd_erp',
  'postgresql://smd_app:pass@127.0.0.1/smd_erp_test',
  'postgresql://smd_app:pass@127.0.0.1/postgres',
  'postgresql://smd_app:pass@127.0.0.1/smd_erp?sslmode=disable',
  'postgresql://smd_app@127.0.0.1/smd_erp'
 ])assert.throws(()=>validateLocalDatabaseUrl(invalid),invalid);
});
test('restore maintenance URL is restricted to local postgres database',()=>{
 const good='postgresql://restore_admin:secret@127.0.0.1:5432/postgres';
 assert.equal(validateLocalPostgresAdminUrl(good),good);
 for(const invalid of [
  'postgresql://restore_admin:secret@db.example.com:5432/postgres',
  'postgresql://restore_admin:secret@192.168.1.10:5432/postgres',
  'postgresql://restore_admin:secret@127.0.0.1:5432/smd_erp',
  'postgresql://restore_admin@127.0.0.1:5432/postgres',
  'postgresql://restore_admin:secret@127.0.0.1:5432/postgres?sslmode=disable',
  'https://restore_admin:secret@127.0.0.1:5432/postgres'
 ])assert.throws(()=>validateLocalPostgresAdminUrl(invalid));
});

test('desktop bridge accepts only bounded local SMD requests',()=>{
 const r=validateDesktopRequest({path:'/v1/inventory?status=AVAILABLE',method:'GET'});
 assert.equal(r.method,'GET');
 assert.equal(validateDesktopRequest({path:'/v1/inventory?q=star*&ref=A..B'}).path,
   '/v1/inventory?q=star*&ref=A..B');
 assert.equal(validateDesktopRequest({path:'/v1/inventory?q=%E0%A4%B9%E0%A4%BE%E0%A4%B0'}).method,'GET');
 const id='a'.repeat(64);
 assert.equal(validateDesktopRequest({path:'/v1/auth/me',authorization:id}).authorization,id);
 for(const bad of [
  {path:'https://external.test/v1/inventory'},
  {path:'//attacker.test/v1/inventory'},
  {path:'/v1/../admin'},
  {path:'/v1/a//b'},
  {path:'/v1/a?filter=valid#fragment'},
  {path:'/v1/a\\backslash'},
  {path:'/v1/test',method:'DELETE'},
  {path:'/v1/inventory',method:'GET',body:'{}'},
  {path:'/v1/inventory',method:'POST',body:'x'.repeat(65537)},
  {path:'/v1/auth/me',authorization:'Bearer '+id},
  {path:'/v1/inventory',idempotencyKey:'abc'}
 ])assert.throws(()=>validateDesktopRequest(bad),JSON.stringify(bad).slice(0,120));
});

test('query parameters never bypass desktop logout or account-switch protection',()=>{
 for(const path of [
  '/v1/auth/login','/v1/auth/login?source=desktop',
  '/v1/auth/logout','/v1/auth/logout?source=desktop'
 ])assert.equal(isLocalAuthTransitionPath(validateDesktopRequest({path,method:'POST'}).path),true,path);
 for(const path of ['/v1/auth/me','/v1/auth/log-out','/v1/auth/login-test'])
  assert.equal(isLocalAuthTransitionPath(path),false,path);
});
