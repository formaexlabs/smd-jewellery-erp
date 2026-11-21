import test from 'node:test';
import assert from 'node:assert/strict';
import {createSyncCoordinator} from '../src/sync-coordinator.mjs';
import {createCloudClient} from '../src/cloud-client.mjs';

const org='11111111-1111-4111-8111-111111111111';
const user='22222222-2222-4222-8222-222222222222';
const email='operator@example.test';
const local={organisation_id:org,user_id:user,email,role:'ADMIN'};
function setup({failFirst=false,hold=false}={}){
 let attempts=0,cleared=0,unblock;
 let cloudConnected=false,localMembershipActive=true,cloudMembershipActive=true;
 const pending=hold?new Promise(resolve=>{unblock=resolve;}):null;
 const db={query:async sql=>{
  if(sql.includes('SELECT device_id,cloud_user_id'))return {rows:[]};
  if(sql.includes('SELECT m.active AS member_active'))
   return {rows:[{member_active:localMembershipActive,role:'ADMIN',user_active:true,email}]};
  if(sql.includes('SELECT id,payload,attempts'))return {rows:[]};
  if(sql.includes('SELECT cursor FROM smd_sync_bindings'))return {rows:[{cursor:0}]};
  if(sql.includes('FROM smd_sync_outbox WHERE organisation_id='))
   return {rows:[{pending:0,blocked:0,acknowledged:0}]};
  if(sql.includes('FROM smd_sync_bindings WHERE organisation_id='))
   return {rows:[{cursor:0}]};
  return {rows:[],rowCount:1};
 }};
 const cloud={
  signIn:async()=>{cloudConnected=true;return {id:user,email};},
  membership:async()=>({organisation_id:org,user_id:user,role:'ADMIN',active:cloudMembershipActive}),
  registerDevice:async()=>true,
  changes:async()=>[],append:async()=>({sequence:1}),
  disconnect:()=>{cleared++;cloudConnected=false;},
  get connected(){return cloudConnected;},
  revokeCurrentSession:async()=>{
   attempts++;
   if(pending)await pending;
   if(failFirst&&attempts===1)throw Error('network lost');
   cloudConnected=false;
   return {revoked:true,scope:'local'};
  }
 };
 const coordinator=createSyncCoordinator({db,cloud,intervalMs:120000});
 return {coordinator,unblock,stats:()=>({attempts,cleared,cloudConnected}),
  disableLocalMembership:()=>{localMembershipActive=false;},
  disableCloudMembership:()=>{cloudMembershipActive=false;}};
}
const settle=async coordinator=>{
 for(let i=0;i<25;i++){
  if(!(await coordinator.status(local)).busy)return;
  await new Promise(resolve=>setTimeout(resolve,1));
 }
 throw Error('Background audit sync did not become idle');
};
test('confirmed remote Auth sign-out is required before cloud operator disconnects',async()=>{
 const x=setup();
 await x.coordinator.link(local,{email,password:'fixture-only'});
 await settle(x.coordinator);
 const result=await x.coordinator.revokeCurrent();
 assert.deepEqual(result,{revoked:true,scope:'local'});
 assert.equal((await x.coordinator.status(local)).connected,false);
 assert.equal(x.stats().attempts,1);
 assert.ok(x.stats().cleared>=1);
});
test('failed remote sign-out retains pairing and permits original-session retry',async()=>{
 const x=setup({failFirst:true});
 try{
  await x.coordinator.link(local,{email,password:'fixture-only'});
  await settle(x.coordinator);
  await assert.rejects(x.coordinator.revokeCurrent(),/not confirmed/);
  assert.equal((await x.coordinator.status(local)).connected,true);
  const ok=await x.coordinator.revokeCurrent();
  assert.equal(ok.revoked,true);
  assert.equal(x.stats().attempts,2);
 }finally{x.coordinator.disconnect();}
});
test('simultaneous revocation cannot start two server logout requests',async()=>{
 const x=setup({hold:true});
 await x.coordinator.link(local,{email,password:'fixture-only'});
 await settle(x.coordinator);
 const first=x.coordinator.revokeCurrent();
 await assert.rejects(x.coordinator.revokeCurrent(),/already in progress/);
 assert.equal(x.stats().attempts,1);
 x.unblock();
 assert.equal((await first).revoked,true);
 assert.equal(x.stats().attempts,1);
});

test('cloud re-pairing cannot silently clear an active Auth session',async()=>{
 const x=setup();
 await x.coordinator.link(local,{email,password:'fixture-only'});
 await settle(x.coordinator);
 await assert.rejects(x.coordinator.link(local,{email,password:'another-password'}),
  /Securely disconnect/);
 assert.equal((await x.coordinator.status(local)).connected,true);
 assert.equal(x.stats().attempts,0);
 assert.equal((await x.coordinator.revokeCurrent()).revoked,true);
});

