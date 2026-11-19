import React,{useEffect,useRef,useState} from 'react';
import {Gem,Scale,Layers,Search,ShieldCheck,ArrowRight,Box,CheckCircle2} from 'lucide-react';
import './jewellery-bom.css';
import MetalProvenance from './MetalProvenance.jsx';

const empty={packetId:'',pieces:'',carats:'',reason:''};
function ItemMetric({label,value,hint,Icon}){
 return <div className="bom-metric"><div className="bom-metric-label"><Icon size={17}/>{label}</div><strong>{value}</strong><span>{hint}</span></div>;
}
export default function JewelleryBOM({api,itemId,canWrite,onRefresh,onNotice}){
 const [bom,setBom]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [packetSearch,setPacketSearch]=useState(''),[packets,setPackets]=useState([]);
 const [form,setForm]=useState(empty),[saving,setSaving]=useState(false),[loading,setLoading]=useState(true);
 const request=useRef(0),packetRequest=useRef(0),idempotency=useRef(null),alive=useRef(true);
 useEffect(()=>{
  alive.current=true;let cancelled=false;
  async function load(){
   setLoading(true);
   try{const data=await api('/v1/jewellery/'+itemId+'/bom');if(!cancelled)setBom(data);}
   catch(e){if(!cancelled)setError(e.message);}finally{if(!cancelled)setLoading(false);}
  }
  load();
  return()=>{cancelled=true;alive.current=false;request.current++;packetRequest.current++;};
 },[itemId,api]);
 useEffect(()=>{
  if(!packetSearch.trim()||!canWrite){setPackets([]);return;}
  const seq=++packetRequest.current;
  const timer=setTimeout(async()=>{
   try{
    const q=new URLSearchParams({q:packetSearch.trim(),limit:'50'});
    const result=await api('/v1/stones/packets?'+q);
    if(alive.current&&seq===packetRequest.current)setPackets(result.items);
   }catch(e){if(alive.current&&seq===packetRequest.current)setError(e.message);}
  },280);
  return()=>{clearTimeout(timer);packetRequest.current++;};
 },[packetSearch,api,canWrite]);
 const choose=packets.find(p=>p.id===form.packetId);
 const selectedStones=bom?.allocations??[];
 function update(key,value){idempotency.current=null;setForm(prev=>({...prev,[key]:value}));}
 async function allocate(e){
  e.preventDefault();if(saving)return;
  if(!choose){setError('Select an available packet from search results');return;}
  const seq=++request.current;setSaving(true);setError('');setNotice('');
  const key=idempotency.current??(idempotency.current=crypto.randomUUID());
  try{
   await api('/v1/jewellery/'+itemId+'/bom/stones',{method:'POST',
    headers:{'Idempotency-Key':key},
    body:JSON.stringify({
      packetId:choose.id,expectedItemVersion:bom.item.row_version,
      expectedPacketVersion:choose.row_version,
      pieces:Number(form.pieces),carats:form.carats,reason:form.reason
    })});
   if(!alive.current||seq!==request.current)return;
   const updated=await api('/v1/jewellery/'+itemId+'/bom');
   if(!alive.current||seq!==request.current)return;
   setBom(updated);setForm(empty);setPacketSearch('');setPackets([]);idempotency.current=null;
   setNotice('Stone allocation recorded and loose packet stock reduced.');
   onNotice?.('Jewellery composition updated with traceable stone allocation.');
   await onRefresh?.();
  }catch(e){if(alive.current&&seq===request.current)setError(e.message);}
  finally{if(alive.current&&seq===request.current)setSaving(false);}
 }
 if(loading)return <div className="bom-loading" role="status">Loading measured composition and allocations…</div>;
 if(!bom)return <div className="error" role="alert">{error||'Unable to load jewellery composition.'}</div>;
 return <div className="bom-sheet">
  <div className="bom-summary-header"><div className="bom-item-icon"><Gem size={24}/></div><div><strong>{bom.item.description}</strong><span>{bom.item.tag_code} · {bom.item.metal.toLowerCase()} · {bom.item.purity_permille}‰</span></div></div>
  <div className="bom-metrics">
   <ItemMetric label="Gross" value={bom.item.gross_weight_g+' g'} hint="Measured total" Icon={Scale}/>
   <ItemMetric label="Net metal" value={bom.item.net_metal_weight_g+' g'} hint="After deductions" Icon={Layers}/>
   <ItemMetric label="Fine metal" value={bom.item.fine_metal_weight_g+' g'} hint="Purity adjusted" Icon={Gem}/>
   <ItemMetric label="Linked stones" value={bom.aggregate.stone_carats+' ct'} hint={bom.aggregate.stone_mass_g+' g · '+bom.aggregate.stone_pieces+' pcs'} Icon={Box}/>
  </div>
  <p className="bom-guidance"><ShieldCheck size={16}/> Linked stone mass must stay within the recorded {bom.item.deduction_weight_g} g non-metal deduction. Source-metal links and stone allocations record physical movements, not purchase value, sales or manufacturing journals.</p>
  <MetalProvenance api={api} bom={bom} canWrite={canWrite} onUpdate={async()=>{const updated=await api('/v1/jewellery/'+itemId+'/bom');if(alive.current)setBom(updated);await onRefresh?.();}}/>
  <div className="bom-section-header"><div><span className="eyebrow">PHYSICAL MATERIAL LINKS</span><h3>Allocated stones</h3></div><span className="bom-count">{selectedStones.length} allocation{selectedStones.length===1?'':'s'}</span></div>
  {selectedStones.length?<div className="bom-allocations">{selectedStones.map(a=><div key={a.id} className="bom-allocation">
    <div className="bom-allocation-icon"><Gem size={18}/></div>
    <div className="bom-allocation-info"><strong>{a.packet_code} · {a.stone_type}</strong>
      <small>{a.family.replaceAll('_',' ').toLowerCase()} · {a.shape} · {[a.color_grade,a.clarity_grade].filter(Boolean).join(' / ')||'Grade not specified'}</small>
      {a.certificate_number&&<small>Certificate: {a.certificate_number}</small>}
      <small>{a.reason} · {a.operator} · {new Date(a.created_at).toLocaleString('en-IN')}</small>
    </div><div className="bom-allocation-qty"><strong>{a.carats} ct</strong><small>{a.pieces} pcs</small></div>
   </div>)}</div>:<div className="bom-empty"><Gem size={22}/><strong>No stones linked yet</strong><span>Attach physical stones from available loose packets when the piece measurements are verified.</span></div>}
  {notice&&<div className="notice" role="status"><CheckCircle2 size={17}/>{notice}</div>}
  {error&&<div className="error" role="alert">{error}</div>}
  {canWrite&&bom.item.status==='AVAILABLE'&&<>
   <div className="bom-section-header bom-allocate-header"><div><span className="eyebrow">CONTROLLED MATERIAL ALLOCATION</span><h3>Allocate from a loose packet</h3></div></div>
   <form className="bom-form" onSubmit={allocate}>
    <label>Search packet code, stone or location<div className="bom-search"><Search size={17}/><input aria-label="Search available packet" value={packetSearch} onChange={e=>{idempotency.current=null;setPacketSearch(e.target.value);setForm(prev=>({...prev,packetId:''}));}} placeholder="Search available loose parcels"/></div></label>
    {packetSearch&&<label>Available packet<select required value={form.packetId} onChange={e=>update('packetId',e.target.value)}>
      <option value="">Choose a loose packet</option>{packets.map(p=><option key={p.id} value={p.id}>{p.packet_code} · {p.carats} ct / {p.pieces} pcs · {p.location}</option>)}
    </select></label>}
    {choose&&<div className="bom-source"><Gem size={16}/><div><strong>{choose.packet_code}</strong><span>{choose.family.replaceAll('_',' ')} · {choose.pieces} pieces, {choose.carats} ct available {choose.certificate_number?'· certified single stone':''}</span></div></div>}
    <div className="field-grid"><label>Pieces to attach<input required inputMode="numeric" type="number" min="1" max={choose?.pieces} step="1" value={form.pieces} onChange={e=>update('pieces',e.target.value)}/></label><label>Carats to attach<input required inputMode="decimal" placeholder="0.750" value={form.carats} onChange={e=>update('carats',e.target.value)}/></label></div>
    <label>Reason / physical verification note<textarea required minLength={8} maxLength={300} rows={3} value={form.reason} onChange={e=>update('reason',e.target.value)} placeholder="Allocated after weighing and verifying mounted stones"/></label>
    <button className="btn primary" type="submit" disabled={saving||!choose}>{saving?'Allocating…':'Confirm traceable allocation'} <ArrowRight size={16}/></button>
   </form>
  </>}
 </div>;
}
