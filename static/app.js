/* Original SMD ERP prototype. No external trackers, paid libraries or remote APIs. */
const $ = s => document.querySelector(s);
const state = { view:'dashboard', user:null, items:[], locations:[], parties:[], jobs:[], counts:[], orders:[], diamonds:[], accounts:[], vouchers:[], purchases:[], invoices:[] };
function esc(v) { return String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function alertToast(s, error=false) { const t=$('#toast');t.textContent=s;t.className=error?'error':'';t.style.display='block';clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>t.style.display='none',4200); }
async function api(url,method='GET',data){
  const headers = {'Accept':'application/json'};
  if(data!==undefined) headers['Content-Type']='application/json';
  if(method!=='GET' && state.user?.csrf) headers['X-CSRF-Token']=state.user.csrf;
  const res = await fetch(url,{method,credentials:'same-origin',headers,body:data===undefined?undefined:JSON.stringify(data)});
  let body;try {body=await res.json();} catch {body={detail:res.statusText};}
  if(!res.ok){if(res.status===401 && url!=='/api/login'){state.user=null;showLogin();}throw Error(typeof body.detail==='string'?body.detail:JSON.stringify(body.detail||body));}
  return body;
}
function showLogin(){ $('#login').hidden=false;$('#app-shell').hidden=true; }
function showApp(){ $('#login').hidden=true;$('#app-shell').hidden=false; }
async function init(){
  try{state.user=await api('/api/me');showApp();await refresh();}
  catch{showLogin();}
}
async function refresh(){
  try {
    [state.items,state.parties,state.locations,state.jobs,state.counts,state.orders,state.diamonds,state.accounts,state.vouchers,state.purchases,state.invoices]=await Promise.all([
      api('/api/items'),api('/api/parties'),api('/api/locations'),api('/api/job-bags'),api('/api/stock-counts'),
      api('/api/orders'),api('/api/diamonds'),api('/api/ledger/accounts'),api('/api/ledger/vouchers'),
      api('/api/purchases'),api('/api/sales-invoices')]);
    render();
  } catch(e){alertToast(e.message,true);}
}
function go(view){state.view=view;$('.sidebar').classList.remove('open');$('#nav button.active')?.classList.remove('active');$(`#nav button[data-view="${view}"]`)?.classList.add('active');render();}
function navLabel(){return {dashboard:'Overview',inventory:'Stock Inventory',jobs:'Manufacturing Bags',parties:'Parties & Artisans',locations:'Locations',tarij:'Stock Counting',reports:'Stock Reports',audit:'Movement Audit',orders:'Customer Orders',purchases:'Supplier Purchases',invoices:'Sales Invoices',diamonds:'Diamond Register',ledger:'Voucher Ledger'}[state.view];}
function header(kicker,title,subtitle,buttons=''){return `<div class="page-head"><div><div class="eyebrow">${esc(kicker)}</div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div><div class="head-btns">${buttons}</div></div>`;}
function button(text,action,style='primary',extra=''){return `<button type="button" class="${style}" data-action="${action}" ${extra}>${text}</button>`;}
function statusBadge(s){let c=s==='OWN_STOCK'?'own':(s==='JANGAD_OUT'?'out':(s==='AT_KARIGAR'?'job':(s==='SOLD'?'sold':'')));return `<span class="pill ${c}">${esc(s.replaceAll('_',' '))}</span>`;}
function empty(title,desc){return `<div class="empty"><div class="icon">◇</div><strong>${esc(title)}</strong>${esc(desc)}</div>`;}
function fmt(v,unit=''){return `${Number(v||0).toLocaleString('en-IN',{minimumFractionDigits:4,maximumFractionDigits:4})}${unit?' '+unit:''}`;}
function table(head,body){return `<div class="table-card"><div class="table-wrap"><table><thead><tr>${head.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div></div>`;}
async function render(){
  $('#crumb-label').textContent=navLabel();$('#current-user').textContent=state.user?.username||'Owner';
  const views={dashboard:dashboard,inventory:inventory,jobs:jobs,parties:parties,locations:locations,tarij:tarij,reports:reports,audit:audit,orders:orders,purchases:purchases,invoices:invoices,diamonds:diamonds,ledger:ledger};
  try {$('#content').innerHTML=await views[state.view]();}
  catch(e){$('#content').innerHTML=empty('Unable to load',e.message);}
}
async function dashboard(){
 const d=await api('/api/dashboard');
 const metrics=[['Total stock tags',d.total_items,'All tracked stock units'],['Available in stock',d.items_in_vault,'Own stock custody'],['Jangad outstanding',d.jangad_out,'Issued on approval'],['Reserved stock tags',d.reserved_items,'For confirmed orders']];
 return header('Control centre','Business overview','Daily visibility across precious metals, diamonds and jewellery.',button('+ New stock entry','item'))+
 `<div class="grid4">${metrics.map(x=>`<div class="card metric"><div class="label">${esc(x[0])}</div><div class="value stat-n">${x[1]}</div><div class="foot">${esc(x[2])}</div></div>`).join('')}</div>`+
 `<div class="splitgrid"><section class="card"><div class="section-title">Tracked fine metal <small>Book quantity across custody states</small></div>
 ${['GOLD','SILVER','PLATINUM'].map(m=>`<div class="barline"><div><strong>${m[0]+m.slice(1).toLowerCase()}</strong><br><span>Fine metal inventory</span></div><div class="weight-val">${fmt(d.fine_metal_g[m])} <small>g</small></div></div>`).join('')}
 <div class="barline"><div><strong>Diamonds</strong><br><span>Total recorded stones by carat</span></div><div class="weight-val">${fmt(d.diamond_ct)} <small>ct</small></div></div></section>
 <section class="card"><div class="section-title">Recent stock activity <small>Last ${d.recent.length} movements</small></div>
 ${d.recent.length?d.recent.map(m=>`<div class="barline"><div><strong>${esc(m.tag)}</strong><br><span>${esc(m.action.replaceAll('_',' '))} · ${esc(m.voucher_no)}</span></div><span>${esc(m.created_at.slice(0,10))}</span></div>`).join(''):empty('No movements yet','Your initial stock entries will appear here.')}</section></div>`+
 `<div class="explain" style="margin-top:18px"><strong>Development build:</strong> The current app implements physical stock tracking, not completed accounting, certified tax invoicing or production-grade access management. Use fictional or test data until a production readiness audit is completed.</div>`;
}
async function inventory(){
 const q = $('#inventory-search')?.value?.trim()||'';
 const list = q?state.items.filter(i=>[i.tag,i.sku,i.description].some(s=>s.toLowerCase().includes(q.toLowerCase()))):state.items;
 let body=list.map(i=>`<tr><td><strong class="code">${esc(i.tag)}</strong><div class="muted small">${esc(i.sku)}</div></td><td><strong>${esc(i.description)}</strong><div class="muted small">${esc(i.kind)}</div></td><td>${esc(i.metal)}<br><span class="muted">${esc(i.purity)}% purity</span></td><td class="stat-n">${fmt(i.gross_g)} g</td><td class="stat-n">${fmt(i.fine_g)} g</td><td class="stat-n">${fmt(i.diamond_ct)} ct</td><td>${esc(i.location_code)}</td><td>${statusBadge(i.custody)}${i.reserved_order_id?'<span class="pill out">RESERVED</span>':''}</td><td>${button('View','detail:'+i.id,'outline tiny')}</td></tr>`).join('');
 return header('Inventory master','Stock inventory','Track tagged pieces, bullion, raw materials, diamonds and finished jewellery.',button('+ Add stock','item')+button('Create location','location','outline'))+
 `<div class="explain"><strong>Stock recording:</strong> For mixed jewellery, record separate metal and diamond components to avoid treating stone weight as fine metal. Use unique internal tags. Each entry creates an immutable stock movement.</div>`+
 `<div class="table-card"><div class="table-toolbar"><div><strong>${list.length}</strong> stock units</div><input id="inventory-search" placeholder="Search tag, item or SKU…" value="${esc(q)}" aria-label="Search inventory"/></div>
 <div class="table-wrap"><table><thead><tr>${['Tag / SKU','Item','Metal','Gross','Fine','Diamonds','Location','Custody',''].map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${body||`<tr><td colspan="9">${empty('No stock found','Add stock or change your search query.')}</td></tr>`}</tbody></table></div></div>`;
}
async function jobs(){
 let body=state.jobs.map(j=>`<tr><td><strong class="code">${esc(j.bag_no)}</strong></td><td>${esc(j.item_tag)}</td><td>${esc(j.karigar)}</td><td>${esc(j.process)}</td><td>${statusBadge(j.status==='ISSUED'?'AT_KARIGAR':'OWN_STOCK')}</td><td>${esc(j.created_at.slice(0,10))}</td><td>${j.status==='ISSUED'?button('Receive','receive:'+j.id,'outline tiny'):'Closed'}</td></tr>`).join('');
 return header('Manufacturing operations','Job bags','Issue material to artisans and record production custody in one auditable workflow.',button('+ Issue job bag','job'))+
 `<div class="explain">This first job-bag workflow records custody dispatch and receipt. Department-by-department material consumption, tolerance, loss recovery, labour costing and manufacturing yield will follow in subsequent builds.</div>`+
 table(['Bag','Stock tag','Artisan','Process','Status','Created','Action'],body||`<tr><td colspan="7">${empty('No job bags','Issue an owned stock unit to a registered Karigar to get started.')}</td></tr>`);
}
async function parties(){const body=state.parties.map(p=>`<tr><td><strong>${esc(p.name)}</strong></td><td><span class="tag">${esc(p.kind)}</span></td><td>${esc(p.phone||'—')}</td><td>${esc(p.gstin||'—')}</td><td>${esc(p.created_at.slice(0,10))}</td></tr>`).join('');
 return header('Business master','Parties & artisans','Manage customers, suppliers, brokers and jewellery manufacturing workers.',button('+ Add party','party'))+
 table(['Legal / display name','Role','Contact','GSTIN','Created'],body||`<tr><td colspan="5">${empty('No parties created','Register an artisan, client or supplier.')}</td></tr>`);
}
async function locations(){const body=state.locations.map(l=>`<tr><td><strong>${esc(l.name)}</strong></td><td class="code">${esc(l.code)}</td><td><span class="tag">${esc(l.kind)}</span></td></tr>`).join('');
 return header('Stock infrastructure','Locations','Manage vaults, showrooms, workshops and departments.',button('+ Add location','location'))+
 table(['Location','Code','Kind'],body);
}
async function tarij(){
 const body=state.counts.map(c=>`<tr><td><strong>${esc(c.location_name)}</strong></td><td>${esc(c.started_at.slice(0,16).replace('T',' '))}</td><td>${statusBadge(c.status==='OPEN'?'AT_KARIGAR':'SOLD')}</td><td>${button('Variance','variance:'+c.id,'outline tiny')}${c.status==='OPEN'?button('Scan tags','scan:'+c.id,'outline tiny')+button('Close','closecount:'+c.id,'outline tiny'):''}</td></tr>`).join('');
 return header('Physical stock audit','Tarij & stock counting','Scan barcode tags and compare the physical vault to the book position.',button('+ New stock count','newcount'))+
 `<div class="explain">Variance lists are calculated from tags at the selected location. A stock count does not automatically rewrite inventory records; investigate missing or unexpected items before booking corrective movements.</div>`+
 table(['Location','Started (UTC)','Status','Actions'],body||`<tr><td colspan="4">${empty('No counts yet','Open a vault count and scan your internal stock tags.')}</td></tr>`);
}
async function reports(){
 const [position,data]=await Promise.all([api('/api/reports/stock-position'),api('/api/reports/stock')]);
 const captions={owned_on_site:'Owned · physically on site',owned_jangad_out:'Owned · Jangad out',owned_with_artisan:'Owned · with artisan',third_party_on_site:'Third-party · on site',third_party_elsewhere:'Third-party · off site',sold_dispatched:'Sold / historical'};
 const positionRows=Object.entries(position.positions).map(([key,qty])=>`<tr><td><strong>${captions[key]}</strong></td><td class="stat-n">${qty.tags}</td><td class="stat-n">${qty.pieces}</td><td class="stat-n">${fmt(qty.gross_g)}</td><td class="stat-n">${fmt(qty.gold_fine_g)}</td><td class="stat-n">${fmt(qty.silver_fine_g)}</td><td class="stat-n">${fmt(qty.diamond_ct)}</td><td class="stat-n">${qty.reserved_tags}</td></tr>`).join('');
 const exceptionInfo=position.anomalies.length?`<div class="explain"><strong>Stock position exceptions (${position.anomalies.length}):</strong> ${position.anomalies.map(a=>esc(a.tag)+' · '+esc(a.problem)).join(' | ')}</div>`:'<div class="explain">No custody/location inconsistencies were found in the current item states.</div>';
 const body=data.map(r=>`<tr><td>${esc(r.location)}</td><td>${esc(r.kind)}</td><td>${esc(r.metal)}</td><td>${statusBadge(r.custody)}</td><td>${r.pieces}</td><td class="stat-n">${fmt(r.gross_g)}</td><td class="stat-n">${fmt(r.fine_g)}</td><td class="stat-n">${fmt(r.diamond_ct)}</td></tr>`).join('');
 return header('Stock reporting','Ownership & physical stock','Physical possession, legal ownership and historical sales are shown separately. No unverified market valuation is applied.')+
 `<div class="section-title" style="margin:20px 0 10px">Inventory custody & ownership matrix</div>`+
 table(['Position','Tags','Pieces','Gross g','Gold fine g','Silver fine g','Diamond ct','Reserved'],positionRows)+exceptionInfo+
 `<div class="section-title" style="margin:20px 0 10px">Stock by location and type</div>`+
 table(['Location','Stock type','Metal','Custody','Pieces','Gross g','Fine g','Diamond ct'],body||`<tr><td colspan="8">${empty('No stock data','Create stock items to build a book-stock report.')}</td></tr>`);
}
async function audit(){const data=await api('/api/movements');const body=data.map(m=>`<tr><td>${esc(m.created_at.replace('T',' ').slice(0,19))}</td><td><strong>${esc(m.tag)}</strong></td><td><span class="tag">${esc(m.action)}</span></td><td class="code">${esc(m.voucher_no)}</td><td>${esc(m.actor)}</td><td>${esc(m.note)}</td></tr>`).join('');
 return header('Traceability','Movement audit trail','Chronological, append-only record of stock receipt, transfers, splits and job work.')+
 table(['Timestamp (UTC)','Stock tag','Action','Voucher','User','Notes'],body||`<tr><td colspan="6">${empty('No movements','Actions will appear in the audit trail.')}</td></tr>`);
}
async function orders(){
 const rows=state.orders.map(o=>`<tr><td><strong class="code">${esc(o.order_no)}</strong><div class="muted small">${esc(o.created_at.slice(0,10))}</div></td>
 <td>${esc(o.customer_name)}</td><td>${esc(o.lines.map(l=>l.tag).join(', '))}</td><td>${o.lines.length}</td>
 <td>₹${Number(o.total_quoted_inr).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td>${statusBadge(o.fulfillment_status)}</td>
 <td>${o.status==='DRAFT'?button('Confirm & reserve','confirmorder:'+o.id,'outline tiny'):''}${o.fulfillment_status==='CONFIRMED'?button('Dispatch & post','dispatch:'+o.id,'outline tiny'):''}${!o.invoice_no&&o.status!=='CANCELLED'?button('Cancel','cancelorder:'+o.id,'outline tiny'):''}</td></tr>`).join('');
 return header('Sales management','Customer orders & reservations','Quote and reserve tagged stock; dispatch posts a draft invoice record and balanced INR journal.',button('+ New order','order'))+
 `<div class="explain"><strong>Reservation protection:</strong> Confirmed orders lock the referenced stock tags against transfer, metal splitting and job-bag issue. Cancel releases unfulfilled holds. Dispatch requires source purchase cost and posts stock, receivable, revenue and COGS entries atomically. Tax amounts are manually supplied, not GST-validated invoices.</div>`+
 table(['Order','Customer','Tagged items','Tags','Quoted INR','State','Actions'],rows||`<tr><td colspan="7">${empty('No orders yet','Create an order with one or more tagged stock items.')}</td></tr>`);
}
async function diamonds(){
 const rows=state.diamonds.map(d=>`<tr><td><strong class="code">${esc(d.tag)}</strong><div class="muted small">${esc(d.description)}</div></td>
 <td class="stat-n">${fmt(d.diamond_ct)} ct</td><td>${esc([d.shape,d.color,d.clarity].filter(Boolean).join(' / ')||'Not graded')}</td>
 <td>${esc([d.lab,d.certificate_no].filter(Boolean).join(' # ')||'Not recorded')}</td><td>${statusBadge(d.custody)}${d.reserved_order_id?' · Reserved':''}</td>
 <td>${button('Record grading','diamond:'+d.id,'outline tiny')}</td></tr>`).join('');
 return header('Stones master','Loose diamond register','Track carats, grading and laboratory certificate references for diamond stock.',button('+ Add loose diamond','item'))+
 `<div class="explain">Certificate numbers are user-recorded and are <strong>not externally verified</strong>. For diamonds mounted into jewellery, record each stone in the jewellery components instead.</div>`+
 table(['Stock tag','Carats','Shape / colour / clarity','Lab / certificate','Custody','Action'],rows||`<tr><td colspan="6">${empty('No diamonds recorded','Register a loose diamond item first.')}</td></tr>`);
}
async function ledger(){
 const accounts=state.accounts.map(a=>`<tr><td class="code"><strong>${esc(a.code)}</strong></td><td>${esc(a.name)}</td><td>${esc(a.type)}</td><td>${esc(a.unit)}</td><td class="stat-n">${esc(a.net_debit_balance)}</td></tr>`).join('');
 const vouchers=state.vouchers.map(v=>`<tr><td class="code"><strong>${esc(v.voucher_no)}</strong></td><td>${esc(v.description)}</td><td>${esc(v.posted_at.slice(0,10))}</td><td>${esc(v.lines.map(l=>l.code+' '+l.side+' '+l.amount+' '+l.unit).join(' | '))}</td></tr>`).join('');
 return header('Finance nucleus','Accounting journals','Create unit-specific ledger accounts and post permanently balanced vouchers.',button('+ Account','account')+button('+ Journal voucher','voucher','outline'))+
 `<div class="explain"><strong>Independent prototype ledger:</strong> Monetary INR and fine metal units must each balance separately. Purchase receipts and sales dispatch now automatically post to INR accounts. Tax entered is not automatically checked against GST rules.</div>`+
 `<div class="section-title" style="margin:20px 0 10px">Chart of accounts</div>`+table(['Code','Account','Type','Unit','Net debit balance'],accounts||`<tr><td colspan="5">${empty('No accounts','Create two accounts in the same unit to post a voucher.')}</td></tr>`)+
 `<div class="section-title" style="margin:22px 0 10px">Posted vouchers</div>`+table(['Voucher','Narration','Date','Balanced debit & credit lines'],vouchers||`<tr><td colspan="4">${empty('No vouchers yet','Posted journals are immutable; corrections require new reversing vouchers.')}</td></tr>`);
}

