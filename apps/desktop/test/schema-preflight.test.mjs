import test from 'node:test';
import assert from 'node:assert/strict';
import {CORE_TABLES,CORE_IMMUTABLE_TRIGGERS,CUSTODY_TRIGGERS,verifyCoreLocalSchema}
 from '../src/schema-preflight.mjs';

function fixture({missingTable=null,disabledTrigger=null,replacedTrigger=null,
 missingConstraint=null,omitQCStatus=false,wrongTriggerType=null,
 missingCustodyTrigger=null,wrongCustodyFunction=null,notDeferred=false}={}){
 const queries=[];
 const db={query:async(sql,args=[])=>{
  queries.push({sql,args});
  if(sql.includes('pg_catalog.pg_class c')&&!sql.includes('pg_catalog.pg_trigger'))
   return {rows:CORE_TABLES.filter(t=>t!==missingTable).map(name=>({name,kind:'r'}))};
  if(sql.includes('pg_catalog.pg_trigger'))
   return {rows:[
    ...CORE_IMMUTABLE_TRIGGERS.map(([table_name,trigger_name])=>({
     table_name,trigger_name,enabled:trigger_name===disabledTrigger?'D':'O',
     trigger_type:trigger_name===wrongTriggerType?19:27,
     function_name:trigger_name===replacedTrigger?'noop':'smd_block_posted_changes',
     function_schema:'public'
    })),
    ...CUSTODY_TRIGGERS.filter(([,name])=>name!==missingCustodyTrigger)
     .map(([table_name,trigger_name,trigger_type])=>({
      table_name,trigger_name,enabled:trigger_name===disabledTrigger?'D':'O',
      trigger_type:trigger_name===wrongTriggerType?19:trigger_type,
      function_name:trigger_name===wrongCustodyFunction?'noop':trigger_name,
      function_schema:'public',
      deferrable:trigger_name==='smd_jangad_must_seal'&&!notDeferred,
      initially_deferred:trigger_name==='smd_jangad_must_seal'&&!notDeferred
     }))
   ]};
  if(sql.includes('pg_catalog.pg_constraint'))
   return {rows:[
    {conname:'inventory_items_status_check',convalidated:true,
     definition:omitQCStatus?"CHECK (status IN ('AVAILABLE','VOIDED'))":
       "CHECK (status IN ('AVAILABLE','VOIDED','QC_HOLD'))"},
    {conname:'inventory_events_type_check',convalidated:true,
     definition:"CHECK (type IN ('RECEIVED','RELOCATED','VOIDED','PRODUCED','QC_RELEASED'))"}
   ].filter(x=>x.conname!==missingConstraint)};
  throw Error('Unexpected SQL');
 }};
 return {db,queries};
}

test('complete 001–010 schema passes a read-only structural inspection',async()=>{
 const {db,queries}=fixture();
 const result=await verifyCoreLocalSchema(db);
 assert.deepEqual(result,{
  coreReady:true,minimumMigration:10,
  tablesChecked:CORE_TABLES.length,
  immutableTriggersChecked:CORE_IMMUTABLE_TRIGGERS.length,
  custodyTriggersChecked:CUSTODY_TRIGGERS.length
 });
 assert.equal(queries.length,3);
 assert.ok(queries.every(x=>/^SELECT\b/i.test(x.sql.trim())));
 assert.deepEqual(queries[0].args,[CORE_TABLES]);
 assert.deepEqual(queries[1].args,[[...CORE_IMMUTABLE_TRIGGERS.map(([,name])=>name),
  ...CUSTODY_TRIGGERS.map(([,name])=>name)]]);
 assert.deepEqual(queries[2].args,[]);
});
test('incomplete core migrations block the operator from starting',async()=>{
 const {db}=fixture({missingTable:'stone_packet_events'});
 await assert.rejects(verifyCoreLocalSchema(db),/missing required tables: stone_packet_events/);
});
test('disabled or redirected immutable history triggers fail closed',async()=>{
 for(const flags of [
  {disabledTrigger:'manufacturing_qc_events_immutable'},
  {replacedTrigger:'bullion_events_immutable'},
  {wrongTriggerType:'inventory_events_immutable'}
 ]){
  const {db}=fixture(flags);
  await assert.rejects(verifyCoreLocalSchema(db),/immutability triggers/);
 }
});
test('manufacturing constraints must include QC hold and immutable production events',async()=>{
 for(const flags of [
  {missingConstraint:'inventory_events_type_check'},
  {omitQCStatus:true}
 ]){
  const {db}=fixture(flags);
  await assert.rejects(verifyCoreLocalSchema(db),/constraints are missing or incomplete/);
 }
});
test('no connection may be treated as an available local ERP',async()=>{
 await assert.rejects(verifyCoreLocalSchema(null),/database connection is required/);
});


test('missing, disabled, redirected or incorrectly scheduled custody guards block startup',async()=>{
 for(const flags of [
  {missingCustodyTrigger:'smd_jangad_return_guard'},
  {disabledTrigger:'smd_jangad_issue_reserve'},
  {disabledTrigger:'smd_jangad_bump_stock_version'},
  {missingCustodyTrigger:'smd_jangad_bump_stock_version'},
  {wrongCustodyFunction:'smd_jangad_block_reserved_stock_edits'},
  {wrongTriggerType:'smd_jangad_capture_stock_snapshot'},
  {notDeferred:true}
 ]){
  const {db}=fixture(flags);
  await assert.rejects(verifyCoreLocalSchema(db),/Jangad custody guards/);
 }
});
test('missing Jangad active reservations table blocks stock availability reads',async()=>{
 const {db}=fixture({missingTable:'smd_jangad_active_items'});
 await assert.rejects(verifyCoreLocalSchema(db),
  /missing required tables: smd_jangad_active_items/);
});
