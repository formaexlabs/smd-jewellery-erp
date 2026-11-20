// Read-only, fail-closed desktop schema preflight. Migrations 001–010
// must be complete before the operator may use the local inventory reader.
// This does not install/migrate databases or alter any customer inventory.
export const CORE_TABLES=Object.freeze([
 'organisations','users','memberships','sessions','operator_events',
 'inventory_items','inventory_events','operation_receipts',
 'stone_packets','stone_packet_events','jewellery_stone_allocations',
 'bullion_lots','bullion_events','bullion_jewellery_allocations',
 'karigars','karigar_jobs','karigar_issues','karigar_returns',
 'karigar_job_events','manufacturing_scrap',
 'karigar_production_vouchers','manufacturing_qc_events',
 'smd_jangad_parties','smd_jangad_vouchers',
 'smd_jangad_issue_lines','smd_jangad_active_items','smd_jangad_returns'
]);
export const CORE_IMMUTABLE_TRIGGERS=Object.freeze([
 ['inventory_events','inventory_events_immutable'],
 ['operator_events','operator_events_immutable'],
 ['stone_packet_events','stone_events_immutable'],
 ['jewellery_stone_allocations','jewellery_stone_allocations_immutable'],
 ['bullion_events','bullion_events_immutable'],
 ['karigar_issues','karigar_issues_immutable'],
 ['karigar_returns','karigar_returns_immutable'],
 ['bullion_jewellery_allocations','bullion_jewellery_allocations_immutable'],
 ['karigar_job_events','karigar_job_events_immutable'],
 ['manufacturing_scrap','manufacturing_scrap_immutable'],
 ['karigar_production_vouchers','karigar_production_vouchers_immutable'],
 ['manufacturing_qc_events','manufacturing_qc_events_immutable'],
 ['smd_jangad_issue_lines','smd_jangad_issues_immutable'],
 ['smd_jangad_returns','smd_jangad_returns_immutable']
]);
export const CUSTODY_TRIGGERS=Object.freeze([
 // Exact PostgreSQL tgtype bits: ROW=1, BEFORE=2, INSERT=4,
 // DELETE=8, UPDATE=16. Missing or replaced guards must block startup.
 ['smd_jangad_active_items','smd_jangad_active_integrity',31],
 ['smd_jangad_active_items','smd_jangad_bump_stock_version',13],
 ['smd_jangad_issue_lines','smd_jangad_capture_stock_snapshot',7],
 ['smd_jangad_issue_lines','smd_jangad_issue_reserve',5],
 ['inventory_items','smd_jangad_block_reserved_stock_edits',27],
 ['smd_jangad_vouchers','smd_jangad_voucher_insert_guard',7],
 ['smd_jangad_vouchers','smd_jangad_seal_guard',27],
 ['smd_jangad_vouchers','smd_jangad_must_seal',5],
 ['smd_jangad_returns','smd_jangad_return_guard',5]
]);

const fail=reason=>{
 throw Error('Local SMD database verification failed: '+reason+
  '. Stop and verify migrations 001–010 on this database; no changes were made.');
};
export async function verifyCoreLocalSchema(db){
 if(!db||typeof db.query!=='function')fail('a database connection is required');
 const tables=await db.query(`SELECT c.relname AS name,c.relkind AS kind
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname=ANY($1::text[])`,[CORE_TABLES]);
 const present=new Set((tables.rows??[])
  .filter(r=>r.kind==='r'||r.kind==='p').map(r=>r.name));
 const missing=CORE_TABLES.filter(name=>!present.has(name));
 if(missing.length)fail('missing required tables: '+missing.join(', '));

 const triggerNames=[...CORE_IMMUTABLE_TRIGGERS.map(([,name])=>name),
  ...CUSTODY_TRIGGERS.map(([,name])=>name)];
 const triggerResult=await db.query(`SELECT c.relname AS table_name,t.tgname AS trigger_name,
  t.tgenabled AS enabled,t.tgtype AS trigger_type,
  t.tgdeferrable AS deferrable,t.tginitdeferred AS initially_deferred,
  p.proname AS function_name,nf.nspname AS function_schema
  FROM pg_catalog.pg_trigger t
  JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  JOIN pg_catalog.pg_proc p ON p.oid=t.tgfoid
  JOIN pg_catalog.pg_namespace nf ON nf.oid=p.pronamespace
  WHERE n.nspname='public' AND NOT t.tgisinternal
    AND t.tgname=ANY($1::text[])`,[triggerNames]);
 const enabled=new Set((triggerResult.rows??[]).filter(r=>
  ['O','A'].includes(r.enabled)&&Number(r.trigger_type)===27&&
  r.function_name==='smd_block_posted_changes'&&
  r.function_schema==='public').map(r=>r.table_name+'/'+r.trigger_name));
 const missingTriggers=CORE_IMMUTABLE_TRIGGERS
  .filter(([table,trigger])=>!enabled.has(table+'/'+trigger))
  .map(([table,trigger])=>table+'.'+trigger);
 if(missingTriggers.length)fail('missing, disabled or replaced immutability triggers: '+
   missingTriggers.join(', '));
 const custodyOK=new Set((triggerResult.rows??[]).filter(r=>
  ['O','A'].includes(r.enabled)&&r.function_schema==='public'&&
  CUSTODY_TRIGGERS.some(([table,fn,type])=>
   table===r.table_name&&fn===r.trigger_name&&
   fn===r.function_name&&Number(r.trigger_type)===type&&
   (fn!=='smd_jangad_must_seal'||
     (r.deferrable===true&&r.initially_deferred===true))))
  .map(r=>r.table_name+'/'+r.trigger_name));
 const missingCustody=CUSTODY_TRIGGERS
  .filter(([table,name])=>!custodyOK.has(table+'/'+name))
  .map(([table,name])=>table+'.'+name);
 if(missingCustody.length)fail('missing, disabled or replaced Jangad custody guards: '+
   missingCustody.join(', '));

 const constrained=await db.query(`SELECT c.conname,c.convalidated,
  pg_catalog.pg_get_constraintdef(c.oid) AS definition
  FROM pg_catalog.pg_constraint c
  JOIN pg_catalog.pg_class r ON r.oid=c.conrelid
  JOIN pg_catalog.pg_namespace n ON n.oid=r.relnamespace
  WHERE n.nspname='public' AND
    ((r.relname='inventory_items' AND c.conname='inventory_items_status_check')
      OR (r.relname='inventory_events' AND c.conname='inventory_events_type_check'))`);
 const constraints=new Map((constrained.rows??[]).map(r=>[r.conname,r]));
 for(const [name,required] of [
  ['inventory_items_status_check',['QC_HOLD']],
  ['inventory_events_type_check',['PRODUCED','QC_RELEASED']]
 ]){
  const row=constraints.get(name);
  if(!row||row.convalidated!==true||
     required.some(x=>!String(row.definition||'').includes("'"+x+"'")))
   fail('manufacturing status/event constraints are missing or incomplete');
 }
 return {coreReady:true,minimumMigration:10,tablesChecked:CORE_TABLES.length,
  immutableTriggersChecked:CORE_IMMUTABLE_TRIGGERS.length,
  custodyTriggersChecked:CUSTODY_TRIGGERS.length};
}
