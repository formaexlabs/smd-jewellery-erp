import test from 'node:test';
import assert from 'node:assert/strict';
import {formatLedgerAtoms,ledgerUnitLabels} from '../src/ledger-format.mjs';

test('INR ledger paise have exactly two decimal places',()=>{
 assert.equal(formatLedgerAtoms('0','INR_PAISE'),'₹0.00');
 assert.equal(formatLedgerAtoms('1005','INR_PAISE'),'₹10.05');
 assert.equal(formatLedgerAtoms('-23005','INR_PAISE'),'-₹230.05');
 assert.equal(formatLedgerAtoms('1','INR_PAISE'),'₹0.01');
 assert.equal(formatLedgerAtoms('-1','INR_PAISE'),'-₹0.01');
});
test('fine metal milligrams and stone 1e-4 carat use exact unit scales',()=>{
 assert.equal(formatLedgerAtoms('12345','GOLD_FINE_MG'),'12.345 g fine gold');
 assert.equal(formatLedgerAtoms('-1','SILVER_FINE_MG'),'-0.001 g fine silver');
 assert.equal(formatLedgerAtoms('0','PLATINUM_FINE_MG'),'0.000 g fine platinum');
 assert.equal(formatLedgerAtoms('10001','STONE_1E4_CT'),'1.0001 ct');
 assert.equal(Object.keys(ledgerUnitLabels).length,5);
});
test('account balances beyond IEEE-754 exact integer range are preserved',()=>{
 const atoms='900719925474099312345678901234567890';
 assert.equal(formatLedgerAtoms(atoms,'INR_PAISE'),
  '₹9007199254740993123456789012345678.90');
 assert.equal(formatLedgerAtoms('-'+atoms,'INR_PAISE'),
  '-₹9007199254740993123456789012345678.90');
});
test('malformed or unsupported accounting amounts fail closed',()=>{
 for(const x of ['1e9','1.20','001','-0','','Infinity',' 1',
  '9'.repeat(66),null,1,{}]){
  assert.throws(()=>formatLedgerAtoms(x,'INR_PAISE'));
 }
 assert.throws(()=>formatLedgerAtoms('100','RUBLES'));
});
