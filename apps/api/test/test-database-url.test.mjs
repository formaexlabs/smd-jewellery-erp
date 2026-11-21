import test from 'node:test';
import assert from 'node:assert/strict';
import {assertDisposableDatabaseUrl} from './helpers/test-database-url.mjs';

test('accepts only disposable PostgreSQL on loopback',()=>{
 for(const url of [
  'postgres://localhost/smd_erp_test',
  'postgresql://tester:secret@127.0.0.1:5432/smd_erp_test',
  'postgresql://[::1]/smd_erp_test'
 ])assert.equal(assertDisposableDatabaseUrl(url),url);
});
test('rejects PostgreSQL host-query override and other connection options',()=>{
 for(const url of [
  'postgres://localhost/smd_erp_test?host=prod.example',
  'postgres://localhost/smd_erp_test?HOST=prod.example',
  'postgres://localhost/smd_erp_test?%68ost=prod.example',
  'postgres://localhost/smd_erp_test?database=production',
  'postgres://localhost/smd_erp_test?sslmode=require',
  'postgres://localhost/smd_erp_test#fragment'
 ])assert.throws(()=>assertDisposableDatabaseUrl(url),/Refusing/);
});
test('rejects production databases, nonlocal hosts and unsafe protocols',()=>{
 for(const url of [
  'postgres://db.example.com/smd_erp_test',
  'postgres://localhost/erp',
  'postgres://localhost/smd_erp_test%2fhidden',
  'postgres://localhost./smd_erp_test',
  'file:///smd_erp_test',
  'not-a-url'
 ])assert.throws(()=>assertDisposableDatabaseUrl(url));
});
