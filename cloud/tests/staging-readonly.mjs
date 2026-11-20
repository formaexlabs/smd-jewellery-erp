// Strict, read-only two-business RLS staging acceptance.
// Every negative isolation check first REQUIRES verified positive fixtures
// visible to their rightful owner. Empty tables can never prove isolation.
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIVE_REFS=new Set(['uvdsppbrlizdlgsncnvi','efauuvcfhevoqwzuwhvo']);
const TABLES=[
 {name:'smd_sync_organisations',key:'id',fixture:'organisation'},
 {name:'smd_sync_memberships',key:'user_id',fixture:'user'},
 {name:'smd_sync_devices',key:'device_id',fixture:'device'},
 {name:'smd_sync_events',key:'event_id',fixture:'auditEvent'},
 {name:'smd_pilot_stock_items',key:'id',fixture:'stockItem'},
 {name:'smd_pilot_stock_events',key:'event_id',fixture:'stockEvent'}
];
const FIXTURE_FIELDS={
 device:'DEVICE',auditEvent:'AUDIT_EVENT',stockItem:'STOCK_ITEM',
 stockEvent:'STOCK_EVENT',operation:'STOCK_OPERATION'
};
const validId=value=>typeof value==='string'&&UUID.test(value);

export function parseStagingEnv(env){
 if(env.SMD_STAGING_RUN!=='READ_ONLY_TWO_BUSINESS_TEST')
  throw Error('Use READ_ONLY_TWO_BUSINESS_TEST on an approved disposable project');
 let url;
 try{url=new URL(env.SMD_STAGING_URL);}catch{throw Error('Invalid staging Supabase URL');}
 const match=/^([a-z0-9]{20})\.supabase\.co$/.exec(url.hostname.toLowerCase());
 if(!match||url.protocol!=='https:'||url.username||url.password||
    url.port||url.search||url.hash||!['','/'].includes(url.pathname)||
    LIVE_REFS.has(match[1]))
  throw Error('Refusing known production or nonstandard Supabase URL');
 if(typeof env.SMD_STAGING_PUBLISHABLE_KEY!=='string'||
    !/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(env.SMD_STAGING_PUBLISHABLE_KEY))
  throw Error('Staging requires a publishable key, never secret/service_role');
 const orgA=typeof env.SMD_STAGING_ORG_A==='string'?env.SMD_STAGING_ORG_A.toLowerCase():null;
 const orgB=typeof env.SMD_STAGING_ORG_B==='string'?env.SMD_STAGING_ORG_B.toLowerCase():null;
 if(!validId(orgA)||!validId(orgB)||orgA.toLowerCase()===orgB.toLowerCase())
  throw Error('Staging needs two distinct existing business UUIDs');
 const actor=(suffix,organisation)=>{
  const email=env['SMD_STAGING_USER_'+suffix+'_EMAIL'];
  const password=env['SMD_STAGING_USER_'+suffix+'_PASSWORD'];
  if(typeof email!=='string'||email.trim()!==email||!email.includes('@')||
     typeof password!=='string'||password.length<1)
   throw Error('Staging requires a valid pre-provisioned Auth user '+suffix);
  const fixture={organisation};
  for(const [prop,envName] of Object.entries(FIXTURE_FIELDS)){
   const value=env['SMD_STAGING_FIXTURE_'+suffix+'_'+envName];
   if(!validId(value))
    throw Error('Trusted nonempty staging fixture '+suffix+' '+envName+' is required');
   fixture[prop]=value.toLowerCase();
  }
  return {email:email.toLowerCase(),password,fixture};
 };
 const a=actor('A',orgA),b=actor('B',orgB);
 if(a.email===b.email)throw Error('Staging Auth users must be different');
 for(const field of Object.keys(FIXTURE_FIELDS))
  if(a.fixture[field].toLowerCase()===b.fixture[field].toLowerCase())
   throw Error('Fixture '+field+' must differ between the two jewellers');
 return {origin:url.origin,key:env.SMD_STAGING_PUBLISHABLE_KEY,a,b};
}

