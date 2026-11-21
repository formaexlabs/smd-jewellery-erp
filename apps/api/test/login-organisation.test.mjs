import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveLoginOrganisation} from '../src/login-organisation.mjs';

const a={organisation_id:'11111111-1111-4111-8111-111111111111',
 organisation_name:'SMD Jewellery'};
const b={organisation_id:'22222222-2222-4222-8222-222222222222',
 organisation_name:'Other Jeweller'};

test('one verified membership remains an ordinary single-step login',()=>{
 assert.deepEqual(resolveLoginOrganisation([a]),{
  kind:'selected',organisationId:a.organisation_id
 });
});
test('two businesses require an explicit choice; no token is inferred from first row',()=>{
 assert.deepEqual(resolveLoginOrganisation([a,b]),{
  kind:'choice',organisations:[
   {id:a.organisation_id,name:a.organisation_name},
   {id:b.organisation_id,name:b.organisation_name}
  ]
 });
 assert.deepEqual(resolveLoginOrganisation([a,b],b.organisation_id),{
  kind:'selected',organisationId:b.organisation_id
 });
});
test('cross-business and inactive membership selections fail closed',()=>{
 assert.deepEqual(resolveLoginOrganisation([a],b.organisation_id),{kind:'deny'});
 assert.deepEqual(resolveLoginOrganisation([]),{kind:'deny'});
});
test('malformed or duplicate verified membership evidence is rejected',()=>{
 for(const rows of [
  [{...a,organisation_id:'not-a-uuid'}],
  [a,a],
  [{...a,organisation_name:''}],
  [{organisation_id:a.organisation_id}],
  null
 ]){
  assert.throws(()=>resolveLoginOrganisation(rows));
 }
});
