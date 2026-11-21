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