import test from 'node:test';
import assert from 'node:assert/strict';
import {BOOTSTRAP_LOCK_KEYS} from '../src/bootstrap-lock.mjs';
import {assertDisposableDatabaseUrl} from './helpers/test-database-url.mjs';

const url=process.env.SMD_TEST_DATABASE_URL;
if(url)assertDisposableDatabaseUrl(url);
if(!url){
 test('first-admin concurrency transaction lock (requires disposable local PostgreSQL)',{
  skip:'No SMD_TEST_DATABASE_URL; PostgreSQL concurrency NOT verified'},()=>{});
}else{
 const {Pool}=await import('pg');
 test('two PostgreSQL clients cannot hold the same bootstrap lock simultaneously',async()=>{
  const pool=new Pool({connectionString:url,max:2,statement_timeout:7000});
  let a,b;
  try{
   a=await pool.connect();b=await pool.connect();
   assert.equal((await a.query('SELECT current_database() AS db')).rows[0].db,'smd_erp_test');
   await a.query('BEGIN');
   await b.query('BEGIN');
   await a.query('SELECT pg_advisory_xact_lock($1::int,$2::int)',BOOTSTRAP_LOCK_KEYS);
   const busy=await b.query('SELECT pg_try_advisory_xact_lock($1::int,$2::int) AS acquired',
     BOOTSTRAP_LOCK_KEYS);
   assert.equal(busy.rows[0].acquired,false);
   await a.query('ROLLBACK');
   const released=await b.query('SELECT pg_try_advisory_xact_lock($1::int,$2::int) AS acquired',
     BOOTSTRAP_LOCK_KEYS);
   assert.equal(released.rows[0].acquired,true);
  }finally{
   if(a)await a.query('ROLLBACK').catch(()=>{});
   if(b)await b.query('ROLLBACK').catch(()=>{});
   a?.release();b?.release();await pool.end();
  }
 });
}
