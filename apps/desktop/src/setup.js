'use strict';
const form=document.getElementById('connect'),input=document.getElementById('connection');
const status=document.getElementById('status'),submit=document.getElementById('submit');
function report(message,isError=false){status.textContent=message;status.classList.toggle('error',isError);}
document.getElementById('toggle').addEventListener('click',e=>{
 const showing=input.type==='text';
 input.type=showing?'password':'text';e.target.textContent=showing?'Show':'Hide';
});
form.addEventListener('submit',async e=>{
 e.preventDefault();submit.disabled=true;report('Checking local PostgreSQL and SMD schema…');
 try{
  const result=await window.smdDesktop.configure(input.value);
  if(!result.ok){report(result.error||'Could not connect.',true);return;}
  input.value='';report('Local desktop service connected.');
 }catch(error){report(error?.message||'Unable to connect.',true);}
 finally{submit.disabled=false;}
});
window.smdDesktop.status().then(s=>{
  if(s.ready){input.required=false;submit.textContent='Reopen connected workspace';}
  report(s.message||'Enter your local PostgreSQL connection.');
})
  .catch(()=>report('Desktop setup bridge is unavailable. Restart the application.',true));

const verifyForm=document.getElementById('backup-verify-form');
const verifyPhrase=document.getElementById('backup-recovery-phrase');
const verifySubmit=document.getElementById('backup-verify-submit');
const verifyStatus=document.getElementById('backup-verify-status');
function reportBackup(message,isError=false){
 verifyStatus.textContent=message;
 verifyStatus.classList.toggle('error',isError);
}
verifyForm.addEventListener('submit',async e=>{
 e.preventDefault();
 const passphrase=verifyPhrase.value;
 const bytes=new TextEncoder().encode(passphrase).length;
 if(bytes<16||bytes>1024){
  reportBackup('Enter the 16–1024 byte recovery phrase used for this backup.',true);
  return;
 }
 verifySubmit.disabled=true;
 reportBackup('Checking encrypted file integrity and PostgreSQL archive structure…');
 try{
  const result=await window.smdDesktop.verifyLocalBackup({passphrase});
  if(result?.cancelled){
   reportBackup('Verification cancelled. No database was changed.');
  }else if(result?.verified===true){
   reportBackup('Verified '+result.filename+' · '+result.entries+
    ' archive entries. This check did not restore or change a database.');
  }else throw Error('The desktop did not confirm backup verification.');
 }catch(error){
  reportBackup(error?.message||'The encrypted backup could not be verified.',true);
 }finally{
  verifyPhrase.value='';
  verifySubmit.disabled=false;
 }
});

