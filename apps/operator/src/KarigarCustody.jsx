import React,{useEffect,useRef,useState} from 'react';
import {Factory,Plus,RefreshCw,ArrowRight,ShieldCheck,X,Scale,PackageCheck} from 'lucide-react';
import './materials.css';
const empty={};
export default function KarigarCustody({api,canWrite,onNotice}){
 const [karigars,setKarigars]=useState([]),[jobs,setJobs]=useState([]),[lots,setLots]=useState([]),[nextCursor,setNextCursor]=useState(null);
 const [selectedId,setSelectedId]=useState(null),[detail,setDetail]=useState(null),[modal,setModal]=useState(null),[draft,setDraft]=useState(empty),[returnIssue,setReturnIssue]=useState(null);
 const [error,setError]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [doneFilter,setDoneFilter]=useState('OPEN');
 const sequence=useRef(0),detailSequence=useRef(0),dialogSequence=useRef(0),key=useRef(null),alive=useRef(true);
 async function loadPage(next=null){
  const id=++sequence.current;setLoading(true);
  try{
   const q=new URLSearchParams({limit:'50'});
   if(doneFilter)q.set('status',doneFilter);
   if(next)q.set('cursor',next);
   const [j,k,l]=await Promise.all([
    api('/v1/karigar/jobs?'+q),
    api('/v1/karigars'),
    api('/v1/bullion/lots?limit=100')
   ]);
   if(!alive.current||id!==sequence.current)return;
   setJobs(old=>next?[...old,...j.items]:j.items);
   setNextCursor(j.nextCursor);setKarigars(k.items);setLots(l.items);
   setError('');
  }catch(e){if(alive.current&&id===sequence.current)setError(e.message);}
  finally{if(alive.current&&id===sequence.current)setLoading(false);}
 }
 async function loadDetail(id){
  if(!id)return;
  const seq=++detailSequence.current;
  try{
   const result=await api('/v1/karigar/jobs/'+id+'/reconciliation');
   if(alive.current&&seq===detailSequence.current)setDetail(result);
  }catch(e){if(alive.current&&seq===detailSequence.current)setError(e.message);}
 }
 useEffect(()=>{
  alive.current=true;loadPage();
  return()=>{alive.current=false;sequence.current++;detailSequence.current++;dialogSequence.current++;};
 },[api,doneFilter]);
 useEffect(()=>{setDetail(null);loadDetail(selectedId);return()=>{detailSequence.current++;};},[api,selectedId]);
 function open(kind,issue=null){
  dialogSequence.current++;key.current=null;setError('');setReturnIssue(issue);setModal(kind);
  setDraft(kind==='karigar'?{karigarCode:'',name:''}:kind==='job'?{jobCode:'',karigarId:'',description:''}:kind==='issue'?{lotId:'',weightG:'',reason:''}:kind==='return'?{weightG:'',reason:'',sameAssayConfirmed:false}:{reason:''});
 }
 function close(){dialogSequence.current++;setModal(null);setReturnIssue(null);setError('');setDraft(empty);key.current=null;}
 function change(k,v){key.current=null;setDraft(p=>({...p,[k]:v}));}
 async function submit(e){
  e.preventDefault();if(busy)return;
  const seq=dialogSequence.current;setBusy(true);setError('');
  const keyValue=key.current??(key.current=crypto.randomUUID());
  let path,body;
  if(modal==='karigar'){path='/v1/karigars';body=draft;}
  if(modal==='job'){path='/v1/karigar/jobs';body=draft;}
  if(modal==='issue'){
   const lot=lots.find(x=>x.id===draft.lotId);
   if(!lot){setBusy(false);setError('Select a metal source lot');return;}
   path='/v1/karigar/jobs/'+selectedId+'/issues';
   body={lotId:lot.id,expectedLotVersion:lot.row_version,
    expectedJobVersion:detail.job.row_version,weightG:draft.weightG,reason:draft.reason};
  }
  if(modal==='return'){
   path='/v1/karigar/issues/'+returnIssue.id+'/returns';
   body={expectedJobVersion:detail.job.row_version,weightG:draft.weightG,
    reason:draft.reason,sameAssayConfirmed:draft.sameAssayConfirmed};
  }
  if(modal==='reconcile'){
   path='/v1/karigar/jobs/'+selectedId+'/reconcile';
   body={expectedJobVersion:detail.job.row_version,reason:draft.reason};
  }
  try{
   await api(path,{method:'POST',headers:{'Idempotency-Key':keyValue},body:JSON.stringify(body)});
   if(!alive.current)return;
   if(seq===dialogSequence.current)close();
   onNotice('Karigar material custody recorded with an audit trail.');
   await loadPage();
   if(selectedId)await loadDetail(selectedId);
  }catch(e){if(alive.current&&seq===dialogSequence.current)setError(e.message);}
  finally{if(alive.current)setBusy(false);}
 }
 const totalOutstanding=(detail?.issues??[]).some(x=>Number(x.outstanding_g)>0);
 const allReturned=detail?.issues?.length>0&&!totalOutstanding;
 return <section className="materials-page">
  <div className="page-heading"><div><span className="eyebrow">KARIGAR MATERIAL CUSTODY</span><h1>Karigar work orders<span className="heading-point">.</span></h1><p>Issue measured metal, record unchanged-material returns and reconcile outstanding custody.</p></div>
   {canWrite&&<div className="karigar-actions"><button className="btn subtle" onClick={()=>open('karigar')}><Plus size={16}/> Add karigar</button><button className="btn primary" onClick={()=>open('job')}><Plus size={16}/> New custody job</button></div>}
  </div>
  <div className="karigar-panels">
   <div className="panel karigar-panel"><div className="panel-top"><div><span className="eyebrow">WORK ORDER REGISTER</span><h3>Custody jobs</h3></div><Factory size={20}/></div>
    <div className="table-tools"><select value={doneFilter} aria-label="Filter jobs" onChange={e=>setDoneFilter(e.target.value)}><option value="OPEN">Open jobs</option><option value="RECONCILED">Reconciled jobs</option><option value="">All jobs</option></select><button className="btn subtle" onClick={()=>loadPage()} disabled={loading}><RefreshCw size={15}/> Refresh</button></div>
    {error&&!modal&&<div className="error" role="alert">{error}</div>}
    <div className="karigar-jobs-list">{jobs.map(j=><button className={'karigar-job-row '+(selectedId===j.id?'active':'')} key={j.id} onClick={()=>setSelectedId(j.id)}>
      <div><strong>{j.job_code}</strong><small>{j.karigar_name} · {j.description}</small></div><span className={'karigar-status '+(j.status==='RECONCILED'?'done':'')}>{j.status==='OPEN'?'Open':'Reconciled'}</span>
    </button>)}
    {!jobs.length&&!loading&&<div className="karigar-empty"><Factory size={24}/><strong>No jobs in this view</strong><p>Start by adding a karigar and creating a custody job.</p></div>}
    </div>
    <div className="table-foot"><span>{jobs.length} jobs loaded</span>{nextCursor?<button disabled={loading} className="btn subtle" onClick={()=>loadPage(nextCursor)}>Load more <ArrowRight size={15}/></button>:<span>End of results</span>}</div>
   </div>
   <div className="panel karigar-panel">
    {detail?<div className="karigar-detail">
     <div className="karigar-detail-header"><div><span className="eyebrow">MATERIAL RECONCILIATION</span><h3>{detail.job.job_code}</h3><p>{detail.job.karigar_name} · {detail.job.description}</p></div><span className={'karigar-status '+(detail.job.status==='RECONCILED'?'done':'')}>{detail.job.status}</span></div>
     <div className="karigar-totals">{detail.metals.length?detail.metals.map(g=><div key={g.metal}><span>{g.metal} outstanding</span><strong>{g.outstanding_g} g</strong><span>Issued {g.issued_g} · returned {g.returned_g} g</span></div>):<div><span>Material outstanding</span><strong>0.000 g</strong><span>No issues recorded</span></div>}</div>
     <div className="bom-section-header"><div><span className="eyebrow">SOURCE LOT CUSTODY</span><h3>Issues & returns</h3></div></div>
     {detail.issues.map(issue=><div className="karigar-issue-row" key={issue.id}>
       <div><strong>{issue.lot_code} · {issue.metal} {issue.purity_permille}‰</strong>
        <small>Issued {issue.weight_g} g · returned {issue.returned_g} g · outstanding {issue.outstanding_g} g</small>
        <small>{issue.reason}</small></div>
       {canWrite&&detail.job.status==='OPEN'&&Number(issue.outstanding_g)>0&&
        <button className="btn subtle" onClick={()=>open('return',issue)}>Record return <ArrowRight size={15}/></button>}
      </div>)}
     {!detail.issues.length&&<div className="karigar-empty"><Scale size={24}/><strong>No material issued yet</strong><p>Choose a source lot and record the measured quantity handed to the karigar.</p></div>}
     {canWrite&&detail.job.status==='OPEN'&&<div className="karigar-detail-actions"><button className="btn primary" onClick={()=>open('issue')}><Plus size={16}/> Issue metal</button>
       {allReturned&&<button className="btn subtle" onClick={()=>open('reconcile')}><PackageCheck size={17}/> Reconcile custody</button>}</div>}
     <p className="karigar-note"><ShieldCheck size={16}/> Reconciliation certifies return of issued same-assay material. It does not create finished jewellery, charge wastage or post karigar labour to financial accounts.</p>
    </div>:<div className="karigar-empty"><Factory size={27}/><strong>Choose a custody job</strong><p>View its metal issues, partial returns and outstanding source weight.</p></div>}
   </div>
  </div>
  {modal&&<div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)close();}}><section className="dialog" role="dialog" aria-modal="true" aria-label="Karigar custody operation">
   <div className="dialog-head"><div><span className="eyebrow">SMD MATERIAL CUSTODY</span><h2>{({karigar:'Register karigar',job:'Create custody job',issue:'Issue source metal',return:'Return unchanged metal',reconcile:'Reconcile job'})[modal]}</h2></div><button className="icon-btn" onClick={close} aria-label="Close"><X size={19}/></button></div>
   {error&&<div className="error" role="alert">{error}</div>}
   <form className="dialog-form karigar-form" onSubmit={submit}>
    {modal==='karigar'&&<><label>Karigar code<input required maxLength={64} value={draft.karigarCode} onChange={e=>change('karigarCode',e.target.value)} placeholder="KAR-001"/></label>
      <label>Karigar name<input required maxLength={160} value={draft.name} onChange={e=>change('name',e.target.value)} placeholder="Full business / craftsperson name"/></label></>}
    {modal==='job'&&<><label>Work order code<input required maxLength={64} value={draft.jobCode} onChange={e=>change('jobCode',e.target.value)} placeholder="WIP-2026-0001"/></label>
      <label>Assign to karigar<select required value={draft.karigarId} onChange={e=>change('karigarId',e.target.value)}><option value="">Select registered karigar</option>{karigars.filter(k=>k.active).map(k=><option value={k.id} key={k.id}>{k.karigar_code} · {k.name}</option>)}</select></label>
      <label>Purpose / work description<textarea required minLength={4} maxLength={240} rows={3} value={draft.description} onChange={e=>change('description',e.target.value)} placeholder="Workshop instructions and custody purpose"/></label></>}
    {modal==='issue'&&<><label>Available bullion lot<select value={draft.lotId} required onChange={e=>change('lotId',e.target.value)}><option value="">Choose a lot</option>{lots.filter(l=>Number(l.available_weight_g)>0).map(l=><option value={l.id} key={l.id}>{l.lot_code} · {l.metal} {l.purity_permille}‰ · {l.available_weight_g} g</option>)}</select></label>
      <label>Weight to issue (g)<input required inputMode="decimal" value={draft.weightG} onChange={e=>change('weightG',e.target.value)} placeholder="10.000"/></label>
      <label>Issue reason / receipt acknowledgement<textarea required minLength={8} maxLength={300} rows={3} value={draft.reason} onChange={e=>change('reason',e.target.value)} placeholder="Physical weight handed over and custody confirmed"/></label></>}
    {modal==='return'&&<><div className="item-context"><Scale size={21}/><div><strong>{returnIssue?.lot_code}</strong><span>{returnIssue?.outstanding_g} g outstanding · same metal and assay</span></div></div>
      <label>Unchanged metal returned (g)<input required inputMode="decimal" value={draft.weightG} onChange={e=>change('weightG',e.target.value)} placeholder="5.000"/></label>
      <label>Return verification note<textarea required minLength={8} maxLength={300} rows={3} value={draft.reason} onChange={e=>change('reason',e.target.value)} placeholder="Verified same-assay unprocessed metal returned"/></label>
      <label className="material-confirm"><input type="checkbox" required checked={draft.sameAssayConfirmed} onChange={e=>change('sameAssayConfirmed',e.target.checked)}/> I confirm this is unchanged metal of the same assay, not finished goods, scrap or melted/reprocessed material.</label></>}
    {modal==='reconcile'&&<><div className="form-hint"><ShieldCheck size={16}/> All source metal must be physically returned before this custody job can close. Manufacturing completion is separate.</div>
      <label>Reconciliation note<textarea required minLength={8} maxLength={300} rows={3} value={draft.reason} onChange={e=>change('reason',e.target.value)} placeholder="All original materials weighed and returned in full"/></label></>}
    <div className="dialog-buttons"><button className="btn subtle" type="button" onClick={close}>Cancel</button><button className="btn primary" disabled={busy}>{busy?'Recording…':'Confirm custody action'}<ArrowRight size={16}/></button></div>
   </form>
  </section></div>}
 </section>;
}
