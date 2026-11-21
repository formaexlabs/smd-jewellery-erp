import React,{useEffect,useRef,useState} from 'react';
import {Factory,Plus,RefreshCw,ArrowRight,ShieldCheck,X,Scale,PackageCheck} from 'lucide-react';
import './materials.css';
import {canUseJobDetail,canApplyJobDetail,makeLotSearchParams} from './karigar-selection.mjs';
const empty={};
export default function KarigarCustody({api,canWrite,isAdmin,onNotice}){
 const [karigars,setKarigars]=useState([]),[jobs,setJobs]=useState([]),[lots,setLots]=useState([]),[nextCursor,setNextCursor]=useState(null);
 const [selectedId,setSelectedId]=useState(null),[detail,setDetail]=useState(null),[modal,setModal]=useState(null),[draft,setDraft]=useState(empty),[returnIssue,setReturnIssue]=useState(null);
 const [error,setError]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [doneFilter,setDoneFilter]=useState('OPEN');
 const [karigarSearch,setKarigarSearch]=useState(''),
  [karigarNextCursor,setKarigarNextCursor]=useState(null),
  [karigarLoading,setKarigarLoading]=useState(false);
 const [lotSearch,setLotSearch]=useState(''),[lotNextCursor,setLotNextCursor]=useState(null),
  [lotLoading,setLotLoading]=useState(false);
 const sequence=useRef(0),detailSequence=useRef(0),dialogSequence=useRef(0),
  lotSequence=useRef(0),karigarSequence=useRef(0),
  key=useRef(null),alive=useRef(true),selectedRef=useRef(null);
 selectedRef.current=selectedId;
 const filterRef=useRef(doneFilter);filterRef.current=doneFilter;
 async function loadPage(next=null){
  const id=++sequence.current;setLoading(true);
  try{
   const q=new URLSearchParams({limit:'50'});
   if(filterRef.current)q.set('status',filterRef.current);
   if(next)q.set('cursor',next);
   const j=await api('/v1/karigar/jobs?'+q);
   if(!alive.current||id!==sequence.current)return;
   setJobs(old=>next?[...old,...j.items]:j.items);
   setNextCursor(j.nextCursor);
   setError('');
  }catch(e){if(alive.current&&id===sequence.current)setError(e.message);}
  finally{if(alive.current&&id===sequence.current)setLoading(false);}
 }
 async function loadKarigars(next=null,search=karigarSearch){
  const seq=++karigarSequence.current;
  setKarigarLoading(true);
  try{
   const q=new URLSearchParams({limit:'100',activeOnly:'true'});
   if(search.trim())q.set('q',search.trim());
   if(next)q.set('cursor',next);
   const result=await api('/v1/karigars?'+q);
   if(!alive.current||seq!==karigarSequence.current)return;
   setKarigars(old=>next?[...old,...result.items.filter(
    x=>!old.some(y=>y.id===x.id))]:result.items);
   setKarigarNextCursor(result.nextCursor);
  }catch(e){if(alive.current&&seq===karigarSequence.current)setError(e.message);}
  finally{if(alive.current&&seq===karigarSequence.current)setKarigarLoading(false);}
 }
 async function loadLots(next=null,search=lotSearch){
  const id=++lotSequence.current;
  setLotLoading(true);
  try{
   const q=makeLotSearchParams({search,cursor:next,limit:50});
   const page=await api('/v1/bullion/lots?'+q);
   if(!alive.current||id!==lotSequence.current)return;
   setLots(old=>next?[...old,...page.items.filter(
    x=>!old.some(y=>y.id===x.id))]:page.items);
   setLotNextCursor(page.nextCursor);
  }catch(e){if(alive.current&&id===lotSequence.current)setError(e.message);}
  finally{if(alive.current&&id===lotSequence.current)setLotLoading(false);}
 }
 async function loadDetail(id){
  if(!id||id!==selectedRef.current)return;
  const seq=++detailSequence.current;
  try{
   const result=await api('/v1/karigar/jobs/'+id+'/reconciliation');
   if(canApplyJobDetail({requestedJobId:id,selectedJobId:selectedRef.current,
    requestSequence:seq,currentSequence:detailSequence.current,
    alive:alive.current}))setDetail(result);
  }catch(e){if(canApplyJobDetail({requestedJobId:id,
   selectedJobId:selectedRef.current,requestSequence:seq,
   currentSequence:detailSequence.current,alive:alive.current}))setError(e.message);}
 }
 // Component lifetime and list-filter lifetime are different. Filtering
 // jobs must NEVER cancel a selected job's outstanding detail request.
 useEffect(()=>{
  alive.current=true;
  return()=>{
   alive.current=false;sequence.current++;detailSequence.current++;
   dialogSequence.current++;lotSequence.current++;karigarSequence.current++;
  };
 },[api]);
 useEffect(()=>{
  void loadPage();
  return()=>{sequence.current++;};
 },[api,doneFilter]);
 useEffect(()=>{setDetail(null);loadDetail(selectedId);return()=>{detailSequence.current++;};},[api,selectedId]);
 useEffect(()=>{
  if(modal!=='job')return;
  const timer=setTimeout(()=>loadKarigars(null,karigarSearch),220);
  return()=>{clearTimeout(timer);karigarSequence.current++;};
 },[api,modal,karigarSearch]);
 useEffect(()=>{
  if(modal!=='issue')return;
  const timer=setTimeout(()=>loadLots(null,lotSearch),220);
  return()=>{clearTimeout(timer);lotSequence.current++;};
 },[api,modal,lotSearch]);
 // Keep the currently selected job identity current before React re-renders.
 // Invalidate any older detail response and close an operation draft for a
 // previous job so an asynchronous completion cannot target the new job.
 function selectJob(id){
  if(selectedRef.current===id)return;
  selectedRef.current=id;detailSequence.current++;
  if(modal)close();
  setSelectedId(id);setDetail(null);setError('');
 }
 function open(kind,issue=null){
  dialogSequence.current++;key.current=null;setError('');setReturnIssue(issue);setModal(kind);
  if(kind==='issue'){setLotSearch('');setLots([]);setLotNextCursor(null);}
  if(kind==='job'){
   karigarSequence.current++;setKarigarSearch('');
   setKarigars([]);setKarigarNextCursor(null);
  }
  setDraft(kind==='karigar'?{karigarCode:'',name:''}:kind==='job'?{jobCode:'',karigarId:'',description:''}
   :kind==='issue'?{lotId:'',weightG:'',reason:''}
   :kind==='return'?{weightG:'',reason:'',sameAssayConfirmed:false}
   :kind==='produce'?{tagCode:'',description:'',category:'Rings',grossWeightG:'',deductionWeightG:'0',location:'QC counter',
      scrapWeightG:'0',scrapCode:'',scrapLocation:'',lossWeightG:'0',reason:''}
   :{reason:''});
 }
 function close(){dialogSequence.current++;lotSequence.current++;karigarSequence.current++;
  setModal(null);setReturnIssue(null);setError('');setDraft(empty);key.current=null;}
 function change(k,v){key.current=null;setDraft(p=>({...p,[k]:v}));}
 async function submit(e){
  e.preventDefault();if(busy)return;
  const seq=dialogSequence.current;
  const actionJobId=selectedRef.current;
  const jobBound=['issue','return','reconcile','produce','qc'].includes(modal);
  // The issue/job version shown by the form must refer to the SAME job as
  // the URL being posted; never mix job A's details with job B's endpoint.
  if(jobBound&&!canUseJobDetail(actionJobId,detail?.job?.id)){
   setError('The selected job changed. Close this form and reopen the correct job.');
   return;
  }
  setBusy(true);setError('');
  const keyValue=key.current??(key.current=crypto.randomUUID());
  let path,body;
  if(modal==='karigar'){path='/v1/karigars';body=draft;}
  if(modal==='job'){path='/v1/karigar/jobs';body=draft;}
  if(modal==='issue'){
   const lot=lots.find(x=>x.id===draft.lotId);
   if(!lot){setBusy(false);setError('Select a metal source lot');return;}
   path='/v1/karigar/jobs/'+actionJobId+'/issues';
   body={lotId:lot.id,expectedLotVersion:lot.row_version,
    expectedJobVersion:detail.job.row_version,weightG:draft.weightG,reason:draft.reason};
  }
  if(modal==='return'){
   path='/v1/karigar/issues/'+returnIssue.id+'/returns';
   body={expectedJobVersion:detail.job.row_version,weightG:draft.weightG,
    reason:draft.reason,sameAssayConfirmed:draft.sameAssayConfirmed};
  }
  if(modal==='reconcile'){
   path='/v1/karigar/jobs/'+actionJobId+'/reconcile';
   body={expectedJobVersion:detail.job.row_version,reason:draft.reason};
  }
  if(modal==='produce'){
   const {scrapCode,scrapLocation,...rest}=draft;
   path='/v1/manufacturing/issues/'+returnIssue.id+'/produce';
   body={...rest,expectedJobVersion:detail.job.row_version};
   if(Number(draft.scrapWeightG)>0){body.scrapCode=scrapCode;body.scrapLocation=scrapLocation;}
   if(Number(draft.lossWeightG)>0&&!isAdmin){
     setError('An administrator must approve nonzero production variance');setBusy(false);return;
   }
  }
  if(modal==='qc'){
   path='/v1/manufacturing/outputs/'+returnIssue.output_item_id+'/qc-release';
   body={expectedItemVersion:returnIssue.row_version,reason:draft.reason};
  }
  try{
   await api(path,{method:'POST',headers:{'Idempotency-Key':keyValue},body:JSON.stringify(body)});
   if(!alive.current)return;
   if(seq===dialogSequence.current)close();
   onNotice('Karigar material custody recorded with an audit trail.');
   await loadPage();
   // An async action for A must never reload A over newly selected B.
   if(actionJobId&&selectedRef.current===actionJobId)
    await loadDetail(actionJobId);
  }catch(e){if(alive.current&&seq===dialogSequence.current)setError(e.message);}
  finally{if(alive.current)setBusy(false);}
 }
 const totalOutstanding=(detail?.issues??[]).some(x=>Number(x.outstanding_g)>0);
 const qcPending=(detail?.outputs??[]).some(x=>x.qc_status==='QC_HOLD');
 const allAccounted=detail?.issues?.length>0&&!totalOutstanding&&!qcPending;
 return <section className="materials-page">
  <div className="page-heading"><div><span className="eyebrow">MANUFACTURING & MATERIAL CUSTODY</span><h1>Karigar production<span className="heading-point">.</span></h1><p>Move issued metal into finished jewellery, quarantined scrap, or recorded variance—with QC before stock release.</p></div>
   {canWrite&&<div className="karigar-actions"><button className="btn subtle" onClick={()=>open('karigar')}><Plus size={16}/> Add karigar</button><button className="btn primary" onClick={()=>open('job')}><Plus size={16}/> New custody job</button></div>}
  </div>
  <div className="karigar-panels">
   <div className="panel karigar-panel"><div className="panel-top"><div><span className="eyebrow">WORK ORDER REGISTER</span><h3>Custody jobs</h3></div><Factory size={20}/></div>
    <div className="table-tools"><select value={doneFilter} aria-label="Filter jobs" onChange={e=>setDoneFilter(e.target.value)}><option value="OPEN">Open jobs</option><option value="RECONCILED">Reconciled jobs</option><option value="">All jobs</option></select><button className="btn subtle" onClick={()=>{loadPage();if(selectedRef.current)loadDetail(selectedRef.current);}} disabled={loading}><RefreshCw size={15}/> Refresh</button></div>
    {error&&!modal&&<div className="error" role="alert">{error}</div>}
    <div className="karigar-jobs-list">{jobs.map(j=><button className={'karigar-job-row '+(selectedId===j.id?'active':'')} key={j.id} onClick={()=>selectJob(j.id)}>
      <div><strong>{j.job_code}</strong><small>{j.karigar_name} · {j.description}</small></div><span className={'karigar-status '+(j.status==='RECONCILED'?'done':'')}>{j.status==='OPEN'?'Open':'Reconciled'}</span>
    </button>)}
    {!jobs.length&&!loading&&<div className="karigar-empty"><Factory size={24}/><strong>No jobs in this view</strong><p>Start by adding a karigar and creating a custody job.</p></div>}
    </div>
    <div className="table-foot"><span>{jobs.length} jobs loaded</span>{nextCursor?<button disabled={loading} className="btn subtle" onClick={()=>loadPage(nextCursor)}>Load more <ArrowRight size={15}/></button>:<span>End of results</span>}</div>
   </div>
   <div className="panel karigar-panel">
    {detail&&detail.job.id===selectedId?<div className="karigar-detail">
     <div className="karigar-detail-header"><div><span className="eyebrow">MATERIAL RECONCILIATION</span><h3>{detail.job.job_code}</h3><p>{detail.job.karigar_name} · {detail.job.description}</p></div><span className={'karigar-status '+(detail.job.status==='RECONCILED'?'done':'')}>{detail.job.status}</span></div>
     <div className="karigar-totals">{detail.metals.length?detail.metals.map(g=><div key={g.metal}><span>{g.metal} outstanding</span><strong>{g.outstanding_g} g</strong><span>Issued {g.issued_g} · raw returned {g.returned_g} · produced {g.produced_g} g</span></div>):<div><span>Material outstanding</span><strong>0.000 g</strong><span>No issues recorded</span></div>}</div>
     <div className="bom-section-header"><div><span className="eyebrow">SOURCE LOT CUSTODY</span><h3>Issues & returns</h3></div></div>
     {detail.issues.map(issue=><div className="karigar-issue-row" key={issue.id}>
       <div><strong>{issue.lot_code} · {issue.metal} {issue.purity_permille}‰</strong>
        <small>Issued {issue.weight_g} g · raw return {issue.returned_g} g · production {issue.produced_g} g · outstanding {issue.outstanding_g} g</small>
        <small>{issue.reason}</small></div>
       {canWrite&&detail.job.status==='OPEN'&&Number(issue.outstanding_g)>0&&
         <div className="karigar-issue-actions">
          <button className="btn subtle" onClick={()=>open('return',issue)}>Return raw metal</button>
          <button className="btn primary" onClick={()=>open('produce',issue)}>Record production <ArrowRight size={15}/></button>
         </div>}
      </div>)}
     {!detail.issues.length&&<div className="karigar-empty"><Scale size={24}/><strong>No material issued yet</strong><p>Choose a source lot and record the measured quantity handed to the karigar.</p></div>}
     <div className="bom-section-header"><div><span className="eyebrow">FINISHED OUTPUT & QUALITY CONTROL</span><h3>Production vouchers</h3></div></div>
     {(detail.outputs??[]).map(output=><div className="karigar-output" key={output.voucher_id}>
       <div className="karigar-output-symbol"><PackageCheck size={19}/></div>
       <div className="karigar-output-info">
         <strong>{output.tag_code} · {output.description}</strong>
         <small>{output.finished_net_weight_g} g finished net · {output.scrap_weight_g} g recovered scrap · {output.loss_weight_g} g approved variance</small>
         <small>Source {output.lot_code} {output.purity_permille}‰ · {output.reason}</small>
         {output.scrap_code&&<small>Scrap held separately: {output.scrap_code} · {output.scrap_location}</small>}
       </div>
       <div className="karigar-output-controls">
        <span className={'karigar-status '+(output.qc_status==='AVAILABLE'?'done':'')}>{output.qc_status==='QC_HOLD'?'QC hold':output.qc_status==='AVAILABLE'?'QC released':output.qc_status}</span>
        {isAdmin&&output.qc_status==='QC_HOLD'&&<button className="btn subtle" onClick={()=>open('qc',output)}>Release after QC</button>}
       </div>
     </div>)}
     {!detail.outputs?.length&&<p className="karigar-note">No finished jewellery has been recorded for this job yet.</p>}
     {canWrite&&detail.job.status==='OPEN'&&<div className="karigar-detail-actions"><button className="btn primary" onClick={()=>open('issue')}><Plus size={16}/> Issue metal</button>
       {allAccounted&&<button className="btn subtle" onClick={()=>open('reconcile')}><PackageCheck size={17}/> Reconcile job</button>}</div>}
     <p className="karigar-note"><ShieldCheck size={16}/> Outstanding = issued − raw returns − production consumed. Reconciliation requires zero outstanding and every finished piece to pass QC. This does not post labour, GST, valuation or financial journals.</p>
    </div>:<div className="karigar-empty"><Factory size={27}/><strong>Choose a custody job</strong><p>View its metal issues, partial returns and outstanding source weight.</p></div>}
   </div>
  </div>
  {modal&&<div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)close();}}><section className="dialog" role="dialog" aria-modal="true" aria-label="Karigar custody operation">
   <div className="dialog-head"><div><span className="eyebrow">SMD MATERIAL CUSTODY</span><h2>{({karigar:'Register karigar',job:'Create custody job',issue:'Issue source metal',return:'Return unchanged metal',produce:'Record measured production',qc:'QC release',reconcile:'Reconcile job'})[modal]}</h2></div><button className="icon-btn" onClick={close} aria-label="Close"><X size={19}/></button></div>
   {error&&<div className="error" role="alert">{error}</div>}
   <form className="dialog-form karigar-form" onSubmit={submit}>
    {modal==='karigar'&&<><label>Karigar code<input required maxLength={64} value={draft.karigarCode} onChange={e=>change('karigarCode',e.target.value)} placeholder="KAR-001"/></label>
      <label>Karigar name<input required maxLength={160} value={draft.name} onChange={e=>change('name',e.target.value)} placeholder="Full business / craftsperson name"/></label></>}
    {modal==='job'&&<><label>Work order code<input required maxLength={64} value={draft.jobCode} onChange={e=>change('jobCode',e.target.value)} placeholder="WIP-2026-0001"/></label>
      <label>Find karigar by name or code<input value={karigarSearch}
        maxLength={120} placeholder="Search the full karigar register"
        onChange={e=>{
         setKarigarSearch(e.target.value);
         karigarSequence.current++;setKarigars([]);setKarigarNextCursor(null);
         change('karigarId','');
        }}/></label>
      <label>Assign to karigar<select required value={draft.karigarId}
        onChange={e=>change('karigarId',e.target.value)}>
       <option value="">Select registered karigar</option>
       {karigars.filter(k=>k.active).map(k=><option value={k.id} key={k.id}>
        {k.karigar_code} · {k.name}</option>)}
      </select></label>
      <div className="material-source-pagination">
       <small>{karigarLoading?'Loading karigars…':
        karigars.length+' matching karigars loaded'}</small>
       {karigarNextCursor&&<button type="button" className="btn subtle"
        disabled={karigarLoading} onClick={()=>loadKarigars(karigarNextCursor,karigarSearch)}>
        Load more karigars <ArrowRight size={15}/></button>}
      </div>
      <label>Purpose / work description<textarea required minLength={4} maxLength={240} rows={3} value={draft.description} onChange={e=>change('description',e.target.value)} placeholder="Workshop instructions and custody purpose"/></label></>}
    {modal==='issue'&&<>
      <label>Search source lots by code or location
       <input value={lotSearch} maxLength={120}
        onChange={e=>{setLotSearch(e.target.value);
         lotSequence.current++;setLots([]);setLotNextCursor(null);
         key.current=null;setDraft(p=>({...p,lotId:''}));}}
        placeholder="Search all recorded lots"/>
      </label>
      <label>Available bullion lot<select value={draft.lotId} required onChange={e=>change('lotId',e.target.value)}><option value="">Choose a lot</option>{lots.filter(l=>Number(l.available_weight_g)>0).map(l=><option value={l.id} key={l.id}>{l.lot_code} · {l.metal} {l.purity_permille}‰ · {l.available_weight_g} g</option>)}</select></label>
      <div className="material-source-pagination">
       <small>{lotLoading?'Loading source lots…':lots.length+' source lots loaded'}</small>
       {lotNextCursor&&<button type="button" className="btn subtle"
        disabled={lotLoading} onClick={()=>loadLots(lotNextCursor,lotSearch)}>
        Load more source lots <ArrowRight size={15}/>
       </button>}
      </div>
      <label>Weight to issue (g)<input required inputMode="decimal" value={draft.weightG} onChange={e=>change('weightG',e.target.value)} placeholder="10.000"/></label>
      <label>Issue reason / receipt acknowledgement<textarea required minLength={8} maxLength={300} rows={3} value={draft.reason} onChange={e=>change('reason',e.target.value)} placeholder="Physical weight handed over and custody confirmed"/></label></>}
    {modal==='return'&&<><div className="item-context"><Scale size={21}/><div><strong>{returnIssue?.lot_code}</strong><span>{returnIssue?.outstanding_g} g outstanding · same metal and assay</span></div></div>
      <label>Unchanged metal returned (g)<input required inputMode="decimal" value={draft.weightG} onChange={e=>change('weightG',e.target.value)} placeholder="5.000"/></label>
      <label>Return verification note<textarea required minLength={8} maxLength={300} rows={3} value={draft.reason} onChange={e=>change('reason',e.target.value)} placeholder="Verified same-assay unprocessed metal returned"/></label>
      <label className="material-confirm"><input type="checkbox" required checked={draft.sameAssayConfirmed} onChange={e=>change('sameAssayConfirmed',e.target.checked)}/> I confirm this is unchanged metal of the same assay, not finished goods, scrap or melted/reprocessed material.</label></>}
    {modal==='produce'&&<><div className="item-context"><Scale size={21}/><div><strong>{returnIssue?.lot_code} · {returnIssue?.metal} {returnIssue?.purity_permille}‰</strong><span>{returnIssue?.outstanding_g} g outstanding · same-assay metal; partial production permitted</span></div></div>
      <div className="field-grid"><label>New jewellery tag<input required maxLength={64} value={draft.tagCode} onChange={e=>change('tagCode',e.target.value)} placeholder="SMD-RNG-0001"/></label><label>Category<input required maxLength={64} value={draft.category} onChange={e=>change('category',e.target.value)} placeholder="Rings"/></label></div>
      <label>Finished piece description<input required maxLength={200} value={draft.description} onChange={e=>change('description',e.target.value)} placeholder="22K finished ring after polishing"/></label>
      <div className="field-grid"><label>Gross finished weight (g)<input required inputMode="decimal" value={draft.grossWeightG} onChange={e=>change('grossWeightG',e.target.value)} placeholder="10.000"/></label><label>Non-metal deduction (g)<input required inputMode="decimal" value={draft.deductionWeightG} onChange={e=>change('deductionWeightG',e.target.value)} placeholder="0.000"/></label></div>
      <label>Finished-goods QC location<input required maxLength={120} value={draft.location} onChange={e=>change('location',e.target.value)}/></label>
      <div className="field-grid"><label>Recovered scrap (g)<input required inputMode="decimal" value={draft.scrapWeightG} onChange={e=>change('scrapWeightG',e.target.value)} placeholder="0.000"/></label><label>Process variance / loss (g)<input required inputMode="decimal" value={draft.lossWeightG} onChange={e=>change('lossWeightG',e.target.value)} placeholder="0.000"/></label></div>
      {Number(draft.scrapWeightG)>0&&<><label>Quarantined scrap code<input required maxLength={64} value={draft.scrapCode} onChange={e=>change('scrapCode',e.target.value)} placeholder="SCRAP-WIP-001"/></label>
        <label>Quarantined scrap location<input required maxLength={120} value={draft.scrapLocation} onChange={e=>change('scrapLocation',e.target.value)} placeholder="Unassayed scrap tray"/></label></>}
      {Number(draft.lossWeightG)>0&&<p className="karigar-variance-warning"><ShieldCheck size={16}/> Nonzero variance requires administrator approval and remains a physically recorded loss—not an automatically posted expense.</p>}
      <label>Production verification note<textarea required minLength={12} maxLength={300} rows={3} value={draft.reason} onChange={e=>change('reason',e.target.value)} placeholder="Finished measurements, recovered scrap and approved process variance verified"/></label>
      <div className="form-hint"><ShieldCheck size={16}/> Source-metal consumed = finished net metal + quarantined scrap + recorded variance. The new jewellery tag remains on QC hold until administrator release.</div></>}
    {modal==='qc'&&<><div className="item-context"><PackageCheck size={21}/><div><strong>{returnIssue?.tag_code} · {returnIssue?.description}</strong><span>{returnIssue?.finished_net_weight_g} g finished net · QC hold</span></div></div>
      <label>QC verification note<textarea required minLength={12} maxLength={300} rows={3} value={draft.reason} onChange={e=>change('reason',e.target.value)} placeholder="Physical weights, finish and identification independently verified"/></label>
      <div className="form-hint"><ShieldCheck size={16}/> Releasing this tag makes it available inventory. Verify the physical item before confirming.</div></>}
    {modal==='reconcile'&&<><div className="form-hint"><ShieldCheck size={16}/> All issued metal must be accounted for by raw returns or measured production; every produced piece must be QC released before closing the job.</div>
      <label>Final reconciliation note<textarea required minLength={8} maxLength={300} rows={3} value={draft.reason} onChange={e=>change('reason',e.target.value)} placeholder="All material accounted and finished outputs QC released"/></label></>}
    <div className="dialog-buttons"><button className="btn subtle" type="button" onClick={close}>Cancel</button><button className="btn primary" disabled={busy}>{busy?'Recording…':'Confirm custody action'}<ArrowRight size={16}/></button></div>
   </form>
  </section></div>}
 </section>;
}
