import test from 'node:test';
import assert from 'node:assert/strict';
import {createCanonicalPosting,decimalToPostingAtoms,postingAtomsToDecimal} from '../src/canonical-posting.mjs';

const U=n=>String(n).repeat(8)+'-'+String(n).repeat(4)+'-4'+String(n).repeat(3)+
 '-8'+String(n).repeat(3)+'-'+String(n).repeat(12);
const line=(account,unit,deltaAtoms)=>({accountId:U(account),unit,deltaAtoms});
const request=()=>({schema:'SMD_POSTING_COMMAND_V1',organisationId:U(1),operationId:U(2),
 actorId:U(3),deviceId:U(4),domain:'JEWELLERY',intent:'STOCK_RECEIPT',
 expectedVersions:[{entityKind:'STOCK_ITEM',entityId:U(5),version:0}],
 lines:[line(6,'GOLD_FINE_MG','123456'),line(7,'GOLD_FINE_MG','-123456')]});

test('exact grams in integer milligrams are balanced and stable',()=>{
 const output=createCanonicalPosting(request());
 assert.match(output.fingerprint,/^[0-9a-f]{64}$/);
 assert.equal(output.canonical.lines.length,2);
 assert.equal(Object.isFrozen(output.canonical.lines),true);
 assert.equal(Object.isFrozen(output.canonical.lines[0]),true);
});
test('line order and expected-version order do not change operation fingerprint',()=>{
 const a=request();a.expectedVersions.push({entityKind:'LOT',entityId:U(8),version:3});
 const b={...a,lines:[...a.lines].reverse(),expectedVersions:[...a.expectedVersions].reverse()};
 assert.equal(createCanonicalPosting(a).fingerprint,createCanonicalPosting(b).fingerprint);
});
test('same operation ID with different amounts produces different fingerprints',()=>{
 const a=request(),b=request();
 b.lines=[line(6,'GOLD_FINE_MG','123457'),line(7,'GOLD_FINE_MG','-123457')];
 assert.notEqual(createCanonicalPosting(a).fingerprint,createCanonicalPosting(b).fingerprint);
});
test('balanced gold cannot hide unbalanced INR',()=>{
 const a=request();a.lines.push(line(8,'INR_PAISE','900'));
 assert.throws(()=>createCanonicalPosting(a),/Unbalanced posting for INR_PAISE/);
});
test('separate gold and INR journals can each balance exactly',()=>{
 const a=request();a.lines.push(line(8,'INR_PAISE','987654321012345'),line(9,'INR_PAISE','-987654321012345'));
 assert.equal(createCanonicalPosting(a).canonical.lines.length,4);
});
test('rejects floats, exponent notation, negative zero, zero, leading zeros and unsafe amounts',()=>{
 for(const value of [1,0,1.25,'1.0','1e5','-0','0','01','-01','+1','9999999999999999999',null]){
  const a=request();a.lines[0].deltaAtoms=value;
  assert.throws(()=>createCanonicalPosting(a),undefined,'Rejected '+String(value));
 }
});
test('never accepts duplicate posting account lines or entity versions',()=>{
 const a=request();a.lines.push(line(6,'GOLD_FINE_MG','2'));
 assert.throws(()=>createCanonicalPosting(a),/Duplicate account\/unit/);
 const b=request();b.expectedVersions.push({...b.expectedVersions[0]});
 assert.throws(()=>createCanonicalPosting(b),/Duplicate expected entity/);
});
test('rejects extraneous authority fields and invalid versions',()=>{
 for(const extra of [{admin:true},{role:'ADMIN'},{approved:true},{payload:{}}]){
  assert.throws(()=>createCanonicalPosting({...request(),...extra}),/Unexpected or missing/);
 }
 for(const version of [0.1,-1,2147483648,'3',NaN]){
  const a=request();a.expectedVersions[0].version=version;
  assert.throws(()=>createCanonicalPosting(a),/Invalid optimistic/);
 }
});
test('rejects cross-protocol and unsupported unit/intent/domain',()=>{
 for(const [key,value] of [['schema','SMD_COMMAND_V2'],['domain','UNKNOWN'],
 ['intent','stock receipt']]){
  const a=request();a[key]=value;assert.throws(()=>createCanonicalPosting(a));
 }
 const a=request();a.lines[0].unit='USD';assert.throws(()=>createCanonicalPosting(a));
});
test('rejects empty and oversized ledgers, nil UUID, and prototype objects',()=>{
 const a=request();a.lines=[];assert.throws(()=>createCanonicalPosting(a));
 const b=request();b.organisationId='00000000-0000-0000-0000-000000000000';
 assert.throws(()=>createCanonicalPosting(b));
 const c=Object.create({role:'ADMIN'});Object.assign(c,request());
 assert.throws(()=>createCanonicalPosting(c));
});

test('rupees, grams and carats convert to canonical atoms without floating point',()=>{
 assert.equal(decimalToPostingAtoms('INR_PAISE','999.95'),'99995');
 assert.equal(decimalToPostingAtoms('GOLD_FINE_MG','10.001'),'10001');
 assert.equal(decimalToPostingAtoms('STONE_1E4_CT','0.0001'),'1');
 assert.equal(decimalToPostingAtoms('SILVER_FINE_MG','-0.005'),'-5');
 assert.equal(postingAtomsToDecimal('GOLD_FINE_MG','10001'),'10.001');
 assert.equal(postingAtomsToDecimal('INR_PAISE','-5'),'-0.05');
});
test('decimal helpers fail closed on excess precision, exponents, whitespace and negative zero',()=>{
 for(const value of ['1.001','1e3',' 1','01','-0','-0.00','0.000','12345678901234567890'])
  assert.throws(()=>decimalToPostingAtoms('INR_PAISE',value));
 assert.throws(()=>postingAtomsToDecimal('STONE_1E4_CT','-0'));
 assert.throws(()=>decimalToPostingAtoms('USD','1.00'));
});

test('sparse arrays cannot bypass balancing or expected entity validation',()=>{
 const sparse=request();
 sparse.lines=new Array(2);
 assert.throws(()=>createCanonicalPosting(sparse),/Sparse posting lines/);
 const partial=request();
 delete partial.lines[1];
 assert.throws(()=>createCanonicalPosting(partial),/Sparse posting lines/);
 const versions=request();
 versions.expectedVersions=new Array(1);
 assert.throws(()=>createCanonicalPosting(versions),/Sparse expected entity versions/);
 const versionHole=request();
 versionHole.expectedVersions.length=2;
 assert.throws(()=>createCanonicalPosting(versionHole),/Sparse expected entity versions/);
});
