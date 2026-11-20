import {randomUUID} from 'node:crypto';
import {pullCloudStock} from './cloud-stock-projection.mjs';
import {enqueuePilotStock,flushPilotStock,reconcilePilotStock} from './cloud-stock-outbox.mjs';
import {verifyPilotCloudMirror} from './cloud-mirror-verification.mjs';

// Durable audit-notice synchronization for the Windows application.
// Deliberately DOES NOT replay remote financial/stock changes into local tables.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sources=new Set(['inventory_events','stone_packet_events','bullion_events',
 'karigar_production_vouchers','manufacturing_qc_events']);
const trimmed=s=>String(s||'').trim().toLowerCase();
const nonNegativeInt=v=>Number.isSafeInteger(v)&&v>=0;
export function validateRemoteEvent(row,organisationId,expectedSequence){
 const sequence=Number(row?.sequence);
 if(row?.organisation_id!==organisationId||sequence!==expectedSequence||
    !nonNegativeInt(sequence)||sequence===0||
    !uuid.test(row?.event_id||'')||
    !uuid.test(row?.device_id||'')||
    !uuid.test(row?.relay_user_id||'')||
    row?.kind!=='AUDIT_NOTICE_V1'||
    !row.payload||typeof row.payload!=='object'||Array.isArray(row.payload)||
    !sources.has(row.payload.source)||
    !uuid.test(row.payload.local_event_id||'')||
    typeof row.created_at!=='string'||Number.isNaN(Date.parse(row.created_at)))
   throw new Error('Cloud audit journal is incomplete or out of order; cursor was not advanced');
 return {...row,sequence};
}
export function createSyncCoordinator({db,cloud,intervalMs=15000,enablePilotStock=false,notify=()=>{}}){
 let active=null,busy=false,timer=null,epoch=0,lastError=null,lastSuccess=null,pairing=false;
 let lastPilotSuspension=null,pilotRecoveryCursor=null;
 let revoking=false;
 let pendingPairingOwner=null;
 const isActive=(current)=>active!==null&&epoch===current;
 const updateStatus=()=>notify({connected:!!active,busy,lastError,lastSuccess});
 const stop=()=>{
  // Never silently abandon a server-issued token from UI, IPC or polling.
  // Caller must complete revokeCurrent() first, or use the guarded access-
  // loss suspension which retains the pending remote session for retry.
  if(cloud.connected)
   throw Error('Secure remote cloud sign-out is required before disconnect');
  epoch++;
  if(timer!==null)clearInterval(timer);
  timer=null;active=null;pendingPairingOwner=null;busy=false;lastPilotSuspension=null;pilotRecoveryCursor=null;
  cloud.disconnect();updateStatus();
 };
 // An access or membership change must stop cloud writes immediately,
 // but a local-only disconnect must NOT abandon an issued Supabase session.
 // Preserve the original owner and token for verified logout or retry.
 const suspendForAccessLoss=async(reason,current)=>{
  if(!isActive(current))return {interrupted:true};
  const owner=active;
  epoch++;
  if(timer!==null)clearInterval(timer);
  timer=null;active=null;busy=false;
  lastPilotSuspension=null;pilotRecoveryCursor=null;
  pendingPairingOwner={organisationId:owner.organisationId,
   localUserId:owner.localUserId};
  lastError=reason;revoking=true;
  updateStatus();
  try{
   if(cloud.connected){
    if(typeof cloud.revokeCurrentSession!=='function')
     throw Error('Cloud Auth revocation not supported');
    const receipt=await cloud.revokeCurrentSession();
    if(!receipt?.revoked)throw Error('Cloud Auth logout unconfirmed');
   }
   // Only confirmed server-side revocation can release issued tokens.
   cloud.disconnect();pendingPairingOwner=null;
  }catch{
   lastError=reason+'; cloud Auth sign-out unconfirmed. Retry secure sign-out online.';
   // Keep cloud tokens and pending owner for a future secure retry.
  }finally{revoking=false;updateStatus();}
  throw Error(lastError);
 };
 const identityAllowed=(local)=>{
  if(!local||!uuid.test(local.organisation_id||'')||!uuid.test(local.user_id||'')||
     typeof local.email!=='string'||!local.email.includes('@'))
   throw new Error('Sign in to a local SMD operator account first');
 };
 const link=async(local,{email,password})=>{
  identityAllowed(local);
  if(pairing)throw new Error('A cloud pairing is already in progress');
  if(active)throw new Error('Securely disconnect the paired cloud account before reconnecting');
  if(pendingPairingOwner)throw new Error('A failed cloud pairing still needs secure session revocation');
  pairing=true;
  pendingPairingOwner={organisationId:local.organisation_id,localUserId:local.user_id};
  // A local logout disconnects the coordinator and advances epoch.
  // This attempt may only finish while its reservation is still current.
  const pairingEpoch=epoch;
  const assertPairing=()=>{
   if(!pairing||epoch!==pairingEpoch)
    throw new Error('Cloud pairing was cancelled by local logout');
  };
  try{
  const user=await cloud.signIn(email,password);
  assertPairing();
  if(trimmed(user.email)!==trimmed(local.email)){
   throw new Error('Local operator email and verified Supabase account must match');
  }
  const membership=await cloud.membership(local.organisation_id,user.id);
  assertPairing();
  if(!membership?.active||membership.organisation_id!==local.organisation_id||
     membership.user_id!==user.id){
   throw new Error('Cloud user is not an active member of this SMD business');
  }
  const previous=(await db.query(`SELECT device_id,cloud_user_id
    FROM smd_sync_bindings WHERE organisation_id=$1 AND local_user_id=$2`,
    [local.organisation_id,local.user_id])).rows[0];
  assertPairing();
  if(previous&&previous.cloud_user_id!==user.id){
   throw new Error('Cloud identity changed; administrator must review device pairing');
  }
  const deviceId=previous?.device_id??randomUUID();
  await cloud.registerDevice(local.organisation_id,deviceId);
  assertPairing();
  await db.query(`INSERT INTO smd_sync_bindings(
    organisation_id,local_user_id,cloud_user_id,cloud_email,device_id)
    VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(organisation_id,local_user_id) DO UPDATE
      SET cloud_email=excluded.cloud_email
    WHERE smd_sync_bindings.cloud_user_id=excluded.cloud_user_id
      AND smd_sync_bindings.device_id=excluded.device_id`,
    [local.organisation_id,local.user_id,user.id,trimmed(user.email),deviceId]);
  assertPairing();
  active={organisationId:local.organisation_id,localUserId:local.user_id,
    cloudUserId:user.id,cloudEmail:user.email,deviceId,
    role:local.role==='VIEWER'?'VIEWER':membership.role};
  lastError=null;lastSuccess=null;
  const current=++epoch;
  timer=setInterval(()=>{if(isActive(current))void syncOnce().catch(()=>{});},intervalMs);
  timer.unref?.();
  updateStatus();
  void syncOnce().catch(()=>{});
  pendingPairingOwner=null;
  return {connected:true,email:user.email,role:membership.role,
    auditOnly:true,message:'Audit notices sync; physical stock is not cloud-reconciled'};
  }catch(error){
   // A cloud login may have succeeded even when later business membership
   // verification failed. Never discard a real server-side Auth session
   // without first attempting its confirmed revocation.
   if(!active&&cloud.connected){
    try{
     const result=await cloud.revokeCurrentSession();
     if(!result?.revoked)throw Error('Auth revocation not confirmed');
    }catch{
     // Preserve credentials so the original local user can retry a
     // secure disconnect or local logout. Do NOT clear tokens here.
     throw Error('Cloud pairing failed; secure server logout not confirmed. Retry local account sign-out when online.');
    }
   }
   if(!active){cloud.disconnect();pendingPairingOwner=null;}
   throw error;
  }finally{pairing=false;}
 };
 const syncOnce=async()=>{
  if(!active)throw new Error('Cloud account not connected');
  if(revoking)throw new Error('Cloud sign-out is being confirmed');
  if(busy)return {skipped:true,reason:'Another sync cycle is active'};
  busy=true;updateStatus();
  const current=epoch;
  const {organisationId,localUserId,cloudUserId,deviceId,cloudEmail}=active;
  try{
   // Local roles may change while the EXE is open. Never trust the role
   // captured at initial pairing or a previous successful sync cycle.
   const localAccess=(await db.query(`SELECT m.active AS member_active,
     m.role,u.active AS user_active,u.email
     FROM memberships m JOIN users u ON u.id=m.user_id
     WHERE m.organisation_id=$1 AND m.user_id=$2`,
     [organisationId,localUserId])).rows[0];
   if(!isActive(current))return {interrupted:true};
   if(!localAccess?.member_active||!localAccess?.user_active||
       trimmed(localAccess.email)!==trimmed(cloudEmail)){
    return await suspendForAccessLoss(
     'Local operator access changed; cloud sync disconnected',current);
   }
   const cloudAccess=await cloud.membership(organisationId,cloudUserId);
   if(!isActive(current))return {interrupted:true};
   if(!cloudAccess?.active||cloudAccess.organisation_id!==organisationId||
      cloudAccess.user_id!==cloudUserId){
    return await suspendForAccessLoss(
     'Cloud membership revoked; cloud sync disconnected',current);
   }
   const canPublish=['ADMIN','STOCK_OPERATOR'].includes(localAccess.role)&&
     ['ADMIN','STOCK_OPERATOR'].includes(cloudAccess.role);
   await db.query(`UPDATE smd_sync_bindings SET last_attempt_at=now()
     WHERE organisation_id=$1 AND local_user_id=$2 AND cloud_user_id=$3`,
     [organisationId,localUserId,cloudUserId]);
   if(!isActive(current))return {interrupted:true};
   if(canPublish){
    const pending=(await db.query(`SELECT id,payload,attempts FROM smd_sync_outbox
      WHERE organisation_id=$1 AND status='PENDING' AND next_attempt_at<=now()
      ORDER BY created_at ASC,id ASC LIMIT 25`,[organisationId])).rows;
    for(const event of pending){
     if(!isActive(current))return {interrupted:true};
     try{
      const ack=await cloud.append(organisationId,deviceId,event);
      if(!isActive(current))return {interrupted:true};
      await db.query(`UPDATE smd_sync_outbox
        SET status='ACKED',remote_sequence=$3,acked_at=now(),last_error=NULL
        WHERE organisation_id=$1 AND id=$2 AND status='PENDING'`,
        [organisationId,event.id,ack.sequence]);
     }catch(err){
      if(!isActive(current))return {interrupted:true};
      const conflict=err.status===409;
      const delay=Math.min(900,2**Math.min(10,Number(event.attempts||0)+1));
      await db.query(`UPDATE smd_sync_outbox
        SET attempts=attempts+1,status=$3,last_error=$4,
          next_attempt_at=now()+($5::int*interval '1 second')
        WHERE organisation_id=$1 AND id=$2 AND status='PENDING'`,
        [organisationId,event.id,conflict?'BLOCKED':'PENDING',
          String(err.message||'Sync retry required').slice(0,400),delay]);
      if(!conflict)throw err;
     }
    }
   }
   const cursorResult=await db.query(`SELECT cursor FROM smd_sync_bindings
     WHERE organisation_id=$1 AND local_user_id=$2 AND cloud_user_id=$3`,
     [organisationId,localUserId,cloudUserId]);
   const start=Number(cursorResult.rows[0]?.cursor??0);
   if(!nonNegativeInt(start))throw new Error('Invalid local cloud cursor');
   const page=await cloud.changes(organisationId,start,100);
   if(!isActive(current))return {interrupted:true};
   if(page.length){
    const events=[];
    let position=start;
    for(const row of page){position++;events.push(validateRemoteEvent(row,organisationId,position));}
    const cx=await db.connect();
    try{
     await cx.query('BEGIN');
     for(const e of events){
      const inserted=await cx.query(`INSERT INTO smd_sync_inbox(
       organisation_id,remote_sequence,event_id,relay_cloud_user_id,device_id,kind,payload,occurred_at)
       VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::timestamptz)
       ON CONFLICT(organisation_id,remote_sequence) DO NOTHING RETURNING event_id`,
       [organisationId,e.sequence,e.event_id,e.relay_user_id,e.device_id,
        e.kind,JSON.stringify(e.payload),e.created_at]);
      if(!inserted.rowCount){
       const previous=await cx.query(`SELECT event_id FROM smd_sync_inbox
        WHERE organisation_id=$1 AND remote_sequence=$2`,[organisationId,e.sequence]);
       if(previous.rows[0]?.event_id!==e.event_id)
        throw new Error('Conflicting cloud event at an existing local sequence');
      }
     }
     const update=await cx.query(`UPDATE smd_sync_bindings
       SET cursor=$4,last_success_at=now(),last_error=NULL
       WHERE organisation_id=$1 AND local_user_id=$2
         AND cloud_user_id=$3 AND cursor<=$4`,
       [organisationId,localUserId,cloudUserId,position]);
     if(update.rowCount!==1)throw new Error('Local sync binding changed during pull');
     await cx.query('COMMIT');
    }catch(err){await cx.query('ROLLBACK');throw err;}
    finally{cx.release();}
   }else{
    await db.query(`UPDATE smd_sync_bindings
      SET last_success_at=now(),last_error=NULL
      WHERE organisation_id=$1 AND local_user_id=$2 AND cloud_user_id=$3`,
      [organisationId,localUserId,cloudUserId]);
   }
   // An offline request is still a draft until Supabase's canonical command
   // transaction accepts it. Durable operation IDs make lost ACKs retry-safe.
   let queuedPilot=null,reconciledPilot=null;
   if(enablePilotStock){
    const sourceIdentity={organisationId,localUserId,cloudUserId,deviceId};
    // Read-only recovery happens FIRST, including when a locally downgraded
    // VIEWER must confirm their own earlier operation. It never posts stock.
    reconciledPilot=await reconcilePilotStock({db,cloud,
     session:sourceIdentity,isActive:()=>isActive(current),
     cursor:pilotRecoveryCursor});
    if(!isActive(current)||reconciledPilot.interrupted)return {interrupted:true};
    if(reconciledPilot.suspended){
     lastPilotSuspension={reason:reconciledPilot.reason,
       operationId:reconciledPilot.operationId??null};
    }else{
     // Persist the page position across polling cycles; only the original
     // operator's session can own this coordinator. stop() resets it.
     pilotRecoveryCursor=reconciledPilot.nextCursor;
    }
    if(!reconciledPilot.suspended&&canPublish){
     // Only missing cloud receipts may be retried with their ORIGINAL IDs.
     queuedPilot=await flushPilotStock({db,cloud,
      session:sourceIdentity,isActive:()=>isActive(current)});
     if(!isActive(current)||queuedPilot.interrupted)return {interrupted:true};
     lastPilotSuspension=queuedPilot.suspended?
       {reason:queuedPilot.reason,operationId:queuedPilot.operationId}:
       queuedPilot.deferred?
       {reason:'EARLIER_OPERATION_RETRY_DELAY',operationId:queuedPilot.operationId}:null;
    }else if(!reconciledPilot.suspended){
     lastPilotSuspension=null;
    }
   }
   // The pilot projection is kept entirely separate from live inventory.
   const pilot=enablePilotStock
     ?await pullCloudStock({db,cloud,organisationId})
     :null;
   if(!isActive(current))return {interrupted:true};
   lastError=null;lastSuccess=new Date().toISOString();
   return {ok:true,received:page.length,auditOnly:true,
     stockPilot:pilot,queuedPilot,reconciledPilot,
     pilotProjectionEnabled:enablePilotStock};
  }catch(err){
   if(isActive(current)){
    lastError=String(err?.message||'Cloud sync failed').slice(0,400);
    await db.query(`UPDATE smd_sync_bindings SET last_error=$4
      WHERE organisation_id=$1 AND local_user_id=$2 AND cloud_user_id=$3`,
      [organisationId,localUserId,cloudUserId,lastError]).catch(()=>{});
   }
   throw err;
  }finally{if(isActive(current)){busy=false;updateStatus();}}
 };
 // Offline command is only a pending cloud request; it never alters stock.
 // Confirm Supabase Auth revocation BEFORE claiming that cloud disconnect
 // completed. The legacy disconnect() is local-only and must not claim this.
 const revokeCurrent=async()=>{
  if(pairing)throw new Error('Cloud pairing is still in progress; secure logout cannot finish until pairing ends');
  if(revoking)throw new Error('A cloud session revocation is already in progress');
  if(!active){
   if(cloud.connected){
    if(typeof cloud.revokeCurrentSession!=='function')
     throw Error('Cloud Auth revocation is unavailable');
    const pending=await cloud.revokeCurrentSession();
    if(!pending?.revoked)throw Error('Cloud Auth logout was not confirmed');
    cloud.disconnect();pendingPairingOwner=null;
    return {revoked:true,scope:'local'};
   }
   cloud.disconnect();pendingPairingOwner=null;
   return {revoked:false,reason:'NO_PAIRED_CLOUD_SESSION'};
  }
  if(busy)throw new Error('Cloud sync is still processing; retry secure sign-out');
  revoking=true;
  const priorEpoch=epoch,hadTimer=timer!==null;
  if(timer!==null)clearInterval(timer);
  timer=null;
  try{
   if(typeof cloud.revokeCurrentSession!=='function')
    throw new Error('Cloud Auth revocation is unavailable');
   const result=await cloud.revokeCurrentSession();
   if(!result?.revoked||epoch!==priorEpoch)
    throw new Error('Supabase Auth sign-out not confirmed for original session');
   stop();
   return {revoked:true,scope:'local'};
  }catch(error){
   // Retain original cloud credentials if network/server did not confirm.
   if(epoch===priorEpoch&&active&&hadTimer){
    timer=setInterval(()=>{if(isActive(priorEpoch))void syncOnce().catch(()=>{});},intervalMs);
    timer.unref?.();
   }
   throw Error('Supabase Auth logout was not confirmed; retry secure disconnect');
  }finally{revoking=false;updateStatus();}
 };
 const queuePilotCommand=async(local,operationId,command)=>{
  identityAllowed(local);
  if(!enablePilotStock)throw new Error('Cloud stock command pilot is not enabled');
  return enqueuePilotStock({db,local,operationId,command});
 };
 // Explicit manual, read-only cloud-versus-local PILOT event integrity check.
 // Must never run against actual business stock or for revoked memberships.
 const verifyPilotMirror=async local=>{
  identityAllowed(local);
  if(!enablePilotStock)
   throw new Error('Canonical QC stock mirror verification is development-only');
  const linked=active,current=epoch;
  if(!linked||linked.organisationId!==local.organisation_id||
     linked.localUserId!==local.user_id)
   throw new Error('Reconnect the original cloud operator first');
  const verifiedLocal=(await db.query(
   'SELECT m.role,m.active AS member_active,u.active AS user_active,u.email '+
   'FROM memberships m JOIN users u ON u.id=m.user_id '+
   'WHERE m.organisation_id=$1 AND m.user_id=$2',
   [local.organisation_id,local.user_id])).rows[0];
  if(!isActive(current)||
     !verifiedLocal?.member_active||!verifiedLocal?.user_active||
     verifiedLocal.role!=='ADMIN'||
     trimmed(verifiedLocal.email)!==trimmed(linked.cloudEmail))
   throw new Error('Current local administrator access is required');
  const membership=await cloud.membership(linked.organisationId,linked.cloudUserId);
  if(!isActive(current)||!membership?.active||membership.role!=='ADMIN'||
     membership.organisation_id!==linked.organisationId||
     membership.user_id!==linked.cloudUserId)
   throw new Error('Current cloud administrator membership is required');
  const outcome=await verifyPilotCloudMirror({
   db,cloud,organisationId:linked.organisationId});
  if(!isActive(current))
   throw new Error('Operator changed during cloud mirror verification');
  return outcome;
 };
 const status=async local=>{
  identityAllowed(local);
  const counts=(await db.query(`SELECT
    count(*) FILTER(WHERE status='PENDING')::int AS pending,
    count(*) FILTER(WHERE status='BLOCKED')::int AS blocked,
    count(*) FILTER(WHERE status='ACKED')::int AS acknowledged
    FROM smd_sync_outbox WHERE organisation_id=$1`,
    [local.organisation_id])).rows[0];
  const binding=(await db.query(`SELECT cursor,last_success_at,last_error,cloud_email
    FROM smd_sync_bindings WHERE organisation_id=$1 AND local_user_id=$2`,
    [local.organisation_id,local.user_id])).rows[0]??null;
  let pilotCursor=null;
  if(enablePilotStock){
   const progress=await db.query(
     'SELECT last_sequence FROM smd_cloud_stock_cursor WHERE organisation_id=$1',
     [local.organisation_id]);
   pilotCursor=progress.rows[0]?.last_sequence??0;
  }
  let pilotPending=null,pilotBlocked=null,pilotAcknowledged=null;
  if(enablePilotStock){
   const counts=(await db.query(`SELECT
     count(*) FILTER(WHERE state='PENDING')::int AS pending,
     count(*) FILTER(WHERE state='BLOCKED')::int AS blocked,
     count(*) FILTER(WHERE state='ACKED')::int AS acknowledged
     FROM smd_cloud_stock_command_outbox
     WHERE organisation_id=$1 AND local_user_id=$2`,
     [local.organisation_id,local.user_id])).rows[0];
   pilotPending=counts?.pending??0;
   pilotBlocked=counts?.blocked??0;
   pilotAcknowledged=counts?.acknowledged??0;
  }
  // All awaited reads are complete: capture active once so logout cannot
  // invalidate only part of the returned status.
  const session=active;
  const connected=!!session&&session.organisationId===local.organisation_id&&
    session.localUserId===local.user_id;
  const pendingCloudSignOut=!!pendingPairingOwner&&!!cloud.connected&&
    pendingPairingOwner.organisationId===local.organisation_id&&
    pendingPairingOwner.localUserId===local.user_id;
  return {connected,pendingCloudSignOut,busy:connected&&busy,
    pending:counts?.pending??0,blocked:counts?.blocked??0,
    acknowledged:counts?.acknowledged??0,
    cursor:binding?.cursor??0,
    cloudEmail:connected?session.cloudEmail:binding?.cloud_email??null,
    lastSuccess:binding?.last_success_at??lastSuccess,
    lastError:connected?lastError:binding?.last_error??null,
    auditOnly:true,stockMirroring:false,
    pilotProjectionEnabled:enablePilotStock,pilotCursor,
    pilotPending,pilotBlocked,pilotAcknowledged,
    pilotSuspension:connected&&enablePilotStock?lastPilotSuspension:null,
    message:enablePilotStock
     ?'Separate QC-held cloud command pilot only; not sellable local stock'
     :'Audit notices only; inventory, ledgers and manufacturing data are NOT yet synchronized'};
 };
 return {link,disconnect:stop,revokeCurrent,status,syncOnce,queuePilotCommand,verifyPilotMirror};
}
