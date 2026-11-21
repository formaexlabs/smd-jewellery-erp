import React,{useEffect,useRef,useState} from 'react';
import {Cloud,CloudOff,RefreshCw,ShieldCheck,LockKeyhole,AlertTriangle,Clock3,CheckCircle2} from 'lucide-react';
import './cloud-sync.css';
import {verifyPilotMirrorChain} from './pilot-mirror-check.mjs';

// The first sync stage mirrors audit references ONLY. It does not
// replay cloud transactions or claim that financial data is in sync.
export default function CloudSync({token,principal,api}){
 const [status,setStatus]=useState(null),[events,setEvents]=useState([]),
  [pilotItems,setPilotItems]=useState([]),[pilotRequests,setPilotRequests]=useState([]),
  [blockedRequests,setBlockedRequests]=useState([]),
  [blockedOffset,setBlockedOffset]=useState(0),
  [blockedHasMore,setBlockedHasMore]=useState(false);
 const [email,setEmail]=useState(principal?.email||''),[password,setPassword]=useState('');
 const [working,setWorking]=useState(false),[error,setError]=useState('');
 const [integrity,setIntegrity]=useState(null);
 const [mirrorReport,setMirrorReport]=useState(null);
 const mounted=useRef(true),request=useRef(0),auditFlight=useRef(null),
  auditIdentity=useRef(0),auditConnected=useRef(false),
  blockedOffsetRef=useRef(blockedOffset),firstOffsetRender=useRef(true),
  integrityEpoch=useRef(0),workEpoch=useRef(0);
 blockedOffsetRef.current=blockedOffset;
 const supported=!!window.smdDesktop?.syncStatus;
 async function refresh(){
  if(!supported||!token)return;
  const id=++request.current;
  try{
   const next=await window.smdDesktop.syncStatus(token);
   if(!mounted.current||id!==request.current)return;
   setStatus(next);
   setIntegrity(old=>old&&Number(next.pilotCursor)!==old.cursor?null:old);
   setMirrorReport(old=>old&&Number(next.pilotCursor)!==old.localCursor?null:old);
   // A pairing transition invalidates ownership of any earlier audit read.
   // Ordinary polling and pagination do NOT invalidate it.
   if(auditConnected.current!==!!next.connected){
    auditConnected.current=!!next.connected;
    auditIdentity.current++;
    auditFlight.current=null;
    integrityEpoch.current++;setMirrorReport(null);
   }
   // Local pilot queue and projection remain readable without internet.
   // Only the cloud audit inbox requires an active cloud pairing.
   if(next.connected){
    // Do not await the audit inbox before reading local pending/conflict rows.
    // Keep at most one audit request in flight; even a stalled cloud read
    // must not starve the local stock pilot view.
    if(!auditFlight.current){
     const owner=auditIdentity.current;
     const pending=Promise.resolve().then(()=>api('/v1/sync/inbox?limit=20'));
     auditFlight.current=pending;
     void pending.then(result=>{
       if(mounted.current&&owner===auditIdentity.current)
        setEvents(result.items||[]);
     }).catch(()=>{
       if(mounted.current&&owner===auditIdentity.current){
        setEvents([]);
        setError('Cloud audit inbox unavailable; local pilot records are still readable.');
       }
     }).finally(()=>{
       if(auditFlight.current===pending)auditFlight.current=null;
     });
    }
   }else if(mounted.current&&id===request.current)setEvents([]);
   if(next.pilotProjectionEnabled){
    const [preview,recent,rejected]=await Promise.allSettled([
      api('/v1/sync/pilot-stock?limit=20'),
      api('/v1/sync/pilot-requests?limit=25'),
      api('/v1/sync/pilot-requests?state=BLOCKED&limit=25&offset='+blockedOffsetRef.current)
    ]);
    if(mounted.current&&id===request.current){
     if(preview.status==='fulfilled')setPilotItems(preview.value.items||[]);
     if(recent.status==='fulfilled')setPilotRequests(recent.value.items||[]);
     if(rejected.status==='fulfilled'){
      setBlockedRequests(rejected.value.items||[]);
      setBlockedHasMore(!!rejected.value.hasMore);
     }
     if([preview,recent,rejected].some(x=>x.status==='rejected'))
      setError('Some local stock pilot records could not be loaded. Refresh to retry.');
    }
   }else if(mounted.current&&id===request.current){
    setPilotItems([]);setPilotRequests([]);setBlockedRequests([]);
    setBlockedOffset(0);setBlockedHasMore(false);
   }
  }catch(e){if(mounted.current&&id===request.current)setError(e.message);}
 }
 // Authentication owns the single-flight audit request, not pagination.
 useEffect(()=>{
  mounted.current=true;auditConnected.current=false;auditIdentity.current++;
  integrityEpoch.current++;
  setIntegrity(null); // An earlier operator's results must not survive sign-out.
  setMirrorReport(null);
  void refresh();
  const timer=setInterval(()=>void refresh(),10000);
  return()=>{
   mounted.current=false;request.current++;auditIdentity.current++;
   integrityEpoch.current++;
   auditFlight.current=null;clearInterval(timer);
  };
 },[token,supported]);
 useEffect(()=>{
  if(firstOffsetRender.current){firstOffsetRender.current=false;return;}
  if(mounted.current)void refresh();
 },[blockedOffset]);
 async function connect(e){
  e.preventDefault();if(working)return;
  const work=++workEpoch.current;
  auditIdentity.current++;auditFlight.current=null;
  setWorking(true);setError('');
  try{
   await window.smdDesktop.syncConnect({localToken:token,email,password});
   setPassword('');
   await refresh();
  }catch(e){setError(e.message||'Cloud connection rejected');}
  finally{if(mounted.current&&work===workEpoch.current)setWorking(false);setPassword('');}
 }
 async function manual(){
  if(working)return;setWorking(true);setError('');
  const work=++workEpoch.current;
  try{await window.smdDesktop.syncRun(token);await refresh();}
  catch(e){setError(e.message||'Cloud sync could not complete');}
  finally{if(mounted.current&&work===workEpoch.current)setWorking(false);}
 }
 async function verifyIntegrity(){
  if(working||!status?.pilotProjectionEnabled||principal?.role!=='ADMIN')return;
  const owner=integrityEpoch.current;
  const work=++workEpoch.current;
  setWorking(true);setError('');setIntegrity(null);setMirrorReport(null);
  try{
   const report=await api('/v1/sync/pilot-integrity');
   if(mounted.current&&owner===integrityEpoch.current)setIntegrity(report);
  }catch(e){
   if(mounted.current&&owner===integrityEpoch.current)
    setError(e.message||'Shadow cloud stock integrity check failed');
  }finally{
   if(mounted.current&&work===workEpoch.current)setWorking(false);
  }
 }
 async function verifyRemoteMirror(){
  if(working||!status?.pilotProjectionEnabled||!status.connected||
     principal?.role!=='ADMIN'||!window.smdDesktop?.syncVerifyPilotMirror)return;
  const owner=integrityEpoch.current;
  const work=++workEpoch.current;
  setWorking(true);setError('');setMirrorReport(null);setIntegrity(null);
  try{
   const report=await verifyPilotMirrorChain({
    readRemote:()=>window.smdDesktop.syncVerifyPilotMirror(token),
    readLocal:()=>api('/v1/sync/pilot-integrity')
   });
   if(mounted.current&&owner===integrityEpoch.current)setMirrorReport(report);
  }catch(e){
   if(mounted.current&&owner===integrityEpoch.current)
    setError(e.message||'Cloud pilot mirror verification failed');
  }finally{
   if(mounted.current&&work===workEpoch.current)setWorking(false);
  }
 }
 async function disconnect(){
  if(working)return;
  const work=++workEpoch.current;
  auditIdentity.current++;auditFlight.current=null;
  setWorking(true);setError('');
  try{await window.smdDesktop.syncDisconnect(token);await refresh();}
  catch(e){setError(e.message||'Unable to disconnect cloud account');}
  finally{if(mounted.current&&work===workEpoch.current)setWorking(false);}
 }
 const connected=!!status?.connected;
 const configured=!!status?.configured;
 const linkStatus=connected
   ?status?.lastError?'Audit sync delayed'
    :!status?.lastSuccess?'Awaiting first audit sync'
    :Number(status?.pending)>0?'Audit uploads pending'
    :'Audit journal connected'
   :configured?'Cloud not connected':'Cloud setup pending';
 return <section className="cloud-page">
  <div className="page-heading">
   <div><span className="eyebrow">WINDOWS LOCAL + SUPABASE</span>
    <h1>Cloud synchronization<span className="heading-point">.</span></h1>
    <p>Encrypted operator authentication, tenant isolation, durable retry and an auditable cloud journal.</p>
   </div>
   <div className="cloud-connection">
    {connected?<Cloud size={17}/>:<CloudOff size={17}/>}
    <span>{linkStatus}</span>
   </div>
  </div>
  <div className="cloud-warning" role="note">
   <AlertTriangle size={20}/>
   <div><strong>Audit synchronization pilot — not full inventory sync</strong>
    <p>This stage mirrors immutable audit references and receives cloud journal notices. Jewellery, diamonds, bullion, karigar balances and financial ledgers are <b>not</b> yet replicated or reconciled across devices. Do not use this screen to justify multi-PC stock posting.</p>
   </div>
  </div>
  {!supported?<div className="panel cloud-panel">
   <div className="cloud-placeholder"><LockKeyhole size={26}/>
    <strong>Available in the SMD Windows desktop application</strong>
    <span>Cloud credentials and synchronization are intentionally not exposed in browser development mode.</span>
   </div>
  </div>:<>
   <div className="cloud-kpis">
    <div className="metric-card"><div className="metric-top">Local audit notices pending <Clock3 size={18}/></div><div className="metric-value">{status?.pending??'—'}</div><div className="metric-note">Durably waiting for cloud confirmation</div></div>
    <div className="metric-card"><div className="metric-top">Cloud confirmed <CheckCircle2 size={18}/></div><div className="metric-value">{status?.acknowledged??'—'}</div><div className="metric-note">Received acknowledgement, not stock reconciliation</div></div>
    <div className="metric-card"><div className="metric-top">Needs review <AlertTriangle size={18}/></div><div className="metric-value">{status?.blocked??'—'}</div><div className="metric-note">Conflicting events are never silently discarded</div></div>
   </div>
   <div className="cloud-grid">
    <div className="panel cloud-panel">
     <div className="panel-top"><div><span className="eyebrow">BUSINESS ACCOUNT</span><h3>Supabase identity</h3></div><LockKeyhole size={18}/></div>
     {!configured?<div className="cloud-placeholder"><CloudOff size={23}/><strong>Cloud project is not configured</strong><span>Install the approved SMD public configuration before operator pairing.</span></div>
     :connected?<div className="cloud-connected"><div><span>Signed in as</span><strong>{status.cloudEmail}</strong></div>
       <div><span>Last successful poll</span><strong>{status.lastSuccess?new Date(status.lastSuccess).toLocaleString('en-IN'):'Not yet completed'}</strong></div>
       <div><span>Cloud event cursor</span><strong>{status.cursor??'0'}</strong></div>
       <div className="cloud-actions"><button className="btn primary" disabled={working||status.busy} onClick={manual}><RefreshCw size={16}/>{working?'Checking…':'Sync audit notices now'}</button>
        <button className="btn subtle" disabled={working} onClick={disconnect}>Disconnect</button></div>
      </div>
     :status?.pendingCloudSignOut?<div className="cloud-warning" role="alert">
       <AlertTriangle size={20}/>
       <div><strong>Cloud pairing needs secure sign-out recovery</strong>
        <p>The earlier cloud sign-in was not completed and remote session revocation has not been confirmed. Do not connect another account until Supabase confirms the original session is closed.</p>
        <button type="button" className="btn subtle" disabled={working}
         onClick={disconnect}>{working?'Verifying sign-out…':'Retry secure Supabase sign-out'}</button>
       </div>
      </div>
     :<form className="cloud-form" onSubmit={connect}>
       <p>Sign in using an invited Supabase Auth account belonging to this exact SMD business. Your email must match your local operator account.</p>
       <label>Verified cloud email<input type="email" required autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} /></label>
       <label>Cloud password<input type="password" required autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
       <button className="btn primary" type="submit" disabled={working}>{working?'Connecting…':'Connect SMD cloud account'}</button>
       <small>Cloud credentials are sent only through the protected Windows application process. The current preview does not persist Supabase refresh tokens across app restarts.</small>
      </form>}
     {status?.lastError&&<div className="error" role="alert">{status.lastError}</div>}
     {error&&<div className="error" role="alert">{error}</div>}
    </div>
    <div className="panel cloud-panel">
     <div className="panel-top"><div><span className="eyebrow">CLOUD INBOX</span><h3>Recent audit notices</h3></div><Cloud size={18}/></div>
     {events.length?<div className="cloud-event-list">{events.map(ev=><div className="cloud-event" key={ev.event_id}>
      <div className="cloud-event-icon"><ShieldCheck size={17}/></div>
      <div><strong>{String(ev.source||'AUDIT').replaceAll('_',' ')}</strong><span>{ev.event_type||'Movement recorded'} · Cloud #{ev.remote_sequence}</span><small>{new Date(ev.occurred_at).toLocaleString('en-IN')}</small></div>
     </div>)}</div>:<div className="cloud-placeholder"><Cloud size={24}/><strong>No cloud audit notices loaded</strong><span>Once a paired operator publishes a local audit notice, it can appear here without altering physical stock.</span></div>}
    </div>
   </div>
   {status?.pilotProjectionEnabled&&<div className="panel cloud-panel cloud-pilot-panel">
    <div className="panel-top"><div>
     <span className="eyebrow">DEVELOPMENT ONLY · NOT SELLABLE STOCK</span>
     <h3>Cloud-authoritative QC pilot</h3>
    </div><ShieldCheck size={20}/></div>
    <p className="cloud-pilot-description">Cloud-confirmed jewellery receipts and relocations are copied into a separate local preview register. They cannot be issued, invoiced, sold, or counted as existing local inventory. Projected sequence: {status.pilotCursor??0}.</p>
    {principal?.role==='ADMIN'&&<div className="cloud-actions">
      <button className="btn subtle" type="button" disabled={working}
       onClick={verifyIntegrity}><ShieldCheck size={16}/>Verify pilot event consistency</button>
      <small>Read-only local shadow register check — not an audit of actual business stock.</small>
      {connected&&window.smdDesktop?.syncVerifyPilotMirror&&
       <button type="button" className="btn subtle" disabled={working}
        onClick={verifyRemoteMirror}><Cloud size={16}/>Compare with Supabase pilot events</button>}
     </div>}
    {mirrorReport&&<div className="cloud-pilot-description" role="status">
      {mirrorReport.verified&&mirrorReport.localProjectionChecked
       ?'Confirmed at checked snapshot: Supabase events, local pilot journal and projected QC cache match through sequence '+
         mirrorReport.localCursor+' at the checked snapshot. Business inventory is NOT synchronized.'
       :mirrorReport.reason==='CLOUD_AHEAD'
        ?'Local QC pilot is behind Supabase. Next missing sequence: '+
          mirrorReport.nextSequence+'. Run the regular pilot projection, then compare again.'
        :mirrorReport.reason==='AUDIT_BOUND_EXCEEDED'
         ?'Comparison incomplete: this pilot has more events than the bounded audit allows. No integrity approval issued.'
         :'No cloud QC pilot events exist. This is not evidence of synchronized business stock.'}
     </div>}
    {integrity&&<div className="cloud-pilot-description" role="status">
      {integrity.consistent
       ?integrity.status==='EMPTY_SHADOW'
        ?'Pilot shadow is empty; no business inventory was checked.'
        :'Pilot-only cache and cloud event history agree through sequence '+integrity.cursor+
         ', covering '+integrity.events+' events and '+integrity.items+' projected items.'
       :'Pilot shadow integrity is not verified.'}
    </div>}
    {status.pilotSuspension&&<div className="cloud-warning" role="alert">
      <AlertTriangle size={17}/><div>
       <strong>Stock request paused — acceptance is unconfirmed</strong>
       <p>Operation {status.pilotSuspension.operationId||'not identified'}. Reason: {String(status.pilotSuspension.reason).replaceAll('_',' ')}. Do not recreate this receipt or movement. Reconcile the original operation ID with the authorised operator and cloud journal first.</p>
      </div>
    </div>}
    <div className="cloud-pilot-queue-stats">
      <span><b>{status.pilotPending??'—'}</b> Awaiting cloud</span>
      <span><b>{status.pilotAcknowledged??'—'}</b> Cloud accepted</span>
      <span><b>{status.pilotBlocked??'—'}</b> Rejected; review</span>
    </div>
    {(Number(status.pilotBlocked)>0||blockedRequests.length>0)&&
      <div className="cloud-pilot-conflicts" role="status">
        <strong>Cloud stock conflicts require operator review</strong>
        <p className="cloud-pilot-conflict-page">Rejected requests · Page {Math.floor(blockedOffset/25)+1}</p>
        {blockedRequests.map(x=>
          <div key={x.operation_id}>
            <span>{x.kind} · {x.reference} · ID {x.operation_id}</span>
            <small>{x.last_error||'Cloud rejected this request. No stock was posted.'}</small>
          </div>)}
        <div className="cloud-pilot-pagination">
         <button type="button" className="btn subtle" disabled={blockedOffset===0}
          onClick={()=>setBlockedOffset(x=>Math.max(0,x-25))}>Newer rejections</button>
         <button type="button" className="btn subtle" disabled={!blockedHasMore}
          onClick={()=>setBlockedOffset(x=>x+25)}>Older rejections</button>
        </div>
      </div>}
    {pilotRequests.some(x=>x.state==='PENDING')&&
      <p className="cloud-pilot-description">Pending commands stay local until the paired operator reconnects and Supabase confirms the same operation ID. These are not completed stock movements.</p>}
    {pilotItems.length?<div className="cloud-pilot-list">
     {pilotItems.map(item=><div className="cloud-pilot-row" key={item.item_id}>
      <div><strong>{item.tag_code} · {item.description}</strong>
       <small>{item.metal} {item.purity_permille}‰ · Net {item.net_metal_weight_g} g · {item.location}</small></div>
      <div className="cloud-pilot-version">QC hold · v{item.row_version}</div>
     </div>)}
    </div>:<div className="cloud-placeholder"><Cloud size={24}/>
      <strong>No cloud pilot stock is projected</strong>
      <span>Only cloud-validated receipts will appear here. This does not mean the business inventory is empty.</span>
     </div>}
   </div>}
   <div className="integrity-strip"><ShieldCheck size={18}/><strong>Isolated per jeweller.</strong><span>Supabase Auth identity, explicit organisation membership, Row Level Security and device checks control cloud access. No service-role key is present in the desktop software.</span></div>
  </>}
 </section>;
}
