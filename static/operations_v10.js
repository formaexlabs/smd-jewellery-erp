/* Linked source documents; no client-side business calculations or inferred valuations. */
async function lifecycleView(){
 const exceptions=await api('/api/reports/lifecycle-exceptions?limit=200');
 const tag=String(state.lifecycleTag||'').trim().toUpperCase();
 let trace=null, lookupError='';
 if(tag){try{trace=await api('/api/lifecycle/'+encodeURIComponent(tag));}
  catch(e){lookupError=e.message;}}
 const metrics=trace?.source_counts||{};
 const metricRows=Object.entries(metrics).map(([k,v])=>`<tr><td>${esc(k.replaceAll('_',' '))}</td><td class="stat-n">${esc(v)}</td></tr>`).join('');
 const timeline=trace?.timeline?.slice().reverse().map(e=>`<tr>
  <td>${esc(e.at.replace('T',' ').slice(0,19))}</td><td><strong>${esc(e.kind.replaceAll('_',' '))}</strong>
  <div class="muted small">${esc(e.source)}</div></td><td class="code">${esc(e.reference)}</td>
  <td>${esc(e.details||'—')}</td></tr>`).join('')||'';
 const issues=trace?.issues?.length?`<div class="explain"><strong>Investigate ${trace.issues.length} exception(s):</strong>
  ${trace.issues.map(x=>`<p>${esc(x.code)} · ${esc(x.message)}</p>`).join('')}</div>`:
  trace?'<div class="explain">No cross-module custody or missing-stock conflicts detected for this tag. This is not a physical audit certificate.</div>':'';
 const location=trace?`<div class="grid4"><div class="card metric"><div class="label">Current custody</div><div class="value" style="font-size:20px">${esc(trace.current.custody)}</div></div>
 <div class="card metric"><div class="label">Location</div><div class="value" style="font-size:20px">${esc(trace.current.location)}</div></div>
 <div class="card metric"><div class="label">Purchase cost</div><div class="value" style="font-size:20px">${trace.purchase_cost_inr===null?'Unvalued':'₹'+esc(trace.purchase_cost_inr)}</div></div>
 <div class="card metric"><div class="label">New commitment</div><div class="value" style="font-size:20px">${trace.ready_for_new_commitment?'Available':'Blocked'}</div></div></div>`:'';
 const exceptionsHtml=exceptions.exceptions.length?table(['Unique tag','Exception','Investigate'],
  exceptions.exceptions.map(x=>`<tr><td class="code">${esc(x.tag)}</td><td>${esc(x.issue.replaceAll('_',' '))}</td><td>${button('Trace','life-trace:'+x.tag,'outline tiny')}</td></tr>`).join('')):
  '<div class="explain">No high-priority cross-module exceptions detected in the current report.</div>';
 return header('Inventory integrity','Unique-piece lifecycle','Follow one tag from receipt to manufacturing, Jangad, stock counts, sales and customer returns.')+
 `<section class="card"><div class="section-title">Find an individual stock tag</div>
  <div class="row"><input id="lifecycle-tag" aria-label="Unique tag to trace" value="${esc(tag)}" placeholder="RING-0001" style="flex:1;min-width:140px">
  ${button('Trace piece','life-lookup','primary')}</div>
  <p class="hint">Scan the barcode or paste the exact tag. Each business record remains unchanged; this is a read-only trace.</p></section>`+
 (lookupError?`<div class="explain">${esc(lookupError)}</div>`:'')+
 (trace?`<div class="section-title" style="margin:22px 0 10px">${esc(trace.tag)} · ${esc(trace.description)}</div>`+
  location+issues+
  `<div class="splitgrid" style="margin-top:18px"><section><div class="section-title">Linked source records</div>${table(['Record type','Count'],metricRows)}</section>
  <section><div class="section-title">Current book position</div>${table(['Field','Value'],
   Object.entries(trace.current).map(([k,v])=>`<tr><td>${esc(k.replaceAll('_',' '))}</td><td>${esc(v===null?'—':v)}</td></tr>`).join(''))}</section></div>`+
  `<div class="section-title" style="margin:22px 0 10px">Evidence timeline (${trace.timeline.length} events)</div>`+
  table(['UTC','Action','Source voucher','Details'],timeline||'<tr><td colspan="4">No recorded events</td></tr>'):'')+
 `<div class="section-title" style="margin:22px 0 10px">Open integrity exceptions (${exceptions.count})</div>`+
 exceptionsHtml+`<p class="hint">The report lists exceptional states; it does not change inventory or remove discrepancies automatically.</p>`;
}

