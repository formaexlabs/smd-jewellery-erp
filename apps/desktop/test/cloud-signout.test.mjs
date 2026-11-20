import test from 'node:test';
import assert from 'node:assert/strict';
import {createCloudClient} from '../src/cloud-client.mjs';

const config={
 url:'https://smd-signout-fixture.supabase.co',
 publishableKey:'sb_publishable_'+('a'.repeat(40))
};
const user='22222222-2222-4222-8222-222222222222';
function fixture({logoutStatus=204,failOnce=false}={}){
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
   return new Response(JSON.stringify({id:user,email:'operator@example.test'}),
    {status:200,headers:{'content-type':'application/json'}});
  }
  if(parsed.pathname==='/auth/v1/logout'){
   attempts++;
   const status=failOnce&&attempts===1?503:logoutStatus;
   return status===204?new Response(null,{status:204}):
    new Response(JSON.stringify({error:'server did not revoke session'}),{
     status,headers:{'content-type':'application/json'}});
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
 assert.deepEqual(result,{revoked:true,scope:'local'});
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
