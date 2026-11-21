import test from 'node:test';
import assert from 'node:assert/strict';
import {postIsolatedLocalLedger,LedgerConflict} from '../src/isolated-local-ledger.mjs';

const U=n=>String(n).repeat(8)+'-'+String(n).repeat(4)+'-4'+String(n).repeat(3)+
 '-8'+String(n).repeat(3)+'-'+String(n).repeat(12);
const org=U(1),actor=U(2),device=U(3),a=U(4),b=U(5),op=U(6);
const principal={organisation_id:org,user_id:actor};
const request=(operationId=op)=>({
 schema:'SMD_POSTING_COMMAND_V1',organisationId:org,operationId,
 actorId:actor,deviceId:device,domain:'ACCOUNTING',intent:'ACCOUNT_TRANSFER',
 expectedVersions:[
  {entityKind:'LEDGER_ACCOUNT',entityId:a,version:0},
  {entityKind:'LEDGER_ACCOUNT',entityId:b,version:0}
 ],
 lines:[
  {accountId:a,unit:'INR_PAISE',deltaAtoms:'1500'},
  {accountId:b,unit:'INR_PAISE',deltaAtoms:'-1500'}
 ]
});
function fixture({role='ADMIN',missingAccount=false,inactive=false,
 wrongUnit=false,failLine=false}={}){
 const accounts=new Map([
  [a,{id:a,unit:'INR_PAISE',active:!inactive,row_version:0}],
  [b,{id:b,unit:wrongUnit?'GOLD_FINE_MG':'INR_PAISE',
   active:true,row_version:0}]
 ]);
 const saved=new Map(),trace=[];
 let opened=0,released=0,committed=0,rolledBack=0;
 const db={connect:async()=>{
  opened++;
  const draft={postings:new Map(),versions:new Map(),lines:[]};
  return {query:async(sql,args=[])=>{
   trace.push({sql,args});
   if(sql==='BEGIN')return {rowCount:0,rows:[]};
   if(sql==='ROLLBACK'){rolledBack++;return {rowCount:0,rows:[]};}
   if(sql==='COMMIT'){
    for(const [id,v] of draft.versions)accounts.get(id).row_version=v;
    for(const [id,v] of draft.postings)saved.set(id,v);
    committed++;return {rowCount:0,rows:[]};
   }
   if(sql.includes('SELECT id FROM organisations'))
    return {rowCount:1,rows:[{id:org}]};
   if(sql.includes('SELECT m.role,m.active AS member_active'))
    return {rowCount:1,rows:[{role,member_active:true,user_active:true}]};
   if(sql.includes('INSERT INTO smd_ledger_postings')){
    if(saved.has(args[1]))return {rowCount:0,rows:[]};
    draft.postings.set(args[1],{
     fingerprint:args[6],canonical:JSON.parse(args[7]),sealed:false
    });
    return {rowCount:1,rows:[{operation_id:args[1]}]};
   }
   if(sql.includes('SELECT fingerprint,canonical,sealed')){
    const row=saved.get(args[1]);
    return {rowCount:row?1:0,rows:row?[row]:[]};
   }
   if(sql.includes('SELECT id,unit,active,row_version')){
    const ids=args[1].filter(x=>!missingAccount||x!==b);
    const rows=ids.map(x=>accounts.get(x));
    return {rowCount:rows.length,rows};
   }
   if(sql.includes('INSERT INTO smd_ledger_lines')){
    if(failLine&&args[2]===1)throw Error('Simulated database line failure');
    draft.lines.push(args);
    return {rowCount:1,rows:[{line_index:args[2]}]};
   }
   if(sql.includes('UPDATE smd_ledger_accounts')){
    const account=accounts.get(args[1]);
    if(account.row_version!==args[2])return {rowCount:0,rows:[]};
    draft.versions.set(args[1],args[2]+1);
    return {rowCount:1,rows:[{row_version:args[2]+1}]};
   }
   if(sql.includes('UPDATE smd_ledger_postings SET sealed=true')){
    const posting=draft.postings.get(args[1]);
    if(!posting)throw Error('No uncommitted journal');
    posting.sealed=true;
    return {rowCount:1,rows:[{operation_id:args[1]}]};
   }
   throw Error('Unexpected ledger SQL: '+sql.slice(0,100));
  },release(){released++;}};
 }};
 return {db,accounts,saved,trace,stats:()=>({opened,released,committed,rolledBack})};
}
test('complete balanced INR transfer commits sealed journal and advances both versions',async()=>{
 const x=fixture();
 const r=await postIsolatedLocalLedger({db:x.db,principal,command:request()});
 assert.equal(r.sealed,true);
 assert.equal(r.localOnly,true);
 assert.equal(r.cloudConfirmed,false);
 assert.equal(r.replayed,false);
 assert.equal(x.saved.get(op).sealed,true);
 assert.equal(x.accounts.get(a).row_version,1);
 assert.equal(x.accounts.get(b).row_version,1);
 assert.equal(x.trace.filter(x=>x.sql.includes('INSERT INTO smd_ledger_lines')).length,2);
 assert.deepEqual(x.stats(),{opened:1,released:1,committed:1,rolledBack:0});
});
test('same operation replay returns original receipt without advancing account versions',async()=>{
 const x=fixture();
 await postIsolatedLocalLedger({db:x.db,principal,command:request()});
 const original=x.saved.get(op);
 // PostgreSQL jsonb may reorder keys relative to JavaScript insertion order.
 const reverseKeys=value=>Array.isArray(value)?value.map(reverseKeys):
  value&&typeof value==='object'?Object.fromEntries(
   Object.entries(value).reverse().map(([key,val])=>[key,reverseKeys(val)])):value;
 original.canonical=reverseKeys(original.canonical);
 const r=await postIsolatedLocalLedger({db:x.db,principal,command:request()});
 assert.equal(r.replayed,true);
 assert.equal(r.sealed,true);
 assert.equal(x.accounts.get(a).row_version,1);
 assert.equal(x.accounts.get(b).row_version,1);
 assert.equal(x.trace.filter(x=>x.sql.includes('INSERT INTO smd_ledger_lines')).length,2);
});
test('reuse of an operation with changed amounts cannot be accepted',async()=>{
 const x=fixture();
 await postIsolatedLocalLedger({db:x.db,principal,command:request()});
 const diff=request();
 diff.lines[0].deltaAtoms='1600';diff.lines[1].deltaAtoms='-1600';
 await assert.rejects(postIsolatedLocalLedger({db:x.db,principal,command:diff}),
  /different journal content/);
 assert.equal(x.saved.size,1);
});
test('a new operation with stale account versions cannot overwrite a posted transfer',async()=>{
 const x=fixture();
 await postIsolatedLocalLedger({db:x.db,principal,command:request()});
 await assert.rejects(postIsolatedLocalLedger({db:x.db,principal,command:request(U(7))}),
  /version changed/);
 assert.equal(x.saved.size,1);
 assert.equal(x.stats().rolledBack,1);
});
test('cross-business, inactive or wrong-unit account references are refused',async()=>{
 for(const opts of [{missingAccount:true},{inactive:true},{wrongUnit:true}]){
  const x=fixture(opts);
  await assert.rejects(postIsolatedLocalLedger({db:x.db,principal,command:request()}),
   /missing or cross-business|inactive or uses/);
  assert.equal(x.saved.size,0);
  assert.equal(x.stats().rolledBack,1);
 }
});
test('a missing active ADMIN and impersonated business are denied',async()=>{
 const x=fixture({role:'VIEWER'});
 await assert.rejects(postIsolatedLocalLedger({db:x.db,principal,command:request()}),
  /administrator permission/);
 assert.equal(x.stats().committed,0);
 const y=fixture();
 await assert.rejects(postIsolatedLocalLedger({db:y.db,
  principal:{organisation_id:U(9),user_id:actor},command:request()}),
  /do not match/);
 assert.equal(y.stats().opened,0);
});
test('line insertion failure rolls back receipt and version updates atomically',async()=>{
 const x=fixture({failLine:true});
 await assert.rejects(postIsolatedLocalLedger({db:x.db,principal,command:request()}),
  /Simulated database line failure/);
 assert.equal(x.saved.size,0);
 assert.equal(x.accounts.get(a).row_version,0);
 assert.equal(x.stats().rolledBack,1);
 assert.equal(x.stats().released,1);
});
test('every posted account must carry a unique expected version',async()=>{
 const x=fixture();
 const noVersions=request();noVersions.expectedVersions=[];
 await assert.rejects(postIsolatedLocalLedger({db:x.db,principal,command:noVersions}),
  /expected version/);
 const duplicate=request();duplicate.expectedVersions[1]={...duplicate.expectedVersions[0]};
 await assert.rejects(postIsolatedLocalLedger({db:x.db,principal,command:duplicate}),
  /Duplicate expected entity/);
 assert.equal(x.stats().opened,0);
});
test('this initial ledger writer cannot execute stock, karigar or invoice commands',async()=>{
 const x=fixture();const ledger=request();ledger.domain='JEWELLERY';
 await assert.rejects(postIsolatedLocalLedger({db:x.db,principal,command:ledger}),
  /Only isolated ACCOUNTING/);
 assert.equal(x.stats().opened,0);
});

