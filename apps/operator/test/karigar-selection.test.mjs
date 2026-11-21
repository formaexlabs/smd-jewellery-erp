import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {canUseJobDetail,canApplyJobDetail,makeLotSearchParams} from '../src/karigar-selection.mjs';

const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
test('a job action cannot use details belonging to another job',()=>{
 assert.equal(canUseJobDetail(a,a),true);
 assert.equal(canUseJobDetail(b,a),false);
 assert.equal(canUseJobDetail(null,a),false);
});
test('an older job response is discarded after selecting a new job',()=>{
 assert.equal(canApplyJobDetail({requestedJobId:a,selectedJobId:a,requestSequence:4,currentSequence:4,alive:true}),true);
 assert.equal(canApplyJobDetail({requestedJobId:a,selectedJobId:b,requestSequence:4,currentSequence:5,alive:true}),false);
 assert.equal(canApplyJobDetail({requestedJobId:a,selectedJobId:a,requestSequence:4,currentSequence:5,alive:true}),false);
 assert.equal(canApplyJobDetail({requestedJobId:a,selectedJobId:a,requestSequence:4,currentSequence:4,alive:false}),false);
});
test('bullion searches preserve their filter while moving through pages',()=>{
 const first=new URLSearchParams(makeLotSearchParams({search:'QC shelf'}));
 const next=new URLSearchParams(makeLotSearchParams({search:'QC shelf',cursor:'eyJ2IjoyfQ'}));
 assert.equal(first.get('q'),'QC shelf');
 assert.equal(first.has('cursor'),false);
 assert.equal(next.get('q'),'QC shelf');
 assert.equal(next.get('cursor'),'eyJ2IjoyfQ');
 assert.throws(()=>makeLotSearchParams({cursor:'a/b'}),/cursor/);
 assert.throws(()=>makeLotSearchParams({limit:101}),/limit/);
});

test('changing the work-order filter does not cancel the active job detail request',()=>{
 const jsx=readFileSync(new URL('../src/KarigarCustody.jsx',import.meta.url),'utf8');
 const lifetime=jsx.match(/useEffect\(\(\)=>\{\s*alive\.current=true;[\s\S]*?\},\[api\]\);/);
 const filter=jsx.match(/useEffect\(\(\)=>\{\s*void loadPage\(\);[\s\S]*?\},\[api,doneFilter\]\);/);
 assert.ok(lifetime,'Component lifetime must have its own effect');
 assert.ok(filter,'Job-filter refresh must have its own effect');
 assert.ok(!filter[0].includes('detailSequence.current++'));
 assert.ok(!filter[0].includes('alive.current=false'));
});