async function purchases(){
 const rows=state.purchases.map(p=>`<tr><td class="code"><strong>${esc(p.receipt_no)}</strong></td><td>${esc(p.supplier_name)}</td>
 <td>${esc(p.tag)}</td><td>${esc(p.description)}</td><td class="stat-n">₹${esc(p.net_cost_inr)}</td>
 <td class="stat-n">₹${esc(p.input_tax_inr)}</td><td>${esc(p.received_at.slice(0,10))}</td></tr>`).join('');
 return header('Procurement','Supplier purchases','Receive newly tagged stock and post inventory, input tax and supplier payable together.',button('+ Receive purchase','purchase'))+
 `<div class="explain">Each v0.3 receipt records one new tagged item. Financial accounts must be configured first. Rates and GST eligibility must be checked by the operator.</div>`+
 table(['Receipt','Supplier','Tag','Description','Net cost INR','Tax INR','Received'],rows||`<tr><td colspan="7">${empty('No purchase receipts','Create the required INR chart of accounts and receive stock.')}</td></tr>`);
}
async function invoices(){
 const rows=state.invoices.map(i=>`<tr><td class="code"><strong>${esc(i.invoice_no)}</strong></td><td>${esc(i.customer_name)}</td><td>${esc(i.order_no)}</td><td>${esc(i.lines.map(l=>l.tag).join(', '))}</td>
 <td class="stat-n">₹${esc(i.subtotal_inr)}</td><td class="stat-n">₹${esc(i.output_tax_inr)}</td>
 <td class="stat-n">₹${esc(i.cost_inr)}</td><td>${esc(i.dispatched_at.slice(0,10))}</td></tr>`).join('');
 return header('Sales desk','Dispatched invoices','Read-only source dispatch records with linked accounting vouchers.')+
 `<div class="explain">Development invoice records are not statutory GST tax invoices and have not been sent to the government e-invoicing system. No automatic refunds/returns yet.</div>`+
 table(['Invoice','Customer','Order','Tags','Net INR','Tax INR','COGS INR','Posted'],rows||`<tr><td colspan="8">${empty('No dispatches','Confirm a priced customer order and dispatch it.')}</td></tr>`);
}
function formInput(name,label,opts={}){
 let value=opts.value??'';
 let input=opts.options?`<select name="${name}" ${opts.required?'required':''}>${opts.options.map(o=>`<option value="${esc(Array.isArray(o)?o[0]:o)}">${esc(Array.isArray(o)?o[1]:o)}</option>`).join('')}</select>`:
 `<input name="${name}" type="${opts.type||'text'}" ${opts.placeholder?`placeholder="${esc(opts.placeholder)}"`:''} value="${esc(value)}" ${opts.required?'required':''}>`;
 return `<label class="${opts.wide?'wide':''}">${esc(label)}${input}${opts.hint?`<small>${esc(opts.hint)}</small>`:''}</label>`;
}
const selectParties=(kind=null)=>state.parties.filter(p=>!kind||p.kind===kind).map(p=>[p.id,p.name+' ('+p.kind+')']);
const selectItems=()=>state.items.filter(i=>i.custody==='OWN_STOCK'&&i.ownership==='OWNED').map(i=>[i.id,i.tag+' · '+i.description]);
const selectLocations=()=>state.locations.map(l=>[l.id,l.name+' ('+l.code+')']);
function compRow(kind){
  const dia=kind==='DIAMOND';
  return `<div class="component-row"><div class="row" style="justify-content:space-between;margin-bottom:12px"><b>${dia?'Diamond component':'Metal component'}</b>${button('Remove','rmcomponent','outline tiny')}</div>
  <input type="hidden" name="component_type" value="${kind}"><div class="formgrid">
  ${formInput('component_description','Description',{required:true,value:dia?'Diamond stones':'Gold component'})}
  ${dia?formInput('component_carats','Carats',{required:true,value:'0.0000'}):formInput('component_gross_g','Gross metal (g)',{required:true,value:'0.0000'})}
  ${dia?formInput('component_pieces','Stone count',{value:'1',type:'number'}):formInput('component_metal','Metal',{options:['GOLD','SILVER','PLATINUM']})}
  ${dia?formInput('component_shape','Shape'):formInput('component_purity','Purity (%)',{value:'91.6000'})}
  ${dia?formInput('component_color','Colour / grade'):''}
  ${dia?formInput('component_clarity','Clarity'):''}
  ${dia?formInput('component_certificate','Certificate ID',{wide:true}):''}
  </div></div>`;
}
function extractComponents(form){
  return Array.from(form.querySelectorAll('.component-row')).map(row=>{
    const v=name=>row.querySelector(`[name="${name}"]`)?.value||'';
    if(v('component_type')==='METAL')return {type:'METAL',description:v('component_description'),metal:v('component_metal'),purity:v('component_purity'),gross_g:v('component_gross_g'),pieces:1};
    return {type:'DIAMOND',description:v('component_description'),carats:v('component_carats'),pieces:Number(v('component_pieces')),shape:v('component_shape'),color:v('component_color'),clarity:v('component_clarity'),certificate_no:v('component_certificate')};
  });
}
function showModal(title,content){$('#modal-title').textContent=title;$('#modal-body').innerHTML=content;if(!$('#modal').open)$('#modal').showModal();}
function formHtml(action,inner,submit='Save'){return `<form id="action-form" data-submit="${action}"><div class="formgrid">${inner}</div><div class="form-footer"><button type="button" class="outline" data-action="dismiss">Cancel</button><button class="primary" type="submit">${esc(submit)}</button></div></form>`;}
function openForm(action){
 let title='',inner='',submit='Save';
 if(action==='party'){title='New party';inner=formInput('name','Party name',{required:true})+formInput('kind','Party type',{options:['CUSTOMER','SUPPLIER','KARIGAR','BROKER','OTHER']})+formInput('phone','Phone number')+formInput('gstin','GSTIN (optional)');}
 if(action==='location'){title='New location';inner=formInput('code','Location code',{required:true,placeholder:'SHOP-02'})+formInput('name','Location name',{required:true})+formInput('kind','Location type',{options:['VAULT','SHOWROOM','DEPARTMENT','EXTERNAL']});}
 if(action==='item'){
  title='Record new stock unit';submit='Create stock entry';inner=
  formInput('tag','Unique stock tag',{required:true,placeholder:'SMD-G-00001'})+
  formInput('sku','Product / style code',{required:true,placeholder:'GOLD-RING-22K'})+
  formInput('description','Item description',{required:true,wide:true,placeholder:'22K gold ring with diamonds'})+
  formInput('kind','Stock classification',{options:['BULLION','LOOSE_METAL','JEWELLERY','DIAMOND','GEMSTONE','OTHER']})+
  formInput('metal','Primary metal',{options:['GOLD','SILVER','PLATINUM','NONE']})+
  formInput('purity','Metal purity (%)',{value:'91.6000',hint:'Use 0 for non-metal or mixed-metal jewellery'})+
  formInput('gross_g','Gross weight (g)',{value:'0',hint:'For jewellery, the complete finished gross weight'})+
  formInput('diamond_ct','Total diamond carats',{value:'0'})+
  formInput('pieces','Number of pieces',{value:'1',type:'number'})+
  formInput('location_id','Current location',{options:selectLocations()})+
  formInput('ownership','Ownership',{options:['OWNED','THIRD_PARTY']})+
  formInput('custody','Custody',{options:['OWN_STOCK','JANGAD_IN','CLIENT_SAFE_CUSTODY']})+
  formInput('custodian_party_id','Custodian / owner party',{options:[['','No assigned party'],...selectParties()]})+
  `<div class="wide component-editor"><div class="section-title">Jewellery components <small>Optional for single-material items</small></div>
    <p class="hint">Build a detailed item with one line for each metal, diamond or gemstone component. Fine metal is computed only from metal component weights. Diamond carats must match the total above.</p>
    <div id="component-list"></div>
    <div class="row">${button('+ Metal component','addcompmetal','outline tiny')}${button('+ Diamond component','addcompdiamond','outline tiny')}</div>
  </div>`;
 }
 if(action==='purchase'){
  title='Receive supplier purchase';submit='Receive stock & post journal';
  const acc=kind=>state.accounts.filter(a=>a.unit==='INR'&&a.type===kind).map(a=>[a.id,a.code+' · '+a.name]);
  inner=formInput('receipt_no','Goods receipt number',{required:true,placeholder:'GRN-0001'})+
    formInput('supplier_id','Supplier',{required:true,options:selectParties('SUPPLIER')})+
    formInput('supplier_invoice_no','Supplier invoice reference')+
    formInput('tag','New unique stock tag',{required:true,placeholder:'SMD-G-00231'})+
    formInput('sku','SKU / style',{required:true,placeholder:'GOLD-995-100G'})+
    formInput('description','Stock description',{required:true,wide:true})+
    formInput('kind','Stock kind',{options:['BULLION','LOOSE_METAL','JEWELLERY','DIAMOND','GEMSTONE','OTHER']})+
    formInput('metal','Metal',{options:['GOLD','SILVER','PLATINUM','NONE']})+
    formInput('purity','Purity (%)',{value:'99.5000'})+
    formInput('gross_g','Gross grams',{value:'0',required:true})+
    formInput('diamond_ct','Diamond carats',{value:'0'})+
    formInput('pieces','Pieces',{value:'1',type:'number'})+
    formInput('location_id','Receiving location',{options:state.locations.filter(l=>l.kind!=='EXTERNAL').map(l=>[l.id,l.name])})+
    `<div class="wide component-editor"><div class="section-title">Composite jewellery components</div><div id="component-list"></div>
     <div class="row">${button('+ Metal component','addcompmetal','outline tiny')}${button('+ Diamond component','addcompdiamond','outline tiny')}</div></div>`+
    formInput('net_cost_inr','Net purchase cost (INR)',{required:true,placeholder:'100000.00'})+
    formInput('input_tax_inr','Manual input tax (INR)',{value:'0'})+
    formInput('inventory_account_id','INR inventory asset account',{required:true,options:acc('ASSET')})+
    formInput('payable_account_id','INR supplier payable account',{required:true,options:acc('LIABILITY')})+
    formInput('input_tax_account_id','INR input-tax asset account (if tax > 0)',{options:[['','Not applicable'],...acc('ASSET')]});
 }
 if(action.startsWith('dispatch:')){
  const id=action.split(':')[1],o=state.orders.find(x=>x.id===id);if(!o)return;
  title='Dispatch & post · '+o.order_no;submit='Post dispatch (irreversible)';
  const acc=kind=>state.accounts.filter(a=>a.unit==='INR'&&a.type===kind).map(a=>[a.id,a.code+' · '+a.name]);
  inner=`<div class="wide explain">${esc(o.lines.map(l=>l.tag).join(', '))} · Net quoted INR ${esc(o.total_quoted_inr)}. Every stock tag must have a source purchase cost.</div>`+
  formInput('invoice_no','Invoice reference',{required:true,placeholder:'INV-00001'})+
  formInput('receivable_account_id','Customer receivable (INR asset)',{required:true,options:acc('ASSET')})+
  formInput('sales_account_id','Sales revenue account',{required:true,options:acc('REVENUE')})+
  formInput('cogs_account_id','Cost of goods sold account',{required:true,options:acc('EXPENSE')})+
  formInput('output_tax_inr','Manually verified tax INR',{value:'0'})+
  formInput('output_tax_account_id','Output tax liability (if tax > 0)',{options:[['','No tax'],...acc('LIABILITY')]})+
  formInput('note','Dispatch notes',{wide:true});
 }
 if(action==='job'){
  title='Issue manufacturing job bag';submit='Issue to artisan';inner=formInput('bag_no','Unique job bag number',{required:true,placeholder:'JB-000001'})+
  formInput('item_id','Stock item',{options:selectItems()})+formInput('party_id','Karigar / artisan',{options:selectParties('KARIGAR')})+
  formInput('process','Manufacturing process',{required:true,placeholder:'Stone setting / polishing'})+
  formInput('note','Instructions',{wide:true});
 }
 if(action==='order'){
  title='Draft customer order';submit='Create draft order';
  const options=state.items.filter(i=>i.custody==='OWN_STOCK'&&i.ownership==='OWNED').map(i=>`<option value="${esc(i.id)}">${esc(i.tag+' · '+i.description)}</option>`).join('');
  inner=formInput('order_no','Unique order number',{required:true,placeholder:'SO-00001'})+
    formInput('customer_id','Customer',{required:true,options:selectParties('CUSTOMER')})+
    `<label class="wide">Select stock tags (Ctrl / Cmd to choose multiple)<select name="item_ids" size="8" multiple required>${options}</select><small>Every selected stock tag is reserved as a whole; partial piece quantities are not supported yet.</small></label>`+
    formInput('quoted_inr','Quoted INR per selected tag',{value:'0',hint:'0 for rate pending; this is not a tax invoice'})+
    formInput('note','Order notes',{wide:true});
 }
 if(action==='account'){
  title='New accounting account';inner=formInput('code','Account code',{required:true,placeholder:'BANK-001'})+
    formInput('name','Account name',{required:true,placeholder:'Bank current account'})+
    formInput('type','Account type',{options:['ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE']})+
    formInput('unit','Account denomination',{options:['INR','GOLD_FINE_G','SILVER_FINE_G','PLATINUM_FINE_G','DIAMOND_CT']});
 }
 if(action==='voucher'){
  title='Post balanced journal voucher';submit='Post immutable voucher';
  const opts=state.accounts.map(a=>[a.id,a.code+' · '+a.name+' ('+a.unit+')']);
  inner=formInput('voucher_no','Voucher number',{required:true,placeholder:'JV-00001'})+
    formInput('description','Narration',{required:true,wide:true})+
    formInput('debit_account_id','Debit account',{options:opts,required:true})+
    formInput('debit_amount','Debit amount',{required:true,value:'0'})+
    formInput('credit_account_id','Credit account',{options:opts,required:true})+
    formInput('credit_amount','Credit amount',{required:true,value:'0'});
 }
 if(action.startsWith('diamond:')){
  const id=action.split(':')[1];const i=state.items.find(x=>x.id===id);if(!i)return;
  title='Diamond grading · '+i.tag;submit='Save recorded profile';
  const d=state.diamonds.find(x=>x.id===id)||{};
  inner=formInput('shape','Shape',{required:true,value:d.shape||'ROUND'})+
    formInput('color','Colour grade',{required:true,value:d.color||'D'})+
    formInput('clarity','Clarity',{required:true,value:d.clarity||'VS1'})+
    formInput('cut_grade','Cut',{value:d.cut_grade||''})+
    formInput('lab','Certificate issuing laboratory',{value:d.lab||''})+
    formInput('certificate_no','Certificate number',{value:d.certificate_no||''})+
    formInput('fluorescence','Fluorescence',{value:d.fluorescence||''})+
    formInput('treatment','Treatment disclosure',{value:d.treatment||''})+
    formInput('provenance','Provenance / purchase reference',{wide:true,value:d.provenance||''});
 }
 if(action==='newcount'){title='Open physical stock count';inner=formInput('location_id','Location to count',{options:selectLocations()});submit='Start count';}
 if(!title)return;
 showModal(title,formHtml(action,inner,submit));
}
function openDetail(id){
 const i=state.items.find(x=>x.id===id);if(!i)return;
 const entries=[['Tag',i.tag],['Description',i.description],['Kind / SKU',i.kind+' / '+i.sku],['Metal / purity',i.metal+' / '+i.purity+'%'],['Gross weight',fmt(i.gross_g)+' g'],['Fine metal',fmt(i.fine_g)+' g'],['Diamond carats',fmt(i.diamond_ct)+' ct'],['Location',i.location_code],['Custody',i.custody],['Ownership',i.ownership],['Custodian',i.custodian_name||'—']];
 const btns=[button('Transfer / Jangad','transfer:'+i.id,'outline'),button('Cut / split','split:'+i.id,'outline'),...(i.kind==='DIAMOND'?[button('Diamond profile','diamond:'+i.id,'outline')]:[])];
 showModal('Stock tag · '+i.tag,`<div class="detail">${entries.map(x=>`<div><b>${esc(x[0])}</b><span>${esc(x[1])}</span></div>`).join('')}</div><div class="form-footer">${btns.join('')}</div><p class="hint">Inventory history is not editable. Corrections must be recorded as new audited movements.</p>`);
}
function openTransfer(id){let i=state.items.find(x=>x.id===id);if(!i)return;showModal('Transfer · '+i.tag,formHtml('transfer:'+id,
  formInput('location_id','New location',{options:selectLocations()})+
  formInput('custody','New custody',{options:['OWN_STOCK','JANGAD_OUT','JANGAD_IN','CLIENT_SAFE_CUSTODY']})+
  formInput('party_id','Custodian party',{options:[['','No party'],...selectParties()]})+
  formInput('voucher_no','Voucher number',{required:true,placeholder:'JNG-OUT-001'})+
  formInput('note','Movement remarks',{wide:true}),'Post transfer'));}
