import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStagingEnv,runStagingReadOnly} from './staging-readonly.mjs';

const orgA='11111111-1111-4111-8111-111111111111';
const orgB='22222222-2222-4222-8222-222222222222';
const userA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const userB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const id=n=>String(n).repeat(8)+'-'+String(n).repeat(4)+'-4'+String(n).repeat(3)+
 '-8'+String(n).repeat(3)+'-'+String(n).repeat(12);
const config={
 SMD_STAGING_RUN:'READ_ONLY_TWO_BUSINESS_TEST',
 SMD_STAGING_URL:'https://abcdefghijklmnopqrst.supabase.co',
 SMD_STAGING_PUBLISHABLE_KEY:'sb_publishable_abcdefghijklmnopqrst',
 SMD_STAGING_ORG_A:orgA,SMD_STAGING_ORG_B:orgB,
 SMD_STAGING_USER_A_EMAIL:'a@stage.example',
 SMD_STAGING_USER_A_PASSWORD:'fixture-a-test-password',
 SMD_STAGING_USER_B_EMAIL:'b@stage.example',
 SMD_STAGING_USER_B_PASSWORD:'fixture-b-test-password',
 SMD_STAGING_FIXTURE_A_DEVICE:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
 SMD_STAGING_FIXTURE_B_DEVICE:id(2),
 SMD_STAGING_FIXTURE_A_AUDIT_EVENT:id(3),
 SMD_STAGING_FIXTURE_B_AUDIT_EVENT:id(4),
 SMD_STAGING_FIXTURE_A_STOCK_ITEM:id(5),
 SMD_STAGING_FIXTURE_B_STOCK_ITEM:id(6),
 SMD_STAGING_FIXTURE_A_STOCK_EVENT:id(7),
 SMD_STAGING_FIXTURE_B_STOCK_EVENT:id(8),
 SMD_STAGING_FIXTURE_A_STOCK_OPERATION:id(9),
 SMD_STAGING_FIXTURE_B_STOCK_OPERATION:id(0)
};
const fixtures={
 A:{org:orgA,user:userA,device:config.SMD_STAGING_FIXTURE_A_DEVICE,
  auditEvent:config.SMD_STAGING_FIXTURE_A_AUDIT_EVENT,
  stockItem:config.SMD_STAGING_FIXTURE_A_STOCK_ITEM,
  stockEvent:config.SMD_STAGING_FIXTURE_A_STOCK_EVENT,
  operation:config.SMD_STAGING_FIXTURE_A_STOCK_OPERATION},
 B:{org:orgB,user:userB,device:config.SMD_STAGING_FIXTURE_B_DEVICE,
  auditEvent:config.SMD_STAGING_FIXTURE_B_AUDIT_EVENT,
  stockItem:config.SMD_STAGING_FIXTURE_B_STOCK_ITEM,
  stockEvent:config.SMD_STAGING_FIXTURE_B_STOCK_EVENT,
  operation:config.SMD_STAGING_FIXTURE_B_STOCK_OPERATION}
};
const witness={
 smd_sync_organisations:['id','org'],
 smd_sync_memberships:['user_id','user'],
 smd_sync_devices:['device_id','device'],
 smd_sync_events:['event_id','auditEvent'],
 smd_pilot_stock_items:['id','stockItem'],
 smd_pilot_stock_events:['event_id','stockEvent']
};
const response=(data,status=200)=>({status,ok:status>=200&&status<300,
 async json(){return data;}});
const simulated=(options={})=>{
 const calls=[];
 const fetchImpl=async(input,opts)=>{
  const uri=new URL(input);
  const actor=opts.headers.Authorization==='Bearer token-A'?'A':
    opts.headers.Authorization==='Bearer token-B'?'B':null;
  calls.push({path:uri.pathname,method:opts.method,actor});
  if(uri.pathname==='/auth/v1/token'){
   const email=JSON.parse(opts.body).email;
   const a=email===config.SMD_STAGING_USER_A_EMAIL;
   return response({access_token:a?'token-A':'token-B',
    user:{id:a?userA:userB}});
  }
  if(uri.pathname==='/auth/v1/user'){
   const who=actor==='A'?'A':'B';
   return response({id:fixtures[who].user,
    email:config['SMD_STAGING_USER_'+who+'_EMAIL']});
  }
  if(uri.pathname==='/rest/v1/rpc/smd_pilot_stock_operation_status'){
   if(options.missingRpc)return response(null,404);
   const body=JSON.parse(opts.body);
   const other=body.p_organisation_id===orgA?'A':'B';
   if(actor!==other){
    if(options.exposeReceipt)return response({
     organisationId:fixtures[other].org,operationId:fixtures[other].operation,
     eventId:fixtures[other].stockEvent,sequence:1,pilotOnly:true});
    return response(null,403);
   }
   return response({organisationId:fixtures[other].org,
    operationId:fixtures[other].operation,
    eventId:fixtures[other].stockEvent,sequence:1,pilotOnly:true});
  }
  if(['smd_pilot_stock_operations','smd_pilot_stock_heads']
    .some(name=>uri.pathname.endsWith('/'+name)))return response(null,403);
  if(uri.pathname.startsWith('/rest/v1/')){
   const table=uri.pathname.split('/').at(-1);
   const spec=witness[table];
   if(!spec)throw Error('Unexpected table: '+table);
   const [field,property]=spec;
   const requestedOrg=(table==='smd_sync_organisations'?
    uri.searchParams.get('id'):uri.searchParams.get('organisation_id'))?.slice(3);
   const owner=requestedOrg===orgA?'A':requestedOrg===orgB?'B':null;
   if(!owner)return response([]);
   if(!actor){
    if(options.exposeAnon&&owner==='A'&&table==='smd_sync_organisations')
     return response([{id:orgA}]);
    return response([]);
   }
   if(actor!==owner){
    if(options.exposeTenant&&actor==='A'&&owner==='B'&&
      table==='smd_sync_events')
      return response([{organisation_id:orgB}]);
    return response([]);
   }
   if(options.missingWitness&&table==='smd_sync_devices'&&owner==='B')
    return response([]);
   if(options.emptyAll)return response([]);
   const queryValue=uri.searchParams.get(field);
   if(queryValue&&queryValue!=='eq.'+fixtures[owner][property])return response([]);
   return response([{
    [field]:fixtures[owner][property],
    ...(table==='smd_sync_organisations'?{}:{organisation_id:fixtures[owner].org}),
    ...(table==='smd_sync_memberships'?{active:true}:{})
   }]);
  }
  throw Error('Unexpected staging route '+uri.pathname);
 };
 return {fetchImpl,calls};
};

