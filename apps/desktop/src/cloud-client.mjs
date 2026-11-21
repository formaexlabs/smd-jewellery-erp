// Supabase REST transport for the SMD desktop app.
// Only publishable keys and the signed-in user's Auth JWT may be used here.
// No service-role credentials, arbitrary SQL, or direct remote Postgres access.

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const decodeJson=async response=>{
 try{
  const text=await response.text();
  return text?JSON.parse(text):null;
 }catch{
  const error=new Error('Invalid cloud response');
  error.code='UNDECODABLE_CLOUD_RESPONSE';
  throw error;
 }
};
export function validateCloudConfig({url,publishableKey}){
 let base;
 try{base=new URL(url);}catch{throw new Error('Invalid Supabase project URL');}
 if(base.protocol!=='https:'||!/^[-a-z0-9]+\.supabase\.co$/i.test(base.hostname)||
    base.username||base.password||base.port||base.search||base.hash||
    (base.pathname!=='/'&&base.pathname!==''))
   throw new Error('Use the dedicated Supabase HTTPS project origin');
 if(typeof publishableKey!=='string'||!/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(publishableKey))
   throw new Error('Use the Supabase publishable key, never a secret or service-role key');
 return {url:base.origin,publishableKey};
}
export function createCloudClient(config,{fetchImpl=fetch,timeoutMs=12000}={}){
 const {url,publishableKey}=validateCloudConfig(config);
 let session=null;
 let deadline=0;
 let updating=null;
 let sessionGeneration=0;
 let signingIn=false;
 let authSuspended=false;
 const http=async(path,{method='GET',body,token=session?.access_token,expectedStatus=null}={})=>{
  const headers={apikey:publishableKey,Accept:'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  if(body!==undefined)headers['Content-Type']='application/json';
  let response;
  try{
   response=await fetchImpl(url+path,{method,headers,
    ...(body===undefined?{}:{body:JSON.stringify(body)}),
    signal:AbortSignal.timeout(timeoutMs)});
  }catch{throw new Error('Cloud unavailable; local changes remain queued');}
  if(!response.ok){
   // Do not echo remote response bodies containing credentials or internals.
   const err=new Error(response.status===401?'Cloud session expired':
    response.status===403?'Cloud membership or device access denied':
    response.status===404?'Cloud sync schema is not installed':
    response.status===409?'Cloud sync conflict requires review':
    response.status===429?'Cloud rate limit reached':
    response.status>=500?'Cloud unavailable; retry later':'Cloud rejected the sync operation');
   err.status=response.status;
   throw err;
  }
  if(expectedStatus!==null&&response.status!==expectedStatus)
   throw Error('Cloud Auth did not acknowledge secure sign-out');
  return decodeJson(response);
 };
 const setSession=(value,generation=sessionGeneration)=>{
  // A disconnected or superseded sign-in must never revive a stale token.
  if(generation!==sessionGeneration)throw new Error('Cloud sign-in was cancelled');
  if(!value?.access_token||!value?.refresh_token||!UUID.test(value.user?.id||''))
   throw new Error('Supabase Auth returned an invalid session');
  session=value;
  authSuspended=false;
  deadline=Date.now()+Math.max(0,Number(value.expires_in||0)-60)*1000;
  return {id:value.user.id,email:String(value.user.email||'').toLowerCase()};
 };
 const refresh=async()=>{
  if(!session?.refresh_token)throw new Error('Cloud sign-in is required');
  if(updating)return updating;
  const generation=sessionGeneration;
  const expectedUserId=session.user.id;
  updating=(async()=>{
   const result=await http('/auth/v1/token?grant_type=refresh_token',{
    method:'POST',body:{refresh_token:session.refresh_token},token:null});
   if(generation!==sessionGeneration)throw new Error('Cloud session was disconnected');
   if(result?.user?.id!==expectedUserId){
    // Do not discard the original session even if a refresh endpoint
    // unexpectedly returns a different identity. Preserve the original
    // access token for explicit server revocation and stop all writes.
    authSuspended=true;
    throw new Error('Cloud refresh changed identity; secure sign-out required');
   }
   return setSession(result,generation);
  })();
  try{return await updating;}finally{updating=null;}
 };
 const ensure=async()=>{
  if(authSuspended)throw Error('Cloud Auth identity safety lock; securely sign out before reconnecting');
  if(!session)throw new Error('Cloud sign-in is required');
  if(Date.now()>=deadline)await refresh();
  return session.access_token;
 };
 return {
  get user(){return session?{id:session.user.id,email:String(session.user.email||'').toLowerCase()}:null;},
  get connected(){return !!session;},
  async signIn(email,password){
   if(typeof email!=='string'||email.length>254||typeof password!=='string'||password.length>1024)
    throw new Error('Invalid cloud sign-in fields');
   // A new login cannot orphan a previously valid Supabase Auth session.
   // Require the confirmed local-scope server logout first.
   if(session)throw Error('Securely sign out of the current cloud account before signing in again');
   // Reserve BEFORE awaiting the password grant: two overlapping logins
   // must not mint different remote sessions and abandon the first.
   if(signingIn)throw Error('Another cloud sign-in is already in progress');
   signingIn=true;
   const generation=++sessionGeneration;
   session=null;deadline=0;
   try{
    const result=await http('/auth/v1/token?grant_type=password',
      {method:'POST',body:{email:email.trim().toLowerCase(),password},token:null});
    const user=setSession(result,generation);
    // Server-issued token validated by Supabase Auth, not JWT metadata.
    const verified=await http('/auth/v1/user',{token:session.access_token});
    if(generation!==sessionGeneration)throw new Error('Cloud sign-in was cancelled');
    if(verified?.id!==user.id||String(verified.email||'').toLowerCase()!==user.email)
      throw new Error('Cloud identity could not be verified');
    return user;
   }catch(error){
    // If the password grant already issued a server-side Auth session,
    // clearing these tokens here would orphan a live remote session.
    // The coordinator must revoke it or preserve it for an explicit retry.
    // Only failures BEFORE a session was issued can discard local state.
    if(generation===sessionGeneration&&!session){
     sessionGeneration++;deadline=0;
    }
    throw error;
   }finally{signingIn=false;}
  },
  // Unlike disconnect(), this makes the authoritative Supabase Auth
  // /logout?scope=local request. A failed request preserves credentials for
  // explicit retry instead of pretending that the session was revoked.
  async revokeCurrentSession(){
   if(!session)return {revoked:false,reason:'NO_CLOUD_SESSION'};
   const generation=sessionGeneration;
   // Use the ORIGINAL unrotated access JWT for lost-ACK proof. A
   // proactive refresh can fail after Auth session deletion even while
   // that original JWT is still valid for a read-only status lookup.
   const token=session.access_token;
   if(generation!==sessionGeneration)throw Error('Cloud account changed during sign-out');
   let verifiedBy='auth-204';
   try{
    await http('/auth/v1/logout?scope=local',{
     method:'POST',token,expectedStatus:204
    });
   }catch(error){
    // A lost HTTP 204 may follow a committed server revocation.
    // Never assume 401, 403 or network failure proves that happened.
    // A dedicated read-only staged RPC can prove this JWT's ORIGINAL
    // auth.sessions row is absent. Expired/unverifiable tokens fail closed.
    let inactive=false;
    try{
     const status=await http('/rest/v1/rpc/smd_sync_current_session_active',{
      method:'POST',token
     });
     inactive=status===false;
    }catch{}
    if(!inactive)throw error;
    verifiedBy='original-session-status';
   }
   if(generation!==sessionGeneration)
    throw Error('Cloud account changed while revoking its session');
   sessionGeneration++;session=null;deadline=0;authSuspended=false;
   return {revoked:true,scope:'local',verifiedBy};
  },
  disconnect(){sessionGeneration++;session=null;deadline=0;authSuspended=false;},
  async membership(organisationId,userId){
   if(!UUID.test(organisationId)||!UUID.test(userId))throw new Error('Invalid business identity');
   const token=await ensure();
   const filter=new URLSearchParams({
    select:'organisation_id,user_id,role,active',
    organisation_id:'eq.'+organisationId,user_id:'eq.'+userId,
    limit:'1'
   });
   const list=await http('/rest/v1/smd_sync_memberships?'+filter,{token});
   if(!Array.isArray(list))throw new Error('Unexpected cloud membership response');
   return list[0]??null;
  },
  async registerDevice(organisationId,deviceId){
   if(!UUID.test(organisationId)||!UUID.test(deviceId))throw new Error('Invalid device identity');
   const token=await ensure();
   const data=await http('/rest/v1/rpc/smd_sync_register_device',{
    method:'POST',body:{p_organisation_id:organisationId,p_device_id:deviceId},token});
   if(data!==true)throw new Error('Cloud device registration failed');
  },
  async append(organisationId,deviceId,event){
   if(!UUID.test(organisationId)||!UUID.test(deviceId)||!UUID.test(event.id))
    throw new Error('Invalid event or organisation identity');
   const token=await ensure();
   const rows=await http('/rest/v1/rpc/smd_sync_append_audit',{
    method:'POST',body:{p_organisation_id:organisationId,p_event_id:event.id,
      p_device_id:deviceId,p_payload:event.payload},token});
   const ack=Array.isArray(rows)?rows[0]:null;
   if(!ack||!Number.isSafeInteger(Number(ack.sequence))||Number(ack.sequence)<1)
    throw new Error('Invalid cloud acknowledgement');
   return {sequence:Number(ack.sequence),replayed:!!ack.replayed};
  },
  // Version-checked, canonical pilot commands. Never posts local inventory
  // rows. The cloud RPC checks the signed-in operator, device and tenant.
  async stockCommand(organisationId,deviceId,operationId,command){
   if(!UUID.test(organisationId)||!UUID.test(deviceId)||!UUID.test(operationId)||
      !command||typeof command!=='object'||Array.isArray(command))
    throw new Error('Invalid cloud stock pilot command');
   const token=await ensure();
   let result;
   try{
    result=await http('/rest/v1/rpc/smd_pilot_stock_command',{
     method:'POST',token,body:{
      p_organisation_id:organisationId,p_device_id:deviceId,
      p_operation_id:operationId,p_command:command
     }});
   }catch(error){
    // HTTP 200 may follow a durable commit even when the response body is
    // unreadable. Never classify this as a network retry or rejection.
    if(error?.code==='UNDECODABLE_CLOUD_RESPONSE')
     throw Object.assign(new Error('Cloud stock command response is ambiguous'),
      {code:'AMBIGUOUS_CLOUD_RECEIPT'});
    throw error;
   }
   if(!result||result.organisationId!==organisationId||
      result.operationId!==operationId||
      !UUID.test(result.eventId||'')||
      !Number.isSafeInteger(Number(result.sequence))||Number(result.sequence)<1||
      !result.pilotOnly)
    throw Object.assign(new Error('Invalid authoritative stock command receipt'),
      {code:'AMBIGUOUS_CLOUD_RECEIPT'});
   return result;
  },
  // Read-only lookup of the ORIGINAL committed operation ID. A missing
  // receipt is unknown, not proof that a delayed request was rejected.
  async stockOperationStatus(organisationId,deviceId,operationId){
   if(!UUID.test(organisationId)||!UUID.test(deviceId)||!UUID.test(operationId))
    throw new Error('Invalid cloud operation lookup identity');
   const token=await ensure();
   const receipt=await http('/rest/v1/rpc/smd_pilot_stock_operation_status',{
    method:'POST',token,body:{
     p_organisation_id:organisationId,
     p_device_id:deviceId,
     p_operation_id:operationId
    }
   });
   if(receipt===null)return null;
   if(!receipt||typeof receipt!=='object'||Array.isArray(receipt)||
      receipt.organisationId!==organisationId||
      receipt.operationId!==operationId||
      !UUID.test(receipt.eventId||'')||
      !Number.isSafeInteger(Number(receipt.sequence))||
      Number(receipt.sequence)<1||receipt.pilotOnly!==true)
    throw new Error('Ambiguous cloud operation lookup receipt');
   return {...receipt,sequence:Number(receipt.sequence)};
  },
  async stockChanges(organisationId,after,limit=100){
   if(!UUID.test(organisationId)||!Number.isSafeInteger(after)||after<0)
    throw new Error('Invalid stock journal cursor');
   const token=await ensure();
   const q=new URLSearchParams({
    select:'organisation_id,sequence,event_id,operation_id,item_id,kind,row_version,item_snapshot,actor_user_id,device_id,created_at',
    organisation_id:'eq.'+organisationId,sequence:'gt.'+String(after),
    order:'sequence.asc',limit:String(Math.min(100,Math.max(1,limit)))
   });
   const rows=await http('/rest/v1/smd_pilot_stock_events?'+q,{token});
   if(!Array.isArray(rows))throw new Error('Invalid authoritative stock journal response');
   return rows;
  },
  async changes(organisationId,after,limit=100){
   if(!UUID.test(organisationId)||!Number.isSafeInteger(after)||after<0)
    throw new Error('Invalid cloud journal cursor');
   const token=await ensure();
   const filter=new URLSearchParams({
    select:'organisation_id,sequence,event_id,device_id,relay_user_id,kind,payload,created_at',
    organisation_id:'eq.'+organisationId,sequence:'gt.'+String(after),
    order:'sequence.asc',limit:String(Math.min(100,Math.max(1,limit)))
   });
   const rows=await http('/rest/v1/smd_sync_events?'+filter,{token});
   if(!Array.isArray(rows))throw new Error('Invalid cloud journal page');
   return rows;
  }
 };
}
