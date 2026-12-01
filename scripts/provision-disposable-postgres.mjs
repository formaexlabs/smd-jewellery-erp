// Run ONCE against a completely empty, explicitly opted-in loopback
// PostgreSQL 16+ database named exactly smd_erp_test. Never use for customer data.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {assertDisposableDatabaseUrl} from '../apps/api/test/helpers/test-database-url.mjs';
import {assertPostgres16} from './postgres-version.mjs';

export function requireDisposableProvisioning(env){
 if(env.SMD_APPLY_DISPOSABLE_MIGRATIONS!=='YES_APPLY_TO_EMPTY_TEST_DB')
  throw Error('Explicit SMD_APPLY_DISPOSABLE_MIGRATIONS opt-in is required');
 return assertDisposableDatabaseUrl(env.SMD_TEST_DATABASE_URL);
}

export function isTransactionalMigrationText(sql){
 if(typeof sql!=='string')return false;
 const statement=sql.replace(/^(?:\\s*--[^\\n]*\\n|\\s*\\n)*/,'').trim();
 return statement.startsWith('BEGIN;')&&statement.endsWith('COMMIT;');
}

export async function provisionDisposableTestDatabase(env=process.env){
 const url=requireDisposableProvisioning(env);
 const require=createRequire(new URL('../apps/api/package.json',import.meta.url));
 const {Client}=require('pg');
 const cx=new Client({connectionString:url,connectionTimeoutMillis:4000,
  statement_timeout:20000});
 let connected=false;
 try{
  await cx.connect();connected=true;
  const verification=await cx.query(
   'SELECT current_database() AS db,inet_server_addr()::text AS server_addr, '+
   "current_setting('server_version_num') AS server_version_num");
  const info=verification.rows[0];
  if(info?.db!=='smd_erp_test'||
     !['127.0.0.1','::1'].includes(info?.server_addr))
   throw Error('Refusing migration: not a loopback smd_erp_test server');
  assertPostgres16(info.server_version_num);
  const existing=await cx.query(
   'SELECT count(*)::int AS n FROM pg_catalog.pg_class c '+
   'JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace '+
   "WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S')");
  if(existing.rows[0]?.n!==0)
   throw Error('Refusing migration: disposable public schema is not empty');

  const base=path.resolve(path.dirname(fileURLToPath(import.meta.url)),
   '../apps/api/db');
  const migrations=[
   '001_foundation.sql','002_stone_packets.sql',
   '003_jewellery_bom.sql','004_bullion_karigar.sql',
   '005_manufacturing.sql','006_local_sync.sql',
   '007_cloud_stock_projection.sql',
   '008_cloud_stock_command_outbox.sql',
   '009_local_ledger.sql','010_isolated_jangad_custody.sql'
  ];
  for(const migration of migrations){
   const sql=await fs.readFile(path.join(base,migration),'utf8');
   if(!isTransactionalMigrationText(sql))
    throw Error('Non-transactional migration refused: '+migration);
   try{await cx.query(sql);}
   catch(e){
    await cx.query('ROLLBACK').catch(()=>{});
    throw Error('Disposable migration '+migration+' failed: '+e.message);
   }
  }
  const check=await cx.query(
   "SELECT to_regclass('public.organisations') AS org, "+
   "to_regclass('public.smd_ledger_postings') AS ledger, "+
   "to_regclass('public.smd_jangad_vouchers') AS jangad");
  if(!check.rows[0]?.org||!check.rows[0]?.ledger||!check.rows[0]?.jangad)
   throw Error('Disposable schema verification failed after migrations');
  return {database:'smd_erp_test',migrationsApplied:migrations.length,
   postgresMajor:Math.floor(Number(info.server_version_num)/10000),disposableOnly:true};
 }finally{if(connected)await cx.end().catch(()=>{});}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 provisionDisposableTestDatabase().then(
  result=>console.log('Disposable SMD migration ready:',JSON.stringify(result))
 ).catch(e=>{console.error('Disposable SMD migration REFUSED:',e.message);
  process.exitCode=1;});
}
