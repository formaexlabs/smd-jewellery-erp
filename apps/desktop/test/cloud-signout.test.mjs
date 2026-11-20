import test from 'node:test';
import assert from 'node:assert/strict';
import {createCloudClient} from '../src/cloud-client.mjs';

const config={
 url:'https://smd-signout-fixture.supabase.co',
 publishableKey:'sb_publishable_'+('a'.repeat(40))
};
const user='22222222-2222-4222-8222-222222222222';
function fixture({logoutStatus=204,failOnce=false,sessionExists=null,userStatus=200,userId=user}={}){
 const calls=[];
 let attempts=0;
 const fetchImpl=async(url,opts)=>{
  const parsed=new URL(url);
  calls.push({path:parsed.pathname,search:parsed.search,
   method:opts.method,authorization:opts.headers.Authorization});
  if(parsed.pathname==='/auth/v1/token'){
   return new Response(JSON.stringify({
    access_token:'fixture-access',refresh_token:'fixture-refresh',expires_in:3600,
    user:{id:user,email:'operator@example.test'}
   }),{status:200,headers:{'content-type':'application/json'}});
  }
  if(parsed.pathname==='/auth/v1/user'){
   return new Response(JSON.stringify(
    userStatus===200?{id:userId,email:'operator@example.test'}:{error:'identity check unavailable'}),
    {status:userStatus,headers:{'content-type':'application/json'}});
  }
  if(parsed.pathname==='/auth/v1/logout'){
   attempts++;
   const status=failOnce&&attempts===1?503:logoutStatus;
   return status===204?new Response(null,{status:204}):
    new Response(JSON.stringify({error:'server did not revoke session'}),{
     status,headers:{'content-type':'application/json'}});
  }
  if(parsed.pathname==='/rest/v1/rpc/smd_sync_current_session_active'){
   if(sessionExists===null)return new Response(null,{status:404});
   return new Response(JSON.stringify(sessionExists),{status:200,
    headers:{'content-type':'application/json'}});
  }
  throw Error('Unexpected endpoint '+parsed.pathname);
 };
 return {fetchImpl,calls};
}
test('confirmed Supabase Auth logout uses the local scope and clears one session',async()=>{
 const x=fixture();
 const cloud=createCloudClient(config,{fetchImpl:x.fetchImpl});
 await cloud.signIn('operator@example.test','sample-fixture-password');
 assert.equal(cloud.connected,true);
 const result=await cloud.revokeCurrentSession();
 assert.deepEqual(result,{revoked:true,scope:'local',verifiedBy:'auth-204'});
 assert.equal(cloud.connected,false);
 const logout=x.calls.find(x=>x.path==='/auth/v1/logout');
 assert.deepEqual({method:logout.method,search:logout.search,
  authorization:logout.authorization},{
  method:'POST',search:'?scope=local',authorization:'Bearer fixture-access'
 });
});
test('a transient remote logout error does not pretend the session was revoked',async()=>{
 const x=fixture({failOnce:true});
 const cloud=createCloudClient(config,{fetchImpl:x.fetchImpl});
 await cloud.signIn('operator@example.test','sample-fixture-password');
 await assert.rejects(cloud.revokeCurrentSession(),/unavailable/);
 assert.equal(cloud.connected,true);
 assert.equal((await cloud.revokeCurrentSession()).revoked,true);
 assert.equal(cloud.connected,false);
 assert.equal(x.calls.filter(x=>x.path==='/auth/v1/logout').length,2);
});
test('unexpected HTTP 200 is not sufficient proof of remote sign-out',async()=>{
 const x=fixture({logoutStatus:200});
 const cloud=createCloudClient(config,{fetchImpl:x.fetchImpl});
 await cloud.signIn('operator@example.test','sample-fixture-password');
 await assert.rejects(cloud.revokeCurrentSession(),/acknowledge/);
 assert.equal(cloud.connected,true);
});
test('a local-only disconnect is never described as server-side revocation',async()=>{
 const x=fixture();
 const cloud=createCloudClient(config,{fetchImpl:x.fetchImpl});
 await cloud.signIn('operator@example.test','sample-fixture-password');
 cloud.disconnect();
 assert.deepEqual(await cloud.revokeCurrentSession(),
  {revoked:false,reason:'NO_CLOUD_SESSION'});
 assert.equal(x.calls.some(x=>x.path==='/auth/v1/logout'),false);
});

test('a second cloud sign-in cannot orphan the previous authenticated session',async()=>{
 const x=fixture();
 const cloud=createCloudClient(config,{fetchImpl:x.fetchImpl});
 await cloud.signIn('operator@example.test','sample-fixture-password');
 await assert.rejects(cloud.signIn('operator@example.test','different-password'),
  /Securely sign out/);
 assert.equal(cloud.connected,true);
 assert.equal(x.calls.filter(c=>c.path==='/auth/v1/token').length,1);
 assert.equal((await cloud.revokeCurrentSession()).revoked,true);
});

