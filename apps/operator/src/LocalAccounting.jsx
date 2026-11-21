import React,{useEffect,useState} from 'react';
import {BookOpen,ShieldCheck,RefreshCw,LockKeyhole,History} from 'lucide-react';
import {formatLedgerAtoms,ledgerUnitLabels} from './ledger-format.mjs';
import './local-accounting.css';

const dated=value=>{
 const t=Date.parse(value);
 return Number.isFinite(t)?new Date(t).toLocaleString('en-IN',{
  day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'
 }):'Unknown timestamp';
};
export default function LocalAccounting({api,principal}){
 const [snapshot,setSnapshot]=useState(null),[error,setError]=useState('');
 const [loading,setLoading]=useState(false),[revision,setRevision]=useState(0);
 const organisationId=principal?.organisation_id??null;
 const userId=principal?.user_id??null;
 const canRead=principal?.role==='ADMIN'&&!!organisationId&&!!userId;
 useEffect(()=>{
  // Clear the previous identity's balances before initiating a new request.
  // The root also remounts this panel for each organisation+user pair.
  setSnapshot(null);
  if(!canRead){setLoading(false);setError('');return;}
  let valid=true;
  setLoading(true);setError('');
  api('/v1/accounting/local-ledger?limit=50')
   .then(result=>{
    if(!valid)return;
    if(result.readOnly!==true||result.localOnly!==true||
       result.cloudConfirmed!==false||result.stockLinked!==false||
       result.salesPostedByThisRoute!==false||result.gstCertified!==false)
     throw Error('Local accounting evidence is not verified as read-only');
    setSnapshot(result);
   })
   .catch(e=>{if(valid){setSnapshot(null);setError(e.message);}})
   .finally(()=>{if(valid)setLoading(false);});
  return()=>{valid=false;};
 },[api,canRead,organisationId,userId,revision]);
 let accounts=[];
 let balancesValid=true;
 if(snapshot){
  try{
   accounts=snapshot.accounts.map(a=>({
    ...a,formattedBalance:formatLedgerAtoms(a.balanceAtoms,a.unit)
   }));
  }catch{balancesValid=false;}
 }
 const data=balancesValid?snapshot:null;
 return <section className="local-accounting">
  <div className="page-heading"><div>
   <span className="eyebrow">ACCOUNTING WORKSPACE / LOCAL LEDGER</span>
   <h1>Accounting register<span className="heading-point">.</span></h1>
   <p>Exact financial and metal-atom balances, with immutable journal evidence.</p>
  </div>
  {canRead&&<button type="button" className="btn subtle"
    disabled={loading} onClick={()=>setRevision(x=>x+1)}>
    <RefreshCw size={16}/> Refresh</button>}
  </div>
  <div className="accounting-caution" role="note">
   <ShieldCheck size={19}/>
   <div><strong>Preliminary local records only</strong>
    <p>No sales, purchases, Jangad settlement, GST return or cloud accounting
     is linked to this view. A balanced isolated journal is not a certified
     financial statement. No posting controls are enabled.</p>
   </div>
  </div>
  {!canRead?<div className="panel accounting-locked">
   <LockKeyhole size={23}/><h2>Administrator access required</h2>
   <p>The preliminary finance register is restricted to a current local
    administrator. Accounting-role separation and approvals are not complete.</p>
  </div>:<>
   {error&&<div className="error" role="alert">{error}</div>}
   {!balancesValid&&<div className="error" role="alert">
    An exact ledger balance or unit could not be verified. The register is hidden
    until the underlying data is reconciled.</div>}
   {loading&&<div className="panel accounting-locked">Reading local ledger evidence…</div>}
   {!loading&&data&&<>
    <section className="panel accounting-panel">
     <div className="panel-top"><div>
      <span className="eyebrow">ACCOUNT BALANCES</span><h3>Local chart of accounts</h3>
     </div><span className="accounting-count">{accounts.length} accounts</span></div>
     <div className="table-scroller"><table><thead><tr>
      <th>CODE</th><th>ACCOUNT</th><th>CLASS</th><th>UNIT</th>
      <th>EXACT SIGNED BALANCE</th><th>STATUS</th>
     </tr></thead><tbody>{accounts.map(a=><tr key={a.accountId}>
      <td><strong>{a.code}</strong></td><td>{a.name}</td>
      <td>{a.kind}</td><td>{ledgerUnitLabels[a.unit]}</td>
      <td className="accounting-balance">{a.formattedBalance}</td>
      <td>{a.active?'Active':'Inactive'}</td>
     </tr>)}</tbody></table></div>
     {!accounts.length&&<div className="accounting-empty">
      No local ledger accounts have been recorded.</div>}
    </section>
    <section className="panel accounting-panel">
     <div className="panel-top"><div>
      <span className="eyebrow">POSTED LOCAL JOURNALS</span>
      <h3>Immutable operation register</h3>
     </div><History size={18}/></div>
     <div className="table-scroller"><table><thead><tr>
      <th>OPERATION ID</th><th>INTENT</th><th>DOMAIN</th><th>POSTED</th>
     </tr></thead><tbody>{data.postings.map(p=><tr key={p.operationId}>
      <td className="accounting-mono">{p.operationId}</td>
      <td>{p.intent}</td><td>{p.domain}</td><td>{dated(p.postedAt)}</td>
     </tr>)}</tbody></table></div>
     {!data.postings.length&&<div className="accounting-empty">
      No sealed local journal operations exist.</div>}
     <p className="accounting-footnote">Showing at most 50 local postings.
      This read-only register does not issue vouchers, create sales, or
      reconcile local records with Supabase.</p>
    </section>
   </>}
  </>}
 </section>;
}
