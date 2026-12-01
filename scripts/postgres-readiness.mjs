// Read-only preflight for a disposable loopback PostgreSQL 16+ database.
// This does not provision or modify schemas, users or jeweller business data.
import {createRequire} from 'node:module';
import {assertDisposableDatabaseUrl} from '../apps/api/test/helpers/test-database-url.mjs';
import {assertPostgres16} from './postgres-version.mjs';

export async function probeDisposablePostgres(url,{ClientClass}={}){
 const connectionString=assertDisposableDatabaseUrl(url);
 const Client=ClientClass??createRequire(new URL('../apps/api/package.json',import.meta.url))('pg').Client;
 // Client-side query_timeout bounds suspended backend/network responses;
 // server-side statement_timeout alone is not a deadline for the caller.
 const cx=new Client({connectionString,connectionTimeoutMillis:4000,
  statement_timeout:5000,query_timeout:5000});
 let connected=false;
 try{
  await cx.connect();connected=true;
  const result=await cx.query(
   'SELECT current_database() AS name, inet_server_addr()::text AS server_addr, '+
   "current_setting('server_version_num') AS server_version_num, "+
   "to_regclass('public.organisations') AS organisations, "+
   "to_regclass('public.smd_ledger_postings') AS ledger, "+
   "to_regclass('public.smd_ledger_lines') AS lines, "+
   "to_regclass('public.smd_sync_outbox') AS outbox, "+
   "to_regclass('public.smd_jangad_vouchers') AS jangad, "+
   "to_regclass('public.smd_jangad_returns') AS jangad_returns, "+
   "to_regclass('public.smd_jangad_active_items') AS jangad_active, "+
   "to_regclass('public.smd_jangad_issue_lines') AS jangad_lines"
  );
  const row=result.rows?.[0];
  if(result.rowCount!==1||row?.name!=='smd_erp_test'||
    !['127.0.0.1','::1'].includes(row?.server_addr)||
    !row?.organisations||!row?.ledger||!row?.lines||!row?.outbox||
    !row?.jangad||!row?.jangad_returns||!row?.jangad_active||!row?.jangad_lines)
   throw Error('Disposable PostgreSQL is not the expected loopback migrated test database');
  assertPostgres16(row.server_version_num);
  return Object.freeze({database:'smd_erp_test',loopbackVerified:true,
   requiredSchemaPresent:true,postgresMajor:Math.floor(Number(row.server_version_num)/10000)});
 }catch{
  // No raw PostgreSQL connection strings, SQL error stacks or secrets in
  // a customer-facing installer/log. The process remains stopped.
  throw Error('Disposable local PostgreSQL 16+ readiness not confirmed; installer blocked');
 }finally{
  if(connected)await cx.end().catch(()=>{});
 }
}
