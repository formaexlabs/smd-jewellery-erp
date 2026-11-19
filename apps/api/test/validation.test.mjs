import test from 'node:test';
import assert from 'node:assert/strict';
import { receiveSchema, validateWeights, toMillis } from '../src/validation.mjs';
const item={tagCode:'R-001',description:'Gold ring',category:'Rings',metal:'GOLD',purityPermille:'916.0',grossWeightG:'12.345',deductionWeightG:'1.201',location:'Tray A1'};
test('parses exact milligrams without floating point',()=>{assert.equal(toMillis('0.001'),1n);assert.equal(toMillis('12.345'),12345n);});
test('rejects too many decimal places',()=>{assert.throws(()=>toMillis('1.0001'));});
test('rejects deductions over gross',()=>{assert.throws(()=>validateWeights({...item,deductionWeightG:'12.346'}));});
test('rejects invalid purity and unknown fields',()=>{assert.equal(receiveSchema.safeParse({...item,purityPermille:'1000.1'}).success,false);assert.equal(receiveSchema.safeParse({...item,secret:'unknown'}).success,false);});
test('accepts supported purity and weights',()=>{const value=receiveSchema.parse(item); assert.doesNotThrow(()=>validateWeights(value));});

test('void receipt needs version and a meaningful reason',async()=>{
  const {voidSchema}=await import('../src/validation.mjs');
  assert.equal(voidSchema.safeParse({expectedVersion:2,reason:'Entered twice in error'}).success,true);
  assert.equal(voidSchema.safeParse({expectedVersion:2,reason:'oops'}).success,false);
  assert.equal(voidSchema.safeParse({expectedVersion:0,reason:'Entered twice in error'}).success,false);
});
test('weights cannot be negative or passed as floating point',()=>{
  assert.equal(receiveSchema.safeParse({...item,grossWeightG:-1}).success,false);
  assert.equal(receiveSchema.safeParse({...item,grossWeightG:0.125}).success,false);
});
