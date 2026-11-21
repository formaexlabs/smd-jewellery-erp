import test from 'node:test';
import assert from 'node:assert/strict';
import {createCloudClient,validateCloudConfig} from '../src/cloud-client.mjs';
import {validateRemoteEvent,createSyncCoordinator} from '../src/sync-coordinator.mjs';

const org='11111111-1111-4111-8111-111111111111';
const other='99999999-9999-4999-8999-999999999999';
const user='22222222-2222-4222-8222-222222222222';
const device='33333333-3333-4333-8333-333333333333';
const event='44444444-4444-4444-8444-444444444444';
const publicKey='sb_publishable_'+('x'.repeat(40));
const config={url:'https://testproject.supabase.co',publishableKey:publicKey};
const manifest={source:'inventory_events',local_event_id:'55555555-5555-4555-8555-555555555555'};

test('cloud configuration accepts only HTTPS Supabase and publishable keys',()=>{
 assert.equal(validateCloudConfig(config).url,'https://testproject.supabase.co');
 const bad=[
  {...config,url:'http://testproject.supabase.co'},
  {...config,url:'https://testproject.supabase.co.evil.test'},
  {...config,url:'https://testproject.supabase.co/path'},
  {...config,url:'https://testproject.supabase.co:8443'},
  {...config,url:'https://someone:password@testproject.supabase.co'},
  {...config,publishableKey:'sb_secret_unsafe'},
  {...config,publishableKey:'eyJhbGciOiJIUzI1NiJ9.secret'}
 ];
 for(const value of bad)assert.throws(()=>validateCloudConfig(value));
});

test('cloud journal rejects missing sequence, invalid events and other tenants',()=>{
 const record={organisation_id:org,sequence:1,event_id:event,device_id:device,
  relay_user_id:user,kind:'AUDIT_NOTICE_V1',payload:manifest,
  created_at:'2026-11-19T00:00:00Z'};
 assert.equal(validateRemoteEvent(record,org,1).sequence,1);
 for(const invalid of [
  {...record,organisation_id:other},{...record,sequence:2},
  {...record,kind:'UNSUPPORTED'},
  {...record,payload:{source:'unknown',local_event_id:manifest.local_event_id}},
  {...record,payload:{...manifest,local_event_id:'bad-id'}},
  {...record,created_at:'invalid-date'}
 ])assert.throws(()=>validateRemoteEvent(invalid,org,1));
});

test('cloud client verifies identity and scopes each request',async()=>{
 const calls=[];
 const mock=async(url,options)=>{
  const u=new URL(url),body=options.body?JSON.parse(options.body):null;
  calls.push({path:u.pathname,query:u.searchParams,headers:options.headers,body});
  let response=null;
  if(u.pathname==='/auth/v1/token')response={
   access_token:'user-token',refresh_token:'refresh',expires_in:3600,
   user:{id:user,email:'operator@example.test'}
  };
  if(u.pathname==='/auth/v1/user')response={id:user,email:'operator@example.test'};
  if(u.pathname==='/rest/v1/smd_sync_memberships')
   response=[{organisation_id:org,user_id:user,role:'STOCK_OPERATOR',active:true}];
  if(u.pathname==='/rest/v1/rpc/smd_sync_register_device')response=true;
  if(u.pathname==='/rest/v1/rpc/smd_sync_append_audit')response=[{sequence:1,replayed:false}];
  if(u.pathname==='/rest/v1/smd_sync_events')
   response=[{organisation_id:org,sequence:1,event_id:event,device_id:device,
    relay_user_id:user,kind:'AUDIT_NOTICE_V1',payload:manifest,
    created_at:'2026-11-19T00:00:00Z'}];
  return new Response(JSON.stringify(response),{status:200,headers:{'Content-Type':'application/json'}});
 };
 const cloud=createCloudClient(config,{fetchImpl:mock});
 const account=await cloud.signIn('OPERATOR@example.test','test-password');
 assert.deepEqual(account,{id:user,email:'operator@example.test'});
 assert.equal((await cloud.membership(org,user)).organisation_id,org);
 await cloud.registerDevice(org,device);
 assert.deepEqual(await cloud.append(org,device,{id:event,payload:manifest}),
  {sequence:1,replayed:false});
 assert.equal((await cloud.changes(org,0))[0].event_id,event);
 assert.equal(calls.length,6);
 assert.ok(calls.every(x=>x.headers.apikey===publicKey));
 assert.ok(calls.slice(2).every(x=>x.headers.Authorization==='Bearer user-token'));
 assert.equal(calls.at(-1).query.get('organisation_id'),'eq.'+org);
 assert.equal(calls.at(-1).query.get('sequence'),'gt.0');
 cloud.disconnect();
 assert.equal(cloud.connected,false);
 await assert.rejects(()=>cloud.changes(org,0),/sign-in/i);
});