test('lost logout acknowledgement recovers only from the ORIGINAL session absence proof',async()=>{
 const x=fixture({logoutStatus:401,sessionExists:false});
 const cloud=createCloudClient(config,{fetchImpl:x.fetchImpl});
 await cloud.signIn('operator@example.test','sample-fixture-password');
 const result=await cloud.revokeCurrentSession();
 assert.deepEqual(result,{revoked:true,scope:'local',
  verifiedBy:'original-session-status'});
 assert.equal(cloud.connected,false);
 assert.equal(x.calls.filter(x=>x.path.includes('current_session_active')).length,1);
 // A confirmed revoked session must not permanently block a new login.
 await cloud.signIn('operator@example.test','sample-fixture-password');
 assert.equal(cloud.connected,true);
 cloud.disconnect();
});
test('HTTP 401 alone cannot prove logout if the original Auth session still exists',async()=>{
 const x=fixture({logoutStatus:401,sessionExists:true});
 const cloud=createCloudClient(config,{fetchImpl:x.fetchImpl});
 await cloud.signIn('operator@example.test','sample-fixture-password');
 await assert.rejects(cloud.revokeCurrentSession(),/expired/);
 assert.equal(cloud.connected,true);
});
test('missing staged session-status RPC never falsely confirms revoked credentials',async()=>{
 const x=fixture({logoutStatus:401});
 const cloud=createCloudClient(config,{fetchImpl:x.fetchImpl});
 await cloud.signIn('operator@example.test','sample-fixture-password');
 await assert.rejects(cloud.revokeCurrentSession(),/expired/);
 assert.equal(cloud.connected,true);
});

test('failed post-login identity verification retains issued Auth session for revocation',async()=>{
 for(const options of [
  {userStatus:503},
  {userId:'99999999-9999-4999-8999-999999999999'}
 ]){
  const x=fixture(options);
  const cloud=createCloudClient(config,{fetchImpl:x.fetchImpl});
  await assert.rejects(cloud.signIn('operator@example.test','sample-fixture-password'));
  assert.equal(cloud.connected,true,
   'The newly issued server Auth session must remain available for revocation');
  assert.equal(x.calls.filter(c=>c.path==='/auth/v1/token').length,1);
  const receipt=await cloud.revokeCurrentSession();
  assert.equal(receipt.revoked,true);
  assert.equal(cloud.connected,false);
 }
});

test('failed password grant does not fabricate a cloud session',async()=>{
 let calls=0;
 const fetchImpl=async(url)=>{
  calls++;
  return new Response(JSON.stringify({error:'invalid_credentials'}),
   {status:400,headers:{'content-type':'application/json'}});
 };
 const cloud=createCloudClient(config,{fetchImpl});
 await assert.rejects(cloud.signIn('operator@example.test','bad-password'));
 assert.equal(cloud.connected,false);
 assert.equal(calls,1);
});

test('overlapping password grants are serialized and cannot mint two unowned sessions',async()=>{
 let finishGrant,grants=0,revokes=0;
 const grantGate=new Promise(resolve=>{finishGrant=resolve;});
 const fetchImpl=async(uri,opts)=>{
  const u=new URL(uri);
  if(u.pathname==='/auth/v1/token'){
   grants++;
   await grantGate;
   return new Response(JSON.stringify({
    access_token:'original-access',refresh_token:'original-refresh',
    expires_in:3600,user:{id:user,email:'operator@example.test'}
   }),{status:200,headers:{'content-type':'application/json'}});
  }
  if(u.pathname==='/auth/v1/user')
   return new Response(JSON.stringify({id:user,email:'operator@example.test'}),
    {status:200,headers:{'content-type':'application/json'}});
  if(u.pathname==='/auth/v1/logout'){revokes++;return new Response(null,{status:204});}
  throw Error('Unexpected endpoint');
 };
 const cloud=createCloudClient(config,{fetchImpl});
 const first=cloud.signIn('operator@example.test','fixture-password');
 await assert.rejects(
  cloud.signIn('operator@example.test','other-password'),
  /already in progress/);
 assert.equal(grants,1);
 finishGrant();
 await first;
 assert.equal((await cloud.revokeCurrentSession()).revoked,true);
 assert.equal(revokes,1);
 assert.equal(cloud.connected,false);
});

test('an unexpected refresh identity does not erase the original revocable session',async()=>{
 const initial=user;
 const other='99999999-9999-4999-8999-999999999999';
 let grantAccess=null,revokedAccess=null,refreshAttempts=0;
 const fetchImpl=async(uri,opts)=>{
  const u=new URL(uri);
  if(u.pathname==='/auth/v1/token'&&u.search.includes('grant_type=password')){
   return new Response(JSON.stringify({
    access_token:'original-access',refresh_token:'original-refresh',
    expires_in:0,user:{id:initial,email:'operator@example.test'}
   }),{status:200,headers:{'content-type':'application/json'}});
  }
  if(u.pathname==='/auth/v1/token'&&u.search.includes('refresh_token')){
   refreshAttempts++;
   return new Response(JSON.stringify({
    access_token:'unexpected-access',refresh_token:'unexpected-refresh',
    expires_in:3600,user:{id:other,email:'operator@example.test'}
   }),{status:200,headers:{'content-type':'application/json'}});
  }
  if(u.pathname==='/auth/v1/user'){
   grantAccess=opts.headers.Authorization;
   return new Response(JSON.stringify({id:initial,email:'operator@example.test'}),
    {status:200,headers:{'content-type':'application/json'}});
  }
  if(u.pathname==='/auth/v1/logout'){
   revokedAccess=opts.headers.Authorization;
   return new Response(null,{status:204});
  }
  throw Error('Unexpected endpoint '+u.pathname);
 };
 const cloud=createCloudClient(config,{fetchImpl});
 await cloud.signIn('operator@example.test','fixture-password');
 await assert.rejects(
  cloud.membership('11111111-1111-4111-8111-111111111111',user),
  /refresh changed identity/);
 assert.equal(cloud.connected,true);
 assert.equal(cloud.user.id,user);
 await assert.rejects(cloud.membership('11111111-1111-4111-8111-111111111111',user),
  /identity safety lock/);
 assert.equal(refreshAttempts,1,'Anomalous refresh must not be attempted again');
 assert.equal((await cloud.revokeCurrentSession()).revoked,true);
 assert.equal(grantAccess,'Bearer original-access');
 assert.equal(revokedAccess,'Bearer original-access');
});
