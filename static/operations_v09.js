/* v0.9 local desktop operations. Uses the authenticated app API; no external scripts. */
async function productionView(){
 const orders=await api('/api/production');
 const body=orders.map(o=>{const active=o.stages.find(s=>s.status==='ACTIVE');
  const done=o.stages.filter(s=>s.status==='COMPLETED').length;
  return `<tr><td><strong class="code">${esc(o.order_no)}</strong><br><small>${esc(o.tag)}</small></td>
   <td>${done}/${o.planned_steps}</td><td>${esc(o.stages.map(s=>s.stage_name).join(' → '))}</td>
   <td>${esc(active?active.stage_name:o.status)}</td><td>${esc(o.gross_g)} g</td>
   <td>${active?button('Complete stage','op-finish:'+o.id,'outline tiny'):statusBadge('OWN_STOCK')}</td></tr>`;
 }).join('');
 return header('Manufacturing control','Multi-stage production',
   'Every finished item follows a recorded sequence. Stage output, recovery, process loss and labour stay auditable.',
   button('+ New route','op-new-production'))+
  `<div class="explain"><b>Material control:</b> Each stage must balance input = output + recovered metal + process loss.
  The final stage must agree with the booked item weight; differences are held for investigation and are never automatically written to stock or accounts.
  This route records material-weight evidence; actual multi-material consumption and finished-good revaluation still need specialist validation.</div>`+
  table(['Work order / tag','Progress','Ordered stages','Current stage','Booked gross','Action'],
      body||`<tr><td colspan="6">${empty('No manufacturing routes yet','Choose an owned in-stock jewellery tag and the ordered production stages.')}</td></tr>`);
}
async function reconciliationView(){
 const [counts,cases]=await Promise.all([api('/api/stock-counts'),api('/api/reconciliation/cases')]);
 const unresolved=cases.filter(x=>['OPEN','INVESTIGATING'].includes(x.status));
 const rows=cases.map(c=>`<tr><td><strong class="code">${esc(c.tag)}</strong></td>
 <td>${esc(c.variance_kind)}</td><td>${esc(c.location_name)}</td><td>${esc(c.status.replaceAll('_',' '))}</td>
 <td>${esc(c.resolution_note||'—')}</td><td>${['OPEN','INVESTIGATING'].includes(c.status)?button('Investigate','op-review:'+c.id,'outline tiny'):'Reviewed'}</td></tr>`).join('');
 return header('Stock accountability','Discrepancy investigations',
   `${unresolved.length} open investigations across ${counts.length} stock counts. Close a count to freeze missing/extra tag evidence.`)+
 `<div class="explain"><b>No silent adjustment:</b> Closing a physical count creates discrepancy cases. An owner records a reasoned disposition; this does not edit booked ownership, weight or custody. Escalated cases require a separate authorized stock correction workflow (not yet implemented).</div>`+
 table(['Tag','Exception','Location','Review status','Review note','Action'],
 rows||`<tr><td colspan="6">${empty('No discrepancies','Complete a stock count from the Stock Counting screen to register missing or unexpected tags.')}</td></tr>`);
}
async function settlementsView(){
 const [trial,settlements]=await Promise.all([api('/api/ledger/trial-balance'),api('/api/ledger/party-settlements')]);
 const balance=trial.accounts.map(x=>`<tr><td class="code">${esc(x.code)}</td><td>${esc(x.name)}</td><td>${esc(x.unit)}</td>
 <td class="stat-n">${esc(x.debit)}</td><td class="stat-n">${esc(x.credit)}</td></tr>`).join('');
 const rows=settlements.map(x=>`<tr><td class="code">${esc(x.reference_no)}</td><td>${esc(x.party_name)}</td>
 <td>${esc(x.direction)}</td><td class="stat-n">₹${esc(x.amount_inr)}</td><td>${esc(x.entered_at.slice(0,10))}</td></tr>`).join('');
 const units=Object.entries(trial.balanced_by_unit).map(([unit,ok])=>esc(unit)+': '+(ok?'balanced':'ERROR')).join(' · ');
 return header('Accounting & settlements','Party receipts and supplier payments',
 'Double-entry posting for received and paid amounts, with independent INR/metal trial-balance checks.',
 button('+ Record settlement','op-new-settlement'))+
 `<div class="explain"><b>Accounting scope:</b> The settlement posts a balanced, immutable journal; it is <b>not yet allocated to a particular sales invoice or supplier bill</b>. This is internal business bookkeeping, not a statutory tax module. ${units||'Create ledger accounts before posting.'}</div>`+
 `<div class="section-title">Trial balance</div>`+
 table(['Account','Name','Unit','Debit balance','Credit balance'],balance||'<tr><td colspan="5">No accounts recorded</td></tr>')+
 `<div class="section-title" style="margin-top:20px">Party cash settlements</div>`+
 table(['Reference','Party','Direction','INR amount','Date'],rows||'<tr><td colspan="5">No cash settlements recorded</td></tr>');
}
async function opsAction(action){
 if(action==='op-new-production'){
  const opts=state.items.filter(x=>x.ownership==='OWNED'&&x.custody==='OWN_STOCK').map(x=>[x.id,x.tag+' · '+x.description]);
  if(!opts.length){alertToast('First record an owned, in-stock item',true);return;}
  showModal('Create production route',`<form id="ops-form" data-op="create-production"><div class="formgrid">
   ${formInput('order_no','Production reference',{required:true,placeholder:'PROD-0001'})}
   ${formInput('item_id','Unique stock tag',{options:opts})}
   ${formInput('stages','Ordered stages (comma-separated)',{required:true,wide:true,value:'Casting,Polishing,Stone setting,Quality check',hint:'2 to 12 unique stages; each completes in order.'})}
   ${formInput('note','Instructions',{wide:true})}</div><div class="form-footer"><button class="primary" type="submit">Open route</button></div></form>`);return;
 }
 if(action.startsWith('op-finish:')){
  const id=action.split(':')[1],orders=await api('/api/production'),o=orders.find(x=>x.id===id),stage=o?.stages.find(s=>s.status==='ACTIVE');
  if(!stage){alertToast('No active stage',true);return;}
  const previous=o.stages.find(s=>s.step_number===stage.step_number-1);
  const input=previous?previous.output_g:o.gross_g;
  showModal('Complete '+stage.stage_name+' · '+o.tag,`<form id="ops-form" data-op="finish-production" data-id="${esc(id)}"><div class="explain">Current input weight: <b>${esc(input)} g</b>. Enter returned, recovered and loss. The sum must equal input. Do not claim that a weight was measured unless it was verified.</div><div class="formgrid">
  ${formInput('output_g','Returned item gross weight (g)',{required:true,value:input})}
  ${formInput('recovered_g','Recovered metal (g)',{value:'0'})}
  ${formInput('process_loss_g','Recorded process loss (g)',{value:'0'})}
  ${formInput('labour_inr','Labour estimate INR (not posted)',{value:'0'})}
  ${formInput('note','Stage remarks',{wide:true})}</div><div class="form-footer"><button class="primary" type="submit">Confirm stage evidence</button></div></form>`);return;
 }
 if(action.startsWith('op-review:')){
  const id=action.split(':')[1];showModal('Review stock discrepancy',`<form id="ops-form" data-op="review" data-id="${esc(id)}"><div class="formgrid">
  ${formInput('status','Disposition',{options:[['INVESTIGATING','Under investigation'],['ESCALATED','Escalate discrepancy'],['RESOLVED_NO_ADJUSTMENT','Reviewed — no stock adjustment']]})}
  ${formInput('note','Investigation / evidence (min 15 characters)',{required:true,wide:true})}
  </div><div class="form-footer"><button class="primary" type="submit">Record owner decision</button></div></form>`);return;
 }
 if(action==='op-new-batch'){
  const suppliers=state.parties.filter(p=>p.kind==='SUPPLIER');
  const assets=state.accounts.filter(a=>a.type==='ASSET'&&a.unit==='INR');
  const payables=state.accounts.filter(a=>a.type==='LIABILITY'&&a.unit==='INR');
  if(!suppliers.length||!assets.length||!payables.length){alertToast('Add a supplier, INR inventory asset and supplier payable accounts first',true);return;}
  showModal('Receive multiple individually tagged purchases',`<form id="ops-form" data-op="batch-purchase"><div class="explain">Each line: <b>TAG | SKU | description | kind | metal | purity% | gross grams | diamond carats | net cost INR</b>. Max 100 lines per atomic batch. Every finished jewellery item is one piece. Example:<pre>RING-001|STYLE-22K|Gold ring|JEWELLERY|GOLD|91.6|5.2500|0|25000.00</pre>The same style may repeat, but every tag must be unique. Composite stones/details require the advanced API or later individual enrichment.</div><div class="formgrid">
  ${formInput('batch_no','Purchase batch reference',{required:true,placeholder:'GRN-BATCH-001'})}
  ${formInput('supplier_id','Supplier',{options:suppliers.map(p=>[p.id,p.name])})}
  ${formInput('supplier_invoice_no','Supplier document reference')}
  ${formInput('inventory_account_id','Inventory asset',{options:assets.map(a=>[a.id,a.code+' · '+a.name])})}
  ${formInput('payable_account_id','Supplier payable',{options:payables.map(a=>[a.id,a.code+' · '+a.name])})}
  <label class="wide">Unique stock lines<textarea name="lines" rows="8" required placeholder="TAG|SKU|description|JEWELLERY|GOLD|91.6|5.2500|0|25000.00"></textarea></label></div><div class="form-footer"><button class="primary" type="submit">Receive all and post costs</button></div></form>`);return;
 }
 if(action==='op-new-settlement'){
  const parties=state.parties.filter(p=>['CUSTOMER','SUPPLIER'].includes(p.kind));
  const assets=state.accounts.filter(a=>a.unit==='INR'&&a.type==='ASSET');
  if(!parties.length||assets.length<2){alertToast('Create a customer/supplier and INR ledger accounts first',true);return;}
  showModal('Cash receipt / supplier payment',`<form id="ops-form" data-op="settlement"><div class="explain">A balanced journal is posted immediately. Record the bank/cash asset account and the party receivable/payable account; settlement is not yet invoice-allocated.</div><div class="formgrid">
  ${formInput('reference_no','Unique payment reference',{required:true,placeholder:'PAY-0001'})}
  ${formInput('party_id','Customer or supplier',{options:parties.map(p=>[p.id,p.name+' · '+p.kind])})}
  ${formInput('direction','Cash flow',{options:[['RECEIVED','Customer money received'],['PAID','Supplier payment sent']]})}
  ${formInput('amount_inr','Amount INR',{required:true,value:'0.00'})}
  ${formInput('bank_account_id','Cash / bank asset account',{options:assets.map(a=>[a.id,a.code+' · '+a.name])})}
  ${formInput('party_account_id','Receivable or payable account',{options:state.accounts.filter(a=>a.unit==='INR'&&['ASSET','LIABILITY'].includes(a.type)).map(a=>[a.id,a.code+' · '+a.name])})}
  ${formInput('note','Reference / notes',{required:true,wide:true})}</div><div class="form-footer"><button class="primary" type="submit">Post cash settlement</button></div></form>`);return;
 }
}

