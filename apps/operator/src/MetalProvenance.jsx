import React,{useEffect,useRef,useState} from 'react';
import {Scale,Search,ArrowRight,ShieldCheck} from 'lucide-react';
import './metal-provenance.css';

const mills=v=>{const [a,b='']=String(v??'0').split('.');return BigInt(a)*1000n+BigInt((b+'000').slice(0,3));};
const grams=n=>(n/1000n).toString()+'.'+(n%1000n).toString().padStart(3,'0');
export default function MetalProvenance({api,bom,canWrite,onUpdate}){
 const [search,setSearch]=useState(''),[lots,setLots]=useState([]);
 const [lotId,setLotId]=useState(''),[weightG,setWeightG]=useState(''),[reason,setReason]=useState('');
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const sequence=useRef(0),key=useRef(null),alive=useRef(true);
 const traced=bom.metalTotals?.allocated_weight_g??'0';
 const remaining=grams(mills(bom.item.net_metal_weight_g)-mills(traced));
 useEffect(()=>{
  alive.current=true;
  const id=++sequence.current;
  const timer=setTimeout(async()=>{
   try{
    const params=new URLSearchParams({metal:bom.item.metal,limit:'100'});
    if(search.trim())params.set('q',search.trim());
    const result=await api('/v1/bullion/lots?'+params);
    if(alive.current&&id===sequence.current)setLots(result.items.filter(x=>mills(x.available_weight_g)>0n&&Number(x.purity_permille)===Number(bom.item.purity_permille)));
   }catch(e){if(alive.current&&id===sequence.current)setError(e.message);}
  },240);
  return()=>{clearTimeout(timer);alive.current=false;sequence.current++;};
 },[api,bom.item.metal,bom.item.purity_permille,search]);
 const chosen=lots.find(x=>x.id===lotId);
 function changed(fn,value){key.current=null;fn(value);}
 async function submit(e){
  e.preventDefault();if(busy||!chosen)return;
  setBusy(true);setError('');
  const idem=key.current??(key.current=crypto.randomUUID());
  try{
   await api('/v1/jewellery/'+bom.item.id+'/bom/metal',{method:'POST',
    headers:{'Idempotency-Key':idem},
    body:JSON.stringify({
      lotId:chosen.id,expectedLotVersion:chosen.row_version,
      expectedItemVersion:bom.item.row_version,weightG,reason
    })});
   if(!alive.current)return;
   setLotId('');setWeightG('');setReason('');setSearch('');key.current=null;
   await onUpdate();
  }catch(e){if(alive.current)setError(e.message);}
  finally{if(alive.current)setBusy(false);}
 }
 return <div className="metal-provenance">
  <div className="bom-section-header"><div><span className="eyebrow">SOURCE METAL GENEALOGY</span><h3>Linked bullion lots</h3></div></div>
  <div className="provenance-totals"><div><span>Net metal in tag</span><strong>{bom.item.net_metal_weight_g} g</strong></div>
   <div><span>Traced source metal</span><strong>{traced} g</strong></div>
   <div><span>Not yet traced</span><strong>{remaining} g</strong></div></div>
  {bom.metalSources?.length?<div className="bom-allocations">{bom.metalSources.map(x=><div className="bom-allocation" key={x.id}>
   <div className="bom-allocation-icon"><Scale size={18}/></div>
   <div className="bom-allocation-info"><strong>{x.lot_code} · {x.metal} {x.purity_permille}‰</strong>
    <small>{x.reason} · {x.operator} · {new Date(x.occurred_at).toLocaleString('en-IN')}</small></div>
   <div className="bom-allocation-qty"><strong>{x.weight_g} g</strong><small>Source linked</small></div>
  </div>)}</div>:<div className="bom-empty"><Scale size={22}/><strong>No bullion source assigned</strong><span>Link actual source lots to the measured net metal without double-counting available stock.</span></div>}
  {error&&<div className="error" role="alert">{error}</div>}
  {canWrite&&bom.item.status==='AVAILABLE'&&mills(remaining)>0n&&<>
   <div className="bom-section-header bom-allocate-header"><div><span className="eyebrow">CONTROLLED METAL ALLOCATION</span><h3>Trace source metal</h3></div></div>
   <form className="bom-form" onSubmit={submit}>
    <label>Search lot code or location<div className="bom-search"><Search size={16}/><input value={search} onChange={e=>{changed(setSearch,e.target.value);setLotId('');}} placeholder="Find available same-assay bullion"/></div></label>
    <label>Verified source lot<select required value={lotId} onChange={e=>changed(setLotId,e.target.value)}>
     <option value="">Choose available source</option>{lots.map(l=><option key={l.id} value={l.id}>{l.lot_code} · {l.available_weight_g} g available · {l.location}</option>)}
    </select></label>
    {chosen&&<div className="bom-source"><Scale size={17}/><div><strong>{chosen.lot_code}</strong><span>{chosen.metal} · {chosen.purity_permille}‰ · {chosen.available_weight_g} g currently available</span></div></div>}
    <label>Metal gross weight to link (g)<input required inputMode="decimal" value={weightG} onChange={e=>changed(setWeightG,e.target.value)} placeholder={remaining}/></label>
    <label>Physical traceability note<textarea required minLength={8} maxLength={300} rows={3} value={reason} onChange={e=>changed(setReason,e.target.value)} placeholder="Verified original source metal and lot record"/></label>
    <div className="form-hint"><ShieldCheck size={16}/> The selected lot will decrease by the exact weight attached to this jewellery tag. This does not post a production voucher or purchase cost.</div>
    <button className="btn primary" disabled={busy||!chosen}>{busy?'Recording…':'Link source metal'}<ArrowRight size={16}/></button>
   </form>
  </>}
 </div>;
}
