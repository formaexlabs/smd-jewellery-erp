import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');

test('jewellery provenance filters on the server before selecting 100 lots',()=>{
 const src=read('MetalProvenance.jsx');
 assert.match(src,/purityPermille:String\(bom\.item\.purity_permille\)/);
 assert.match(src,/availableOnly:'true'/);
 assert.match(src,/params\.set\('cursor',cursor\)/);
 assert.match(src,/Load more eligible lots/);
 assert.doesNotMatch(src,/result\.items\.filter\(x=>mills\(x\.available_weight_g\)>0n/);
});
test('successful metal link refreshes selectable source versions and quantities',()=>{
 const src=read('MetalProvenance.jsx');
 assert.match(src,/await onUpdate\(\);[\s\S]*?setRefresh\(x=>x\+1\)/);
 assert.match(src,/setLots\(\[\]\);setNextCursor\(null\)/);
});
test('karigar work-order dialog searches and paginates the tenant register',()=>{
 const src=read('KarigarCustody.jsx');
 assert.match(src,/async function loadKarigars\(next=null,search=karigarSearch\)/);
 assert.match(src,/api\('\/v1\/karigars\?'\+q\)/);
 assert.match(src,/activeOnly:'true'/);
 assert.match(src,/q\.set\('q',search\.trim\(\)\)/);
 assert.match(src,/q\.set\('cursor',next\)/);
 assert.match(src,/Load more karigars/);
 assert.match(src,/change\('karigarId',''\)/);
 assert.doesNotMatch(src,/api\('\/v1\/karigars'\)/);
});