document.addEventListener('submit',async e=>{
 if(e.target.id!=='ops-form')return;
 e.preventDefault();
 const f=e.target,action=f.dataset.op,fd=new FormData(f),obj=Object.fromEntries(fd.entries());
 const submit=f.querySelector('button[type="submit"]');submit.disabled=true;
 try{
  let result;
  if(action==='create-production'){
   obj.stages=obj.stages.split(',').map(x=>x.trim()).filter(Boolean);
   result=await api('/api/production','POST',obj);
  }else if(action==='finish-production'){
   result=await api('/api/production/'+encodeURIComponent(f.dataset.id)+'/complete-stage','POST',obj);
  }else if(action==='review'){
   result=await api('/api/reconciliation/cases/'+encodeURIComponent(f.dataset.id)+'/review','POST',obj);
  }else if(action==='batch-purchase'){
   const rows=obj.lines.trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
   if(rows.length<1||rows.length>100)throw Error('Purchase batches must have between 1 and 100 unique rows');
   obj.lines=rows.map((row,n)=>{
    const x=row.split('|').map(c=>c.trim());
    if(x.length!==9||x.some(v=>!v))throw Error('Line '+(n+1)+' needs nine nonempty pipe-separated fields');
    const [tag,sku,description,kind,metal,purity,gross_g,diamond_ct,net_cost_inr]=x;
    return {item:{tag,sku,description,kind,metal,purity,gross_g,diamond_ct,pieces:1,
            location_id:'vault-main',custody:'OWN_STOCK',ownership:'OWNED'},net_cost_inr};
   });
   result=await api('/api/purchases/batch','POST',obj);
  }else if(action==='settlement'){
   result=await api('/api/ledger/party-settlements','POST',obj);
  }
  $('#modal').close();alertToast('Recorded successfully');await refresh();
 }catch(err){alertToast(err.message,true);}finally{submit.disabled=false;}
});