function openSplit(id){let i=state.items.find(x=>x.id===id);if(!i)return;showModal('Split metal · '+i.tag,formHtml('split:'+id,
  `<div class="wide explain">Parent available: <strong>${fmt(i.gross_g)} g</strong> / fine: <strong>${fmt(i.fine_g)} g</strong>. Quantity will be conserved across both stock tags.</div>`+
  formInput('child_tag','New child tag',{required:true,placeholder:i.tag+'-A'})+
  formInput('child_gross_g','Gross weight to split (g)',{required:true,placeholder:'10.5000'})+
  formInput('voucher_no','Split voucher',{required:true,placeholder:'CUT-001'})+
  formInput('note','Notes',{wide:true}),'Post split'));}
async function submitForm(e){
 if(e.target.id!=='action-form')return;e.preventDefault();
 const form=e.target,action=form.dataset.submit;
 const fd=new FormData(form),data=Object.fromEntries(fd.entries());
 let endpoint='',method='POST',body=data;
 try{
  if(action==='party')endpoint='/api/parties';
  else if(action==='location')endpoint='/api/locations';
  else if(action==='item'){
   endpoint='/api/items';body={...data,pieces:Number(data.pieces||1),
     custodian_party_id:data.custodian_party_id||null,components:extractComponents(form)};
  }
  else if(action==='purchase'){
   endpoint='/api/purchases';
   const keys=['tag','sku','description','kind','metal','purity','gross_g','diamond_ct','pieces','location_id'];
   const item=Object.fromEntries(keys.map(k=>[k,data[k]]));
   item.pieces=Number(item.pieces||1);item.custody='OWN_STOCK';item.ownership='OWNED';
   item.components=extractComponents(form);
   body={receipt_no:data.receipt_no,supplier_id:data.supplier_id,
     supplier_invoice_no:data.supplier_invoice_no,item,
     net_cost_inr:data.net_cost_inr,input_tax_inr:data.input_tax_inr,
     inventory_account_id:data.inventory_account_id,payable_account_id:data.payable_account_id,
     input_tax_account_id:data.input_tax_account_id||null};
  }
  else if(action==='job')endpoint='/api/job-bags';
  else if(action==='order'){
   endpoint='/api/orders';
   const ids=fd.getAll('item_ids');
   if(!ids.length)throw Error('Select one or more stock tags');
   body={order_no:data.order_no,customer_id:data.customer_id,note:data.note,
         lines:ids.map(id=>({item_id:id,quoted_inr:data.quoted_inr}))};
  }
  else if(action==='account')endpoint='/api/ledger/accounts';
  else if(action==='voucher'){
   endpoint='/api/ledger/vouchers';
   body={voucher_no:data.voucher_no,description:data.description,
     lines:[{account_id:data.debit_account_id,side:'DR',amount:data.debit_amount},
            {account_id:data.credit_account_id,side:'CR',amount:data.credit_amount}]};
  }
  else if(action.startsWith('diamond:')){
   endpoint='/api/items/'+action.split(':')[1]+'/diamond-profile';method='PUT';
  }
  else if(action.startsWith('dispatch:')){
   const orderId=action.split(':')[1];
   if(!confirm('This permanently dispatches and sells the tagged items, and posts the journal. Continue?'))return;
   endpoint='/api/orders/'+orderId+'/dispatch';
   body={...data,output_tax_account_id:data.output_tax_account_id||null};
  }
  else if(action==='newcount')endpoint='/api/stock-counts';
  else if(action.startsWith('transfer:')){
   endpoint='/api/items/'+action.split(':')[1]+'/transfer';body={...data,party_id:data.party_id||null};
  }
  else if(action.startsWith('split:'))endpoint='/api/items/'+action.split(':')[1]+'/split';
  else return;
  await api(endpoint,method,body);$('#modal').close();
  alertToast('Saved and recorded successfully.');await refresh();
 }catch(err){alertToast(err.message,true);}
}
async function actionClick(action){
 if(['party','location','item','purchase','job','newcount','order','account','voucher'].includes(action)||action.startsWith('diamond:')||action.startsWith('dispatch:')){openForm(action);return;}
 if(action==='dismiss'){$('#modal').close();return;}
 if(action.startsWith('detail:')){openDetail(action.split(':')[1]);return;}
 if(action.startsWith('transfer:')){openTransfer(action.split(':')[1]);return;}
 if(action.startsWith('split:')){openSplit(action.split(':')[1]);return;}
 if(action.startsWith('confirmorder:')){
  if(!confirm('Confirm order and reserve every tagged stock item?'))return;
  try{await api('/api/orders/'+action.split(':')[1]+'/confirm','POST');alertToast('Order confirmed; stock tags reserved.');await refresh();}
  catch(e){alertToast(e.message,true);}return;
 }
 if(action.startsWith('cancelorder:')){
  if(!confirm('Cancel order and release its stock reservations?'))return;
  try{await api('/api/orders/'+action.split(':')[1]+'/cancel','POST');alertToast('Order cancelled and reservations released.');await refresh();}
  catch(e){alertToast(e.message,true);}return;
 }
 if(action.startsWith('receive:')){
  const id=action.split(':')[1];if(!confirm('Confirm finished job goods are physically received? No weight changes are posted.'))return;
  try{await api('/api/job-bags/'+id+'/receive','POST',{note:'Goods received back into stock'});alertToast('Job bag received.');await refresh();}catch(e){alertToast(e.message,true);}return;
 }
 if(action.startsWith('scan:')){const id=action.split(':')[1];showModal('Scan internal stock tags',formHtml('scan:'+id,
  formInput('tag','Tag / barcode',{required:true,placeholder:'SMD-G-00001',wide:true}), 'Record scan'));return;}
 if(action.startsWith('variance:')){const id=action.split(':')[1];try{const d=await api('/api/stock-counts/'+id+'/variance');showModal('Stock count variance',
  `<div class="grid4" style="grid-template-columns:1fr 1fr"><div class="card"><div class="muted small">Expected</div><h2>${d.expected}</h2></div><div class="card"><div class="muted small">Scanned</div><h2>${d.scanned}</h2></div></div>
  <h3 style="margin-top:22px">Missing from physical count (${d.missing.length})</h3><div class="card">${d.missing.length?d.missing.map(esc).join(', '):'No missing tags'}</div>
  <h3 style="margin-top:22px">Unexpected / ghost tags (${d.unexpected.length})</h3><div class="card">${d.unexpected.length?d.unexpected.map(esc).join(', '):'No unexpected tags'}</div>
  <p class="hint" style="margin-top:15px">This is a count comparison, not a proof of correct metal weight or stock ownership.</p>`);}catch(e){alertToast(e.message,true);}return;}
 if(action.startsWith('closecount:')){const id=action.split(':')[1];if(!confirm('Close this stock count? Further scans will be blocked.'))return;try{await api('/api/stock-counts/'+id+'/close','POST');alertToast('Count closed.');await refresh();}catch(e){alertToast(e.message,true);}}
}
document.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-action]');if(!btn)return;
 if(btn.dataset.action==='addcompmetal'){document.querySelector('#component-list').insertAdjacentHTML('beforeend',compRow('METAL'));return;}
 if(btn.dataset.action==='addcompdiamond'){document.querySelector('#component-list').insertAdjacentHTML('beforeend',compRow('DIAMOND'));return;}
 if(btn.dataset.action==='rmcomponent'){btn.closest('.component-row').remove();return;}
 await actionClick(btn.dataset.action);
});
document.addEventListener('submit',async e=>{
 if(e.target.id==='login-form'){
  e.preventDefault();const data=Object.fromEntries(new FormData(e.target).entries());$('#login-error').textContent='';
  try{state.user=await api('/api/login','POST',data);showApp();await refresh();}
  catch(err){$('#login-error').textContent=err.message;}
 } else if(e.target.id==='action-form'){
  if(e.target.dataset.submit.startsWith('scan:')){
   e.preventDefault();const id=e.target.dataset.submit.split(':')[1];try{const tag=new FormData(e.target).get('tag');await api('/api/stock-counts/'+id+'/scan','POST',{tag});e.target.reset();e.target.querySelector('input[name="tag"]').focus();alertToast('Scan recorded: '+tag);}catch(err){alertToast(err.message,true);}
  }else{await submitForm(e);}
 }
});
$('#nav').addEventListener('click',e=>{const b=e.target.closest('button[data-view]');if(b)go(b.dataset.view);});
$('#close-modal').addEventListener('click',()=>$('#modal').close());
$('#mobile-menu').addEventListener('click',()=>$('.sidebar').classList.toggle('open'));
$('#logout').addEventListener('click',async()=>{try{await api('/api/logout','POST');}catch{}state.user=null;showLogin();});
document.addEventListener('input',e=>{
 if(e.target.id==='inventory-search'){
  let v=e.target.value.toLowerCase();$('#content tbody').querySelectorAll('tr').forEach(r=>{r.hidden=!r.textContent.toLowerCase().includes(v);});
 }
});
init();
