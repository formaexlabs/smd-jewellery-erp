import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStagingEnv,runStagingReadOnly} from './staging-readonly.mjs';

const orgA='11111111-1111-4111-8111-111111111111';
const orgB='22222222-2222-4222-8222-222222222222';
const userA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const userB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const config={
 SMD_STAGING_RUN:'READ_ONLY_TWO_BUSINESS_TEST',
 SMD_STAGING_URL:'https://abcdefghijklmnopqrst.supabase.co',
 SMD_STAGING_PUBLISHABLE_KEY:'sb_publishable_abcdefghijklmnopqrst',
 SMD_STAGING_ORG_A:orgA,SMD_STAGING_ORG_B:orgB,
 SMD_STAGING_USER_A_EMAIL:'a@stage.example',
 SMD_STAGING_USER_A_PASSWORD:'example-test-only-A',
 SMD_STAGING_USER_B_EMAIL:'b@stage.example',
 SMD_STAGING_USER_B_PASSWORD:'example-test-only-B'
};
const response=(data,status=200)=>({
 status,ok:status>=200&&status<300,
 async json(){return data;}
});
const simulated=(options={})=>{
 const calls=[];
 const fetchImpl=async(input,opts)=>{
  const uri=new URL(input);
  calls.push({path:uri.pathname,method:opts.method,auth:opts.headers.Authorization});
  const actor=opts.headers.Authorization==='Bearer token-A'?'A':
    opts.headers.Authorization==='Bearer token-B'?'B':null;
  if(uri.pathname==='/auth/v1/token'){
   const email=JSON.parse(opts.body).email;
   const a=email===config.SMD_STAGING_USER_A_EMAIL;
   return response({access_token:a?'token-A':'token-B',
    user:{id:a?userA:userB}});
  }
  if(uri.pathname==='/auth/v1/user')
   return response({id:actor==='A'?userA:userB,
    email:actor==='A'?config.SMD_STAGING_USER_A_EMAIL:
      config.SMD_STAGING_USER_B_EMAIL});
  if(['smd_pilot_stock_operations','smd_pilot_stock_heads']
   .some(name=>uri.pathname.endsWith('/'+name)))return response(null,403);
  if(uri.pathname.endsWith('/rpc/smd_pilot_stock_operation_status'))
   return response(null,403);
  if(uri.pathname.startsWith('/rest/v1/')){
   const table=uri.pathname.split('/').at(-1);
   const org=uri.searchParams.get('organisation_id')?.slice(3);
   const id=uri.searchParams.get('id')?.slice(3);
   if(table==='smd_sync_memberships'&&actor&&
      org===(actor==='A'?orgA:orgB)&&
      uri.searchParams.get('user_id'))
    return response([{organisation_id:org,
      user_id:actor==='A'?userA:userB,role:'STOCK_OPERATOR',active:true}]);
   if(options.exposeTenant&&table==='smd_sync_events'&&actor==='A'&&org===orgB)
    return response([{organisation_id:orgB}]);
   if(options.exposeAnon&&table==='smd_sync_organisations'&&!actor&&id===orgA)
    return response([{id:orgA}]);
   return response([]);
  }
  throw Error('Unexpected staging route '+uri.pathname);
 };
 return {fetchImpl,calls};
};
test('only a distinct, explicitly selected disposable project with two identities is accepted',()=>{
 assert.equal(parseStagingEnv(config).orgA,orgA);
 for(const url of [
  'https://uvdsppbrlizdlgsncnvi.supabase.co',
  'https://efauuvcfhevoqwzuwhvo.supabase.co',
  'http://abcdefghijklmnopqrst.supabase.co',
  'https://abcdefghijklmnopqrst.supabase.co/path',
  'https://abcdefghijklmnopqrst.supabase.co?override=1'
 ])assert.throws(()=>parseStagingEnv({...config,SMD_STAGING_URL:url}),/Refusing/);
 assert.throws(()=>parseStagingEnv({...config,SMD_STAGING_RUN:''}),/SMD_STAGING_RUN/);
 assert.throws(()=>parseStagingEnv({...config,SMD_STAGING_ORG_B:orgA}),/different/);
 assert.throws(()=>parseStagingEnv({...config,
  SMD_STAGING_PUBLISHABLE_KEY:'sb_secret_not_safe'}),/publishable/);
 assert.throws(()=>parseStagingEnv({...config,
  SMD_STAGING_USER_B_EMAIL:config.SMD_STAGING_USER_A_EMAIL}),/distinct/);
});
test('two-tenant preflight uses authenticated read-only checks and rejects direct internal table reads',async()=>{
 const fixture=simulated();
 const result=await runStagingReadOnly(config,fixture.fetchImpl);
 assert.equal(result.passed,true);
 assert.equal(result.assertions,26);
 assert.equal(result.requests,30);
 assert.equal(fixture.calls.length,30);
 assert.ok(fixture.calls.every(x=>x.method==='GET'||
   x.path.startsWith('/auth/v1/')||
   x.path==='/rest/v1/rpc/smd_pilot_stock_operation_status'));
 assert.ok(!fixture.calls.some(x=>x.path.includes('stock_command')||
   x.path.includes('register_device')||x.path.includes('append_audit')));
});
test('cross-business records fail the preflight',async()=>{
 const fixture=simulated({exposeTenant:true});
 await assert.rejects(runStagingReadOnly(config,fixture.fetchImpl),
   /CROSS-TENANT DATA EXPOSURE/);
});
test('anonymous rows fail the preflight',async()=>{
 const fixture=simulated({exposeAnon:true});
 await assert.rejects(runStagingReadOnly(config,fixture.fetchImpl),
   /ANONYMOUS DATA EXPOSURE/);
});
