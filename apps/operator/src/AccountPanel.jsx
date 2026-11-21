import React,{useState} from 'react';
import {KeyRound,ShieldCheck} from 'lucide-react';

export default function AccountPanel({api,email,role,onNotice}){
 const [currentPassword,setCurrentPassword]=useState(''),[newPassword,setNewPassword]=useState(''),[confirm,setConfirm]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function save(e){
  e.preventDefault();setError('');
  if(newPassword!==confirm){setError('New password and confirmation do not match');return;}
  if(newPassword===currentPassword){setError('Choose a different password');return;}
  setBusy(true);
  try{
   await api('/v1/auth/change-password',{method:'POST',body:JSON.stringify({currentPassword,newPassword})});
   setCurrentPassword('');setNewPassword('');setConfirm('');onNotice('Password changed. Other active sessions have been revoked.');
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }
 return <div className="account-page">
  <div className="page-heading"><div><span className="eyebrow">OPERATOR SECURITY</span><h1>My account<span className="heading-point">.</span></h1><p>Keep your workspace credentials protected.</p></div></div>
  <section className="panel account-panel"><div className="panel-top"><div><span className="eyebrow">ACCOUNT DETAILS</span><h3>Access profile</h3></div><ShieldCheck size={20}/></div><div className="account-info"><span>Signed in as</span><strong>{email}</strong><span>Access level</span><strong>{role?.replaceAll('_',' ').toLowerCase()}</strong></div>
   <div className="panel-top account-subhead"><div><span className="eyebrow">CREDENTIALS</span><h3>Change password</h3></div><KeyRound size={20}/></div>
   <form className="operator-form" onSubmit={save}><label>Current password<input type="password" value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)} autoComplete="current-password" required/></label><label>New password<input type="password" minLength={12} maxLength={256} value={newPassword} onChange={e=>setNewPassword(e.target.value)} autoComplete="new-password" required/></label><label>Confirm new password<input type="password" minLength={12} maxLength={256} value={confirm} onChange={e=>setConfirm(e.target.value)} autoComplete="new-password" required/></label>{error&&<div className="error" role="alert">{error}</div>}<button className="btn primary" disabled={busy}>{busy?'Updating…':'Update password'}</button></form>
   <div className="panel-annotation"><ShieldCheck size={18}/> Password changes invalidate your other sessions. You remain signed in on this device.</div>
  </section>
 </div>;
}
