// Read-only, fail-closed Supabase staging acceptance for two isolated jewellers.
// It signs in two disposable fixture users but NEVER creates, edits or deletes stock.
// Stage the cloud SQL and trusted Auth memberships separately before running.
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIVE_REFS=new Set(['uvdsppbrlizdlgsncnvi','efauuvcfhevoqwzuwhvo']);
const READ_TABLES=[
 ['smd_sync_organisations','id'],
 ['smd_sync_memberships','organisation_id'],
 ['smd_sync_devices','organisation_id'],
 ['smd_sync_events','organisation_id'],
 ['smd_pilot_stock_items','organisation_id'],
 ['smd_pilot_stock_events','organisation_id']
];

export function parseStagingEnv(env){
 if(env.SMD_STAGING_RUN!=='READ_ONLY_TWO_BUSINESS_TEST')
  throw Error('Set SMD_STAGING_RUN=READ_ONLY_TWO_BUSINESS_TEST for an isolated disposable project');
 let origin;
 try{origin=new URL(env.SMD_STAGING_URL);}catch{throw Error('Invalid staging Supabase URL');}
 const host=origin.hostname.toLowerCase();
 const match=/^([a-z0-9]{20})\.supabase\.co$/.exec(host);
 if(!match||origin.protocol!=='https:'||origin.username||origin.password||
    origin.port||origin.search||origin.hash||!['','/'].includes(origin.pathname)||
    LIVE_REFS.has(match[1]))
  throw Error('Refusing a non-staging, known-production, or nonstandard Supabase URL');
 const key=env.SMD_STAGING_PUBLISHABLE_KEY;
 if(typeof key!=='string'||!/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key))
  throw Error('Staging must use a publishable key, never a secret or service-role key');
 const orgA=env.SMD_STAGING_ORG_A,orgB=env.SMD_STAGING_ORG_B;
 if(!UUID.test(orgA||'')||!UUID.test(orgB||'')||orgA.toLowerCase()===orgB.toLowerCase())
  throw Error('Staging requires two different valid business UUIDs');
 const makeActor=(suffix)=>{
  const email=env['SMD_STAGING_USER_'+suffix+'_EMAIL'];
  const password=env['SMD_STAGING_USER_'+suffix+'_PASSWORD'];
  if(typeof email!=='string'||email!==email.trim()||!email.includes('@')||
     typeof password!=='string'||password.length<1)
   throw Error('Staging user '+suffix+' needs a verified fixture email and password');
  return {email:email.toLowerCase(),password};
 };
 const a=makeActor('A'),b=makeActor('B');
 if(a.email===b.email)throw Error('Use two distinct staging Auth users');
 return {origin:origin.origin,key,orgA,orgB,a,b};
}

export async function runStagingReadOnly(env=process.env,fetchImpl=fetch){
 const c=parseStagingEnv(env);
 let requests=0;
 async function request(path,{token,method='GET',body,allowDenied=false}={}){
  const headers={apikey:c.key,Accept:'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  if(body!==undefined)headers['Content-Type']='application/json';
  const response=await fetchImpl(c.origin+path,{
   method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),
   signal:AbortSignal.timeout(12000)
  });
  requests++;
  if(allowDenied&&[401,403,404].includes(response.status))return {denied:true};
  if(!response.ok)throw Error('Staging API validation failed at '+path.split('?')[0]+
    ' (HTTP '+response.status+'); check migration exposure/RLS/fixture setup');
  let data;
  try{data=await response.json();}
  catch{throw Error('Staging returned invalid JSON at '+path.split('?')[0]);}
  return {data,denied:false};
 }
 async function signIn(actor){
  const signed=await request('/auth/v1/token?grant_type=password',{
   method:'POST',body:{email:actor.email,password:actor.password}});
  const token=signed.data?.access_token;
  const id=signed.data?.user?.id;
  if(typeof token!=='string'||!UUID.test(id||''))
   throw Error('Staging Auth did not provide a verified fixture identity');
  const verified=await request('/auth/v1/user',{token});
  if(verified.data?.id!==id||
     String(verified.data?.email||'').toLowerCase()!==actor.email)
   throw Error('Staging Auth user verification failed');
  return {id,token};
 }
 async function rows(table,field,value,token,allowDenied=false){
  const q=new URLSearchParams({select:field,[field]:'eq.'+value,limit:'2'});
  const found=await request('/rest/v1/'+table+'?'+q,{token,allowDenied});
  if(found.denied)return found;
  if(!Array.isArray(found.data))throw Error('Non-array table response from '+table);
  return found;
 }
 const a=await signIn(c.a),b=await signIn(c.b);
 if(a.id===b.id)throw Error('Both fixtures resolved to the same cloud user');
 let assertions=0;
 for(const [actor,own,other] of [[a,c.orgA,c.orgB],[b,c.orgB,c.orgA]]){
  const membership=await request('/rest/v1/smd_sync_memberships?'+new URLSearchParams({
   select:'organisation_id,user_id,role,active',
   organisation_id:'eq.'+own,user_id:'eq.'+actor.id,limit:'2'
  }),{token:actor.token});
  if(!Array.isArray(membership.data)||membership.data.length!==1||
     membership.data[0].organisation_id!==own||
     membership.data[0].user_id!==actor.id||membership.data[0].active!==true)
   throw Error('Missing or incorrect active trusted staging membership');
  assertions++;
  for(const [table,field] of READ_TABLES){
   const otherRows=await rows(table,field,other,actor.token);
   if(otherRows.data.length!==0)
    throw Error('CROSS-TENANT DATA EXPOSURE on '+table);
   assertions++;
  }
 }
 for(const [table,field] of READ_TABLES){
  const anonymous=await rows(table,field,c.orgA,null,true);
  if(!anonymous.denied&&anonymous.data.length!==0)
   throw Error('ANONYMOUS DATA EXPOSURE on '+table);
  assertions++;
 }
 for(const actor of [a,b]){
  for(const table of ['smd_pilot_stock_operations','smd_pilot_stock_heads']){
   const attempt=await rows(table,'organisation_id',c.orgA,actor.token,true);
   if(!attempt.denied)
    throw Error('Direct stock-command internal table reads must be denied: '+table);
   assertions++;
  }
 }
 // A read-only RPC should not reveal another jeweller's operation receipt.
 // No RECEIVE, RELOCATE, register-device, append or other mutating RPC is called.
 for(const [actor,other] of [[a,c.orgB],[b,c.orgA]]){
  const lookup=await request('/rest/v1/rpc/smd_pilot_stock_operation_status',{
   method:'POST',token:actor.token,allowDenied:true,
   body:{p_organisation_id:other,p_device_id:'00000000-0000-4000-8000-000000000001',
     p_operation_id:'00000000-0000-4000-8000-000000000002'}
  });
  if(!lookup.denied&&lookup.data!==null)
   throw Error('Cross-business stock operation lookup exposed a receipt');
  assertions++;
 }
 return {passed:true,assertions,requests,
  scope:'staging-only read-only two-business identity and tenant isolation'};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 runStagingReadOnly().then(result=>console.log(JSON.stringify(result,null,2)))
  .catch(error=>{console.error('SMD STAGING CHECK FAILED:',error.message);process.exitCode=1;});
}
