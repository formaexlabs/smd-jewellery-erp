import React,{useEffect,useRef,useState} from 'react';
import {Scale,Plus,Search,RefreshCw,History,ArrowRight,ShieldCheck,X} from 'lucide-react';
import './materials.css';

const init={lotCode:'',metal:'GOLD',purityPermille:'999.9',weightG:'',location:'',reason:''};
const metals=['GOLD','SILVER','PLATINUM'];
export default function BullionWorkbench({api,canWrite,onNotice}){
 const [lots,setLots]=useState([]),[summary,setSummary]=useState(null),[cursor,setCursor]=useState(null);
 const [filter,setFilter]=useState(''),[search,setSearch]=useState('');
 const [modal,setModal]=useState(null),[form,setForm]=useState(init),[selected,setSelected]=useState(null);
 const [events,setEvents]=useState([]),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const request=useRef(0),historyRequest=useRef(0),key=useRef(null),alive=useRef(true);
 const filterRef=useRef({filter,search});
 filterRef.current={filter,search};
 async function load(next=null){
  const seq=++request.current;setLoading(true);setSummary(null);
  try{
   const q=new URLSearchParams({limit:'50'});
   const {filter:currentMetal,search:currentSearch}=filterRef.current;
   if(currentMetal)q.set('metal',currentMetal);
   if(currentSearch.trim())q.set('q',currentSearch.trim());
   if(next)q.set('cursor',next);
   const [list,totals]=await Promise.all([api('/v1/bullion/lots?'+q),api('/v1/bullion/summary')]);
   if(!alive.current||seq!==request.current)return;
   setLots(prev=>next?[...prev,...list.items]:list.items);
   setCursor(list.nextCursor);setSummary(totals.groups);setError('');
  }catch(e){if(alive.current&&seq===request.current)setError(e.message);}
  finally{if(alive.current&&seq===request.current)setLoading(false);}
 }
 useEffect(()=>{
  alive.current=true;const timeout=setTimeout(()=>load(),210);
  return()=>{clearTimeout(timeout);alive.current=false;request.current++;historyRequest.current++;};
 },[api,filter,search]);
 function close(){historyRequest.current++;setModal(null);setSelected(null);setEvents([]);setError('');key.current=null;}
 function change(k,v){key.current=null;setForm(prev=>({...prev,[k]:v}));}
 async function submit(e){
  e.preventDefault();if(busy)return;setBusy(true);setError('');
  const payload={...form},requestKey=key.current??(key.current=crypto.randomUUID());
  try{
   await api('/v1/bullion/lots',{method:'POST',
    headers:{'Idempotency-Key':requestKey},body:JSON.stringify(payload)});
   if(!alive.current)return;close();setForm(init);onNotice('Bullion lot recorded with a source movement.');await load();
  }catch(e){if(alive.current)setError(e.message);}finally{if(alive.current)setBusy(false);}
 }
 async function viewHistory(lot){
  const seq=++historyRequest.current;setSelected(lot);setModal('history');setEvents([]);setError('');
  try{
   const res=await api('/v1/bullion/lots/'+lot.id+'/history');
   if(alive.current&&seq===historyRequest.current)setEvents(res.events);
  }catch(e){if(alive.current&&seq===historyRequest.current)setError(e.message);}
 }
 return <section className="materials-page">
  <div className="page-heading"><div><span className="eyebrow">SOURCE METAL CONTROL</span><h1>Bullion & metal lots<span className="heading-point">.</span></h1><p>Trace exact metal weights from receipt to karigar custody or tagged jewellery.</p></div>
   {canWrite&&<button className="btn primary" onClick={()=>{setForm(init);setError('');setModal('receive');key.current=null;}}><Plus size={17}/> Receive metal</button>}
  </div>
  <div className="metal-overview">
   {metals.map(m=>{
    const x=summary?.find(v=>v.metal===m);
    return <div className="metric-card metal-card" key={m}><div className="metric-top"><span>{m[0]+m.slice(1).toLowerCase()}</span><Scale size={19}/></div><div className="metric-value">{x?.available_weight_g??(summary===null?'—':'0')} <small>g</small></div><div className="metric-note">{x?.lots??(summary===null?'—':0)} source lots · available gross weight</div><div className="metal-fine">{x?.available_fine_g??(summary===null?'—':'0')} g available fine</div></div>;
   })}
  </div>
  <div className="panel material-panel">
   <div className="table-tools"><div className="search-field"><Search size={17}/><input aria-label="Search bullion lots" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Lot code or storage location"/></div>
    <select value={filter} aria-label="Filter metal" onChange={e=>setFilter(e.target.value)}><option value="">All metals</option>{metals.map(m=><option key={m} value={m}>{m}</option>)}</select>
    <button className="btn subtle" disabled={loading} onClick={()=>load()}><RefreshCw size={15}/> Refresh</button>
   </div>
   {error&&!modal&&<div className="error" role="alert">{error}</div>}
   <div className="table-scroller"><table><thead><tr><th>LOT CODE</th><th>METAL</th><th>ASSAY</th><th>RECEIVED</th><th>AVAILABLE</th><th>LOCATION</th><th>HISTORY</th></tr></thead>
    <tbody>{lots.map(l=><tr key={l.id}><td><strong>{l.lot_code}</strong></td><td>{l.metal}</td><td>{l.purity_permille}‰</td><td>{l.received_weight_g} g</td><td className="emphasis-cell">{l.available_weight_g} g</td><td>{l.location}</td>
     <td><button className="material-icon-action" onClick={()=>viewHistory(l)} aria-label={'Audit history for '+l.lot_code}><History size={17}/></button></td>
    </tr>)}</tbody>
   </table></div>
   {!lots.length&&!loading&&<div className="empty"><span className="empty-icon"><Scale size={24}/></span><strong>No source lots recorded</strong><p>Receive a physically verified bullion lot to begin accountable metal tracking.</p></div>}
   <div className="table-foot"><span>{loading?'Loading…':lots.length+' metal lots loaded'}</span>
    {cursor?<button className="btn subtle" disabled={loading} onClick={()=>load(cursor)}>Load more <ArrowRight size={15}/></button>:<span>End of matching lots</span>}</div>
  </div>
  <div className="integrity-strip"><ShieldCheck size={18}/><strong>Not a financial purchase posting.</strong><span>Traceability and material custody only; rates, counterparties, GST and ledgers require separately completed workflows.</span></div>
  {modal&&<div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)close();}}><section className="dialog" role="dialog" aria-modal="true" aria-label={modal==='receive'?'Receive bullion':'Metal lot history'}>
   <div className="dialog-head"><div><span className="eyebrow">METAL TRACEABILITY</span><h2>{modal==='receive'?'Receive measured metal':'Source movement history'}</h2></div><button className="icon-btn" onClick={close} aria-label="Close"><X size={19}/></button></div>
   {error&&<div className="error" role="alert">{error}</div>}
   {modal==='receive'?<form className="dialog-form material-form" onSubmit={submit}>
    <div className="field-grid"><label>Unique lot code<input required maxLength={64} value={form.lotCode} onChange={e=>change('lotCode',e.target.value)} placeholder="BUL-2026-0001"/></label>
     <label>Metal<select value={form.metal} onChange={e=>change('metal',e.target.value)}>{metals.map(m=><option key={m}>{m}</option>)}</select></label></div>
    <div className="field-grid"><label>Assayed purity (‰)<input required inputMode="decimal" value={form.purityPermille} onChange={e=>change('purityPermille',e.target.value)} placeholder="999.9"/></label>
     <label>Gross metal (grams)<input required inputMode="decimal" value={form.weightG} onChange={e=>change('weightG',e.target.value)} placeholder="125.000"/></label></div>
    <label>Physical location<input required maxLength={120} value={form.location} onChange={e=>change('location',e.target.value)} placeholder="Vault A / rack 3"/></label>
    <label>Receipt and assay note<textarea required rows={3} minLength={8} maxLength={300} value={form.reason} onChange={e=>change('reason',e.target.value)} placeholder="Measured on approved scale and assay verified"/></label>
    <div className="form-hint"><ShieldCheck size={16}/> Enter an already verified metal weight. This records physical receipt without posting purchase value.</div>
    <div className="dialog-buttons"><button type="button" className="btn subtle" onClick={close}>Cancel</button><button disabled={busy} className="btn primary">{busy?'Recording…':'Record metal lot'}<ArrowRight size={16}/></button></div>
   </form>:<div className="dialog-form"><div className="item-context"><Scale size={22}/><div><strong>{selected?.lot_code}</strong><span>{selected?.metal} · {selected?.purity_permille}‰ · {selected?.location}</span></div></div>
    {events.length?<div className="history-list">{events.map((event,i)=><div className="history-entry" key={event.operation_id+'-'+i}><span className="history-node"/><div><strong>{event.event_type.replaceAll('_',' ')} · {event.weight_delta_g} g</strong><p>{event.reason}</p><small>{event.operator} · {new Date(event.occurred_at).toLocaleString('en-IN')}</small></div></div>)}</div>:<p className="operator-muted">No movement events loaded.</p>}
   </div>}
  </section></div>}
 </section>;
}
