import test from 'node:test';
import assert from 'node:assert/strict';
import {assertPostgres16} from '../../../scripts/postgres-version.mjs';

test('accepts supported PostgreSQL 16 and newer builds',()=>{
 for(const version of [160000,160010,170000,180001,'160000','170002'])
  assert.equal(assertPostgres16(version),Number(version));
});

test('rejects PostgreSQL 15 and older versions before migrations or tests',()=>{
 for(const version of [0,90600,100023,120019,130015,140012,150008,'150008'])
  assert.throws(()=>assertPostgres16(version),/PostgreSQL 16 or newer/);
});

test('rejects missing, malformed, fractional and unsafe version values',()=>{
 for(const version of [undefined,null,'','16','160000x',160000.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1])
  assert.throws(()=>assertPostgres16(version),/PostgreSQL 16 or newer/);
});