test('two independent INR and fine-gold journals remain balanced in one atomic posting',async()=>{
 const x=fixture();
 const goldIn=U(8),goldOut=U(9);
 x.accounts.set(goldIn,{id:goldIn,unit:'GOLD_FINE_MG',active:true,row_version:0});
 x.accounts.set(goldOut,{id:goldOut,unit:'GOLD_FINE_MG',active:true,row_version:0});
 const doc=request();
 doc.expectedVersions.push(
  {entityKind:'LEDGER_ACCOUNT',entityId:goldIn,version:0},
  {entityKind:'LEDGER_ACCOUNT',entityId:goldOut,version:0}
 );
 doc.lines.push(
  {accountId:goldIn,unit:'GOLD_FINE_MG',deltaAtoms:'9165'},
  {accountId:goldOut,unit:'GOLD_FINE_MG',deltaAtoms:'-9165'}
 );
 const result=await postIsolatedLocalLedger({
  db:x.db,principal,command:doc
 });
 assert.equal(result.linesCount,4);
 assert.equal(x.saved.get(op).sealed,true);
 for(const id of [a,b,goldIn,goldOut])
  assert.equal(x.accounts.get(id).row_version,1);
 assert.equal(x.trace.filter(x=>x.sql.includes('INSERT INTO smd_ledger_lines')).length,4);
});
