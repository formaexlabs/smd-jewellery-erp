import React,{useEffect,useState} from 'react';
import {Database,Download,ShieldCheck,LockKeyhole,AlertTriangle,CheckCircle2,KeyRound,RefreshCw} from 'lucide-react';
import './backup-workbench.css';

function formatBytes(value){
 const bytes=Number(value);
 if(!Number.isFinite(bytes)||bytes<0)return '—';
 if(bytes<1024)return bytes+' B';
 const units=['KB','MB','GB','TB'];
 let size=bytes/1024,index=0;
 while(size>=1024&&index<units.length-1){size/=1024;index++;}
 return size.toFixed(size>=100?0:size>=10?1:2)+' '+units[index];
}

export default function BackupWorkbench({token,principal}){
 const [passphrase,setPassphrase]=useState('');
 const [confirmation,setConfirmation]=useState('');
 const [working,setWorking]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [saved,setSaved]=useState(null);
 const [adminDatabaseUrl,setAdminDatabaseUrl]=useState('');
 const [restorePassphrase,setRestorePassphrase]=useState('');
 const [restoreWorking,setRestoreWorking]=useState(false);
 const [restoreError,setRestoreError]=useState('');
 const [restoreNotice,setRestoreNotice]=useState('');
 const [stagedRestore,setStagedRestore]=useState(null);
 const [restoreAcknowledged,setRestoreAcknowledged]=useState(false);
 const [previousDatabase,setPreviousDatabase]=useState(null);
 const [rollbackAcknowledged,setRollbackAcknowledged]=useState(false);
 const [discardAcknowledged,setDiscardAcknowledged]=useState(false);
 const restoreSupported=typeof window!=='undefined'&&
  typeof window.smdDesktop?.restoreLocalBackup==='function';
 const supported=typeof window!=='undefined'&&
  typeof window.smdDesktop?.createLocalBackup==='function';
 const isAdmin=principal?.role==='ADMIN';
 useEffect(()=>{
  if(!restoreSupported)return;
  let alive=true;
  window.smdDesktop.pendingLocalRestore().then(result=>{
   if(alive&&result?.available)setStagedRestore(result);
  }).catch(error=>{
   if(alive)setRestoreError(error?.message||'Saved restore staging details could not be read.');
  });
  window.smdDesktop.pendingPreviousDatabase().then(result=>{
   if(alive&&result?.available)setPreviousDatabase(result);
  }).catch(error=>{
   if(alive)setRestoreError(error?.message||'Previous database recovery details could not be read.');
  });
  return()=>{alive=false;};
 },[restoreSupported]);

 async function createBackup(event){
  event.preventDefault();
  if(working)return;
  setError('');setNotice('');setSaved(null);
  if(!isAdmin){setError('Only an organisation administrator can create a backup.');return;}
  if(!supported){setError('The secure Windows desktop backup service is unavailable.');return;}
  const byteLength=new TextEncoder().encode(passphrase).length;
  if(byteLength<16||byteLength>1024){
   setError('Use a recovery phrase between 16 and 1024 UTF-8 bytes.');return;
  }
  if(passphrase!==confirmation){
   setError('The recovery phrases do not match.');return;
  }
  setWorking(true);
  try{
   const result=await window.smdDesktop.createLocalBackup({
    localToken:token,passphrase
   });
   if(result?.cancelled){
    setNotice('Backup cancelled. No backup file was created.');
   }else if(result?.saved===true&&typeof result.filename==='string'){
    setSaved(result);
    setNotice('Encrypted backup created successfully. Store the recovery phrase separately.');
   }else throw Error('The desktop did not confirm that a backup was saved.');
  }catch(e){setError(e?.message||'The encrypted backup could not be created.');}
  finally{setPassphrase('');setConfirmation('');setWorking(false);}
 }

 async function stageRestore(event){
  event.preventDefault();
  if(restoreWorking)return;
  setRestoreError('');setRestoreNotice('');setRestoreAcknowledged(false);
  if(!isAdmin){setRestoreError('Only a local organisation administrator can restore a database.');return;}
  if(!restoreSupported){setRestoreError('The native Windows restore service is unavailable.');return;}
  const byteLength=new TextEncoder().encode(restorePassphrase).length;
  if(byteLength<16||byteLength>1024){
   setRestoreError('Use the recovery phrase from 16 to 1024 UTF-8 bytes.');return;
  }
  if(!adminDatabaseUrl.trim()){
   setRestoreError('Enter the local PostgreSQL maintenance connection URL.');return;
  }
  setRestoreWorking(true);
  try{
   const result=await window.smdDesktop.restoreLocalBackup({
    localToken:token,adminDatabaseUrl,passphrase:restorePassphrase
   });
   if(result?.cancelled){
    setRestoreNotice('Restore cancelled. No staging database was created.');
   }else if(result?.staged===true&&typeof result.databaseName==='string'){
    setStagedRestore(result);setRestoreAcknowledged(false);
    setRestoreNotice('Backup restored into a separate staging database. Required SMD schema guards passed. Your current database has not been changed.');
   }else throw Error('The desktop did not confirm a verified staging restore.');
  }catch(error){setRestoreError(error?.message||'The backup could not be restored into staging.');}
  finally{setRestorePassphrase('');setAdminDatabaseUrl('');setRestoreWorking(false);}
 }
 async function activateRestore(){
  if(restoreWorking||!stagedRestore)return;
  setRestoreError('');setRestoreNotice('');
  if(!restoreAcknowledged){setRestoreError('Acknowledge that schema checks are not full business-ledger validation before activation.');return;}
  if(!isAdmin){setRestoreError('Only a local organisation administrator can activate a restored database.');return;}
  setRestoreWorking(true);
  try{
   const result=await window.smdDesktop.activateLocalRestore({localToken:token,acknowledgedSchemaOnly:true});
   if(result?.activated!==true)throw Error('The desktop did not confirm database activation.');
   setRestoreNotice('The restored database is now the saved local connection. SMD will restart to open it.');
   await window.smdDesktop.restartAfterRestore();
  }catch(error){setRestoreError(error?.message||'The restored database could not be activated.');}
  finally{setRestoreWorking(false);}
 }

 async function discardRestore(){
  if(restoreWorking||!stagedRestore)return;
  setRestoreError('');setRestoreNotice('');
  if(!isAdmin){setRestoreError('Only a local organisation administrator can discard a staging database.');return;}
  if(!discardAcknowledged){setRestoreError('Confirm that you want to discard only the unused staging database.');return;}
  if(!adminDatabaseUrl.trim()){setRestoreError('Enter the local PostgreSQL maintenance connection URL to discard this staging database.');return;}
  setRestoreWorking(true);
  try{
   const result=await window.smdDesktop.discardLocalRestore({
    localToken:token,adminDatabaseUrl,acknowledgedDiscard:true
   });
   if(result?.discarded!==true)throw Error('The desktop did not confirm staging database discard.');
   setStagedRestore(null);setRestoreAcknowledged(false);setDiscardAcknowledged(false);
   setRestoreNotice(result.missing
    ?'The staging database was already missing. Its pending activation record has been cleared.'
    :'The unused staging database was dropped. The current and previous databases were not changed.');
  }catch(error){setRestoreError(error?.message||'The staging database could not be discarded.');}
  finally{setAdminDatabaseUrl('');setRestoreWorking(false);}
 }

 async function rollbackPrevious(){
  if(restoreWorking||!previousDatabase)return;
  setRestoreError('');setRestoreNotice('');
  if(!rollbackAcknowledged){
   setRestoreError('Confirm that you want to reconnect to the previous database.');return;
  }
  if(!isAdmin){setRestoreError('Only a local organisation administrator can switch databases.');return;}
  setRestoreWorking(true);
  try{
   const result=await window.smdDesktop.rollbackPreviousDatabase({
    localToken:token,acknowledgedRollback:true
   });
   if(result?.rolledBack!==true)throw Error('The desktop did not confirm the previous database switch.');
   setRestoreNotice('The previous database passed schema preflight. SMD is restarting to reconnect.');
   await window.smdDesktop.restartAfterRestore();
  }catch(error){setRestoreError(error?.message||'The previous database could not be reopened.');}
  finally{setRestoreWorking(false);}
 }

 return <div className="backup-workbench">
  <div className="page-heading">
   <div>
    <span className="eyebrow">LOCAL DATA PROTECTION</span>
    <h1>Database backups<span className="heading-point">.</span></h1>
    <p>Protect the authoritative SMD database on this Windows computer.</p>
   </div>
  </div>
  <div className="backup-grid">
   <section className="panel backup-panel">
    <div className="backup-panel-heading">
     <div className="backup-icon"><Database size={22}/></div>
     <div><span className="eyebrow">ENCRYPTED LOCAL EXPORT</span><h3>Create a database backup</h3></div>
    </div>
    <p className="backup-description">
     SMD streams a PostgreSQL custom-format dump directly into an authenticated,
     encrypted backup file. A plaintext dump is not written to disk.
    </p>
    {error&&<div className="backup-message error" role="alert">{error}</div>}
    {notice&&<div className="backup-message notice" role="status">{notice}</div>}
    {saved&&<div className="backup-saved">
     <CheckCircle2 size={18}/>
     <div><strong>{saved.filename}</strong><span>{formatBytes(saved.bytes)} encrypted · {formatBytes(saved.sourceBytes)} database archive</span></div>
    </div>}
    <form className="backup-form" onSubmit={createBackup}>
     <label>Recovery phrase
      <input type="password" value={passphrase} maxLength={1024}
       autoComplete="new-password" spellCheck="false" required
       onChange={e=>setPassphrase(e.target.value)}
       placeholder="Enter a long, unique recovery phrase"/>
     </label>
     <label>Confirm recovery phrase
      <input type="password" value={confirmation} maxLength={1024}
       autoComplete="new-password" spellCheck="false" required
       onChange={e=>setConfirmation(e.target.value)}
       placeholder="Re-enter the same phrase"/>
     </label>
     <div className="backup-hint"><KeyRound size={16}/>
      <span>Use at least 16 UTF-8 bytes. SMD never stores this phrase. Losing it means the encrypted backup cannot be opened.</span>
     </div>
     <button className="btn primary backup-submit" disabled={working||!isAdmin||!supported}>
      <Download size={16}/>{working?'Creating encrypted backup…':'Choose location & create backup'}
     </button>
    </form>
    {!supported&&<p className="backup-unavailable">Open the packaged Windows desktop application to create a backup. Browser preview mode cannot access the local database.</p>}
   </section>
   <aside className="panel backup-panel backup-security">
    <div className="backup-panel-heading">
     <div className="backup-icon"><ShieldCheck size={22}/></div>
     <div><span className="eyebrow">RECOVERY SAFEGUARDS</span><h3>What this protects</h3></div>
    </div>
    <ul>
     <li><LockKeyhole size={16}/><span><strong>Authenticated encryption</strong> AES-256-GCM with a separate random salt and nonce for each backup.</span></li>
     <li><Database size={16}/><span><strong>Local database only</strong> No stock or accounting data is uploaded to Vercel or Supabase.</span></li>
     <li><ShieldCheck size={16}/><span><strong>Administrator-only</strong> The desktop rechecks the active local ADMIN session before opening the save dialog.</span></li>
     <li><AlertTriangle size={16}/><span><strong>Staged restore preview</strong> Real Windows/PostgreSQL drills, full ledger reconciliation, scheduled backups and retention remain unfinished.</span></li>
    </ul>
    <div className="backup-warning">
     Do not delete your working PostgreSQL database after creating a backup. Restore creates a separate staging database and never overwrites the source, but do not rely on it as your only recovery copy until actual Windows + PostgreSQL restore drills pass.
    </div>
   </aside>
  </div>
  <section className="panel backup-restore">
   <div className="backup-panel-heading">
    <div className="backup-icon"><RefreshCw size={22}/></div>
    <div><span className="eyebrow">NON-DESTRUCTIVE RECOVERY</span><h3>Restore into a separate database</h3></div>
   </div>
   <p className="backup-description">
    SMD verifies the encrypted archive, then restores it into a newly created
    staging database. The current database is never the restore target. Switching
    to the recovered copy is a separate administrator action.
   </p>
   {restoreError&&<div className="backup-message error" role="alert">{restoreError}</div>}
   {restoreNotice&&<div className="backup-message notice" role="status">{restoreNotice}</div>}
   {stagedRestore&&<div className="backup-saved">
    <CheckCircle2 size={18}/>
    <div><strong>Verified staging database: {stagedRestore.databaseName}</strong>
     <span>{stagedRestore.entries?stagedRestore.entries+' archive entries · ':''}Required SMD schema and custody guards passed. Existing database remains untouched.</span>
    </div>
   </div>}
   <form className="backup-restore-form" onSubmit={stageRestore}>
    <label>Local PostgreSQL maintenance connection
     <input type="password" value={adminDatabaseUrl} maxLength={2048}
      autoComplete="new-password" spellCheck="false" required
      onChange={e=>setAdminDatabaseUrl(e.target.value)}
      placeholder="postgresql://restore_admin:password@127.0.0.1:5432/postgres"/>
    </label>
    <label>Backup recovery phrase
     <input type="password" value={restorePassphrase} maxLength={1024}
      autoComplete="new-password" spellCheck="false" required
      onChange={e=>setRestorePassphrase(e.target.value)}
      placeholder="Enter the phrase used when the backup was created"/>
    </label>
    <div className="backup-hint"><LockKeyhole size={16}/>
     <span>The maintenance account must be local and able to create a database owned by the existing, non-superuser SMD application account. Credentials are used only for this operation and are not saved.</span>
    </div>
    <button className="btn subtle" disabled={restoreWorking||!isAdmin||!restoreSupported||!!stagedRestore}>
     <RefreshCw size={16}/>{restoreWorking?'Verifying and restoring…':'Choose backup & restore to staging'}
    </button>
   </form>
   {stagedRestore&&<label className="backup-restore-ack">
    <input type="checkbox" checked={restoreAcknowledged}
     onChange={event=>setRestoreAcknowledged(event.target.checked)}/>
    <span>I understand this preflight checks required tables and custody guards only. Full metal, stone, journal and cross-module ledger reconciliation is still required before live business use.</span>
   </label>}
   {stagedRestore&&<div className="backup-restore-discard">
    <label className="backup-restore-ack">
     <input type="checkbox" checked={discardAcknowledged}
      onChange={event=>setDiscardAcknowledged(event.target.checked)}/>
     <span>I want to discard only this unused staging database. The original and previous databases will not be touched.</span>
    </label>
    <button className="btn subtle" type="button"
     disabled={restoreWorking||!isAdmin||!discardAcknowledged||!adminDatabaseUrl.trim()}
     onClick={discardRestore}>
     {restoreWorking?'Discarding staging database…':'Discard unused staging database'}
    </button>
   </div>}
   {stagedRestore&&<div className="backup-restore-activate">
    <p>Review the backup source and date before switching the desktop connection to this restored copy.</p>
    <button className="btn primary" type="button" disabled={restoreWorking||!isAdmin||!restoreAcknowledged}
     onClick={activateRestore}>
     {restoreWorking?'Activating…':'Activate restored copy & restart'}
    </button>
   </div>}
   {!restoreSupported&&<p className="backup-unavailable">Open the packaged Windows desktop application to restore a local backup. Browser preview mode cannot access PostgreSQL.</p>}
  </section>
  {previousDatabase&&<section className="panel backup-restore-previous">
   <div className="backup-panel-heading">
    <div className="backup-icon"><Database size={22}/></div>
    <div><span className="eyebrow">PREVIOUS DATABASE PRESERVED</span><h3>{previousDatabase.databaseName}</h3></div>
   </div>
   <p className="backup-description">The database connection used before the last restore was kept in Windows-protected storage. SMD will reconnect only if that database still exists and passes the required schema/custody preflight. The restored staging database will not be deleted.</p>
   <label className="backup-restore-ack">
    <input type="checkbox" checked={rollbackAcknowledged}
     onChange={event=>setRollbackAcknowledged(event.target.checked)}/>
    <span>I want to switch the desktop back to this previous database.</span>
   </label>
   <button className="btn subtle" type="button" disabled={restoreWorking||!isAdmin||!rollbackAcknowledged}
    onClick={rollbackPrevious}>
    {restoreWorking?'Checking previous database…':'Switch back & restart'}
   </button>
  </section>}
  <BackupVerification/>
 </div>;
}

