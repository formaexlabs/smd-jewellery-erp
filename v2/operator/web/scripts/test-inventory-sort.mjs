import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

// Compile the actual client query module for Node without adding a test framework.
// Type-only imports are erased, so no DOM, live database or customer data is read.
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const source = readFileSync(join(root, 'src', 'inventoryQuery.ts'), 'utf8');
const output = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  reportDiagnostics: true,
});
assert.equal(output.diagnostics?.length ?? 0, 0);
const module = { exports: {} };
vm.runInNewContext(output.outputText, { module, exports: module.exports }, {
  filename: 'inventoryQuery.compiled.js', timeout: 5000,
});
const { decimalUnits, validRange, sortStockDetailed, filterStock, DEFAULT_FILTERS } = module.exports;
const row = (tag, extra = {}) => ({
  tag, recorded_cost_paise: '100', fine_gold_g: null, diamond_ct: null,
  photo: { status: 'NOT_RECORDED' }, owner_id: 'SMD', holder_id: 'SMD',
  custody: 'IN_OWNERS_CUSTODY', outstanding_voucher: null,
  profile: null, ...extra,
});
const tags = (records, rules) => Array.from(sortStockDetailed(records, rules), item => item.tag);
const rule = (field, direction = 'asc') => ({ field, direction });

test('fine gold and diamonds sort at 4 decimal places without float rounding', () => {
  const stock = [
    row('A', { fine_gold_g: '4.8076', diamond_ct: '0.5000' }),
    row('B', { fine_gold_g: '4.8075', diamond_ct: '0.5001' }),
    row('C', { fine_gold_g: '4.8074', diamond_ct: '0.4999' }),
  ];
  assert.deepEqual(tags(stock, [rule('gold')]), ['C', 'B', 'A']);
  assert.deepEqual(tags(stock, [rule('diamond', 'desc')]), ['B', 'A', 'C']);
  assert.equal(decimalUnits('4.8075'), 48075n);
  assert.equal(validRange('0.5000', '0.4999'), false);
});

test('three independent sort priorities and natural SKU ordering', () => {
  const stock = [
    row('SMD-10', { fine_gold_g: '4.5', profile: { category: 'RING', purity: '18K' } }),
    row('SMD-2', { fine_gold_g: '6.5', profile: { category: 'RING', purity: '22K' } }),
    row('SMD-3', { fine_gold_g: '6.2', profile: { category: 'RING', purity: '22K' } }),
    row('SMD-1', { fine_gold_g: '3', profile: { category: 'BANGLE', purity: '22K' } }),
  ];
  const original = stock.map(item => item.tag);
  assert.deepEqual(tags(stock, [rule('category'), rule('purity', 'desc'), rule('gold', 'desc')]),
    ['SMD-1', 'SMD-2', 'SMD-3', 'SMD-10']);
  assert.deepEqual(tags(stock, [rule('tag')]), ['SMD-1', 'SMD-2', 'SMD-3', 'SMD-10']);
  assert.deepEqual(stock.map(item => item.tag), original, 'no mutation of input');
});

test('unknown measurements stay last both ascending and descending; zero is not unknown', () => {
  const stock = [
    row('MISSING', { diamond_ct: null }),
    row('ZERO', { diamond_ct: '0.0000' }),
    row('KNOWN', { diamond_ct: '1.2500' }),
  ];
  assert.deepEqual(tags(stock, [rule('diamond')]), ['ZERO', 'KNOWN', 'MISSING']);
  assert.deepEqual(tags(stock, [rule('diamond', 'desc')]), ['KNOWN', 'ZERO', 'MISSING']);
});

test('diamond origin, shape, colour, clarity and stone counts are independent', () => {
  const stock = [
    row('A', { profile: { stone_origin: 'NATURAL', stone_shape: 'ROUND', stone_colour: 'G', stone_clarity: 'VS1', stone_count: 3 } }),
    row('B', { profile: { stone_origin: 'LAB_GROWN', stone_shape: 'ROUND', stone_colour: 'F', stone_clarity: 'VVS1', stone_count: 5 } }),
    row('C', { profile: { stone_origin: 'NATURAL', stone_shape: 'OVAL', stone_colour: 'F', stone_clarity: 'VS2', stone_count: 10 } }),
  ];
  assert.deepEqual(tags(stock, [rule('origin'), rule('shape'), rule('stoneCount', 'desc')]), ['B', 'C', 'A']);
  assert.deepEqual(tags(stock, [rule('colour'), rule('clarity'), rule('tag')]), ['B', 'C', 'A']);
});

test('recognized single-stone clarity grades follow grade order, not lexical order', () => {
  const stock = [
    row('I', { profile: { stone_clarity: 'I1' } }),
    row('IF', { profile: { stone_clarity: 'IF' } }),
    row('VVS', { profile: { stone_clarity: 'VVS 2' } }),
    row('VS', { profile: { stone_clarity: 'VS1' } }),
    row('SI', { profile: { stone_clarity: 'SI1' } }),
    row('MIX', { profile: { stone_clarity: 'MIXED' } }),
    row('NONE', { profile: { stone_clarity: null } }),
  ];
  assert.deepEqual(tags(stock, [rule('clarity')]), ['IF', 'VVS', 'VS', 'SI', 'I', 'MIX', 'NONE']);
  assert.deepEqual(tags(stock, [rule('clarity', 'desc')]), ['I', 'SI', 'VS', 'VVS', 'IF', 'MIX', 'NONE']);
});

test('operational sorting uses recorded photo and custody flags, not invented evidence', () => {
  const stock = [
    row('PRIVATE', { photo: { status: 'RECORDED_PRIVATE' }, outstanding_voucher: 'J-1' }),
    row('MISSING', { photo: { status: 'NOT_RECORDED' } }),
    row('READY', { photo: { status: 'AVAILABLE', preview_url: '/pilot-media/a' }, outstanding_voucher: 'J-2' }),
  ];
  assert.deepEqual(tags(stock, [rule('photo')]), ['MISSING', 'PRIVATE', 'READY']);
  assert.deepEqual(tags(stock, [rule('onJangad', 'desc'), rule('tag')]), ['PRIVATE', 'READY', 'MISSING']);
});

test('duplicate rules and excess fourth priority are ignored with stable final tag', () => {
  const stock = [row('T-10'), row('T-2')];
  assert.deepEqual(tags(stock, [rule('cost'), rule('cost', 'desc'), rule('holder'), rule('owner'), rule('tag', 'desc')]),
    ['T-2', 'T-10']);
});

test('numeric ranges exclude unknown values and reject backwards ranges', () => {
  const stock = [row('A', { fine_gold_g: '3.2500' }), row('B', { fine_gold_g: '5.0000' }), row('C')];
  const filters = { ...DEFAULT_FILTERS, minGold: '4.0000', maxGold: '6.0000' };
  assert.deepEqual(Array.from(filterStock(stock, filters), item => item.tag), ['B']);
  assert.equal(filterStock(stock, { ...filters, minGold: '7' }).length, 0);
});
