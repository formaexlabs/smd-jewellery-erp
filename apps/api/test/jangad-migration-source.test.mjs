import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const migrationUrl=new URL('../db/010_isolated_jangad_custody.sql',import.meta.url);

// Static migration guard only. Actual PostgreSQL parsing, trigger execution,
// concurrency and tenant isolation require the disposable database integration.
test('Jangad migration uses balanced, valid PL/pgSQL dollar-quoted bodies',async()=>{
 const sql=await readFile(migrationUrl,'utf8');
 assert.match(sql,/^BEGIN;\s*$/m);
 assert.match(sql,/^COMMIT;\s*$/m);
 const definitions=[...sql.matchAll(
  /^CREATE FUNCTION (smd_jangad_[a-z_]+)\(\) RETURNS trigger\s+LANGUAGE plpgsql AS \$\$/gm
 )].map(match=>match[1]);
 assert.equal(definitions.length,9,'All nine custody trigger functions must be quoted');
 assert.equal(new Set(definitions).size,definitions.length);
 assert.equal((sql.match(/^END \$\$;$/gm)||[]).length,definitions.length,
  'Each PL/pgSQL body must have a matching dollar-quote terminator');
 assert.doesNotMatch(sql,/LANGUAGE plpgsql AS \$(?!\$)|END \$;/,
  'A lone dollar sign is not a valid PostgreSQL dollar-quote delimiter');
});

test('Jangad custody mutation barriers remain declared in migration 010',async()=>{
 const sql=await readFile(migrationUrl,'utf8');
 for(const trigger of [
  'smd_jangad_active_integrity',
  'smd_jangad_capture_stock_snapshot',
  'smd_jangad_issue_reserve',
  'smd_jangad_block_reserved_stock_edits',
  'smd_jangad_bump_stock_version',
  'smd_jangad_voucher_insert_guard',
  'smd_jangad_seal_guard',
  'smd_jangad_must_seal',
  'smd_jangad_return_guard'
 ]){
  assert.ok(sql.includes('CREATE FUNCTION '+trigger+'()'),
   'Missing database custody safeguard: '+trigger);
 }
 assert.match(sql,/BEFORE UPDATE OR DELETE ON inventory_items/);
 assert.match(sql,/DEFERRABLE INITIALLY DEFERRED/);
 assert.match(sql,/UNIQUE\(organisation_id,voucher_id,item_id\)/);
 assert.match(sql,/PRIMARY KEY\(organisation_id,item_id\)/);
 assert.match(sql,/PERFORM 1 FROM inventory_items[\s\S]*?FOR UPDATE;/,
  'Active reservation insert must lock inventory before checking returns');
 assert.match(sql,/pg_trigger_depth\(\)>1/,
  'Only nested custody version-only writes may bypass stock guard');
 assert.match(sql,/NEW\.row_version=OLD\.row_version\+1/,
  'Custody transitions must invalidate preissue stock versions');
 assert.match(sql,/AFTER INSERT OR DELETE ON smd_jangad_active_items/,
  'Both issue and return require an inventory row version bump');
 assert.match(sql,/CREATE INDEX smd_jangad_item_history_idx\s+ON smd_jangad_issue_lines\(organisation_id,item_id,voucher_id\)/,
  'History by tag requires a tenant-prefixed immutable custody index');
});