export function BackupVerification({compact=false}){
 const [passphrase,setPassphrase]=useState('');
 const [working,setWorking]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [result,setResult]=useState(null);
 const supported=typeof window!=='undefined'&&
  typeof window.smdDesktop?.verifyLocalBackup==='function';

 async function verify(event){
  event.preventDefault();
  if(working)return;
  setError('');setNotice('');setResult(null);
  const byteLength=new TextEncoder().encode(passphrase).length;
  if(byteLength<16||byteLength>1024){
   setError('Use the recovery phrase from 16 to 1024 UTF-8 bytes.');return;
  }
  if(!supported){setError('The native Windows backup verifier is unavailable.');return;}
  setWorking(true);
  try{
   const response=await window.smdDesktop.verifyLocalBackup({passphrase});
   if(response?.cancelled){
    setNotice('Verification cancelled. No database was changed.');
   }else if(response?.verified===true){
    setResult(response);
    setNotice('Encrypted file and PostgreSQL archive structure verified. Nothing was restored.');
   }else throw Error('The desktop did not confirm archive verification.');
  }catch(e){setError(e?.message||'The encrypted backup could not be verified.');}
  finally{setPassphrase('');setWorking(false);}
 }

 return <section className={'panel backup-verify '+(compact?'compact':'')}>
  <div className="backup-panel-heading">
   <div className="backup-icon"><ShieldCheck size={22}/></div>
   <div><span className="eyebrow">READ-ONLY RECOVERY CHECK</span><h3>Verify an existing backup</h3></div>
  </div>
  <p className="backup-description">
   Available from first-run setup and before sign-in. SMD decrypts the selected file directly into
   PostgreSQL's read-only archive-list command. It verifies the recovery
   phrase, authentication tag and archive contents without connecting to
   or changing a database.
  </p>
  {error&&<div className="backup-message error" role="alert">{error}</div>}
  {notice&&<div className="backup-message notice" role="status">{notice}</div>}
  {result&&<div className="backup-saved">
   <CheckCircle2 size={18}/>
   <div><strong>{result.filename}</strong><span>{result.entries} archive entries · {formatBytes(result.sourceBytes)} verified</span></div>
  </div>}
  <form className="backup-verify-form" onSubmit={verify}>
   <label>Recovery phrase
    <input type="password" value={passphrase} maxLength={1024}
     autoComplete="new-password" spellCheck="false" required
     onChange={e=>setPassphrase(e.target.value)}
     placeholder="Enter the backup recovery phrase"/>
   </label>
   <button className="btn subtle" disabled={working||!supported}>
    <ShieldCheck size={16}/>{working?'Verifying archive…':'Choose backup & verify'}
   </button>
  </form>
  {!supported&&<p className="backup-unavailable">Open the Windows desktop application. Browser preview mode cannot inspect local backup files.</p>}
 </section>;
}
