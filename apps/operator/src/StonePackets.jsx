import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Gem,Plus,Search,ArrowRight,RefreshCw,MapPin,Layers,GitMerge,History,Split, X, ShieldCheck} from 'lucide-react';
import './stone-packets.css';

const families=[
 ['NATURAL_DIAMOND','Natural diamonds'],
 ['LAB_GROWN_DIAMOND','Lab-grown diamonds'],
 ['GEMSTONE','Gemstones'],
 ['SIMULANT','Simulants']
];
const initial={
 packetCode:'',family:'NATURAL_DIAMOND',stoneType:'Diamond',shape:'Round',
 sieveSize:'',colorGrade:'',clarityGrade:'',cutGrade:'',certificateNumber:'',
 pieces:'',carats:'',location:''
};
const familyName=value=>families.find(x=>x[0]===value)?.[1]||value;
function caratMillis(v){
 const [whole,frac='']=String(v||'0').split('.');
 return BigInt(whole)*1000n+BigInt((frac+'000').slice(0,3));
}
function totalCarats(values){
 const n=values.reduce((a,r)=>a+caratMillis(r.carats),0n);
 return (n/1000n).toString()+'.'+(n%1000n).toString().padStart(3,'0');
}
function getPayload(input){
 const optional=['sieveSize','colorGrade','clarityGrade','cutGrade','certificateNumber'];
 return Object.fromEntries(Object.entries(input).map(([k,v])=>[k,k==='pieces'?Number(v):optional.includes(k)?(v.trim()||null):v]));
}
function usePacketSearch(api,search,family,status){
 const [items,setItems]=useState([]),[nextCursor,setNextCursor]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const sequence=useRef(0),filterRef=useRef({search,family,status});
 filterRef.current={search,family,status};
 async function load(cursor=null){
  const id=++sequence.current;
  setBusy(true);setError('');
  const {search:currentSearch,family:currentFamily,status:currentStatus}=filterRef.current;
  const params=new URLSearchParams({limit:'50',status:currentStatus});
  if(currentSearch.trim())params.set('q',currentSearch.trim());
  if(currentFamily)params.set('family',currentFamily);
  if(cursor)params.set('cursor',cursor);
  try{
   const data=await api('/v1/stones/packets?'+params);
   if(id!==sequence.current)return;
   setItems(previous=>cursor?[...previous,...data.items]:data.items);
   setNextCursor(data.nextCursor);
  }catch(e){if(id===sequence.current)setError(e.message);}
  finally{if(id===sequence.current)setBusy(false);}
 }
 useEffect(()=>{
  const timer=setTimeout(()=>load(),250);
  return ()=>{clearTimeout(timer);sequence.current++;};
 },[search,family,status,api]);
 return {items,nextCursor,busy,error,load};
}
export default function StonePackets({api,canWrite,onNotice}){
 const [search,setSearch]=useState(''),[family,setFamily]=useState(''),[status,setStatus]=useState('AVAILABLE');
 const {items,nextCursor,busy:loading,error:listError,load}=usePacketSearch(api,search,family,status);
 const [summary,setSummary]=useState([]),[modal,setModal]=useState(null),[selected,setSelected]=useState(null);
 const [form,setForm]=useState(initial),[splitForm,setSplitForm]=useState({newPacketCode:'',pieces:'',carats:'',reason:''});
 const [moveForm,setMoveForm]=useState({location:'',reason:''}),[mergeForm,setMergeForm]=useState({search:'',sourceId:'',reason:''});
 const [mergeChoices,setMergeChoices]=useState([]),[history,setHistory]=useState([]);
 const [error,setError]=useState(''),[saving,setSaving]=useState(false);
 const actionKey=useRef(null),historyRequest=useRef(0),mergeRequest=useRef(0),dialogGeneration=useRef(0),alive=useRef(true);
 useEffect(()=>{alive.current=true;return ()=>{alive.current=false;historyRequest.current++;mergeRequest.current++;};},[]);
 async function refresh(){
  try{const data=await api('/v1/stones/summary');if(alive.current)setSummary(data.groups);}catch(e){if(alive.current)setError(e.message);}
  await load();
 }
 useEffect(()=>{let live=true;api('/v1/stones/summary').then(r=>{if(live)setSummary(r.groups);}).catch(e=>{if(live)setError(e.message);});return ()=>{live=false;historyRequest.current++;mergeRequest.current++;};},[api]);
 const stats=useMemo(()=>families.map(([key,name])=>{
   const groups=summary.filter(x=>x.family===key);
   const count=groups.reduce((a,v)=>a+v.packets,0);
   return {key,name,count,carats:totalCarats(groups)};
 }),[summary]);
 function changeForm(key,value){actionKey.current=null;setForm(x=>({...x,[key]:value}));}
 function close(){dialogGeneration.current++;historyRequest.current++;mergeRequest.current++;actionKey.current=null;setModal(null);setSelected(null);setHistory([]);setError('');}
 function open(type,packet=null){
  dialogGeneration.current++;historyRequest.current++;mergeRequest.current++;actionKey.current=null;
  setModal(type);setSelected(packet);setError('');setHistory([]);
  if(type==='receive')setForm(initial);
  if(type==='split')setSplitForm({newPacketCode:'',pieces:'',carats:'',reason:''});
  if(type==='relocate')setMoveForm({location:'',reason:''});
  if(type==='merge'){setMergeForm({search:'',sourceId:'',reason:''});setMergeChoices([]);}
  if(type==='history'){
   const req=++historyRequest.current;
   api('/v1/stones/packets/'+packet.id+'/history')
     .then(r=>{if(historyRequest.current===req)setHistory(r.events);})
     .catch(e=>{if(historyRequest.current===req)setError(e.message);});
  }
 }
 function compatible(a,b){
  if(!a||!b||a.id===b.id||a.certificate_number||b.certificate_number)return false;
  return ['family','stone_type','shape','sieve_size','color_grade','clarity_grade',
    'cut_grade','location'].every(key=>a[key]===b[key]);
 }
 useEffect(()=>{
  if(modal!=='merge'||!selected||mergeForm.search.trim().length<2){setMergeChoices([]);return;}
  const request=++mergeRequest.current;
  const timer=setTimeout(async()=>{
   try{
    const result=await api('/v1/stones/packets?q='+encodeURIComponent(mergeForm.search)+'&limit=100');
    if(request===mergeRequest.current)setMergeChoices(result.items.filter(x=>compatible(selected,x)));
   }catch(e){if(request===mergeRequest.current)setError(e.message);}
  },280);
  return ()=>{clearTimeout(timer);mergeRequest.current++;};
 },[modal,selected,mergeForm.search,api]);
 async function submit(e){
  e.preventDefault();if(saving)return;
  setSaving(true);setError('');
  const dialog=dialogGeneration.current;
  const key=actionKey.current??(actionKey.current=crypto.randomUUID());
  let path,body;
  if(modal==='receive'){path='/v1/stones/packets';body=getPayload(form);}
  if(modal==='split'){path='/v1/stones/packets/'+selected.id+'/split';body={expectedVersion:selected.row_version,newPacketCode:splitForm.newPacketCode,pieces:Number(splitForm.pieces),carats:splitForm.carats,reason:splitForm.reason};}
  if(modal==='relocate'){path='/v1/stones/packets/'+selected.id+'/relocate';body={expectedVersion:selected.row_version,...moveForm};}
  if(modal==='merge'){
   const source=mergeChoices.find(x=>x.id===mergeForm.sourceId);
   if(!source){setError('Choose a compatible source packet from the search results');setSaving(false);return;}
   path='/v1/stones/packets/merge';
   body={targetId:selected.id,targetVersion:selected.row_version,sourceId:source.id,
     sourceVersion:source.row_version,reason:mergeForm.reason};
  }
  try{
   await api(path,{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify(body)});
   if(!alive.current)return;
   if(dialog===dialogGeneration.current){
     close();onNotice('Stone packet movement recorded with an immutable audit trail.');
   }
   await refresh();
  }catch(e){if(alive.current&&dialog===dialogGeneration.current)setError(e.message);}
  finally{if(alive.current)setSaving(false);}
 }
 return <div className="stones-page">
  <div className="page-heading"><div><span className="eyebrow">STONE INVENTORY</span><h1>Diamonds & gemstones<span className="heading-point">.</span></h1><p>Track loose parcels by pieces, carat weight, classification and custody.</p></div>{canWrite&&<button className="btn primary" onClick={()=>open('receive')}><Plus size={17}/> Receive packet</button>}</div>
  <div className="stone-summary">
   {stats.map(t=><div key={t.key} className="metric-card"><div className="metric-top"><span>{t.name}</span><Gem size={18}/></div><div className="metric-value">{t.carats}<small> ct</small></div><div className="metric-note">{t.count} live packets</div></div>)}
  </div>
  <div className="panel stones-register">
   <div className="table-tools"><div className="search-field"><Search size={18}/><input aria-label="Search stone packets" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Packet code, stone or location"/></div><select value={family} onChange={e=>setFamily(e.target.value)} aria-label="Filter by stone family"><option value="">All stone types</option>{families.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><select value={status} onChange={e=>setStatus(e.target.value)} aria-label="Packet custody status"><option value="AVAILABLE">Available</option><option value="MERGED">Merged history</option><option value="ALLOCATED">Allocated history</option></select><button className="btn subtle" onClick={refresh} disabled={loading}><RefreshCw size={15}/> Refresh</button></div>
   {(listError||error&&!modal)&&<div className="error" role="alert">{listError||error}</div>}
   <div className="table-scroller"><table><thead><tr><th>PACKET</th><th>CLASSIFICATION</th><th>QUALITY</th><th>PIECES</th><th>CARATS</th><th>LOCATION</th><th>OPERATIONS</th></tr></thead><tbody>
    {items.map(packet=><tr key={packet.id}><td><div className="tag-cell"><span className="tag-symbol"><Gem size={16}/></span><div><strong>{packet.packet_code}</strong><small>{packet.stone_type} · {familyName(packet.family)}{packet.status!=='AVAILABLE'?' · '+packet.status.toLowerCase():''}</small></div></div></td><td>{packet.shape}{packet.sieve_size?' · '+packet.sieve_size:''}</td><td>{[packet.color_grade,packet.clarity_grade,packet.cut_grade].filter(Boolean).join(' / ')||'Unspecified'}{packet.certificate_number&&<small className="stone-certificate">Certificate: {packet.certificate_number}</small>}</td><td>{packet.pieces}</td><td className="emphasis-cell">{packet.carats} ct</td><td><span className="location"><MapPin size={13}/>{packet.location}</span></td>
    <td><div className="stone-actions">{canWrite&&packet.status==='AVAILABLE'&&<><button title="Split packet" onClick={()=>open('split',packet)} disabled={!!packet.certificate_number}><Split size={16}/></button><button title="Merge another packet into this packet" onClick={()=>open('merge',packet)} disabled={!!packet.certificate_number}><GitMerge size={16}/></button><button title="Relocate packet" onClick={()=>open('relocate',packet)}><ArrowRight size={16}/></button></>}<button title="View history" onClick={()=>open('history',packet)}><History size={16}/></button></div></td></tr>)}
   </tbody></table></div>
   {!items.length&&!loading&&<div className="empty"><div className="empty-icon"><Gem size={24}/></div><strong>{search||family?'No matching packets':'Your stone register is empty'}</strong><p>{search||family?'Adjust search or filters.':'Receive a real stone packet to start tracking it.'}</p></div>}
   <div className="table-foot"><span>{loading?'Loading…':items.length+' packets shown'}</span>{nextCursor?<button className="btn subtle" disabled={loading} onClick={()=>load(nextCursor)}>Load more <ArrowRight size={15}/></button>:<span>End of results · Real records only</span>}</div>
  </div>
  <div className="integrity-strip"><ShieldCheck size={18}/><strong>Physical custody register.</strong><span>Not yet linked to jewellery BOM valuation or financial accounting.</span></div>
  {modal&&<div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)close();}}><section className="dialog" role="dialog" aria-modal="true" aria-label="Stone packet operation">
    <div className="dialog-head"><div><span className="eyebrow">STONE MOVEMENT</span><h2>{modal==='receive'?'Receive a stone packet':modal==='split'?'Split packet':modal==='merge'?'Merge packets':modal==='relocate'?'Relocate packet':'Packet history'}</h2></div><button className="icon-btn" onClick={close} aria-label="Close"><X size={20}/></button></div>
    {error&&<div className="error" role="alert">{error}</div>}
    {modal==='history'?<div className="dialog-form"><div className="item-context"><Gem size={21}/><div><strong>{selected.packet_code}</strong><span>{selected.carats} ct · {selected.pieces} pieces</span></div></div>{history.length?<div className="history-list">{history.map(h=><div className="history-entry" key={h.operation_id+'-'+h.event_type}><span className="history-node"/><div><strong>{h.event_type.replace('_',' ')}</strong><p>{h.reason} · {h.pieces_delta>0?'+':''}{h.pieces_delta} pcs · {Number(h.carats_delta)>0?'+':''}{h.carats_delta} ct</p><small>{h.operator} · {new Date(h.occurred_at).toLocaleString('en-IN')}</small></div></div>)}</div>:<p className="operator-muted">No movement history found.</p>}</div>
    :<form className="dialog-form" onSubmit={submit}>
     {selected&&<div className="item-context"><Gem size={21}/><div><strong>{selected.packet_code}</strong><span>{selected.carats} ct · {selected.pieces} pieces · {selected.location}</span></div></div>}
     {modal==='receive'&&<>
      <div className="field-grid"><label>Packet code<input required value={form.packetCode} maxLength={64} placeholder="DIA-LOT-001" onChange={e=>changeForm('packetCode',e.target.value)}/></label><label>Stone family<select value={form.family} onChange={e=>changeForm('family',e.target.value)}>{families.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label></div>
      <div className="field-grid"><label>Stone type<input value={form.stoneType} required maxLength={60} onChange={e=>changeForm('stoneType',e.target.value)}/></label><label>Shape<input value={form.shape} required maxLength={40} onChange={e=>changeForm('shape',e.target.value)}/></label></div>
      <div className="field-grid"><label>Sieve / mm<input maxLength={40} value={form.sieveSize} placeholder="+2-6.5" onChange={e=>changeForm('sieveSize',e.target.value)}/></label><label>Colour<input maxLength={30} value={form.colorGrade} placeholder="D–Z" onChange={e=>changeForm('colorGrade',e.target.value)}/></label></div>
      <div className="field-grid"><label>Clarity<input maxLength={30} value={form.clarityGrade} placeholder="VVS1" onChange={e=>changeForm('clarityGrade',e.target.value)}/></label><label>Cut<input maxLength={30} value={form.cutGrade} onChange={e=>changeForm('cutGrade',e.target.value)}/></label></div>
      <label>Certificate number (individual stone only)<input maxLength={100} value={form.certificateNumber} onChange={e=>changeForm('certificateNumber',e.target.value)} placeholder="Optional"/></label>
      <div className="field-grid"><label>Pieces<input required type="number" min="1" step="1" value={form.pieces} onChange={e=>changeForm('pieces',e.target.value)}/></label><label>Carat weight (ct)<input required inputMode="decimal" placeholder="10.125" value={form.carats} onChange={e=>changeForm('carats',e.target.value)}/></label></div>
      <label>Physical location<input required value={form.location} maxLength={120} onChange={e=>changeForm('location',e.target.value)} placeholder="Vault / Packet box 2"/></label>
     </>}
     {modal==='split'&&<>
      <div className="field-grid"><label>New child packet code<input required value={splitForm.newPacketCode} maxLength={64} onChange={e=>{actionKey.current=null;setSplitForm(v=>({...v,newPacketCode:e.target.value}));}}/></label><label>Pieces to split<input required type="number" min="1" max={selected.pieces-1} step="1" value={splitForm.pieces} onChange={e=>{actionKey.current=null;setSplitForm(v=>({...v,pieces:e.target.value}));}}/></label></div>
      <label>Carat weight to split<input required inputMode="decimal" placeholder="2.500" value={splitForm.carats} onChange={e=>{actionKey.current=null;setSplitForm(v=>({...v,carats:e.target.value}));}}/></label>
      <label>Reason for split<textarea required minLength={4} maxLength={300} rows={3} value={splitForm.reason} onChange={e=>{actionKey.current=null;setSplitForm(v=>({...v,reason:e.target.value}));}}/></label>
     </>}
     {modal==='merge'&&<>
      <p className="operator-muted">Only identical-grade packets in the same physical location may merge. The source packet will remain in audit history.</p>
      <label>Search source packet<input value={mergeForm.search} onChange={e=>{actionKey.current=null;setMergeForm(v=>({...v,search:e.target.value,sourceId:''}));}} placeholder="Search code or stone type" required/></label>
      <label>Choose compatible packet<select required value={mergeForm.sourceId} onChange={e=>{actionKey.current=null;setMergeForm(v=>({...v,sourceId:e.target.value}));}}><option value="">Select a matching packet</option>{mergeChoices.map(p=><option value={p.id} key={p.id}>{p.packet_code} · {p.carats} ct / {p.pieces} pcs</option>)}</select></label>
      <label>Reason for merge<textarea required minLength={4} maxLength={300} rows={3} value={mergeForm.reason} onChange={e=>{actionKey.current=null;setMergeForm(v=>({...v,reason:e.target.value}));}}/></label>
     </>}
     {modal==='relocate'&&<><label>New location<input required maxLength={120} value={moveForm.location} onChange={e=>{actionKey.current=null;setMoveForm(v=>({...v,location:e.target.value}));}}/></label><label>Reason for relocation<textarea required minLength={4} maxLength={300} rows={3} value={moveForm.reason} onChange={e=>{actionKey.current=null;setMoveForm(v=>({...v,reason:e.target.value}));}}/></label></>}
     <div className="form-hint"><ShieldCheck size={16}/> Exact carat and piece movements are committed together. A failed operation rolls back completely.</div>
     <div className="dialog-buttons"><button type="button" className="btn subtle" onClick={close}>Cancel</button><button className="btn primary" disabled={saving}>{saving?'Recording…':'Confirm movement'}<ArrowRight size={15}/></button></div>
    </form>}
   </section></div>}
 </div>;
}