test('failed cloud transport cannot report a successful acknowledgement',async()=>{
 const unavailable=async()=>new Response(JSON.stringify({message:'untrusted'}),
  {status:503,headers:{'Content-Type':'application/json'}});
 const cloud=createCloudClient(config,{fetchImpl:unavailable});
 await assert.rejects(()=>cloud.signIn('operator@example.test','password'),/unavailable/i);
 assert.equal(cloud.connected,false);
});

test('verification failure drops cloud session instead of leaving a bearer token active',async()=>{
 const mock=async url=>{
  const endpoint=new URL(url).pathname;
  if(endpoint==='/auth/v1/token')return new Response(JSON.stringify({
   access_token:'unverified',refresh_token:'refresh',expires_in:3600,
   user:{id:user,email:'operator@example.test'}
  }),{status:200,headers:{'content-type':'application/json'}});
  return new Response(JSON.stringify({message:'verification unavailable'}),{
   status:503,headers:{'content-type':'application/json'}});
 };
 const client=createCloudClient(config,{fetchImpl:mock});
 await assert.rejects(()=>client.signIn('operator@example.test','secret'),/unavailable/i);
 assert.equal(client.connected,false);
});

test('disconnect while cloud sign-in is in flight cannot restore its session',async()=>{
 let resumeLogin;
 const delayed=new Promise(resolve=>{resumeLogin=resolve;});
 const mock=async url=>{
  if(new URL(url).pathname==='/auth/v1/token')await delayed;
  return new Response(JSON.stringify({
   access_token:'late-token',refresh_token:'refresh',expires_in:3600,
   user:{id:user,email:'operator@example.test'}
  }),{status:200,headers:{'content-type':'application/json'}});
 };
 const client=createCloudClient(config,{fetchImpl:mock});
 const pending=client.signIn('operator@example.test','secret');
 client.disconnect();
 resumeLogin();
 await assert.rejects(pending,/cancelled/i);
 assert.equal(client.connected,false);
});

test('refresh tokens may not silently swap the authenticated cloud user',async()=>{
 const mock=async url=>{
  const u=new URL(url),refresh=u.searchParams.get('grant_type')==='refresh_token';
  const response=u.pathname==='/auth/v1/user'
   ?{id:user,email:'operator@example.test'}
   :{access_token:'access',refresh_token:'refresh',expires_in:0,
     user:{id:refresh?other:user,email:'operator@example.test'}};
  return new Response(JSON.stringify(response),{
    status:200,headers:{'content-type':'application/json'}});
 };
 const client=createCloudClient(config,{fetchImpl:mock});
 await client.signIn('operator@example.test','secret');
 await assert.rejects(()=>client.changes(org,0),/different user/i);
 assert.equal(client.connected,false);
});

test('a non-JSON HTTP 409 retains conflict status for the durable outbox',async()=>{
 const mock=async()=>new Response('duplicate operation', {status:409,
   headers:{'content-type':'text/plain'}});
 const cloud=createCloudClient(config,{fetchImpl:mock});
 await assert.rejects(()=>cloud.signIn('operator@example.test','password'),
   err=>{assert.equal(err.status,409);return true;});
});

test('logout during cloud pairing cancels credentials and prevents sync startup',async()=>{
 let release;
 const suspended=new Promise(resolve=>{release=resolve;});
 let disconnects=0;
 let registered=0;
 const cloud={
  signIn:async()=>{await suspended;return {id:user,email:'operator@example.test'};},
  membership:async()=>{registered++;return {organisation_id:org,user_id:user,active:true,role:'ADMIN'};},
  registerDevice:async()=>{registered++;},
  disconnect:()=>{disconnects++;},
  changes:async()=>[],append:async()=>({sequence:1})
 };
 const db={query:async()=>({rows:[]})};
 const coordinator=createSyncCoordinator({db,cloud,intervalMs:120000});
 const attempt=coordinator.link({
  organisation_id:org,user_id:user,email:'operator@example.test',role:'ADMIN'
 },{email:'operator@example.test',password:'test'});
 coordinator.disconnect();
 release();
 await assert.rejects(attempt,/cancelled/i);
 assert.equal(registered,0);
 assert.equal((await coordinator.status({
  organisation_id:org,user_id:user,email:'operator@example.test'
 })).connected,false);
 assert.ok(disconnects>=1);
});


