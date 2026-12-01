import React, {useCallback,useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {LayoutDashboard,Boxes,Gem,Factory,Truck,BookOpen,FileSpreadsheet,BarChart3,Settings,Search,Plus,ArrowUpRight,ArrowRight,LogOut,MapPin,PackageSearch,ShieldCheck,RefreshCw,X,ChevronDown,Clock3,Scale,LockKeyhole,Layers,ScanLine,Cloud,Database} from 'lucide-react';
import './styles.css';
import './operator.css';
import AdminPanel from './AdminPanel.jsx';
import AccountPanel from './AccountPanel.jsx';
import StonePackets from './StonePackets.jsx';
import JewelleryBOM from './JewelleryBOM.jsx';
import BullionWorkbench from './BullionWorkbench.jsx';
import KarigarCustody from './KarigarCustody.jsx';
import JangadWorkbench from './JangadWorkbench.jsx';
import LocalAccounting from './LocalAccounting.jsx';
import {stockHistoryTitle} from './stock-history-label.mjs';
import CloudSync from './CloudSync.jsx';
import BackupWorkbench,{BackupVerification} from './BackupWorkbench.jsx';
import './ios-ui.css';

const nav=[
  {label:'OVERVIEW',entries:[['overview','Dashboard',LayoutDashboard,true],['inventory','Jewellery inventory',Boxes,true],['bullion','Bullion & metals',Scale,true],['diamonds','Diamonds & stones',Gem,true]]},
  {label:'OPERATIONS',entries:[['manufacturing','Manufacturing',Factory,false],['karigars','Karigar manufacturing',Factory,true],['jangad','Jangad custody',Truck,true],['accounting','Accounting register',BookOpen,true],['imports','Excel migration',FileSpreadsheet,false]]},
  {label:'INSIGHTS',entries:[['reports','Reports & insights',BarChart3,false],['sync','Cloud sync',Cloud,true],['backups','Local backups',Database,true],['settings','Team & access',ShieldCheck,true],['account','My account',Settings,true]]}
];
const categories=['Rings','Necklaces','Earrings','Bangles','Bracelets','Pendants','Chains','Others'];
const blank={tagCode:'',description:'',category:'Rings',metal:'GOLD',purityPermille:'916.0',grossWeightG:'',deductionWeightG:'0',location:''};
const weights=v=>v==null?'—':String(v)+' g';
const now=iso=>new Date(iso).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'});
function Logo(){return <img className="wordmark" src={import.meta.env.BASE_URL+'smd-logo.png'} alt="S. Mahendrakumar Devichand"/>;}
function IconButton({onClick,title,children}){return <button className="icon-btn" title={title} aria-label={title} onClick={onClick}>{children}</button>;}

function App(){
 const [token,setToken]=useState(null),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[principal,setPrincipal]=useState(null);
 const [loginOrganisations,setLoginOrganisations]=useState([]),
   [chosenOrganisationId,setChosenOrganisationId]=useState('');
 const [active,setActive]=useState('overview'),[items,setItems]=useState([]),[summary,setSummary]=useState(null),[q,setQ]=useState(''),[category,setCategory]=useState('All categories');
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [modal,setModal]=useState(null),[form,setForm]=useState(blank),[selected,setSelected]=useState(null),[move,setMove]=useState({location:'',note:''}),[history,setHistory]=useState([]);
 const [historyCursor,setHistoryCursor]=useState(null),[historyLoading,setHistoryLoading]=useState(false);
 const [statusFilter,setStatusFilter]=useState('AVAILABLE'),[nextCursor,setNextCursor]=useState(null),[voidReason,setVoidReason]=useState('');
 const listRequest=useRef(0),historyRequest=useRef(0),sessionEpoch=useRef(0),operationKey=useRef(null),dialogEpoch=useRef(0);
 const tokenRef=useRef(token);tokenRef.current=token;
 const api=useCallback(async(path,opts={},authOverride)=>{
  const auth=authOverride===undefined?tokenRef.current:authOverride;
  let data,status;
  if(window.smdDesktop?.request){
    // Installed Windows build: call Fastify through validated local IPC.
    // No renderer network access and no HTTP listener.
    const result=await window.smdDesktop.request({
      path,method:opts.method||'GET',body:opts.body??null,
      authorization:auth||null,idempotencyKey:
        opts.headers?.['Idempotency-Key']??opts.headers?.['idempotency-key']??null
    });
    data=result.data??{};status=result.statusCode;
  }else{
    if(location.protocol==='file:')throw new Error('Secure desktop bridge unavailable');
    // Browser transport exists only for local Vite development.
    const response=await fetch(path,{...opts,headers:{
      ...(opts.body?{'Content-Type':'application/json'}:{}),
      ...(auth?{Authorization:'Bearer '+auth}:{}),
      ...(opts.headers||{})
    },cache:'no-store'});
    data=await response.json().catch(()=>({}));status=response.status;
  }
  if(status<200||status>=300){
    const error=new Error(data.error || (data.details?.map(i=>i.message).join('; ')) || 'Request failed');
    error.status=status;
    throw error;
  }
  return data;
 },[]);
 async function loadPage(auth=token,search=q,selection=category,status=statusFilter,cursor=null,epoch=sessionEpoch.current) {
  if(!auth)return;
  const request=++listRequest.current;
  setLoading(true);
  try {
    const query=new URLSearchParams({limit:'50',status});
    if(search.trim())query.set('q',search.trim());
    if(selection!=='All categories')query.set('category',selection);
    if(cursor)query.set('cursor',cursor);
    const page=await api('/v1/inventory?'+query.toString(),{},auth);
    if(request!==listRequest.current||epoch!==sessionEpoch.current)return;
    setItems(old=>cursor?[...old,...page.items]:page.items);
    setNextCursor(page.nextCursor);
  }catch(e){if(request===listRequest.current&&epoch===sessionEpoch.current)setError(e.message);}
  finally{if(request===listRequest.current&&epoch===sessionEpoch.current)setLoading(false);}
 }

 async function reload(auth=token,epoch=sessionEpoch.current) {
  if(!auth)return;
  try {
    const overview=active==='overview';
    const [s]=await Promise.all([
      api('/v1/inventory/summary',{},auth),
      loadPage(auth,overview?'':q,overview?'All categories':category,overview?'AVAILABLE':statusFilter,null,epoch)
    ]);
    if(epoch!==sessionEpoch.current)return;
    setSummary(s);
  }catch(e){if(epoch===sessionEpoch.current)setError(e.message);}
 }
 useEffect(()=>{
  if(!token||active!=='inventory')return;
  const epoch=sessionEpoch.current;
  const timer=setTimeout(()=>loadPage(token,q,category,statusFilter,null,epoch),250);
  return ()=>clearTimeout(timer);
 },[token,active,q,category,statusFilter]);
 async function signIn(e){
  e.preventDefault();setError('');setBusy(true);
  const epoch=++sessionEpoch.current;
  try {
    const payload={email,password};
    if(chosenOrganisationId)payload.organisationId=chosenOrganisationId;
    const result=await api('/v1/auth/login',{
      method:'POST',body:JSON.stringify(payload)},null);
    if(result.organisationSelectionRequired){
      if(!Array.isArray(result.organisations)||result.organisations.length<2||
        result.organisations.some(o=>typeof o.id!=='string'||typeof o.name!=='string'))
        throw new Error('Cannot verify business choices; sign in again');
      if(epoch!==sessionEpoch.current)return;
      // No session token exists until the user explicitly selects a business.
      setLoginOrganisations(result.organisations);
      setChosenOrganisationId('');
      return;
    }
    if(typeof result.token!=='string')
      throw new Error('Business-bound session could not be verified');
    const profile=await api('/v1/auth/me',{},result.token);
    if(epoch!==sessionEpoch.current)return;
    listRequest.current++;historyRequest.current++;
    if(profile.organisation_id!==result.organisationId)
      throw new Error('Session business identity did not match selection');
    setPrincipal(profile);setToken(result.token);setPassword('');
    setLoginOrganisations([]);setChosenOrganisationId('');
    setItems([]);setSummary(null);
    await reload(result.token,epoch);
  }catch(e){if(epoch===sessionEpoch.current){
    setToken(null);setPrincipal(null);setError(e.message);
    // A revoked membership or bad password invalidates earlier business
    // choices, even if they were fetched after a prior valid password.
    if(e?.status===401||e?.status===403){
      setLoginOrganisations([]);setChosenOrganisationId('');
    }
   }}
  finally{if(epoch===sessionEpoch.current)setBusy(false);}
 }
 async function signOut(){
  if(busy){setError('An operation is still running; finish or retry before signing out.');return;}
  const outgoing=token,previousEpoch=sessionEpoch.current;
  setBusy(true);setError('');
  // The protected Electron bridge confirms Supabase Auth revocation before
  // committing local logout when a cloud operator is paired. A failed remote
  // revocation must NOT be displayed as successful sign-out.
  if(outgoing){
   try{
    await api('/v1/auth/logout',{method:'POST'},outgoing);
   }catch(e){
    // A 401 returned BY THE LOCAL SERVICE (after the protected desktop
    // bridge has completed its cloud revocation step) means the prior
    // local token was already unusable. Let the operator sign in again.
    if(e?.status!==401){
     if(previousEpoch===sessionEpoch.current){
      setError(e.message||'Secure sign-out could not be confirmed. Retry when online.');
      setBusy(false);
     }
     return;
    }
   }
  }
  if(previousEpoch!==sessionEpoch.current)return;
  sessionEpoch.current++;listRequest.current++;historyRequest.current++;
  setToken(null);setPrincipal(null);setSummary(null);setItems([]);setNextCursor(null);
  setModal(null);setSelected(null);setHistory([]);setHistoryCursor(null);setHistoryLoading(false);setForm(blank);setMove({location:'',note:''});setVoidReason('');
  setQ('');setCategory('All categories');setStatusFilter('AVAILABLE');setNotice('');setError('');setLoading(false);
  setPassword('');setEmail('');setLoginOrganisations([]);
  setChosenOrganisationId('');
  setActive('overview');operationKey.current=null;setBusy(false);dialogEpoch.current++;
 }
 function closeModal(){historyRequest.current++;dialogEpoch.current++;operationKey.current=null;setModal(null);setSelected(null);setHistory([]);setHistoryCursor(null);setHistoryLoading(false);setError('');}
 const isWriter=principal?.role==='ADMIN'||principal?.role==='STOCK_OPERATOR';
 const isAdmin=principal?.role==='ADMIN';
 const filtered=items;
 const totals=summary?.totals;
 async function receive(e){
  e.preventDefault();setBusy(true);setError('');
  const epoch=sessionEpoch.current,dialog=dialogEpoch.current;
  try{
    await api('/v1/inventory/receive',{method:'POST',
      headers:{'Idempotency-Key':operationKey.current??=crypto.randomUUID()},
      body:JSON.stringify(form)});
    if(epoch!==sessionEpoch.current)return;
    if(dialog===dialogEpoch.current){closeModal();setForm(blank);setNotice('Item received and recorded in stock history');}
    await reload(token,epoch);
  }catch(e){if(epoch===sessionEpoch.current)setError(e.message);}
  finally{if(epoch===sessionEpoch.current)setBusy(false);}
 }
 async function relocate(e){
  e.preventDefault();setBusy(true);setError('');
  const epoch=sessionEpoch.current,dialog=dialogEpoch.current;
  try{
    await api('/v1/inventory/'+selected.id+'/relocate',{method:'POST',
      headers:{'Idempotency-Key':operationKey.current??=crypto.randomUUID()},
      body:JSON.stringify({...move,expectedVersion:selected.row_version})});
    if(epoch!==sessionEpoch.current)return;
    if(dialog===dialogEpoch.current){closeModal();setNotice('Location updated with an immutable movement record');}
    await reload(token,epoch);
  }catch(e){if(epoch===sessionEpoch.current)setError(e.message);}
  finally{if(epoch===sessionEpoch.current)setBusy(false);}
 }
 async function loadHistoryPage(itemId,cursor=null){
  const request=++historyRequest.current;
  const epoch=sessionEpoch.current,dialog=dialogEpoch.current;
  setHistoryLoading(true);setError('');
  try{
   const q=new URLSearchParams({limit:'50'});
   if(cursor)q.set('cursor',cursor);
   const result=await api('/v1/inventory/'+itemId+'/history?'+q);
   if(request!==historyRequest.current||epoch!==sessionEpoch.current||
     dialog!==dialogEpoch.current)return;
   setHistory(old=>cursor?[...old,...result.events]:result.events);
   setHistoryCursor(result.nextCursor);
  }catch(e){
   if(request===historyRequest.current&&epoch===sessionEpoch.current&&
     dialog===dialogEpoch.current)setError(e.message);
  }finally{
   if(request===historyRequest.current&&epoch===sessionEpoch.current&&
     dialog===dialogEpoch.current)setHistoryLoading(false);
  }
 }
 function openHistory(item){
  dialogEpoch.current++;historyRequest.current++;
  setSelected(item);setHistory([]);setHistoryCursor(null);setError('');
  setModal('history');
  void loadHistoryPage(item.id);
 }
 function openBOM(item){dialogEpoch.current++;setSelected(item);setError('');setModal('bom');}
 function openMove(item){dialogEpoch.current++;setSelected(item);setMove({location:'',note:''});operationKey.current=null;setError('');setModal('move');}
 function openVoid(item){dialogEpoch.current++;setSelected(item);setVoidReason('');operationKey.current=null;setError('');setModal('void');}
 async function voidReceipt(e){
  e.preventDefault();setBusy(true);setError('');
  const epoch=sessionEpoch.current,dialog=dialogEpoch.current;
  try{
    await api('/v1/inventory/'+selected.id+'/void',{method:'POST',
      headers:{'Idempotency-Key':operationKey.current??=crypto.randomUUID()},
      body:JSON.stringify({expectedVersion:selected.row_version,reason:voidReason})});
    if(epoch!==sessionEpoch.current)return;
    if(dialog===dialogEpoch.current){closeModal();setNotice('Receipt voided. Audit history preserved.');}
    await reload(token,epoch);
  }catch(e){if(epoch===sessionEpoch.current)setError(e.message);}
  finally{if(epoch===sessionEpoch.current)setBusy(false);}
 }
 function setField(key,value){operationKey.current=null;setForm(p=>({...p,[key]:value}));}
 function go(section){
  historyRequest.current++;dialogEpoch.current++;setModal(null);setSelected(null);setHistory([]);setHistoryCursor(null);setHistoryLoading(false);
  setActive(section);setError('');setNotice('');setQ('');setCategory('All categories');setStatusFilter('AVAILABLE');
  if(section==='overview'&&token){
    const epoch=sessionEpoch.current;
    loadPage(token,'','All categories','AVAILABLE',null,epoch);
    api('/v1/inventory/summary',{},token).then(s=>{if(epoch===sessionEpoch.current)setSummary(s);})
      .catch(e=>{if(epoch===sessionEpoch.current)setError(e.message);});
  }
}
 if(!token||!principal)return <main className="sign-in"><div className="sign-left"><div className="sign-brand"><Logo/></div><div className="sign-abstract"><div className="shape-a"/><div className="shape-b"/><Gem size={130} strokeWidth={0.6}/></div><div className="sign-copy"><span className="eyebrow light">A NEW STANDARD IN JEWELLERY OPERATIONS</span><h1>Precision at the heart of every piece.</h1><p>One connected workspace for the people, places and precious inventory behind your business.</p></div><div className="sign-footer">SMD JEWELLERY ERP <span>PRIVATE BUSINESS SYSTEM</span></div></div><div className="sign-right"><div className="login-card"><div className="tiny-seal"><LockKeyhole size={20}/></div><span className="eyebrow">SECURE OPERATOR ACCESS</span><h2>Welcome back</h2><p>Sign in to your organisation's workspace.</p><form onSubmit={signIn}><label>Email address<input type="email" autoComplete="username" value={email} onChange={e=>{
  setEmail(e.target.value);setLoginOrganisations([]);setChosenOrganisationId('');
 }} required placeholder="operator@company.com"/></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={e=>{
  setPassword(e.target.value);setLoginOrganisations([]);setChosenOrganisationId('');
 }} required placeholder="Enter your password"/></label>{loginOrganisations.length>0&&<label>Choose your business<select required value={chosenOrganisationId} onChange={e=>setChosenOrganisationId(e.target.value)}><option value="">Select an organisation</option>{loginOrganisations.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}{error&&<div className="error" role="alert">{error}</div>}<button className="btn primary wide" disabled={busy}>{busy?'Signing in…':loginOrganisations.length?'Open selected business':'Sign in securely'} <ArrowRight size={17}/></button></form><small><ShieldCheck size={14}/> Protected access · No public registration</small><BackupVerification compact/></div></div></main>;
 return <div className="app-shell">
  <aside className="sidebar"><div className="brand-card"><Logo/><div className="brand-sub">JEWELLERY ERP <span>STUDIO</span></div></div><div className="workspace-switch" title="Sign out and select a business to switch"><div className="workspace-avatar">S</div><div><strong>{principal?.organisation_name||'SMD Workspace'}</strong><span>Verified organisation · sign out to switch</span></div><LockKeyhole size={15}/></div>
   <nav aria-label="Main navigation">{nav.map(group=><section className="nav-section" key={group.label}><span className="nav-label">{group.label}</span>{group.entries.map(([id,label,Icon,enabled])=><button type="button" key={id} disabled={!enabled||((id==='settings'||id==='backups')&&!isAdmin)} className={'nav-item '+(active===id?'selected':'')} onClick={()=>go(id)}><Icon size={18}/><span>{label}</span>{!enabled&&<em>Next</em>}</button>)}</section>)}</nav><div className="sidebar-bottom"><div className="principle"><ShieldCheck size={19}/><div><strong>Recorded with care</strong><p>Every movement leaves a trace.</p></div></div><div className="user-slot"><div className="user-circle">{principal?.email?.slice(0,1).toUpperCase()}</div><div><strong>{principal?.email?.split('@')[0]}</strong><span>{principal?.role?.replace('_',' ').toLowerCase()}</span></div><IconButton title="Sign out" onClick={signOut}><LogOut size={17}/></IconButton></div></div>
  </aside>
  <div className="work-area"><header className="topbar"><div className="breadcrumbs">Workspace <span>/</span> {active==='overview'?'Overview':active==='inventory'?'Jewellery inventory':active==='diamonds'?'Diamonds & stones':active==='bullion'?'Bullion & metals':active==='karigars'?'Karigar manufacturing':active==='jangad'?'Jangad custody':active==='accounting'?'Accounting register':active==='sync'?'Cloud sync':active==='backups'?'Local backups':active==='settings'?'Team & access':'My account'}</div><div className="top-actions"><span className="live-dot"/> Physical stock register <div className="top-sep"/>{(active==='overview'||active==='inventory')&&<button className="icon-btn" onClick={()=>reload()} title="Refresh" aria-label="Refresh"><RefreshCw size={18}/></button>}<div className="operator-circle">{principal?.email?.slice(0,1).toUpperCase()}</div><button className="mobile-signout icon-btn" title="Sign out" aria-label="Sign out" onClick={signOut}><LogOut size={18}/></button></div></header><div className="mobile-tabs" aria-label="Mobile navigation"><button type="button" className={active==='overview'?'active':''} onClick={()=>go('overview')}><LayoutDashboard size={17}/> Overview</button><button type="button" className={active==='inventory'?'active':''} onClick={()=>go('inventory')}><Boxes size={17}/> Jewellery stock</button><button type="button" className={active==='diamonds'?'active':''} onClick={()=>go('diamonds')}><Gem size={17}/> Stones</button><button type="button" className={active==='bullion'?'active':''} onClick={()=>go('bullion')}><Scale size={17}/> Metals</button><button type="button" className={active==='karigars'?'active':''} onClick={()=>go('karigars')}><Factory size={17}/> Karigars</button><button type="button" className={active==='jangad'?'active':''} onClick={()=>go('jangad')}><Truck size={17}/> Jangad</button><button type="button" className={active==='accounting'?'active':''} onClick={()=>go('accounting')}><BookOpen size={17}/> Accounting</button><button type="button" className={active==='sync'?'active':''} onClick={()=>go('sync')}><Cloud size={17}/> Sync</button>{isAdmin&&<button type="button" className={active==='backups'?'active':''} onClick={()=>go('backups')}><Database size={17}/> Backups</button>}{isAdmin&&<button type="button" className={active==='settings'?'active':''} onClick={()=>go('settings')}><ShieldCheck size={17}/> Team</button>}<button type="button" className={active==='account'?'active':''} onClick={()=>go('account')}><Settings size={17}/> Account</button></div>
   <main className="main-content">
   {notice&&<div className="notice" role="status">{notice}<button onClick={()=>setNotice('')} aria-label="Dismiss"><X size={15}/></button></div>}
   {error&&!modal&&<div className="error" role="alert">{error}<button onClick={()=>setError('')} aria-label="Dismiss"><X size={15}/></button></div>}
   {active==='overview'?<>
    <div className="page-heading"><div><span className="eyebrow">YOUR OPERATIONS, IN FOCUS</span><h1>Good day. Here's your overview<span className="heading-point">.</span></h1><p>Physical availability is shown separately from pieces issued on Jangad.</p></div>{isWriter&&<button className="btn primary" onClick={()=>{dialogEpoch.current++;operationKey.current=null;setForm(blank);setError('');setModal('receive');}}><Plus size={17}/> Receive jewellery</button>}</div>
    <div className="summary-grid">
     <div className="metric-card"><div className="metric-top"><span>Physically available pieces</span><Boxes size={19}/></div><div className="metric-value">{totals?.item_count??'—'}</div><div className="metric-note">Excludes outstanding Jangad custody ({summary?.on_jangad?.item_count??'—'} out)</div></div>
     <div className="metric-card"><div className="metric-top"><span>Gross gold weight</span><Scale size={19}/></div><div className="metric-value">{totals?weights(totals.gold_gross_g):'—'}</div><div className="metric-note">Available stock only · excludes issued Jangad pieces</div></div>
     <div className="metric-card accented"><div className="metric-top"><span>Fine gold weight</span><Gem size={19}/></div><div className="metric-value">{totals?weights(totals.gold_fine_g):'—'}</div><div className="metric-note">Available gold only · excludes custody</div></div>
     <div className="metric-card"><div className="metric-top"><span>Gold pieces</span><Layers size={19}/></div><div className="metric-value">{totals?.gold_pieces??'—'}</div><div className="metric-note">Available gold-tagged jewellery</div></div>
    </div>
    <div className="dashboard-grid">
     <section className="panel"><div className="panel-top"><div><span className="eyebrow">STOCK MIX</span><h3>Inventory by category</h3></div><button className="text-link" onClick={()=>go('inventory')}>View stock <ArrowUpRight size={15}/></button></div>{summary?.categories?.length?<div className="category-list">{summary.categories.map(x=><div className="category-row" key={x.category}><div><strong>{x.category}</strong><span>{x.pieces} pieces</span></div><div className="bar-bg"><div style={{width:(100*x.pieces/Math.max(1,totals?.item_count))+'%'}}/></div></div>)}</div>:<Empty title="Your inventory starts here" detail="Record your first jewellery piece to see its category and physical metal position."/>}</section>
     <section className="panel"><div className="panel-top"><div><span className="eyebrow">RECENT ACTIVITY</span><h3>Recently available stock</h3></div><Clock3 size={19} className="muted"/></div>{items.length?<div className="recent-list">{items.slice(0,5).map(i=><button key={i.id} onClick={()=>openHistory(i)}><div className="item-mark"><Gem size={17}/></div><div><strong>{i.description}</strong><span>{i.tag_code} · {i.location}</span></div><div className="recent-right"><strong>{weights(i.gross_weight_g)}</strong><span>{now(i.created_at)}</span></div></button>)}</div>:<Empty title="Nothing recorded yet" detail="New receipts and movements will appear here as your team records stock."/>}</section>
    </div>
    <div className="integrity-strip"><ShieldCheck size={18}/><strong>Built for accountable operations.</strong><span>Weights are calculated by the database. Location changes create permanent, attributable events.</span></div>
   </>:active==='inventory'?<>
    <div className="page-heading"><div><span className="eyebrow">INVENTORY MANAGEMENT</span><h1>Jewellery inventory<span className="heading-point">.</span></h1><p>Find every tagged piece and trace where it belongs.</p></div>{isWriter&&<button className="btn primary" onClick={()=>{dialogEpoch.current++;operationKey.current=null;setForm(blank);setError('');setModal('receive');}}><Plus size={17}/> Receive jewellery</button>}</div>
    <div className="inventory-stats"><span><strong>{totals?.item_count??0}</strong> available tags</span><div/><span><strong>{totals?.gold_pieces??0}</strong> gold</span><div/><span><strong>{totals?.silver_pieces??0}</strong> silver</span><div/><span><strong>{totals?.platinum_pieces??0}</strong> platinum</span><div/><span><strong>{summary?.on_jangad?.item_count??0}</strong> out on Jangad</span></div>
    <div className="panel inventory-panel"><div className="table-tools"><div className="search-field"><Search size={18}/><input aria-label="Search inventory" value={q} onChange={e=>setQ(e.target.value)} placeholder="Search tags, pieces, locations..."/></div><select aria-label="Filter by category" value={category} onChange={e=>setCategory(e.target.value)}><option>All categories</option>{[...new Set([...categories,...items.map(x=>x.category)])].map(x=><option key={x}>{x}</option>)}</select><select aria-label="Filter by stock status" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="AVAILABLE">Available stock</option><option value="ON_JANGAD">Out on Jangad</option><option value="VOIDED">Voided receipts</option><option value="QC_HOLD">Pending QC</option></select><button className="btn subtle" onClick={()=>reload()}><RefreshCw size={15}/> Refresh</button></div>
    <div className="table-scroller"><table><thead><tr><th>TAG / DESIGN</th><th>CATEGORY</th><th>METAL & PURITY</th><th>GROSS</th><th>NET METAL</th><th>FINE METAL</th><th>LOCATION</th><th>STATUS</th><th></th></tr></thead><tbody>{filtered.map(i=><tr key={i.id}><td><div className="tag-cell"><span className="tag-symbol"><Gem size={17}/></span><div><strong>{i.description}</strong><small>{i.tag_code}</small></div></div></td><td>{i.category}</td><td>{i.metal.toLowerCase()} · {i.purity_permille}‰</td><td>{weights(i.gross_weight_g)}</td><td>{weights(i.net_metal_weight_g)}</td><td className="emphasis-cell">{weights(i.fine_metal_weight_g)}</td><td><span className="location"><MapPin size={13}/>{i.location}</span></td><td><span className={'status '+(i.status==='VOIDED'?'voided':i.status==='QC_HOLD'?'qc-hold':'')}><span/> {i.status==='VOIDED'?'Voided':i.status==='QC_HOLD'?'QC hold':i.status==='ON_JANGAD'?'Out on Jangad':'In stock'}</span></td><td><div className="row-actions"><IconButton title="Jewellery composition & stone allocations" onClick={()=>openBOM(i)}><Layers size={17}/></IconButton>{isWriter&&i.status==='AVAILABLE'&&<IconButton title="Relocate item" onClick={()=>openMove(i)}><ArrowRight size={17}/></IconButton>}{isAdmin&&i.status==='AVAILABLE'&&<IconButton title="Void incorrect receipt" onClick={()=>openVoid(i)}><X size={17}/></IconButton>}<IconButton title="View stock history" onClick={()=>openHistory(i)}><Clock3 size={17}/></IconButton></div></td></tr>)}</tbody></table></div>{!filtered.length&&<Empty title={q||category!=='All categories'?'No matching pieces':'Your stock register is ready'} detail={q||category!=='All categories'?'Try a different search or category filter.':'Receive jewellery to begin recording your real stock.'}/>}<div className="table-foot"><span>{loading?'Loading stock…':'Showing '+filtered.length+' matching records loaded'}</span>{nextCursor?<button className="btn subtle" disabled={loading} onClick={()=>loadPage(token,q,category,statusFilter,nextCursor)}>Load more <ArrowRight size={15}/></button>:<span>End of results · No sample data</span>}</div></div>
   </>:active==='diamonds'?<StonePackets api={api} canWrite={isWriter} onNotice={setNotice}/>:active==='bullion'?<BullionWorkbench api={api} canWrite={isWriter} onNotice={setNotice}/>:active==='karigars'?<KarigarCustody api={api} canWrite={isWriter} isAdmin={isAdmin} onNotice={setNotice}/>:active==='jangad'?<JangadWorkbench key={principal?.organisation_id+':'+principal?.user_id} api={api}/>:active==='accounting'?<LocalAccounting key={principal?.organisation_id+':'+principal?.user_id} api={api} principal={principal}/>:active==='sync'?<CloudSync token={token} principal={principal} api={api}/>:active==='backups'&&isAdmin?<BackupWorkbench token={token} principal={principal}/>:active==='settings'&&isAdmin?<AdminPanel api={api} onNotice={setNotice}/>:<AccountPanel api={api} email={principal?.email} role={principal?.role} onNotice={setNotice}/>}
   </main>
  </div>
  {modal&&<div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)closeModal();}}><section className="dialog" role="dialog" aria-modal="true" aria-label={modal==='receive'?'Receive jewellery':modal==='move'?'Relocate jewellery':modal==='void'?'Void receipt':modal==='bom'?'Jewellery composition':'Stock history'}><div className="dialog-head"><div><span className="eyebrow">SMD OPERATIONS</span><h2>{modal==='receive'?'Receive jewellery':modal==='move'?'Move to another location':modal==='void'?'Void incorrect receipt':modal==='bom'?'Jewellery composition':'Stock & custody history'}</h2></div><IconButton title="Close" onClick={closeModal}><X size={20}/></IconButton></div>
   {error&&<div className="error" role="alert">{error}</div>}
   {modal==='bom'?<JewelleryBOM api={api} itemId={selected.id} canWrite={isWriter&&selected.status==='AVAILABLE'} onNotice={setNotice} onRefresh={()=>reload(token)}/>:modal==='receive'?<form className="dialog-form" onSubmit={receive}><div className="field-grid"><label>Tag code<input required maxLength={64} value={form.tagCode} onChange={e=>setField('tagCode',e.target.value)} placeholder="SMD-RNG-0001"/></label><label>Category<select value={form.category} onChange={e=>setField('category',e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label></div><label>Piece description<input required maxLength={200} value={form.description} onChange={e=>setField('description',e.target.value)} placeholder="22K handcrafted gold ring"/></label><div className="field-grid"><label>Metal<select value={form.metal} onChange={e=>setField('metal',e.target.value)}><option value="GOLD">Gold</option><option value="SILVER">Silver</option><option value="PLATINUM">Platinum</option></select></label><label>Purity (‰)<input required value={form.purityPermille} onChange={e=>setField('purityPermille',e.target.value)} placeholder="916.0"/></label></div><div className="field-grid"><label>Gross weight (g)<input required inputMode="decimal" value={form.grossWeightG} onChange={e=>setField('grossWeightG',e.target.value)} placeholder="12.345"/></label><label>Non-metal deductions (g)<input required inputMode="decimal" value={form.deductionWeightG} onChange={e=>setField('deductionWeightG',e.target.value)} placeholder="0.000"/></label></div><label>Current location<input required maxLength={120} value={form.location} onChange={e=>setField('location',e.target.value)} placeholder="Vault A / Tray 04"/></label><div className="form-hint"><ShieldCheck size={16}/> Net and fine metal weights are calculated by the database from your measurements.</div><div className="dialog-buttons"><button type="button" className="btn subtle" onClick={closeModal}>Cancel</button><button className="btn primary" disabled={busy}>{busy?'Recording…':'Record stock receipt'}<ArrowRight size={16}/></button></div></form>:modal==='move'?<form className="dialog-form" onSubmit={relocate}><div className="item-context"><Gem size={22}/><div><strong>{selected.description}</strong><span>{selected.tag_code} · Current: {selected.location}</span></div></div><label>New physical location<input required maxLength={120} value={move.location} onChange={e=>{operationKey.current=null;setMove(p=>({...p,location:e.target.value}));}} placeholder="Showroom / Tray 06"/></label><label>Reason for movement<textarea required rows={3} minLength={4} maxLength={300} value={move.note} onChange={e=>{operationKey.current=null;setMove(p=>({...p,note:e.target.value}));}} placeholder="Moved for display reorganisation"/></label><div className="form-hint"><ShieldCheck size={16}/> An immutable movement event will record your operator identity and reason.</div><div className="dialog-buttons"><button className="btn subtle" type="button" onClick={closeModal}>Cancel</button><button className="btn primary" disabled={busy}>Confirm move <ArrowRight size={16}/></button></div></form>:modal==='void'?<form className="dialog-form" onSubmit={voidReceipt}><div className="item-context"><Gem size={22}/><div><strong>{selected.description}</strong><span>{selected.tag_code} · {selected.location}</span></div></div><p className="warning-copy">This removes the receipt from available physical stock, but does not delete its history. Use only for an incorrect receipt; it does not record a sale or return.</p><label>Reason for voiding<textarea required minLength={12} maxLength={300} rows={3} value={voidReason} onChange={e=>{operationKey.current=null;setVoidReason(e.target.value);}} placeholder="Explain why this physical receipt was recorded in error"/></label><div className="dialog-buttons"><button type="button" className="btn subtle" onClick={()=>setModal(null)}>Cancel</button><button className="btn danger" disabled={busy}>{busy?'Voiding…':'Void receipt'}</button></div></form>:<div className="dialog-form"><div className="item-context"><Gem size={22}/><div><strong>{selected?.description}</strong><span>{selected?.tag_code}</span></div></div>{history.length?<div className="history-list">{history.map(h=><div className="history-entry" key={h.source_rank+':'+h.event_id}><div className="history-node"/><div><strong>{stockHistoryTitle(h)}</strong><p>{h.note}</p><small>{h.operator} · {new Date(h.occurred_at).toLocaleString('en-IN')}</small></div></div>)}</div>:!historyLoading&&<Empty title="No recorded stock or custody events" detail="This item has no available history."/>}{historyLoading&&<p className="muted" role="status">Loading recorded history…</p>}{historyCursor&&<button type="button" className="btn subtle" disabled={historyLoading} onClick={()=>loadHistoryPage(selected.id,historyCursor)}>Load earlier history <ArrowRight size={15}/></button>}</div>}
   </section></div>}
 </div>;
}
function Empty({title,detail}){return <div className="empty"><div className="empty-icon"><PackageSearch size={25}/></div><strong>{title}</strong><p>{detail}</p></div>;}
createRoot(document.getElementById('root')).render(<App/>);