export async function runStagingReadOnly(env=process.env,fetchImpl=fetch){
 const c=parseStagingEnv(env);
 let requests=0;
 async function request(path,{token=null,method='GET',body,allowDenied=false}={}){
  const headers={apikey:c.key,Accept:'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  if(body!==undefined)headers['Content-Type']='application/json';
  const response=await fetchImpl(c.origin+path,{
   method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),
   signal:AbortSignal.timeout(12000)
  });
  requests++;
  if(allowDenied&&[401,403,404].includes(response.status))return {denied:true};
  if(!response.ok)throw Error('Staging API failed at '+path.split('?')[0]+
   ' (HTTP '+response.status+'); check migrations, fixtures, Data API exposure or RLS');
  let data;
  try{data=await response.json();}
  catch{throw Error('Unexpected non-JSON staging response at '+path.split('?')[0]);}
  return {data,denied:false};
 }
 async function signIn(actor){
  const signed=await request('/auth/v1/token?grant_type=password',{
   method:'POST',body:{email:actor.email,password:actor.password}});
  const token=signed.data?.access_token,id=signed.data?.user?.id;
  if(typeof token!=='string'||!validId(id))
   throw Error('Staging Auth did not return a valid identity');
  const verified=await request('/auth/v1/user',{token});
  if(verified.data?.id!==id||
    String(verified.data?.email||'').toLowerCase()!==actor.email)
   throw Error('Auth identity verification failed for staging fixture');
  return {...actor,id,token};
 }
 async function rows(table,query,token,allowDenied=false){
  const q=new URLSearchParams({limit:'2',...query});
  const response=await request('/rest/v1/'+table+'?'+q,{token,allowDenied});
  if(response.denied)return response;
  if(!Array.isArray(response.data))throw Error('Invalid staging table response: '+table);
  return response;
 }
 async function operationStatus(actor,business,device,operation,allowDenied=false){
  return request('/rest/v1/rpc/smd_pilot_stock_operation_status',{
   method:'POST',token:actor.token,allowDenied,
   body:{p_organisation_id:business,p_device_id:device,p_operation_id:operation}
  });
 }
 const actors=[await signIn(c.a),await signIn(c.b)];
 if(actors[0].id===actors[1].id)throw Error('Staging users resolve to one Auth account');
 let assertions=0;

 // POSITIVE CONTROLS FIRST: both businesses MUST contain known fixtures.
 // Confirm each owner sees an exact protected row in every RLS table.
 for(const actor of actors){
  for(const table of TABLES){
   const own=actor.fixture.organisation;
   const witness=table.fixture==='user'?actor.id:actor.fixture[table.fixture];
   const query={
    select:table.name==='smd_sync_organisations'?'id':
     'organisation_id,'+table.key+(table.fixture==='user'?',active':''),
    [table.key]:'eq.'+witness
   };
   if(table.name!=='smd_sync_organisations')query.organisation_id='eq.'+own;
   const owned=await rows(table.name,query,actor.token);
   const valid=owned.data.length===1&&
    owned.data[0][table.key]===witness&&
    (table.name==='smd_sync_organisations'||
     owned.data[0].organisation_id===own)&&
    (table.fixture!=='user'||owned.data[0].active===true);
   if(!valid)throw Error('MISSING POSITIVE CONTROL: '+table.name+' for owner '+actor.email);
   assertions++;
  }
  const receipt=await operationStatus(actor,actor.fixture.organisation,
   actor.fixture.device,actor.fixture.operation);
  const r=receipt.data;
  if(!r||r.organisationId!==actor.fixture.organisation||
    r.operationId!==actor.fixture.operation||
    r.eventId!==actor.fixture.stockEvent||
    !Number.isSafeInteger(Number(r.sequence))||Number(r.sequence)<1||
    r.pilotOnly!==true)
   throw Error('MISSING POSITIVE CONTROL: original operation-status RPC receipt');
  assertions++;
 }

 // NEGATIVE CONTROLS: now both counterpart datasets demonstrably exist.
 for(let i=0;i<actors.length;i++){
  const actor=actors[i],other=actors[1-i];
  for(const table of TABLES){
   const field=table.name==='smd_sync_organisations'?'id':'organisation_id';
   const result=await rows(table.name,{
    select:field,[field]:'eq.'+other.fixture.organisation
   },actor.token);
   if(result.data.length!==0)
    throw Error('CROSS-TENANT DATA EXPOSURE on '+table.name);
   assertions++;
  }
  const crossed=await operationStatus(actor,other.fixture.organisation,
   other.fixture.device,other.fixture.operation,true);
  if(!crossed.denied&&crossed.data!==null)
   throw Error('CROSS-TENANT OPERATION RECEIPT EXPOSURE');
  assertions++;
 }

 for(const table of TABLES){
  const field=table.name==='smd_sync_organisations'?'id':'organisation_id';
  const anonymous=await rows(table.name,{
   select:field,[field]:'eq.'+actors[0].fixture.organisation
  },null,true);
  if(!anonymous.denied&&anonymous.data.length!==0)
   throw Error('ANONYMOUS DATA EXPOSURE on '+table.name);
  assertions++;
 }
 for(const actor of actors){
  for(const table of ['smd_pilot_stock_operations','smd_pilot_stock_heads']){
   const raw=await rows(table,{
    select:'organisation_id',organisation_id:'eq.'+actor.fixture.organisation
   },actor.token,true);
   if(!raw.denied)
    throw Error('Restricted cloud operation table is directly readable: '+table);
   assertions++;
  }
 }
 return {passed:true,assertions,requests,
  scope:'fixture-backed, staging-only two-business RLS and original-receipt isolation'};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 runStagingReadOnly().then(result=>console.log(JSON.stringify(result,null,2)))
  .catch(error=>{console.error('SMD STAGING CHECK FAILED:',error.message);process.exitCode=1;});
}
