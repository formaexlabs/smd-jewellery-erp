import test from 'node:test';
import assert from 'node:assert/strict';
import {probeDisposablePostgres} from '../../../scripts/postgres-readiness.mjs';

const url='postgresql://test-role:fixture-secret@127.0.0.1:5432/smd_erp_test';
const good={name:'smd_erp_test',server_addr:'127.0.0.1',server_version_num:'160001',
 organisations:'organisations',ledger:'smd_ledger_postings',
 lines:'smd_ledger_lines',outbox:'smd_sync_outbox',
 jangad:'smd_jangad_vouchers',jangad_returns:'smd_jangad_returns',
 jangad_active:'smd_jangad_active_items',jangad_lines:'smd_jangad_issue_lines'};

const fake=(row,events=[],connectError=false)=>class {
 constructor(config){
  assert.equal(config.connectionTimeoutMillis,4000);
  assert.equal(config.query_timeout,5000);
  events.push(['constructed',config.connectionTimeoutMillis]);
 }
 async connect(){events.push(['connect']);if(connectError)throw Error('confidential fixture credential');}
 async query(statement){
  events.push(['query']);
  assert.match(statement,/current_setting\\('server_version_num'\\)/);
  assert.match(statement,/SELECT current_database\\(\\)/);
  assert.match(statement,/inet_server_addr/);
  return {rowCount:row===null?0:1,rows:row?[row]:[]};
 }
 async end(){events.push(['end']);}
};

test('read-only probe accepts only the migrated disposable local PostgreSQL 16+',async()=>{
 const events=[];
 const result=await probeDisposablePostgres(url,{
  ClientClass:fake(good,events)
 });
 assert.deepEqual(result,{database:'smd_erp_test',
  loopbackVerified:true,requiredSchemaPresent:true,postgresMajor:16});
 assert.deepEqual(events.map(x=>x[0]),
  ['constructed','connect','query','end']);
});

test('read-only probe fails closed for wrong DB, nonlocal server, old version and absent schema',async()=>{
 for(const broken of [
  {...good,name:'customer_jeweller'},
  {...good,server_addr:'10.2.3.4'},
  {...good,server_addr:null},
  {...good,server_version_num:'150008'},
  {...good,server_version_num:'not-a-version'},
  {...good,organisations:null},
  {...good,ledger:null},
  {...good,lines:null},
  {...good,outbox:null},
  {...good,jangad:null},
  {...good,jangad_returns:null},
  {...good,jangad_active:null},
  {...good,jangad_lines:null},
  null
 ]){
  const events=[];
  await assert.rejects(
   probeDisposablePostgres(url,{ClientClass:fake(broken,events)}),
   /PostgreSQL 16\\+ readiness not confirmed/
  );
  assert.equal(events.some(x=>x[0]==='query'),true);
  assert.equal(events.at(-1)[0],'end','Do not leak a connected client');
 }
});

test('probe rejects overridden and remote URLs before a connection is created',async()=>{
 let constructed=0;
 class ShouldNeverConstruct{constructor(){constructed++;}}
 for(const candidate of [
  'postgresql://remote.example/smd_erp_test',
  'postgresql://localhost/customer',
  'postgresql://localhost/smd_erp_test?host=remote.example',
  'postgresql://localhost/smd_erp_test#unsafe'
 ]){
  await assert.rejects(
   probeDisposablePostgres(candidate,{ClientClass:ShouldNeverConstruct})
  );
 }
 assert.equal(constructed,0);
});

test('probe masks database connection errors and never prints credentials',async()=>{
 const events=[];
 await assert.rejects(
  probeDisposablePostgres(url,{ClientClass:fake(good,events,true)}),
  error=>{
   assert.match(error.message,/PostgreSQL 16\\+ readiness not confirmed/);
   assert.doesNotMatch(error.message,/fixture-secret|confidential/);
   return true;
  }
 );
 assert.equal(events.some(x=>x[0]==='query'),false);
});

test('a stalled backend query has a finite client deadline and masked failure',async()=>{
 let ended=false;
 class HungBackendClient{
  constructor(config){
   assert.equal(config.query_timeout,5000,
    'Client-side timeout required even if backend ignores statement_timeout');
  }
  async connect(){}
  async query(){
   await new Promise(resolve=>setTimeout(resolve,1));
   throw Error('Query read timeout; fixture-secret must remain private');
  }
  async end(){ended=true;}
 }
 await assert.rejects(
  probeDisposablePostgres(url,{ClientClass:HungBackendClient}),
  error=>{
   assert.match(error.message,/PostgreSQL 16\\+ readiness not confirmed/);
   assert.doesNotMatch(error.message,/fixture-secret|Query read timeout/);
   return true;
  });
 assert.equal(ended,true,'Timed-out PostgreSQL client must be closed');
});
