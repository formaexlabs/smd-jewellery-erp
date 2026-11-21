import {assertDisposableDatabaseUrl} from './helpers/test-database-url.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

const url=process.env.SMD_TEST_DATABASE_URL;
// Guard even when the integration suite is run directly, bypassing PowerShell.
if(url)assertDisposableDatabaseUrl(url);
if(!url){
 test('Offline pilot queue database safety', {skip:'Requires migrated disposable smd_erp_test database with migration 008'},()=>{});
}else{
 let database;
 try{database=new URL(url);}catch{throw Error('Invalid test database URL');}
 if(!['postgres:','postgresql:'].includes(database.protocol)||
    database.pathname!=='/smd_erp_test')
   throw Error('Refusing pilot queue tests outside exact disposable smd_erp_test database');
 const {Pool}=await import('pg');
 const db=new Pool({connectionString:url,max:3});
 const id=()=>randomUUID();
 async function account(){
  const org=(await db.query(
   'INSERT INTO organisations(name) VALUES($1) RETURNING id',
   ['SMD queued stock pilot '+id()])).rows[0].id;
  const email='pilot-'+id()+'@example.invalid';
  const user=(await db.query(
   'INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id',
   [email,'disabled-test-only-hash'])).rows[0].id;
  await db.query(
   'INSERT INTO memberships(organisation_id,user_id,role) VALUES($1,$2,$3)',
   [org,user,'STOCK_OPERATOR']);
  const cloudUser=id(),device=id();
  await db.query(
   'INSERT INTO smd_sync_bindings(organisation_id,local_user_id,cloud_user_id,cloud_email,device_id) VALUES($1,$2,$3,$4,$5)',
   [org,user,cloudUser,email,device]);
  return {org,user,cloudUser,device};
 }
 const receipt={kind:'RECEIVE',tagCode:'SMD-RNG-'+id().slice(0,8).toUpperCase(),
  description:'Exact metal weight pilot',category:'Rings',metal:'GOLD',
  purityPermille:'916.0',grossWeightG:'10.000',deductionWeightG:'2.000',
  location:'QC counter'};
 test('SQL pilot queue: immutable original payload, matching identity and one-way acknowledgements',async()=>{
  try{
   const name=(await db.query('SELECT current_database() AS name')).rows[0].name;
   assert.equal(name,'smd_erp_test');
   const schema=await db.query("SELECT to_regclass('smd_cloud_stock_command_outbox') IS NOT NULL AS installed");
   assert.equal(schema.rows[0]?.installed,true,'Apply migrations 001–008 to disposable smd_erp_test');
   const a=await account(),b=await account(),operation=id();
   await db.query(
    'INSERT INTO smd_cloud_stock_command_outbox(organisation_id,operation_id,local_user_id,cloud_user_id,device_id,command) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
    [a.org,operation,a.user,a.cloudUser,a.device,JSON.stringify(receipt)]);
   const queued=await db.query(
    'SELECT state,cloud_sequence,command FROM smd_cloud_stock_command_outbox WHERE organisation_id=$1 AND operation_id=$2',
    [a.org,operation]);
   assert.equal(queued.rows[0].state,'PENDING');
   assert.equal(queued.rows[0].cloud_sequence,null);
   assert.deepEqual(queued.rows[0].command,receipt);
   // This is only a pending cloud request, not a business stock receipt.
   const physical=await db.query(
    'SELECT count(*)::int AS total FROM inventory_items WHERE organisation_id=$1',
    [a.org]);
   assert.equal(physical.rows[0].total,0);
   await assert.rejects(db.query(
    'UPDATE smd_cloud_stock_command_outbox SET command=$3::jsonb WHERE organisation_id=$1 AND operation_id=$2',
    [a.org,operation,JSON.stringify({...receipt,grossWeightG:'12.000'})]),
    /immutable|cannot be rewritten/i);
   await assert.rejects(db.query(
    'UPDATE smd_cloud_stock_command_outbox SET cloud_user_id=$3 WHERE organisation_id=$1 AND operation_id=$2',
    [a.org,operation,b.cloudUser]),/immutable|cannot be rewritten/i);
   await assert.rejects(db.query(
    'DELETE FROM smd_cloud_stock_command_outbox WHERE organisation_id=$1 AND operation_id=$2',
    [a.org,operation]),/cannot be deleted|immutable/i);
   await assert.rejects(db.query(
    'INSERT INTO smd_cloud_stock_command_outbox(organisation_id,operation_id,local_user_id,cloud_user_id,device_id,command) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
    [a.org,id(),a.user,b.cloudUser,b.device,JSON.stringify(receipt)]),
    /foreign key/i);
   await db.query(
    `UPDATE smd_cloud_stock_command_outbox
      SET state='ACKED',cloud_sequence=$3,cloud_response=$4::jsonb,
          acked_at=now(),attempts=attempts+1
      WHERE organisation_id=$1 AND operation_id=$2`,
    [a.org,operation,1,JSON.stringify({pilotOnly:true,sequence:1})]);
   await assert.rejects(db.query(
    'UPDATE smd_cloud_stock_command_outbox SET attempts=attempts+1 WHERE organisation_id=$1 AND operation_id=$2',
    [a.org,operation]),/immutable|cannot be rewritten/i);
   const replay=await db.query(
    'SELECT state,cloud_sequence FROM smd_cloud_stock_command_outbox WHERE organisation_id=$1 AND operation_id=$2',
    [a.org,operation]);
   assert.equal(replay.rows[0].state,'ACKED');
   assert.equal(replay.rows[0].cloud_sequence,'1');
   assert.equal((await db.query(
    'SELECT count(*)::int AS total FROM smd_cloud_stock_command_outbox WHERE organisation_id=$1',
    [b.org])).rows[0].total,0);
   // A rejected request must stay discoverable after more than 25 newer
   // successes for the same operator; never rely on latest-N filtering.
   const historicalRejected=id();
   await db.query(`INSERT INTO smd_cloud_stock_command_outbox(
    organisation_id,operation_id,local_user_id,cloud_user_id,device_id,
    command,state,attempts,last_error,created_at)
    VALUES($1,$2,$3,$4,$5,$6::jsonb,'BLOCKED',1,'Stale version',now()-interval '2 days')`,
    [a.org,historicalRejected,a.user,a.cloudUser,a.device,JSON.stringify(receipt)]);
   for(let i=0;i<30;i++){
    await db.query(`INSERT INTO smd_cloud_stock_command_outbox(
     organisation_id,operation_id,local_user_id,cloud_user_id,device_id,
     command,state,attempts,cloud_sequence,cloud_response,acked_at)
     VALUES($1,$2,$3,$4,$5,$6::jsonb,'ACKED',1,$7,$8::jsonb,now())`,
     [a.org,id(),a.user,a.cloudUser,a.device,JSON.stringify(receipt),
      i+50,JSON.stringify({pilotOnly:true,sequence:i+50})]);
   }
   const recent=(await db.query(`SELECT operation_id
     FROM smd_cloud_stock_command_outbox
     WHERE organisation_id=$1 AND local_user_id=$2
     ORDER BY created_at DESC,operation_id DESC LIMIT 25`,
     [a.org,a.user])).rows;
   assert.equal(recent.some(row=>row.operation_id===historicalRejected),false);
   const filtered=(await db.query(`SELECT operation_id,state
     FROM smd_cloud_stock_command_outbox
     WHERE organisation_id=$1 AND local_user_id=$2
       AND ($3::text IS NULL OR state=$3)
     ORDER BY created_at DESC,operation_id DESC LIMIT $4 OFFSET $5`,
     [a.org,a.user,'BLOCKED',26,0])).rows;
   assert.equal(filtered.some(row=>row.operation_id===historicalRejected),true);
   assert.ok(filtered.every(row=>row.state==='BLOCKED'));
   const outsider=(await db.query(`SELECT operation_id
     FROM smd_cloud_stock_command_outbox
     WHERE organisation_id=$1 AND local_user_id=$2 AND state='BLOCKED'`,
     [b.org,b.user])).rows;
   assert.equal(outsider.length,0);
  }finally{await db.end();}
 });
}