async function salesReturnsView(){
 const rows=await api('/api/sales/returns');
 const html=rows.map(r=>`<tr><td class="code"><strong>${esc(r.return_no)}</strong></td>
 <td>${esc(r.invoice_no)}</td><td>${esc(r.tags.join(', '))}</td><td>${esc(r.location_name)}</td>
 <td class="stat-n">₹${esc(r.subtotal_inr)}</td><td class="stat-n">₹${esc(r.cost_inr)}</td>
 <td>${esc(r.created_at.slice(0,10))}</td><td>${esc(r.note)}</td></tr>`).join('');
 return header('Sales accountability','Customer returns','Returned items regain their physical stock position with a linked reversing journal.',button('+ Return sold pieces','life-return'))+
 `<div class="explain"><strong>Controlled stock reversal:</strong> Select the original internal sale invoice and scan the tags actually returned. No payment refund is automatically made. Tax-bearing sales require a separately validated statutory process.</div>`+
 table(['Return','Original invoice','Unique tags','Receiving location','Sales reversed','Cost restored','Date','Reason'],
 html||'<tr><td colspan="8">No customer returns posted yet.</td></tr>');
}

function lifecycleReturnForm(){
 const invoices=state.invoices.filter(i=>Number(i.output_tax_inr)===0 && i.lines.length>0);
 if(!invoices.length){alertToast('No eligible untaxed dispatched tags found for return.',true);return;}
 const opts=invoices.map(i=>[i.id,i.invoice_no+' · '+i.customer_name+' · '+i.lines.map(l=>l.tag).join(', ')]);
 const locations=state.locations.filter(l=>l.kind!=='EXTERNAL').map(l=>[l.id,l.name]);
 const inner=`<div class="wide explain">Receive only the unique tags physically handed back, using the <b>original invoice</b>. The ERP validates each tag, reverses sale revenue and book cost, and preserves both source documents. No automatic refund or tax credit note is issued.</div>`+
 formInput('return_no','Unique return reference',{required:true,placeholder:'RET-00001'})+
 formInput('invoice_id','Original sale invoice',{options:opts,required:true})+
 formInput('location_id','Receiving vault / showroom',{options:locations,required:true})+
 `<label class="wide">Returned stock tags (paste or scan, one per line)<textarea name="tags" rows="5" required placeholder="RING-0001&#10;RING-0002"></textarea></label>`+
 formInput('note','Inspection result / reason',{required:true,wide:true,placeholder:'Inspected and matched original tagged piece'})+
 `<p class="hint wide">A returned item may be sold again under a new order, while the first invoice and return remain immutable.</p>`;
 showModal('Receive customer-returned jewellery',formHtml('sales-return',inner,'Post return & reverse journals'));
}

async function lifecycleAction(action){
 if(action==='life-return'){lifecycleReturnForm();return;}
 if(action==='life-lookup'){
  state.lifecycleTag=$('#lifecycle-tag')?.value.trim().toUpperCase()||'';
  await render();return;
 }
 if(action.startsWith('life-trace:')){
  const tag=action.slice('life-trace:'.length);
  if($('#modal').open)$('#modal').close();
  state.lifecycleTag=tag;go('lifecycle');return;
 }
}
document.addEventListener('keydown',async e=>{
 if(e.key==='Enter'&&e.target.id==='lifecycle-tag'){
  e.preventDefault();await lifecycleAction('life-lookup');
 }
});