test('manual mirror comparison requires the same current local and cloud ADMIN',async()=>{
 let localRole='ADMIN',cloudRole='ADMIN',disconnected=0;
 const principal={organisation_id:org,user_id:user,email:'operator@example.test',role:'ADMIN'};
 const db={
  query:async(sql)=>{
   if(sql.includes('SELECT device_id,cloud_user_id'))return {rows:[]};
   if(sql.includes('SELECT m.role,m.active AS member_active'))
    return {rows:[{role:localRole,member_active:true,
     user_active:true,email:principal.email}]};
   if(sql.includes('SELECT m.active AS member_active'))
    return {rows:[{role:localRole,member_active:true,
     user_active:true,email:principal.email}]};
   if(sql.includes('SELECT last_sequence::text AS last_sequence'))
    return {rows:[]};
   if(sql.includes('SELECT cursor FROM smd_sync_bindings'))
    return {rows:[{cursor:0}]};
   return {rows:[],rowCount:1};
  },
  connect:async()=>({query:async sql=>{
   if(sql.startsWith('BEGIN')||sql==='ROLLBACK')return {rows:[]};
   if(sql.includes('SELECT last_sequence::text'))return {rows:[]};
   throw Error('Unanticipated mirror query: '+sql);
  },release:()=>{}})
 };
 const cloud={
  signIn:async()=>({id:user,email:principal.email}),
  membership:async()=>({
   organisation_id:org,user_id:user,role:cloudRole,active:true}),
  registerDevice:async()=>true,
  disconnect:()=>{disconnected++},
  changes:async()=>[],stockChanges:async()=>[],append:async()=>({sequence:1})
 };
 const coordinator=createSyncCoordinator({
  db,cloud,enablePilotStock:true,intervalMs:120000});
 try{
  await coordinator.link(principal,{email:principal.email,password:'not-real'});
  const report=await coordinator.verifyPilotMirror(principal);
  assert.equal(report.verified,false,'Empty QC pilot cannot certify business stock');
  assert.equal(report.reason,'EMPTY_PILOT');
  localRole='VIEWER';
  await assert.rejects(()=>coordinator.verifyPilotMirror(principal),
   /local administrator/i);
  localRole='ADMIN';
  cloudRole='VIEWER';
  await assert.rejects(()=>coordinator.verifyPilotMirror(principal),
   /cloud administrator/i);
  cloudRole='ADMIN';
  await assert.rejects(()=>coordinator.verifyPilotMirror({
   ...principal,user_id:other}),/original cloud operator/i);
 }finally{
  coordinator.disconnect();
 }
 assert.ok(disconnected>=1);
});

test('logout during a manual cloud mirror check invalidates the result',async()=>{
 const principal={organisation_id:org,user_id:user,email:'operator@example.test',role:'ADMIN'};
 let releaseLocal,signalStarted;
 const held=new Promise(resolve=>{releaseLocal=resolve});
 const started=new Promise(resolve=>{signalStarted=resolve});
 const db={query:async sql=>{
  if(sql.includes('SELECT device_id,cloud_user_id'))return {rows:[]};
  if(sql.includes('SELECT m.role,m.active AS member_active')){
   signalStarted();
   await held;
   return {rows:[{role:'ADMIN',member_active:true,user_active:true,email:principal.email}]};
  }
  if(sql.includes('SELECT m.active AS member_active'))
   return {rows:[{role:'ADMIN',member_active:true,user_active:true,email:principal.email}]};
  if(sql.includes('SELECT last_sequence::text'))return {rows:[]};
  return {rows:[],rowCount:1};
 }};
 const cloud={
  signIn:async()=>({id:user,email:principal.email}),
  membership:async()=>({organisation_id:org,user_id:user,active:true,role:'ADMIN'}),
  registerDevice:async()=>true,
  disconnect:()=>{},
  changes:async()=>[],stockChanges:async()=>[],append:async()=>({sequence:1})
 };
 const coordinator=createSyncCoordinator({db,cloud,enablePilotStock:true,intervalMs:120000});
 await coordinator.link(principal,{email:principal.email,password:'test'});
 const pending=coordinator.verifyPilotMirror(principal);
 await started;
 coordinator.disconnect();
 releaseLocal();
 await assert.rejects(pending,/administrator/i);
});
