import test from 'node:test';
import assert from 'node:assert/strict';
import {isTransactionalMigrationText,requireDisposableProvisioning}
 from '../../../scripts/provision-disposable-postgres.mjs';

const approved={
 SMD_APPLY_DISPOSABLE_MIGRATIONS:'YES_APPLY_TO_EMPTY_TEST_DB',
 SMD_TEST_DATABASE_URL:'postgres://localhost:5432/smd_erp_test'
};
test('requires explicit double opt-in and exact loopback-only PostgreSQL URL',()=>{
 assert.equal(requireDisposableProvisioning(approved),approved.SMD_TEST_DATABASE_URL);
 for(const changed of [
  {SMD_APPLY_DISPOSABLE_MIGRATIONS:'YES'},
  {SMD_APPLY_DISPOSABLE_MIGRATIONS:''},
  {SMD_TEST_DATABASE_URL:'postgres://remote.example/smd_erp_test'},
  {SMD_TEST_DATABASE_URL:'postgres://127.0.0.1/customer'},
  {SMD_TEST_DATABASE_URL:'postgres://localhost/smd_erp_test?host=remote.example'},
  {SMD_TEST_DATABASE_URL:'postgres://localhost/smd_erp_test#fragment'},
  {SMD_TEST_DATABASE_URL:undefined}
 ]){
  assert.throws(()=>requireDisposableProvisioning({...approved,...changed}));
 }
});
test('only explicitly transaction-wrapped migration files are accepted',()=>{
 assert.equal(isTransactionalMigrationText('BEGIN;\\nCREATE TABLE a(id int);\\nCOMMIT;'),true);
 assert.equal(isTransactionalMigrationText(
  '-- first comment\\n-- second comment\\nBEGIN;\\nSELECT 1;\\nCOMMIT;\\n'),true);
 assert.equal(isTransactionalMigrationText('CREATE TABLE a(id int);'),false);
 assert.equal(isTransactionalMigrationText('-- comment\\nSELECT 1;\\nCOMMIT;'),false);
 assert.equal(isTransactionalMigrationText('BEGIN;\\nSELECT 1;'),false);
 assert.equal(isTransactionalMigrationText(''),false);
});
