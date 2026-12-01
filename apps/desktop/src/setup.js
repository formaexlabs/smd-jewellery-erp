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
