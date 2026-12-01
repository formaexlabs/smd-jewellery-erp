import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (base, name) => readFileSync(new URL(base + name, import.meta.url), 'utf8');
const api = read('../src/', 'server.mjs');
const operator = read('../../operator/src/', 'main.jsx');
const jangad = read('../../operator/src/', 'JangadWorkbench.jsx');

test('available inventory excludes every active Jangad reservation in the database query', () => {
  assert.match(api, /WITH available AS MATERIALIZED \([\s\S]*?AND NOT EXISTS \([\s\S]*?FROM smd_jangad_active_items custody[\s\S]*?custody\.item_id=i\.id[\s\S]*?\), custody AS/);
});

test('inventory status filter treats Jangad as a custody overlay, not a stock status mutation', () => {
  assert.match(api, /params\.status==='ON_JANGAD'\?'AVAILABLE':params\.status/);
  assert.match(api, /if\(params\.status==='AVAILABLE'\)where\+=' AND NOT '\+custodyPredicate/);
  assert.match(api, /if\(params\.status==='ON_JANGAD'\)where\+=' AND '\+custodyPredicate/);
  assert.match(api, /CASE WHEN \$\{custodyPredicate\} THEN 'ON_JANGAD' ELSE status END AS status/);
});

test('operator exposes Jangad as a separate filter and never offers move or void actions for reserved pieces', () => {
  assert.match(operator, /<option value="ON_JANGAD">Out on Jangad<\/option>/);
  assert.match(operator, /i\.status==='ON_JANGAD'\?'Out on Jangad'/);
  assert.match(operator, /isWriter&&i\.status==='AVAILABLE'&&<IconButton title="Relocate item"/);
  assert.match(operator, /isAdmin&&i\.status==='AVAILABLE'&&<IconButton title="Void incorrect receipt"/);
});

test('Jangad workbench remains read-only and clearly separates custody from ownership and accounting', () => {
  assert.match(jangad, /Read-only view of committed local custody records/);
  assert.match(jangad, /does not confirm cloud sync, payment, sale/);
  assert.match(jangad, /not available-to-sell\\s+stock or an accounting balance/);
  assert.doesNotMatch(jangad, /pilotPost|\/v1\/jangad\/pilot/);
});
