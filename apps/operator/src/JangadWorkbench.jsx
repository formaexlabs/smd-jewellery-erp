import {useCallback,useEffect,useRef,useState} from 'react';
import {Truck,Search,RefreshCw,ShieldCheck,Clock3} from 'lucide-react';
import './jangad.css';

const date=value=>value?new Date(value).toLocaleString('en-IN',{
 day:'2-digit',month:'short',year:'numeric'
}):'Not specified';
const grams=value=>value==null?'—':String(value)+' g';

export default function JangadWorkbench({api}){
 const [q,setQ]=useState(''),[state,setState]=useState('OPEN');
 const [items,setItems]=useState([]),[nextCursor,setNextCursor]=useState(null);
 const [detail,setDetail]=useState(null),[error,setError]=useState('');
 const [reconciliation,setReconciliation]=useState(null);
 const [listLoading,setListLoading]=useState(false),[detailLoading,setDetailLoading]=useState(false);
 const [revision,setRevision]=useState(0);
 const listEpoch=useRef(0),detailEpoch=useRef(0),reconEpoch=useRef(0);
 const queryRef=useRef({q:'',state:'OPEN'});
 queryRef.current={q,state};
 const fetchPage=useCallback(async(cursor=null)=>{
  const epoch=++listEpoch.current;
  const query=queryRef.current;
  setListLoading(true);setError('');
  try{
   const params=new URLSearchParams({state:query.state,limit:'25'});
   if(query.q.trim())params.set('q',query.q.trim());
   if(cursor)params.set('cursor',cursor);
   const response=await api('/v1/jangad/vouchers?'+params);
   if(epoch!==listEpoch.current)return;
   setItems(old=>cursor?[...old,...response.items]:response.items);
   setNextCursor(response.nextCursor);
  }catch(e){if(epoch===listEpoch.current)setError(e.message);}
  finally{if(epoch===listEpoch.current)setListLoading(false);}
 },[api]);
 useEffect(()=>{
  ++listEpoch.current;++detailEpoch.current;
  setDetail(null);setItems([]);setNextCursor(null);
  const timer=setTimeout(()=>fetchPage(),q?250:0);
  return ()=>{clearTimeout(timer);++listEpoch.current;++detailEpoch.current;};
 },[q,state,revision,fetchPage]);
 useEffect(()=>{
  const epoch=++reconEpoch.current;
  setReconciliation(null);
  api('/v1/jangad/reconciliation').then(data=>{
   if(epoch===reconEpoch.current)setReconciliation(data);
  }).catch(e=>{if(epoch===reconEpoch.current)setError(e.message);});
  return ()=>{++reconEpoch.current;};
 },[api,revision]);
 async function inspect(id){
  const epoch=++detailEpoch.current;
  setDetail(null);setDetailLoading(true);setError('');
  try{
   const response=await api('/v1/jangad/vouchers/'+encodeURIComponent(id));
   if(epoch===detailEpoch.current)setDetail(response);
  }catch(e){if(epoch===detailEpoch.current)setError(e.message);}
  finally{if(epoch===detailEpoch.current)setDetailLoading(false);}
 }
 return <section className="jangad-workbench">
  <div className="page-heading"><div>
   <span className="eyebrow">INVENTORY MANAGEMENT / CUSTODY</span>
   <h1>Jangad custody<span className="heading-point">.</span></h1>
   <p>Read-only view of committed local custody records, partial returns and outstanding pieces.</p>
  </div></div>
  <div className="jangad-safety" role="note"><ShieldCheck size={18}/>
   <span>This register is local-only. It does not confirm cloud sync, payment, sale,
    signature, photograph or GST posting. Issued pieces remain owned but are not available stock.</span>
  </div>
  {reconciliation&&<section className="panel jangad-reconciliation"
    aria-label="Verified local Jangad custody totals">
   <div className="jangad-counts">
    <span>Originally issued <strong>{reconciliation.issued}</strong></span>
    <span>Accepted returns <strong>{reconciliation.returned}</strong></span>
    <span>Still out <strong>{reconciliation.outstanding}</strong></span>
   </div>
   <div className="jangad-metal-grid">
    {reconciliation.metals.map(m=><div className="jangad-metal" key={m.metal}>
     <strong>{m.metal.toLowerCase()} · {m.pieces} pieces</strong>
     <span>Gross {grams(m.grossWeightG)}</span>
     <span>Net {grams(m.netMetalWeightG)}</span>
     <span>Fine {grams(m.fineMetalWeightG)}</span>
    </div>)}
   </div>
   <p className="jangad-footnote">Exact measured weights of outstanding custody,
    grouped by metal. These are owned physical pieces, not available-to-sell
    stock or an accounting balance.</p>
  </section>}
  <div className="panel inventory-panel">
   <div className="table-tools">
    <div className="search-field"><Search size={18}/>
     <input aria-label="Search Jangad voucher or party" value={q}
      maxLength={120} onChange={e=>setQ(e.target.value)}
      placeholder="Voucher number or party…"/>
    </div>
    <select aria-label="Filter Jangad custody" value={state}
     onChange={e=>setState(e.target.value)}>
     <option value="OPEN">Outstanding</option>
     <option value="CLOSED">Fully returned</option>
     <option value="ALL">All custody vouchers</option>
    </select>
    <button type="button" className="btn subtle" onClick={()=>setRevision(x=>x+1)}
     disabled={listLoading}><RefreshCw size={16}/> Refresh</button>
   </div>
   {error&&<p className="jangad-error" role="alert">{error}</p>}
   <div className="table-scroller">
    <table><thead><tr>
     <th>VOUCHER</th><th>PARTY</th><th>PURPOSE</th>
     <th>ISSUED</th><th>RETURNED</th><th>OUTSTANDING</th><th>DUE</th><th></th>
    </tr></thead><tbody>{items.map(v=><tr key={v.id}>
     <td><strong>{v.voucher_code}</strong><small className="jangad-sub">{date(v.issued_at)}</small></td>
     <td>{v.party_name}</td><td>{v.purpose.toLowerCase()}</td>
     <td>{v.issued}</td><td>{v.returned}</td>
     <td><strong>{v.outstanding}</strong></td>
     <td>{date(v.due_at)}</td>
     <td><button type="button" className="text-link" onClick={()=>inspect(v.id)}>
      Inspect custody</button></td>
    </tr>)}</tbody></table>
   </div>
   {!listLoading&&!items.length&&<p className="jangad-empty">
    No matching committed custody vouchers. There are no sample records in this register.
   </p>}
   <div className="table-foot"><span>{listLoading?'Loading custody…':
    'Showing '+items.length+' voucher records'}</span>
    {nextCursor?<button type="button" className="btn subtle"
     disabled={listLoading} onClick={()=>fetchPage(nextCursor)}>
     Load more</button>:<span>Read-only local ledger</span>}
   </div>
  </div>
  {detailLoading&&<div className="panel jangad-details">Loading voucher evidence…</div>}
  {detail&&<section className="panel jangad-details" aria-label="Jangad voucher detail">
   <header className="jangad-detail-heading"><div>
    <span className="eyebrow">ORIGINAL CUSTODY EVIDENCE</span>
    <h2>{detail.voucher.voucher_code}</h2>
    <p>{detail.voucher.party_name} · {detail.voucher.purpose.toLowerCase()}</p>
   </div><button type="button" className="btn subtle" onClick={()=>{
    ++detailEpoch.current;setDetail(null);
   }}>Close detail</button></header>
   <div className="jangad-counts">
    <span>Issued <strong>{detail.voucher.issued}</strong></span>
    <span>Returned <strong>{detail.voucher.returned}</strong></span>
    <span>Outstanding <strong>{detail.voucher.outstanding}</strong></span>
    <span><Clock3 size={15}/> Due {date(detail.voucher.due_at)}</span>
   </div>
   <div className="table-scroller"><table><thead><tr>
    <th>TAG</th><th>METAL</th><th>GROSS</th><th>FINE</th><th>SOURCE LOCATION</th><th>CUSTODY</th>
   </tr></thead><tbody>{detail.lines.map(line=>{
    const s=line.stock_snapshot||{};
    return <tr key={line.item_id}>
     <td><strong>{line.tag_code}</strong></td><td>{s.metal||'—'} · {s.purityPermille??'—'}‰</td>
     <td>{grams(s.grossWeightG)}</td><td>{grams(s.fineMetalWeightG)}</td>
     <td>{s.location??'—'}</td>
     <td>{line.custody_state==='RETURNED'?'Returned '+date(line.returned_at):'Outstanding'}</td>
    </tr>;
   })}</tbody></table></div>
   <p className="jangad-footnote">Values shown are the immutable measurements recorded
    when custody was issued, not an assertion of the current physical condition.
    Any later sale must be posted separately and authorized.</p>
  </section>}
 </section>;
}
