import React, {useEffect,useState} from 'react';
import {ShieldCheck,UserPlus,Users,RefreshCw,KeyRound} from 'lucide-react';

const initial={email:'',password:'',role:'STOCK_OPERATOR'};
const roleLabel=role=>({ADMIN:'Administrator',STOCK_OPERATOR:'Stock operator',VIEWER:'Read-only viewer'})[role]||role;
export default function AdminPanel({api,onNotice}){
 const [staff,setStaff]=useState([]),[form,setForm]=useState(initial),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState('');
 async function refresh(){
  setLoading(true);
  try{const r=await api('/v1/admin/operators');setStaff(r.operators);setError('');}
  catch(e){setError(e.message);}
  finally{setLoading(false);}
 }
 useEffect(()=>{refresh();},[]);
 async function createOperator(e){
  e.preventDefault();if(busy)return;
  setBusy(true);setError('');
  try{
   await api('/v1/admin/operators',{method:'POST',body:JSON.stringify(form)});
   setForm(initial);onNotice('Operator created. Share the initial password through a secure channel.');await refresh();
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }
 async function updateOperator(operator,change){
  if(busy)return;
  if(change.active===false&&!window.confirm('Deactivate '+operator.email+'? Their current sessions will be revoked immediately.'))return;
  setBusy(true);setError('');
  try{
   await api('/v1/admin/operators/'+operator.id,{method:'PATCH',body:JSON.stringify(change)});
   onNotice('Operator access updated and recorded in the audit history.');await refresh();
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }
 return <div className="team-page">
  <div className="page-heading"><div><span className="eyebrow">SECURE STAFF ACCESS</span><h1>Team & access<span className="heading-point">.</span></h1><p>Create staff accounts, assign permission levels, and revoke access when required.</p></div></div>
  {error&&<div className="error" role="alert">{error}</div>}
  <div className="team-layout">
   <section className="panel operator-list-panel"><div className="panel-top"><div><span className="eyebrow">ORG MEMBERSHIP</span><h3>Authorised operators</h3></div><button className="btn subtle" onClick={refresh} disabled={busy||loading}><RefreshCw size={16}/> Refresh</button></div>
    <div className="operator-list">{loading?<p className="operator-muted">Loading operators…</p>:staff.length?staff.map(op=><div className="operator-line" key={op.id}>
      <div className="staff-avatar">{op.email.slice(0,1).toUpperCase()}</div>
      <div className="staff-detail"><strong>{op.email}</strong><span>{op.active?'Active access':'Access revoked'} · Added {new Date(op.created_at).toLocaleDateString('en-IN')}</span></div>
      <select aria-label={'Role for '+op.email} value={op.role} disabled={busy||!op.active} onChange={e=>updateOperator(op,{role:e.target.value})}><option value="ADMIN">Administrator</option><option value="STOCK_OPERATOR">Stock operator</option><option value="VIEWER">Read-only viewer</option></select>
      <button className={'btn '+(op.active?'subtle':'primary')} disabled={busy} onClick={()=>updateOperator(op,{active:!op.active})}>{op.active?'Deactivate':'Reactivate'}</button>
     </div>):<p className="operator-muted">No operator accounts were found.</p>}</div>
    <div className="panel-annotation"><ShieldCheck size={18}/> The last active administrator cannot be removed. Changes take effect on the server, including existing sessions.</div>
   </section>
   <section className="panel operator-form-panel"><div className="panel-top"><div><span className="eyebrow">STAFF ONBOARDING</span><h3>Create an operator</h3></div><UserPlus size={20}/></div>
    <form className="operator-form" onSubmit={createOperator}>
     <label>Email address<input required type="email" autoComplete="off" value={form.email} onChange={e=>setForm(x=>({...x,email:e.target.value}))} placeholder="employee@yourcompany.com"/></label>
     <label>Initial password<input required minLength={12} maxLength={256} type="password" autoComplete="new-password" value={form.password} onChange={e=>setForm(x=>({...x,password:e.target.value}))} placeholder="At least 12 characters"/></label>
     <label>Permission level<select value={form.role} onChange={e=>setForm(x=>({...x,role:e.target.value}))}><option value="ADMIN">Administrator — manages users and stock</option><option value="STOCK_OPERATOR">Stock operator — can record stock</option><option value="VIEWER">Viewer — read-only access</option></select></label>
     <button className="btn primary wide" disabled={busy}>{busy?'Creating…':'Create operator'} <UserPlus size={17}/></button>
     <p className="operator-muted"><KeyRound size={15}/> No public registration or password email is sent automatically. Deliver credentials privately and ask the operator to change their password.</p>
    </form>
   </section>
  </div>
 </div>;
}