const restoreForm=document.getElementById('restore-stage-form');
const restoreAdmin=document.getElementById('restore-admin-url');
const restoreApp=document.getElementById('restore-app-url');
const restorePhrase=document.getElementById('restore-passphrase');
const restoreSubmit=document.getElementById('restore-stage-submit');
const restoreStatus=document.getElementById('restore-stage-status');
const restoreActivate=document.getElementById('restore-activate');
const previousSection=document.getElementById('previous-database-recovery');
const previousName=document.getElementById('previous-database-name');
const rollbackAck=document.getElementById('rollback-acknowledge');
const rollbackButton=document.getElementById('rollback-previous');
const rollbackStatus=document.getElementById('rollback-status');
const restoreAck=document.getElementById('restore-acknowledge');
const restoreAckLabel=document.getElementById('restore-ack-label');
const restoreDiscard=document.getElementById('restore-discard');
const restoreDiscardAck=document.getElementById('restore-discard-acknowledge');
const restoreDiscardAckLabel=document.getElementById('restore-discard-ack-label');
let stagedRestoreAvailable=false;
function reportRestore(message,isError=false){
 restoreStatus.textContent=message;
 restoreStatus.classList.toggle('error',isError);
}
window.smdDesktop.pendingLocalRestore().then(result=>{
 if(result?.available){
  stagedRestoreAvailable=true;
  restoreSubmit.disabled=true;
  restoreAckLabel.hidden=false;
  restoreActivate.hidden=false;
  restoreActivate.disabled=!restoreAck.checked;
  restoreDiscardAckLabel.hidden=false;
  restoreDiscard.hidden=false;
  restoreDiscard.disabled=true;
  reportRestore('A verified staging database is waiting: '+result.databaseName+
   '. Review the backup and activate this copy when ready.');
 }
}).catch(error=>reportRestore(error?.message||'Saved restore details could not be read.',true));
function reportRollback(message,isError=false){
 rollbackStatus.textContent=message;
 rollbackStatus.classList.toggle('error',isError);
}
window.smdDesktop.pendingPreviousDatabase().then(result=>{
 if(result?.available){
  previousSection.hidden=false;
  previousName.textContent='Preserved database: '+result.databaseName+
   '. It will be reopened only if it still exists and passes the required schema/custody preflight.';
 }
}).catch(error=>{
 previousSection.hidden=false;
 reportRollback(error?.message||'Previous database recovery details could not be read.',true);
});
rollbackAck.addEventListener('change',()=>{rollbackButton.disabled=!rollbackAck.checked;});
rollbackButton.addEventListener('click',async()=>{
 if(!rollbackAck.checked){reportRollback('Confirm the previous database switch first.',true);return;}
 rollbackButton.disabled=true;
 reportRollback('Checking the previous database schema and saving its connection…');
 try{
  const result=await window.smdDesktop.rollbackPreviousDatabase({acknowledgedRollback:true});
  if(result?.rolledBack!==true)throw Error('The desktop did not confirm the previous database switch.');
  reportRollback('Previous database passed preflight. SMD is restarting to reconnect.');
  await window.smdDesktop.restartAfterRestore();
 }catch(error){
  reportRollback(error?.message||'The previous database could not be reopened.',true);
  rollbackButton.disabled=false;
 }
});
restoreForm.addEventListener('submit',async event=>{
 event.preventDefault();
 const adminDatabaseUrl=restoreAdmin.value;
 const applicationDatabaseUrl=restoreApp.value;
 const passphrase=restorePhrase.value;
 const bytes=new TextEncoder().encode(passphrase).length;
 if(bytes<16||bytes>1024){
  reportRestore('Enter the 16–1024 byte recovery phrase used for this backup.',true);
  return;
 }
 restoreSubmit.disabled=true;
 reportRestore('Verifying the encrypted archive and restoring into a separate staging database…');
 try{
  const result=await window.smdDesktop.restoreLocalBackup({
   adminDatabaseUrl,applicationDatabaseUrl,passphrase
  });
  if(result?.cancelled){
   reportRestore('Restore cancelled. No staging database was created.');
  }else if(result?.staged===true){
   stagedRestoreAvailable=true;
   restoreSubmit.disabled=true;
   restoreAckLabel.hidden=false;
   restoreActivate.hidden=false;
   restoreActivate.disabled=!restoreAck.checked;
   restoreDiscardAckLabel.hidden=false;
   restoreDiscard.hidden=false;
   restoreDiscard.disabled=true;
   reportRestore('Verified staging database '+result.databaseName+
    '. Required SMD tables and custody guards passed. Full business-ledger reconciliation is still required; no existing database was overwritten.');
  }else throw Error('The desktop did not confirm a verified staging restore.');
 }catch(error){
  reportRestore(error?.message||'The backup could not be restored into staging.',true);
 }finally{
  restoreAdmin.value='';restoreApp.value='';restorePhrase.value='';
  restoreSubmit.disabled=stagedRestoreAvailable;
 }
});
restoreDiscardAck.addEventListener('change',()=>{
 restoreDiscard.disabled=!restoreDiscardAck.checked||!restoreAdmin.value.trim();
});
restoreAdmin.addEventListener('input',()=>{
 restoreDiscard.disabled=!restoreDiscardAck.checked||!restoreAdmin.value.trim();
});
restoreDiscard.addEventListener('click',async()=>{
 if(!restoreDiscardAck.checked||!restoreAdmin.value.trim()){
  reportRestore('Confirm the discard and enter the local maintenance connection first.',true);return;
 }
 restoreDiscard.disabled=true;
 reportRestore('Checking ownership and discarding only the unused staging database…');
 try{
  const result=await window.smdDesktop.discardLocalRestore({
   adminDatabaseUrl:restoreAdmin.value,acknowledgedDiscard:true
  });
  if(result?.discarded!==true)throw Error('The desktop did not confirm staging database discard.');
  stagedRestoreAvailable=false;
  restoreSubmit.disabled=false;
  restoreAckLabel.hidden=true;restoreActivate.hidden=true;
  restoreDiscardAckLabel.hidden=true;restoreDiscard.hidden=true;
  restoreAck.checked=false;restoreDiscardAck.checked=false;
  reportRestore(result.missing
   ?'The staging database was already missing. Its pending activation record has been cleared.'
   :'The unused staging database was dropped. The source and previous databases were not changed.');
 }catch(error){
  reportRestore(error?.message||'The staging database could not be discarded.',true);
  restoreDiscard.disabled=!restoreDiscardAck.checked||!restoreAdmin.value.trim();
 }finally{restoreAdmin.value='';restoreDiscard.disabled=true;}
});
restoreAck.addEventListener('change',()=>{restoreActivate.disabled=!restoreAck.checked;});
restoreActivate.addEventListener('click',async()=>{
 if(!stagedRestoreAvailable)return;
 if(!restoreAck.checked){reportRestore('Acknowledge the schema-only validation limit before activation.',true);return;}
 restoreActivate.disabled=true;
 reportRestore('Rechecking the staging schema and saving the recovered database connection…');
 try{
  const result=await window.smdDesktop.activateLocalRestore({acknowledgedSchemaOnly:true});
  if(result?.activated!==true)throw Error('The desktop did not confirm database activation.');
  reportRestore('Restored database activated. SMD is restarting to open the recovered workspace.');
  await window.smdDesktop.restartAfterRestore();
 }catch(error){
  reportRestore(error?.message||'The restored database could not be activated.',true);
  restoreActivate.disabled=false;
 }
});