test('preflight rejects known production, invalid origin, missing or duplicated fixtures',()=>{
 assert.equal(parseStagingEnv(config).a.fixture.stockItem,config.SMD_STAGING_FIXTURE_A_STOCK_ITEM);
 for(const url of [
  'https://uvdsppbrlizdlgsncnvi.supabase.co',
  'https://efauuvcfhevoqwzuwhvo.supabase.co',
  'http://abcdefghijklmnopqrst.supabase.co',
  'https://abcdefghijklmnopqrst.supabase.co/path',
  'https://abcdefghijklmnopqrst.supabase.co?x=1'
 ])assert.throws(()=>parseStagingEnv({...config,SMD_STAGING_URL:url}),/Refusing/);
 assert.throws(()=>parseStagingEnv({...config,SMD_STAGING_RUN:''}));
 assert.throws(()=>parseStagingEnv({...config,SMD_STAGING_ORG_B:orgA}));
 assert.throws(()=>parseStagingEnv({...config,
  SMD_STAGING_PUBLISHABLE_KEY:'sb_secret_not_safe'}),/publishable/);
 assert.throws(()=>parseStagingEnv({...config,
  SMD_STAGING_FIXTURE_B_DEVICE:config.SMD_STAGING_FIXTURE_A_DEVICE}),/differ/);
 assert.throws(()=>parseStagingEnv({...config,
  SMD_STAGING_FIXTURE_B_AUDIT_EVENT:undefined}),/fixture/);
});
test('both owners must see seeded fixtures before any negative tenant checks pass',async()=>{
 const fixture=simulated();
 const result=await runStagingReadOnly(config,fixture.fetchImpl);
 assert.equal(result.passed,true);
 assert.equal(result.assertions,38);
 assert.equal(result.requests,42);
 assert.equal(fixture.calls.length,42);
 assert.ok(fixture.calls.every(x=>x.method==='GET'||
  x.path.startsWith('/auth/v1/')||
  x.path==='/rest/v1/rpc/smd_pilot_stock_operation_status'));
 assert.ok(!fixture.calls.some(x=>x.path.includes('stock_command')||
  x.path.includes('register_device')||x.path.includes('append_audit')));
});
test('an empty fixture set cannot fake tenant isolation',async()=>{
 const fixture=simulated({emptyAll:true});
 await assert.rejects(runStagingReadOnly(config,fixture.fetchImpl),
  /MISSING POSITIVE CONTROL/);
});
test('missing record for business B blocks an apparently isolated test',async()=>{
 const fixture=simulated({missingWitness:true});
 await assert.rejects(runStagingReadOnly(config,fixture.fetchImpl),
  /MISSING POSITIVE CONTROL/);
});
test('missing cloud lookup endpoint fails instead of counting HTTP 404 as secure',async()=>{
 const fixture=simulated({missingRpc:true});
 await assert.rejects(runStagingReadOnly(config,fixture.fetchImpl),
  /Staging API failed/);
});
test('cross-business table leaks fail after both datasets have been confirmed',async()=>{
 const fixture=simulated({exposeTenant:true});
 await assert.rejects(runStagingReadOnly(config,fixture.fetchImpl),
  /CROSS-TENANT DATA EXPOSURE/);
});
test('anonymous access to a populated table fails',async()=>{
 const fixture=simulated({exposeAnon:true});
 await assert.rejects(runStagingReadOnly(config,fixture.fetchImpl),
  /ANONYMOUS DATA EXPOSURE/);
});
test('cross-business operation receipts fail even with RLS-protected tables',async()=>{
 const fixture=simulated({exposeReceipt:true});
 await assert.rejects(runStagingReadOnly(config,fixture.fetchImpl),
  /CROSS-TENANT OPERATION RECEIPT EXPOSURE/);
});

test('uppercase UUID input normalizes to lowercase fixture responses',async()=>{
 const upper={...config,
  SMD_STAGING_FIXTURE_A_DEVICE:config.SMD_STAGING_FIXTURE_A_DEVICE.toUpperCase()};
 assert.equal(parseStagingEnv(upper).a.fixture.device,
  config.SMD_STAGING_FIXTURE_A_DEVICE);
 const result=await runStagingReadOnly(upper,simulated().fetchImpl);
 assert.equal(result.passed,true);
 assert.equal(result.assertions,38);
});