test('local logout during cloud sign-in is refused until pairing can finish safely',async()=>{
 let releaseLogin;
 const wait=new Promise(resolve=>{releaseLogin=resolve;});
 let connected=false,revoked=0;
 const cloud={
  signIn:async()=>{await wait;connected=true;return {id:user,email};},
  membership:async()=>({organisation_id:org,user_id:user,role:'ADMIN',active:true}),
  registerDevice:async()=>true,disconnect:()=>{connected=false;},
  revokeCurrentSession:async()=>{revoked++;connected=false;return {revoked:true};},
  get connected(){return connected;},
  changes:async()=>[],append:async()=>({sequence:1})
 };
 const db={query:async sql=>{
  if(sql.includes('SELECT device_id,cloud_user_id'))return {rows:[]};
  if(sql.includes('SELECT m.active AS member_active'))
   return {rows:[{member_active:true,role:'ADMIN',user_active:true,email}]};
  if(sql.includes('SELECT id,payload,attempts'))return {rows:[]};
  if(sql.includes('SELECT cursor FROM smd_sync_bindings'))
   return {rows:[{cursor:0}]};
  return {rowCount:1,rows:[]};
 }};
 const coordinator=createSyncCoordinator({db,cloud,intervalMs:120000});
 const linking=coordinator.link(local,{email,password:'fixture-only'});
 await assert.rejects(coordinator.revokeCurrent(),/pairing is still in progress/);
 releaseLogin();
 await linking;
 await settle(coordinator);
 assert.equal((await coordinator.revokeCurrent()).revoked,true);
 assert.equal(revoked,1);
});
test('failed cloud membership pairing preserves credentials until explicit revocation retry',async()=>{
 let connected=false,attempts=0;
 const cloud={
  signIn:async()=>{connected=true;return {id:user,email};},
  membership:async()=>null,
  registerDevice:async()=>true,
  disconnect:()=>{connected=false;},
  get connected(){return connected;},
  revokeCurrentSession:async()=>{
   attempts++;
   if(attempts===1)throw Error('network unavailable');
   connected=false;return {revoked:true};
  }
 };
 const coordinator=createSyncCoordinator({
  db:{query:async()=>({rows:[]})},cloud,intervalMs:120000});
 await assert.rejects(coordinator.link(local,{email,password:'fixture'}),
  /secure server logout not confirmed/);
 assert.equal(connected,true,'Do not abandon the Auth token after failed revoke');
 assert.equal((await coordinator.status(local)).pendingCloudSignOut,true);
 assert.equal((await coordinator.revokeCurrent()).revoked,true);
 assert.equal((await coordinator.status(local)).pendingCloudSignOut,false);
 assert.equal(connected,false);
 assert.equal(attempts,2);
});

test('real cloud client and coordinator revoke an issued session after /user verification fails',async()=>{
 const endpoints=[];
 const cloud=createCloudClient({
  url:'https://smd-verification-fixture.supabase.co',
  publishableKey:'sb_publishable_'+('v'.repeat(40))
 },{fetchImpl:async(url)=>{
  const uri=new URL(url);
  endpoints.push(uri.pathname);
  if(uri.pathname==='/auth/v1/token')
   return new Response(JSON.stringify({
    access_token:'fixture-access',refresh_token:'fixture-refresh',
    expires_in:3600,user:{id:user,email}
   }),{status:200,headers:{'content-type':'application/json'}});
  if(uri.pathname==='/auth/v1/user')
   return new Response(JSON.stringify({error:'identity verification temporarily down'}),
    {status:503,headers:{'content-type':'application/json'}});
  if(uri.pathname==='/auth/v1/logout')
   return new Response(null,{status:204});
  throw Error('Unexpected cloud endpoint '+uri.pathname);
 }});
 const coordinator=createSyncCoordinator({
  db:{query:async()=>({rows:[]})},cloud,intervalMs:120000});
 await assert.rejects(coordinator.link(local,{email,password:'fixture-only'}),
  /Cloud unavailable/);
 assert.equal(cloud.connected,false);
 assert.deepEqual(endpoints,[
  '/auth/v1/token','/auth/v1/user','/auth/v1/logout'
 ]);
 assert.equal((await coordinator.status(local)).pendingCloudSignOut,false);
});


test('manual local-only disconnect cannot abandon a live Supabase Auth session',async()=>{
 const x=setup();
 await x.coordinator.link(local,{email,password:'fixture-only'});
 await settle(x.coordinator);
 assert.throws(()=>x.coordinator.disconnect(),/Secure remote cloud sign-out/);
 assert.equal((await x.coordinator.status(local)).connected,true);
 assert.equal(x.stats().cloudConnected,true);
 assert.equal((await x.coordinator.revokeCurrent()).revoked,true);
});

test('local access revocation retains cloud token when remote logout is offline',async()=>{
 const x=setup({failFirst:true});
 await x.coordinator.link(local,{email,password:'fixture-only'});
 await settle(x.coordinator);
 x.disableLocalMembership();
 await assert.rejects(x.coordinator.syncOnce(),/sign-out unconfirmed/);
 const suspended=await x.coordinator.status(local);
 assert.equal(suspended.connected,false);
 assert.equal(suspended.pendingCloudSignOut,true);
 assert.equal(x.stats().attempts,1);
 assert.equal(x.stats().cloudConnected,true);
 assert.equal(x.stats().cleared,0);
 await assert.rejects(x.coordinator.link(local,{email,password:'new'}),
  /failed cloud pairing still needs secure session revocation/);
 assert.equal((await x.coordinator.revokeCurrent()).revoked,true);
 assert.equal((await x.coordinator.status(local)).pendingCloudSignOut,false);
 assert.equal(x.stats().attempts,2);
});

test('cloud membership revocation immediately suspends sync and confirms Auth logout',async()=>{
 const x=setup();
 await x.coordinator.link(local,{email,password:'fixture-only'});
 await settle(x.coordinator);
 x.disableCloudMembership();
 await assert.rejects(x.coordinator.syncOnce(),/Cloud membership revoked/);
 const status=await x.coordinator.status(local);
 assert.equal(status.connected,false);
 assert.equal(status.pendingCloudSignOut,false);
 assert.equal(x.stats().attempts,1);
 assert.equal(x.stats().cloudConnected,false);
});
