/* Original SMD ERP prototype. No external trackers, paid libraries or remote APIs. */
const $ = s => document.querySelector(s);
function newInventoryFilters(){return {q:'',kind:'',metal:'',custody:'',location_id:'',party_id:'',sort_by:'newest',sort_dir:'desc',limit:50,offset:0,purity_grade_filter:'',metal_colour:'',metal_form:'',jewellery_style:'',stone_shape:'',stone_colour:'',stone_clarity:'',stone_origin:'',stone_cut:'',work_stage:'',jewellery_type:'',min_gross_g:'',max_gross_g:'',min_diamond_ct:'',max_diamond_ct:''};}
const state = { view:'inventory-home', user:null, items:[], locations:[], parties:[], jobs:[], counts:[], orders:[], diamonds:[], accounts:[], vouchers:[], purchases:[], invoices:[], invFilter:newInventoryFilters(),currentPageTags:[],bulkReady:null,custodyParty:'',custodyOffset:0,custodySelection:[],lifecycleTag:'' };
// Only two primary navigation destinations; specialist workflows live within them.
const INVENTORY_PAGES=new Set(['inventory','diamonds','issue','custody','tarij','reconciliation','lifecycle','audit','hardware','locations','jobs','production','reports']);
const ACCOUNTING_PAGES=new Set(['purchases','orders','invoices','returns','ledger','settlements','parties']);
function workspaceForView(view){
 if(view==='inventory-home'||view==='dashboard'||INVENTORY_PAGES.has(view))return 'inventory-home';
 if(view==='accounting-home'||ACCOUNTING_PAGES.has(view))return 'accounting-home';
 throw new Error('Unknown workspace destination: '+view);
}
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
    invalidateStockSummary();
    render();
  } catch(e){alertToast(e.message,true);}
}
function go(view){
 // The home stock desk never carries over restrictions hidden in the detailed register.
 if(view==='inventory-home'){
  state.invFilter=newInventoryFilters();
  invalidateStockSummary();
 }
 if(state.view==='hardware'&&view!=='hardware'&&typeof hardwareStopDevices==='function')hardwareStopDevices();
 state.view=view;
 $('.sidebar').classList.remove('open');$('#mobile-menu').setAttribute('aria-expanded','false');
 $('#nav button.active')?.classList.remove('active');$('#nav button[aria-current=page]')?.removeAttribute('aria-current');
 const link=$(`#nav button[data-view="${workspaceForView(view)}"]`);
 link?.classList.add('active');link?.setAttribute('aria-current','page');
 window.scrollTo({top:0,behavior:'auto'});
 // The dashboard workflow button is removed by navigation; focus the new heading.
 // Only real navigation moves focus. In-place inventory renders keep their input.
 return render().then(rendered=>{
  if(!rendered||state.view!==view)return;
  const heading=$('#content h1');
  if(heading){heading.setAttribute('tabindex','-1');heading.focus({preventScroll:true});}
 });
}
function navLabel(){return {'inventory-home':'Inventory Management','accounting-home':'Accounting',dashboard:'Inventory Management',inventory:'Stock register & item details',issue:'Issue pieces to parties',jobs:'Artisan job bags',custody:'Jangad / custody management',parties:'People & businesses',locations:'Vaults & locations',tarij:'Count physical stock',reports:'Imports & reports',audit:'Movement history',orders:'Customer orders',purchases:'Receive purchases',invoices:'Sales records',diamonds:'Diamond register',ledger:'Accounts & journals',hardware:'Scan, weigh & print',production:'Production stages',reconciliation:'Resolve discrepancies',settlements:'Payments & receipts',lifecycle:'Piece history',returns:'Customer returns'}[state.view];}
function header(kicker,title,subtitle,buttons=''){return `<div class="page-head"><div><div class="eyebrow">${esc(kicker)}</div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div><div class="head-btns">${buttons}</div></div>`;}
function button(text,action,style='primary',extra=''){return `<button type="button" class="${style}" data-action="${action}" ${extra}>${text}</button>`;}
function statusBadge(s){
 const label={OWN_STOCK:'At SMD',JANGAD_OUT:'With recipient',JANGAD_IN:'Received on approval',AT_KARIGAR:'With artisan',CLIENT_SAFE_CUSTODY:'Held for client',SOLD:'Sold',CONFIRMED:'Reserved',DRAFT:'Draft',CANCELLED:'Cancelled',RECEIVED:'Received'};
 let c=s==='OWN_STOCK'?'own':(s==='JANGAD_OUT'?'out':(s==='AT_KARIGAR'?'job':(s==='SOLD'?'sold':'')));
 return `<span class="pill ${c}">${esc(label[s]||String(s).replaceAll('_',' '))}</span>`;
}
function empty(title,desc){return `<div class="empty"><div class="icon">◇</div><strong>${esc(title)}</strong>${esc(desc)}</div>`;}
function parseTagList(value){return String(value||'').split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean);}
function fmt(v,unit=''){return `${Number(v||0).toLocaleString('en-IN',{minimumFractionDigits:4,maximumFractionDigits:4})}${unit?' '+unit:''}`;}
function table(head,body){return `<div class="table-card"><div class="table-wrap"><table><thead><tr>${head.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div></div>`;}
let renderSerial=0;
async function render(){
 const ticket=++renderSerial;
 $('#crumb-label').textContent=navLabel();$('#current-user').textContent=state.user?.username||'Owner';
 const views={'inventory-home':dashboard,'accounting-home':accountingHome,dashboard:dashboard,inventory:inventory,issue:issueWorkspace,jobs:jobs,custody:custody,parties:parties,locations:locations,tarij:tarij,reports:reports,audit:audit,orders:orders,purchases:purchases,invoices:invoices,diamonds:diamonds,ledger:ledger,hardware:hardwareStation,production:productionView,reconciliation:reconciliationView,settlements:settlementsView,lifecycle:lifecycleView,returns:salesReturnsView};
 const searchInput=$('#inventory-search');
 const rememberFocus=document.activeElement===searchInput && searchInput;
 const cursor=rememberFocus?{start:searchInput.selectionStart,end:searchInput.selectionEnd}:null;
 try {
  const viewResult=await views[state.view]({forRender:true});
  const html=typeof viewResult==='string'?viewResult:viewResult.html;
  if(ticket!==renderSerial)return false; // Older asynchronous results must not replace a newer screen.
  const home=workspaceForView(state.view);
  const subview=state.view!==home && state.view!=='dashboard';
  const returnLink=subview?'<nav class="workspace-path" aria-label="Current workspace"><span>'+(home==='inventory-home'?'INVENTORY MANAGEMENT':'ACCOUNTING')+'</span>'+button('← All '+(home==='inventory-home'?'inventory':'accounting')+' tools','goto:'+home,'outline tiny')+'</nav>':'';
  // The operator may have moved to another button while the request was pending.
  // Inspect focus BEFORE replacing content, then restore its matching control.
  const contentRoot=$('#content');
  const focusedBeforeReplace=document.activeElement;
  const focusedInContent=Boolean(focusedBeforeReplace&&contentRoot.contains?.(focusedBeforeReplace));
  const focusAction=focusedInContent&&/^[a-z0-9:-]+$/.test(focusedBeforeReplace.dataset?.action||'')?focusedBeforeReplace.dataset.action:null;
  // Page offsets change on every click; use the stable control role to keep keyboard focus.
  const focusPage=focusedInContent&&['next','previous'].includes(focusedBeforeReplace.dataset?.pageControl)
   ?focusedBeforeReplace.dataset.pageControl:null;
  const focusFilter=focusedInContent&&/^[a-z_]+$/.test(focusedBeforeReplace.dataset?.invFilter||'')?focusedBeforeReplace.dataset.invFilter:null;
  contentRoot.innerHTML=returnLink+html;
  // A rejected/outdated request must never modify the printed catalogue page.
  // Other views (notably the scanner) retain the last accepted catalogue.
  if(typeof viewResult!=='string')state.currentPageTags=viewResult.pageTags||[];
  if(cursor&&focusedBeforeReplace===searchInput&&$('#inventory-search')){
   const updated=$('#inventory-search');updated.focus({preventScroll:true});
   updated.setSelectionRange(cursor.start,cursor.end);
  }else if(focusPage){
   // Only focus the same pagination direction if the new page still enables it.
   $('#content button[data-page-control="'+focusPage+'"]:not(:disabled)')?.focus({preventScroll:true});
  }else if(focusAction){
   $('#content button[data-action="'+focusAction+'"]')?.focus({preventScroll:true});
  }else if(focusFilter){
   $('#content [data-inv-filter="'+focusFilter+'"]')?.focus({preventScroll:true});
  }
  return true;
 }catch(e){if(ticket===renderSerial)$('#content').innerHTML=empty('Unable to load',e.message);return false;}
}
// Every workspace remains accessible; descriptions lead with the task outcome.
// Group task launchers by business intent; never remove the specialist views.
const WORKSPACE_SECTIONS={"inventory":[{"name":"Stock & identification","note":"One tag per physical piece; photos, metal and stone data stay with it.","entries":[["inventory","Stock register","Find, sort, attach photos and inspect tagged pieces."],["diamonds","Loose diamonds","Carats, shape, colour, clarity and certificates."],["locations","Vaults & locations","Find where each piece is physically kept."],["reports","Stock imports & reports","Validate batch imports and inspect recorded values."]]},{"name":"Jangad, issues & reconciliation","note":"Temporary custody never means a sale or a zero-valued inventory write-off.","entries":[["issue","Issue for approval","Give selected tags to a party for returnable approval or exhibition."],["custody","Jangad & return","Track the holder, due date, partial returns and transfers."],["tarij","Physical stock count","Scan a tray or vault and compare against the stock book."],["reconciliation","Stock discrepancies","Investigate differences without silent stock adjustments."],["lifecycle","Piece history","Trace the life of a physical tag."],["audit","Stock movement audit","Inspect movements and their source vouchers."]]},{"name":"Manufacturing & equipment","note":"Track individual jobs, material movements and real hardware.","entries":[["jobs","Karigar job bags","Issue work to an artisan and receive finished pieces."],["production","Production stages","Track metal input, recovery, stage and output."],["hardware","Scanners, scales & labels","Use barcode readers, weighing interfaces and label print."]]}],"accounting":[{"name":"Sales & procurement","note":"Keep orders, cost evidence and dispatches linked to their source records.","entries":[["purchases","Supplier purchases","Receive tagged items with evidenced costs."],["orders","Customer orders","Quotes, reservations, confirmations and dispatch."],["invoices","Sales & dispatch","See linked stock, internal invoices and costs."],["returns","Customer returns","Review original-sale linked return records."]]},{"name":"Ledgers & counterparties","note":"Follow every posting and record who owes or holds what.","entries":[["ledger","Accounts & journals","Review balanced INR and metal-unit journals."],["settlements","Payments & receipts","Track money with source references."],["parties","People & businesses","Customers, suppliers and artisans."]]}]};
function workflowDirectory(workspace){
 const groups=WORKSPACE_SECTIONS[workspace];
 if(!groups)throw Error('Unknown workspace directory: '+workspace);
 const title=workspace==='inventory'?'Inventory tools by operation':'Accounting tools by operation';
 return `<section class="workflow-directory" aria-labelledby="workspace-tasks-title">
  <div class="section-title"><h2 id="workspace-tasks-title">${title}</h2><p>Every specialist tool is available here, grouped around the work you need to finish.</p></div>
  <div class="workflow-columns">${groups.map(g=>`<section class="workflow-group" aria-label="${esc(g.name)}">
   <h3>${esc(g.name)}</h3><p class="workflow-intro">${esc(g.note)}</p>
   <div class="workflow-rows">${g.entries.map(([id,label,detail])=>`<div class="workflow-row">
    <div><strong>${esc(label)}</strong><span>${esc(detail)}</span></div>
    ${button('Open','goto:'+id,'outline tiny')}
   </div>`).join('')}</div></section>`).join('')}</div></section>`;
}
// Accounting opens on posted evidence, not a collection of decorative cards.
function accountingHome(){
 const vouchers=state.vouchers.slice(0,8);
 const rows=vouchers.map(v=>`<tr><td><strong class="code">${esc(v.voucher_no)}</strong></td>
   <td>${esc(v.description)}</td><td>${esc(String(v.posted_at||'').slice(0,10))}</td>
   <td>${esc(v.lines?.map(l=>l.code+' '+l.side+' '+l.amount+' '+l.unit).join(' | ')||'—')}</td></tr>`).join('');
 return `<section class="operator-home accounting-desk" aria-label="Accounting">
  <header class="desk-header">
    <div><div class="eyebrow">ACCOUNTING</div><h1>Accounting desk</h1>
     <p>Work from purchase, sales and settlement documents. Review posted vouchers without changing their values.</p></div>
    <div class="desk-actions">
     ${button('Receive purchase','goto:purchases','primary')}
     ${button('Customer order','goto:orders','outline')}
     ${button('Payments & receipts','goto:settlements','outline')}
     ${button('New journal','voucher','outline')}
    </div>
  </header>
  <div class="desk-figures accounting-figures" aria-label="Book record counts">
    <div class="desk-figure"><span>Ledger accounts</span><strong class="stat-n">${state.accounts.length}</strong></div>
    <div class="desk-figure"><span>Loaded vouchers (max 300)</span><strong class="stat-n">${state.vouchers.length}</strong></div>
    <div class="desk-figure"><span>Loaded purchases (max 300)</span><strong class="stat-n">${state.purchases.length}</strong></div>
    <div class="desk-figure"><span>Loaded dispatches (max 300)</span><strong class="stat-n">${state.invoices.length}</strong></div>
  </div>
  <section class="desk-register" aria-label="Recently posted journals">
   <header class="register-heading"><div><h2>Recent journal vouchers</h2><p>Recorded accounting entries, with their source references.</p></div>
     <div class="register-actions">${button('Open full ledger','goto:ledger','outline tiny')}</div></header>
   ${rows?table(['Voucher','Narration','Date','Balanced entries'],rows):
     `<div class="desk-empty"><strong>No journal vouchers posted yet</strong><span>Start with your chart of accounts or an evidenced supplier purchase.</span>
       ${button('Open accounts','goto:ledger','outline tiny')}</div>`}
  </section>
  <div class="desk-tool-directory">${workflowDirectory('accounting')}</div>
  <div class="info-note">These are internal records, not certified statutory tax invoices or completed GST filing. Do not use a test build for real accounts.</div>
 </section>`;
}

let stockSummaryGeneration=0;
let stockSummaryState=null;
let stockSummaryRequest=null;
function invalidateStockSummary(){
 stockSummaryGeneration++;
 stockSummaryState=null;
 stockSummaryRequest=null;
}
// Render summary only when independently available. The register never waits for it.
function stockSummaryMarkup(){
 const snapshot=stockSummaryState?.value;
 if(!snapshot){
  const message=stockSummaryState?.error?'Stock totals are temporarily unavailable. The searchable stock register below is still available.':'Loading stock totals. The stock register remains available.';
  return `<p class="desk-summary-unavailable" role="status">${message}</p>`;
 }
 const metrics=[['Total tags',snapshot.total_items],['At SMD (OWN_STOCK)',snapshot.items_in_vault],['With parties',snapshot.jangad_out],['Reserved',snapshot.reserved_items]];
 return `<div class="desk-figures" aria-label="Recorded stock position">
  ${metrics.map(([label,value])=>`<div class="desk-figure"><span>${esc(label)}</span><strong class="stat-n">${esc(value)}</strong></div>`).join('')}
  <div class="desk-figure desk-metal"><span>Fine gold in records</span><strong class="stat-n">${fmt(snapshot.fine_metal_g?.GOLD)} <small>g</small></strong></div>
 </div>
 ${snapshot.recent?.length?`<section class="desk-recent" aria-label="Recent stock movements"><h2>Recent movements</h2>
   <div class="desk-recent-rows">${snapshot.recent.slice(0,5).map(m=>`<div><strong class="code">${esc(m.tag)}</strong><span>${esc(String(m.action||'').replaceAll('_',' '))} · ${esc(m.voucher_no)}</span><time>${esc(String(m.created_at||'').slice(0,10))}</time></div>`).join('')}</div>
  </section>`:''}`;
}
function loadStockSummary(){
 if(stockSummaryState||stockSummaryRequest)return;
 const generation=stockSummaryGeneration;
 stockSummaryRequest=api('/api/dashboard')
  .then(value=>({value}),error=>({error}))
  .then(result=>{
   if(generation!==stockSummaryGeneration)return;
   stockSummaryState=result;
   if(state.view==='inventory-home'||state.view==='dashboard'){
    const area=$('#desk-stock-summary');
    if(area)area.innerHTML=stockSummaryMarkup();
   }
  }).finally(()=>{if(generation===stockSummaryGeneration)stockSummaryRequest=null;});
}
// Operator-first inventory landing: real stock rows precede secondary tools.
async function dashboard({forRender=false}={}){
 loadStockSummary();
 let registerResult;
 try{registerResult=await inventory({embedded:true,forRender:true});}
 catch(error){registerResult={html:`<section class="desk-empty" role="alert"><strong>Stock register is temporarily unavailable</strong>
  <span>No records were changed. Retry the register query.</span>
  ${button('Retry stock register','goto:inventory-home','outline tiny')}
  ${button('Open full register','goto:inventory','outline tiny')}</section>`,pageTags:[]};}
 const html=`<section class="operator-home" aria-label="Inventory Management">
   <header class="desk-header">
    <div><div class="eyebrow">INVENTORY MANAGEMENT</div>
      <h1>Stock desk</h1><p>Search and act on individual jewellery tags. Returnable Jangad movements preserve ownership and recorded stock value.</p></div>
    <div class="desk-actions">
      ${button('+ Add jewellery','item','primary')}
      ${button('Issue Jangad','custody-issue','outline')}
      ${button('Receive / transfer','goto:custody','outline')}
      ${button('Scan tag','goto:hardware','outline')}
      ${button('Physical count','goto:tarij','outline')}
    </div>
   </header>
   <div id="desk-stock-summary">${stockSummaryMarkup()}</div>
   <div class="desk-register">${registerResult.html}</div>
   <div class="desk-tool-directory">${workflowDirectory('inventory')}</div>
   <div class="info-note" role="note">Trial build: use fictional stock until device, financial and recovery acceptance has passed.</div>
  </section>`;
 return forRender?{html,pageTags:registerResult.pageTags}:html;
}
async function inventory({embedded=false,forRender=false}={}){
 const f=state.invFilter;
 const params=new URLSearchParams(Object.fromEntries(Object.entries(f).map(([k,v])=>[k,String(v)])));
 const result=await api('/api/inventory/search?'+params);
 const list=result.items;
 const pageTags=list.map(x=>x.tag);
 const image=i=>i.cover_image_id?`<img class="stock-thumb" alt="${esc(i.tag)} photograph" loading="lazy" src="/api/items/${encodeURIComponent(i.id)}/images/${encodeURIComponent(i.cover_image_id)}">`:'<span class="stock-thumb stock-thumb-empty">◇</span>';
 const body=list.map(i=>`<tr>
 <td><div class="piece-identity">${image(i)}<div><strong class="code piece-tag">${esc(i.tag)}</strong><div class="piece-name">${esc(i.description)}</div><div class="muted small">${esc(i.jewellery_type||i.kind)} · ${esc(i.design_code||i.sku)}</div></div></div></td>
 <td><strong>${esc(i.metal)}</strong><div class="muted small">${esc(i.purity_grade||i.purity+'%')}${i.metal_colour?' · '+esc(i.metal_colour):''}</div></td>
 <td class="stat-n"><strong>${fmt(i.gross_g)} g</strong><div class="muted small">Fine: ${fmt(i.fine_g)} g</div></td>
 <td class="stat-n">${Number(i.diamond_ct)?fmt(i.diamond_ct)+' ct':'—'}<div class="muted small">${esc(i.size_label?'Size '+i.size_label:'')}</div></td>
 <td><strong>${esc(i.custodian_name||i.location_code||'Location missing')}</strong><div class="muted small">${!i.location_code?'Location missing — needs review':i.custodian_name?'With recipient':'In store/location'}</div></td>
 <td>${statusBadge(i.custody)}${i.reserved_order_id?'<div><span class="pill out">RESERVED</span></div>':''}</td>
 <td>${button('Details & photos','detail:'+i.id,'outline tiny')}</td></tr>`).join('');
 const filterSelect=(name,label,opts)=>`<label class="filter-label">${esc(label)}<select data-inv-filter="${name}">${opts.map(([v,t])=>`<option value="${esc(v)}" ${String(f[name])===String(v)?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
 const sortGroups=[
  ['Everyday stock', [['newest','Date added'],['tag','Stock tag'],['style','Design / SKU'],['jewellery_type','Jewellery type'],['gross_weight','Gross weight (g)'],['fine_weight','Fine metal (g)'],['diamond_carats','Total diamond (ct)'],['location','Location'],['custody','Custody status'],['holder','Current holder']]],
  ['Metal & manufacture', [['fineness','Fineness (ppt)'],['purity_grade','Purity grade'],['metal_colour','Metal colour'],['metal_form','Metal form'],['jewellery_style','Style'],['work_stage','Production stage']]],
  ['Diamond & stone grades', [['stone_origin','Stone origin'],['stone_shape','Shape'],['stone_colour','Colour'],['stone_clarity','Clarity'],['stone_cut','Cut grade']]]
 ];
 const sortSelect=()=>`<label class="filter-label">Sort stock by<select data-inv-filter="sort_by">${sortGroups.map(([group,opts])=>`<optgroup label="${esc(group)}">${opts.map(([v,t])=>`<option value="${esc(v)}" ${f.sort_by===v?'selected':''}>${esc(t)}</option>`).join('')}</optgroup>`).join('')}</select><small>Sorting changes display order, never stock balances.</small></label>`;
 const html=(embedded?
   `<header class="register-heading"><div><h2>Stock register</h2><p>${result.total} matching tagged pieces · recorded weights, locations and photographs</p></div><div class="register-actions">
    ${button('Attach photos','bulkphotos','outline tiny')}
    ${button('Import spreadsheet','bulk','outline tiny')}
    ${button('All filters & grades','goto:inventory','outline tiny')}
   </div></header>`:
   header('STOCK RECORDS','Find & manage jewellery',`${result.total} matching unique pieces. Each tagged ring has its own photo, weight and history.`,
    button('+ New piece with photos','item')+button('Attach stock photos','bulkphotos','outline')+button('Import CSV / Excel','bulk','outline')+button('Print page labels','labelpage','outline tiny')+button('Open scanner','goto:hardware','outline tiny')))+
 (embedded?'':`<div class="plain-tip"><strong>One piece = one tag.</strong> 500 unique rings are 500 records, even if their designs are similar. Use <strong>Attach stock photos</strong> to match a ZIP of TAG.jpg images, or open an item to upload individual photos.</div>`)+
 `<div class="inventory-filters inventory-filters-simple"><label class="filter-label filter-search">Search jewellery <input id="inventory-search" autocomplete="off" placeholder="Enter stock tag, design or description…" value="${esc(f.q)}"></label>`+
 filterSelect('kind','Stock class',[['','All items'],...['JEWELLERY','DIAMOND','GEMSTONE','BULLION','LOOSE_METAL','OTHER'].map(v=>[v,v.replaceAll('_',' ')])])+
 filterSelect('metal','Metal',[['','All metals'],...['GOLD','SILVER','PLATINUM','NONE'].map(v=>[v,v])])+
 filterSelect('custody','Custody',[['','Any custody'],...['OWN_STOCK','JANGAD_OUT','JANGAD_IN','AT_KARIGAR','CLIENT_SAFE_CUSTODY','SOLD'].map(v=>[v,v.replaceAll('_',' ')])])+
 (embedded?'':filterSelect('location_id','Location',[['','All locations'],...state.locations.map(l=>[l.id,l.name])]))+
 filterSelect('party_id','Current holder',[['','All people'],...state.parties.map(p=>[p.id,p.name])])+
 sortSelect()+
 (embedded?'':
 `<section class="advanced-filters" id="inventory-advanced" aria-labelledby="advanced-filter-heading"><div class="advanced-heading"><h2 id="advanced-filter-heading">Detailed stock filters</h2><p>All options are available. Choose only those you need; blank values do not narrow the results.</p></div><div class="advanced-fields">`+
 `<h3 class="filter-group-heading">Metal, design and production stage</h3>`+
 filterSelect('purity_grade_filter','Purity grade',[['','All fineness grades'],...['14K585','18K750','20K833','22K916','23K958','24KS995','24KF999','925','990'].map(v=>[v,v])])+
 filterSelect('metal_colour','Metal colour',[['','Any colour'],...['YELLOW','WHITE','ROSE','GREEN','MIXED','NOT_SPECIFIED'].map(v=>[v,v])])+
 filterSelect('metal_form','Gold / metal form',[['','Any form'],...['BAR','COIN','GRAIN','SCRAP','CASTING','SHEET','WIRE','FINISHED_JEWELLERY','OTHER'].map(v=>[v,v])])+
 filterSelect('jewellery_type','Jewellery type',[['','All types'],...['RING','BANGLE','BRACELET','NECKLACE','EARRING','CHAIN','PENDANT','MANGALSUTRA','NOSE_PIN','OTHER'].map(v=>[v,v])])+
 filterSelect('jewellery_style','Style',[['','All styles'],...['TRADITIONAL','BRIDAL','CONTEMPORARY','MINIMAL','TEMPLE','ANTIQUE','EVERYDAY','OTHER'].map(v=>[v,v])])+
 filterSelect('work_stage','Stock stage',[['','Any stage'],...['RAW','WORK_IN_PROGRESS','FINISHED','REPAIR','OTHER'].map(v=>[v,v])])+
 `<h3 class="filter-group-heading">Diamonds and stones</h3>`+
 filterSelect('stone_origin','Diamond origin',[['','Any origin'],...['NATURAL','LAB_GROWN','UNKNOWN'].map(v=>[v,v])])+
 filterSelect('stone_shape','Stone shape',[['','Any shape'],...['ROUND','OVAL','CUSHION','PEAR','PRINCESS','EMERALD','MARQUISE','RADIANT','HEART','ASSCHER','OTHER','UNKNOWN'].map(v=>[v,v])])+
 filterSelect('stone_colour','Diamond colour',[['','All grades'],...['D','E','F','G','H','I','J','K','L','M','N','FANCY'].map(v=>[v,v])])+
 filterSelect('stone_clarity','Clarity',[['','All clarities'],...['FL','IF','VVS1','VVS2','VS1','VS2','SI1','SI2','I1','I2','I3'].map(v=>[v,v])])+
 filterSelect('stone_cut','Cut quality',[['','Any cut'],...['EXCELLENT','VERY_GOOD','GOOD','FAIR','POOR','NOT_GRADED','UNKNOWN'].map(v=>[v,v])])+
 `<h3 class="filter-group-heading">Weight ranges and sort order</h3>`+
 filterSelect('sort_dir','Sort order',[['desc','Descending (newest, largest or Z → A)'],['asc','Ascending (oldest, smallest or A → Z)']])+
 `<label class="filter-label">Minimum gross (g)<input type="number" min="0" step="0.0001" data-inv-filter="min_gross_g" value="${esc(f.min_gross_g)}"></label>`+
 `<label class="filter-label">Maximum gross (g)<input type="number" min="0" step="0.0001" data-inv-filter="max_gross_g" value="${esc(f.max_gross_g)}"></label>`+
 `<label class="filter-label">Minimum diamonds (ct)<input type="number" min="0" step="0.0001" data-inv-filter="min_diamond_ct" value="${esc(f.min_diamond_ct)}"></label>`+
 `<label class="filter-label">Maximum diamonds (ct)<input type="number" min="0" step="0.0001" data-inv-filter="max_diamond_ct" value="${esc(f.max_diamond_ct)}"></label>`+
 `</div></section>`)+
 `<div class="filter-footer">${button('Clear filters','inventory-reset','outline tiny')}<span>${result.total} matches</span></div></div>`+
 `<div class="table-card"><div class="table-toolbar"><div><strong>${result.total}</strong> matching individual records · showing ${result.total?result.offset+1:0}–${Math.min(result.offset+result.items.length,result.total)}</div><div class="row">`+
 button('← Previous','invpage:'+Math.max(0,result.offset-f.limit),'outline tiny','data-page-control="previous"'+(result.offset===0?' disabled':''))+
 button('Next →','invpage:'+(result.offset+f.limit),'outline tiny','data-page-control="next"'+(result.offset+f.limit>=result.total?' disabled':''))+
 `</div></div><div class="table-wrap"><table><thead><tr>${['Item & photo','Metal','Weights','Diamonds / size','With / at','Status',''].map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${body||`<tr><td colspan="7">${empty('No matching pieces','Clear filters, or register a new piece.')}</td></tr>`}</tbody></table></div></div>`;
 return forRender?{html,pageTags}:html;
}
async function jobs(){
 let body=state.jobs.map(j=>`<tr><td><strong class="code">${esc(j.bag_no)}</strong></td><td>${esc(j.item_tag)}</td><td>${esc(j.karigar)}</td><td>${esc(j.process)}</td><td>${statusBadge(j.status==='ISSUED'?'AT_KARIGAR':'OWN_STOCK')}</td><td>${esc(j.created_at.slice(0,10))}</td><td>${j.status==='ISSUED'?button('Receive','receive:'+j.id,'outline tiny'):'Closed'}</td></tr>`).join('');
 return header('Manufacturing operations','Job bags','Issue material to artisans and record production custody in one auditable workflow.',button('+ Issue job bag','job'))+
 `<div class="explain">Job bags record who physically holds a piece and when it comes back. For metal input, output, recovery and labour, open Production stages under Inventory Management. These are linked but different records.</div>`+
 table(['Bag','Stock tag','Artisan','Process','Status','Created','Action'],body||`<tr><td colspan="7">${empty('No job bags','Issue an owned stock unit to a registered Karigar to get started.')}</td></tr>`);
}

// Inventory entry point: keep physical issue separate from accounting settlement.
function issueWorkspace(){
 return header('JEWELLERY INVENTORY','Issue pieces to parties',
   'Record a returnable ₹0-charge Jangad, exhibition, event, approval or sample handover.',
   button('+ Issue tagged pieces','custody-issue')+button('View custody register','goto:custody','outline'))+
   `<div class="explain"><strong>₹0 charged does not mean ₹0 stock value.</strong> Every item retains its purchase cost, legal ownership, photos and movement trail. No sale, invoice, revenue or receivable is created. Select a purpose and optional return date. Use Accounting → Sales for actual sales. A permanent gift or disposal needs its own reviewed accounting workflow.</div>`;
}

// v0.7: Every outward Jangad voucher assigns actual stock tags, not unnamed quantities.
async function custody(){
 const qs=new URLSearchParams({limit:'200',offset:String(state.custodyOffset)});
 if(state.custodyParty)qs.set('party_id',state.custodyParty);
 const [summary,active,documents]=await Promise.all([
  api('/api/party-custody/summary'),
  api('/api/party-custody/outstanding?'+qs.toString()),
  api('/api/party-custody/documents?limit=60')
 ]);
 state.custodyVisible=active.items;
 const partyOptions=[['','All recipients'],...state.parties.map(p=>[p.id,p.name+' ('+p.kind+')'])];
 const partySel=`<label class="filter-label">Recipient<select id="party-custody-filter">${partyOptions.map(([id,title])=>`<option value="${esc(id)}" ${state.custodyParty===id?'selected':''}>${esc(title)}</option>`).join('')}</select></label>`;
 const summaryRows=summary.parties.map(p=>`<tr><td><strong>${esc(p.party_name)}</strong><div class="muted small">${esc(p.party_kind)}</div></td><td class="stat-n">${p.pieces}</td><td class="stat-n">${fmt(p.gross_g)} g</td><td class="stat-n">${fmt(p.gold_fine_g)} g</td><td class="stat-n">${fmt(p.silver_fine_g)} g</td><td class="stat-n">${fmt(p.platinum_fine_g)} g</td><td class="stat-n">${fmt(p.diamond_ct)} ct</td><td>${p.mismatched_tags.length?'<span class="pill out">RECONCILE</span>':'<span class="pill own">Matched</span>'}</td></tr>`).join('');
 const rows=active.items.map(l=>`<tr><td><input type="checkbox" class="custody-line" value="${esc(l.id)}" aria-label="Select ${esc(l.tag_snapshot)}"></td>
 <td><strong class="code">${esc(l.tag_snapshot)}</strong><div class="muted small">${esc(l.sku)} · ${esc(l.description)}</div></td>
 <td>${esc(l.party_name)}</td><td>${esc(l.purpose||'Legacy / unspecified')}</td><td>${esc(l.expected_return_date||'—')}</td><td class="code">${esc(l.voucher_no)}</td><td class="stat-n">${fmt(l.gross_g_snapshot)} g</td><td class="stat-n">${fmt(l.fine_g_snapshot)} g</td>
 <td class="stat-n">${fmt(l.diamond_ct_snapshot)} ct</td><td>${esc(l.issued_at.slice(0,10))}</td></tr>`).join('');
 const docRows=documents.map(d=>{const purposes=[...new Set(d.events.map(e=>e.purpose).filter(Boolean))];const purpose=purposes.length===1?purposes[0]:(purposes.length?'Mixed':'Legacy / unspecified');return `<tr><td><strong class="code">${esc(d.voucher_no)}</strong></td><td>${esc(d.action)}</td><td>${esc(purpose)}</td><td>${esc(d.from_party_name||'SMD vault')} → ${esc(d.to_party_name||'SMD vault')}</td><td class="stat-n">${new Set(d.events.map(e=>e.tag)).size}</td><td>${esc(d.created_at.slice(0,16).replace('T',' '))}</td><td>${button('Print','custody-print:'+d.id,'outline tiny')}</td></tr>`;}).join('');
 const alert=summary.untracked_jangad.length?`<div class="explain" role="alert"><strong>${summary.untracked_jangad.length} legacy/untracked Jangad pieces:</strong> These appear as out of vault in the stock book, but have no matching new custody issue voucher. Investigate; no automatic migration or reassignment has been performed.</div>`:'';
 return header('STOCK HANDOVERS','Who has our jewellery?',`Outstanding with other people: ${summary.outstanding_pieces} unique pieces · ${summary.parties.length} recipients`,button('Issue via Inventory','goto:issue','outline'))+
 `<div class="explain"><strong>50 to X, 1 to Y:</strong> scan/paste the 50 unique stock tags into a voucher issued to X, then issue the other tag to Y. Every piece keeps its photo, purity, cost, location history and individual tag. For Karigars use Manufacturing Bags. A Jangad issue is <strong>not a sale or invoice</strong>.</div>`+
 `<div class="section-title" style="margin:18px 0 10px">Who currently holds our stock?</div>`+
 table(['Holder','Pieces','Gross weight','Gold fine g','Silver fine g','Platinum fine g','Diamond ct','Validation'],summaryRows||`<tr><td colspan="8">${empty('No outstanding pieces','Use + Issue tagged pieces to assign stock to a recipient.')}</td></tr>`)+alert+
 `<div class="section-title" style="margin:20px 0 10px">Outstanding individual tags</div>`+
 `<div class="inventory-filters">${partySel}<div class="head-btns" style="align-self:end">${button('Receive selected','custody-return','outline')}${button('Transfer selected','custody-transfer','outline')}</div></div>`+
 `<p class="small muted">Select individual rows for partial returns or direct handover to another recipient. All selected rows must belong to the same current recipient.</p>`+
 table(['Select','Unique tag / description','Current holder','Purpose','Expected return','Original / transfer voucher','Gross','Fine','Diamond','Issued'],rows||`<tr><td colspan="10">${empty('No outstanding tags','All pieces currently match their available/vault states.')}</td></tr>`)+
 `<div class="row" style="justify-content:space-between;align-items:center;margin:12px 0"><span class="muted small">${active.total?state.custodyOffset+1:0}–${Math.min(active.total,state.custodyOffset+active.items.length)} of ${active.total} records</span><div>${button('Previous','custody-page:'+Math.max(0,state.custodyOffset-200),'outline tiny',state.custodyOffset===0?'disabled':'')}${button('Next','custody-page:'+(state.custodyOffset+200),'outline tiny',state.custodyOffset+200>=active.total?'disabled':'')}</div></div>`+
 `<div class="section-title" style="margin:20px 0 10px">Recent issue / return / handover vouchers</div>`+
 table(['Voucher','Action','Purpose','From → To','Affected tags','UTC time','Slip'],docRows||`<tr><td colspan="7">${empty('No documents','Custody vouchers will be listed here.')}</td></tr>`);
}

async function parties(){const body=state.parties.map(p=>`<tr><td><strong>${esc(p.name)}</strong></td><td><span class="tag">${esc(p.kind)}</span></td><td>${esc(p.phone||'—')}</td><td>${esc(p.created_at.slice(0,10))}</td></tr>`).join('');
 return header('Business master','Parties & artisans','Manage customers, suppliers, brokers and jewellery manufacturing workers.',button('+ Add party','party'))+
 table(['Legal / display name','Role','Contact','Created'],body||`<tr><td colspan="4">${empty('No parties created','Register an artisan, client or supplier.')}</td></tr>`);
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
 const [position,data,valuation,trading]=await Promise.all([api('/api/reports/stock-position'),api('/api/reports/stock'),api('/api/reports/stock-valuation'),api('/api/reports/trading-summary')]);
 const captions={owned_on_site:'Owned · physically on site',owned_jangad_out:'Owned · Jangad out',owned_with_artisan:'Owned · with artisan',owned_unlocated:'Owned · location unverified',third_party_on_site:'Third-party · on site',third_party_elsewhere:'Third-party · off site',third_party_unlocated:'Third-party · location unverified',sold_dispatched:'Sold / historical'};
 const positionRows=Object.entries(position.positions).map(([key,qty])=>`<tr><td><strong>${captions[key]}</strong></td><td class="stat-n">${qty.tags}</td><td class="stat-n">${qty.pieces}</td><td class="stat-n">${fmt(qty.gross_g)}</td><td class="stat-n">${fmt(qty.gold_fine_g)}</td><td class="stat-n">${fmt(qty.silver_fine_g)}</td><td class="stat-n">${fmt(qty.diamond_ct)}</td><td class="stat-n">${qty.reserved_tags}</td></tr>`).join('');
 const exceptionInfo=position.anomalies.length?`<div class="explain"><strong>Stock position exceptions (${position.anomalies.length}):</strong> ${position.anomalies.map(a=>esc(a.tag)+' · '+esc(a.problem)).join(' | ')}</div>`:'<div class="explain">No custody/location inconsistencies were found in the current item states.</div>';
 const body=data.map(r=>`<tr><td>${esc(r.location)}</td><td>${esc(r.kind)}</td><td>${esc(r.metal)}</td><td>${statusBadge(r.custody)}</td><td>${r.pieces}</td><td class="stat-n">${fmt(r.gross_g)}</td><td class="stat-n">${fmt(r.fine_g)}</td><td class="stat-n">${fmt(r.diamond_ct)}</td></tr>`).join('');
 return header('ACCOUNTING & REPORTS','Imports & business reports','Physical possession, legal ownership and historical sales are shown separately. No unverified market valuation is applied.',
    button('Import stock Excel / CSV','bulk','outline'))+
 `<div class="section-title" style="margin:20px 0 10px">Inventory custody & ownership matrix</div>`+
 table(['Position','Tags','Pieces','Gross g','Gold fine g','Silver fine g','Diamond ct','Reserved'],positionRows)+exceptionInfo+
 `<div class="section-title" style="margin:20px 0 10px">Recorded source-cost inventory</div>`+
 `<div class="explain"><b>Known purchase cost: ₹${esc(valuation.known_purchase_cost_inr)}</b> across ${valuation.valued_tags} tagged pieces. ${valuation.unvalued_tags} owned tags have <b>no purchase-cost evidence</b>; they are deliberately excluded from the known-cost total. Market price is NOT estimated. ${valuation.rows_capped?'Preview limited to 1,000 rows.':''}</div>`+
 table(['Tag','Type','Custody','Source cost INR','Basis'],valuation.items.slice(0,100).map(x=>`<tr><td class="code">${esc(x.tag)}</td><td>${esc(x.kind)}</td><td>${esc(x.custody)}</td><td>${x.purchase_cost_inr===null?'—':'₹'+esc(x.purchase_cost_inr)}</td><td>${esc(x.valuation_basis)}</td></tr>`).join('')||'<tr><td colspan="5">No company-owned stock yet.</td></tr>')+
 `<div class="section-title" style="margin:20px 0 10px">Purchasing and dispatched-sales summary</div>`+
 table(['Source','INR amount'],[['Recorded net purchase cost',trading.purchase_cost_inr],['Sales subtotal',trading.sales_subtotal_inr],['Posted cost of sales (gross)',trading.posted_cogs_inr],['Returned sales',trading.returns_subtotal_inr],['Returned book cost',trading.returns_cost_inr],['Net sales after returns',trading.net_sales_inr],['Net cost of goods sold',trading.net_cogs_inr],['Net gross margin (before overhead)',trading.net_gross_margin_inr]].map(([label,value])=>`<tr><td>${esc(label)}</td><td class="stat-n">₹${esc(value)}</td></tr>`).join(''))+
 `<div class="explain">These figures come from internal posted source documents, exclude statutory tax computations, and are not a complete profit-and-loss statement.</div>`+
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
 `<div class="explain"><strong>Reservation protection:</strong> Confirmed orders lock the referenced stock tags against transfer, metal splitting and job-bag issue. Cancel releases unfulfilled holds. Dispatch requires source purchase cost and posts stock, receivable, revenue and COGS entries atomically. These are internal dispatch records, not statutory tax invoices.</div>`+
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
 `<div class="explain"><strong>Internal bookkeeping:</strong> Monetary INR and fine metal units must each balance separately. Purchase receipts and sales dispatch now automatically post to INR accounts. This is internal bookkeeping, not statutory tax reporting.</div>`+
 `<div class="section-title" style="margin:20px 0 10px">Chart of accounts</div>`+table(['Code','Account','Type','Unit','Net debit balance'],accounts||`<tr><td colspan="5">${empty('No accounts','Create two accounts in the same unit to post a voucher.')}</td></tr>`)+
 `<div class="section-title" style="margin:22px 0 10px">Posted vouchers</div>`+table(['Voucher','Narration','Date','Balanced debit & credit lines'],vouchers||`<tr><td colspan="4">${empty('No vouchers yet','Posted journals are immutable; corrections require new reversing vouchers.')}</td></tr>`);
}

async function purchases(){
 const rows=state.purchases.map(p=>`<tr><td class="code"><strong>${esc(p.receipt_no)}</strong></td><td>${esc(p.supplier_name)}</td>
 <td>${esc(p.tag)}</td><td>${esc(p.description)}</td><td class="stat-n">₹${esc(p.net_cost_inr)}</td>
 <td>${esc(p.received_at.slice(0,10))}</td></tr>`).join('');
 return header('Procurement','Supplier purchases','Receive newly tagged stock and post inventory, supplier payable together.',button('+ Receive purchase','purchase')+button('Receive batch of tagged pieces','op-new-batch','outline'))+
 `<div class="explain">Before receiving purchases, create the inventory asset and supplier payable accounts. Record individual or batch-tagged purchases with source cost. These are internal procurement entries, not statutory tax invoices.</div>`+
 table(['Receipt','Supplier','Tag','Description','Net cost INR','Received'],rows||`<tr><td colspan="7">${empty('No purchase receipts','Create the required INR chart of accounts and receive stock.')}</td></tr>`);
}
async function invoices(){
 const rows=state.invoices.map(i=>`<tr><td class="code"><strong>${esc(i.invoice_no)}</strong></td><td>${esc(i.customer_name)}</td><td>${esc(i.order_no)}</td><td>${esc(i.lines.map(l=>l.tag).join(', '))}</td>
 <td class="stat-n">₹${esc(i.subtotal_inr)}</td>
 <td class="stat-n">₹${esc(i.cost_inr)}</td><td>${esc(i.dispatched_at.slice(0,10))}</td></tr>`).join('');
 return header('Sales desk','Dispatched invoices','Posted sales and linked return history are preserved.',button('Record customer return','life-return','outline'))+
 `<div class="explain">These are internal dispatch records, not verified statutory tax invoices. Customer returns reverse original untaxed sales and cost-of-sales postings; payment refunds remain a separate process.</div>`+
 table(['Invoice','Customer','Order','Tags','Net INR','COGS INR','Posted'],rows||`<tr><td colspan="8">${empty('No dispatches','Confirm a priced customer order and dispatch it.')}</td></tr>`);
}
function formInput(name,label,opts={}){
 let value=opts.value??'';
 let input=opts.options?`<select name="${name}" ${opts.required?'required':''}>${opts.options.map(o=>`<option value="${esc(Array.isArray(o)?o[0]:o)}" ${(Array.isArray(o)?o[0]:o)===value?'selected':''}>${esc(Array.isArray(o)?o[1]:o)}</option>`).join('')}</select>`:
 `<input name="${name}" type="${opts.type||'text'}" ${opts.step?`step="${esc(opts.step)}"`:''} ${opts.placeholder?`placeholder="${esc(opts.placeholder)}"`:''} value="${esc(value)}" ${opts.required?'required':''}>`;
 return `<label class="${opts.wide?'wide':''}">${esc(label)}${input}${opts.hint?`<small>${esc(opts.hint)}</small>`:''}</label>`;
}
const selectParties=(kind=null)=>state.parties.filter(p=>!kind||p.kind===kind).map(p=>[p.id,p.name+' ('+p.kind+')']);
const selectItems=()=>state.items.filter(i=>i.custody==='OWN_STOCK'&&i.ownership==='OWNED').map(i=>[i.id,i.tag+' · '+i.description]);
const selectLocations=()=>state.locations.map(l=>[l.id,l.name+' ('+l.code+')']);
function compRow(kind){
  const dia=kind==='DIAMOND',stone=dia||kind==='GEMSTONE';
  return `<div class="component-row"><div class="row" style="justify-content:space-between;margin-bottom:12px"><b>${stone?(dia?'Diamond component':'Gemstone component'):'Metal component'}</b>${button('Remove','rmcomponent','outline tiny')}</div>
  <input type="hidden" name="component_type" value="${kind}"><div class="formgrid">
  ${formInput('component_description','Description',{required:true,value:dia?'Diamond stones':'Gold component'})}
  ${stone?formInput('component_carats','Carats',{required:true,value:'0.0000'}):formInput('component_gross_g','Gross metal (g)',{required:true,value:'0.0000'})}
  ${stone?formInput('component_pieces','Stone count',{value:'1',type:'number'}):formInput('component_metal','Metal',{options:['GOLD','SILVER','PLATINUM']})}
  ${stone?formInput('component_shape','Shape'):formInput('component_purity','Purity (%)',{value:'91.6000'})}
  ${stone?formInput('component_color','Colour / grade'):''}
  ${stone?formInput('component_clarity','Clarity'):''}
  ${stone?formInput('component_certificate','Certificate ID',{wide:true}):''}
  </div></div>`;
}
function extractComponents(form){
  return Array.from(form.querySelectorAll('.component-row')).map(row=>{
    const v=name=>row.querySelector(`[name="${name}"]`)?.value||'';
    if(v('component_type')==='METAL')return {type:'METAL',description:v('component_description'),metal:v('component_metal'),purity:v('component_purity'),gross_g:v('component_gross_g'),pieces:1};
    return {type:v('component_type'),description:v('component_description'),carats:v('component_carats'),pieces:Number(v('component_pieces')),shape:v('component_shape'),color:v('component_color'),clarity:v('component_clarity'),certificate_no:v('component_certificate')};
  });
}
function detailsFields(d={}){
 const val=(k,def='')=>d[k]??def;
 return `<div class="wide form-section"><div class="section-title">Unique piece details <small>Design code may repeat; stock tag cannot</small></div><p class="hint">For rings, use the ring size and individual design/stone details. For bullion, enter the refinery and stamped serial.</p></div>`+
 formInput('detail_jewellery_type','Jewellery type',{options:['','RING','EARRINGS','NECKLACE','BANGLE','BRACELET','CHAIN','PENDANT','MANGALSUTRA','NOSE_PIN','OTHER'].map(v=>[v,v||'Not applicable'])})+
 formInput('detail_design_code','Design code / manufacturer model',{value:val('design_code'),hint:'Can be shared by many different pieces'})+
 formInput('detail_collection_name','Collection',{value:val('collection_name')})+
 formInput('detail_size_label','Size (ring / bangle / chain length)',{value:val('size_label')})+
 formInput('detail_size_system','Size standard',{value:val('size_system'),placeholder:'India / US / mm'})+
 formInput('detail_hallmark_huid','Hallmark / HUID',{value:val('hallmark_huid')})+
 formInput('detail_finish','Finish / setting',{value:val('finish'),placeholder:'Polished, matte, prong, bezel…'})+
 formInput('detail_refinery_brand','Refinery / manufacturer',{value:val('refinery_brand')})+
 formInput('detail_refinery_serial','Refinery serial number',{value:val('refinery_serial')})+
 formInput('detail_making_charge_inr','Making charge (INR)',{value:val('making_charge_inr','0')})+
 formInput('detail_remarks','Additional identifying details',{value:val('remarks'),wide:true});
}
const detailKeys=['jewellery_type','design_code','collection_name','size_label','size_system','hallmark_huid','finish','refinery_brand','refinery_serial','making_charge_inr','remarks'];
function extractDetails(fd){return Object.fromEntries(detailKeys.map(k=>[k,String(fd.get('detail_'+k)||'')]));}
const classOptions={metal_form:['BAR','COIN','GRAIN','SCRAP','CASTING','SHEET','WIRE','FINISHED_JEWELLERY','OTHER'],
 metal_colour:['YELLOW','WHITE','ROSE','GREEN','MIXED','NOT_SPECIFIED'],
 jewellery_style:['TRADITIONAL','BRIDAL','CONTEMPORARY','MINIMAL','TEMPLE','ANTIQUE','EVERYDAY','OTHER'],
 setting_style:['PRONG','BEZEL','PAVE','CHANNEL','HALO','FLUSH','NONE','OTHER'],
 work_stage:['RAW','WORK_IN_PROGRESS','FINISHED','REPAIR','OTHER'],
 stone_origin:['NATURAL','LAB_GROWN','UNKNOWN'],
 stone_shape:['ROUND','OVAL','CUSHION','PEAR','PRINCESS','EMERALD','MARQUISE','RADIANT','HEART','ASSCHER','OTHER','UNKNOWN'],
 stone_cut:['EXCELLENT','VERY_GOOD','GOOD','FAIR','POOR','NOT_GRADED','UNKNOWN'],
 stone_treatment:['NONE_REPORTED','TREATED','UNKNOWN'],stone_lab:['GIA','IGI','HRD','OTHER','NONE']};
const classKeys=[...Object.keys(classOptions),'stone_colour','stone_clarity','stone_certificate'];
function classFields(d={}){
 const labels={metal_form:'Metal form',metal_colour:'Metal colour',
  jewellery_style:'Jewellery style',setting_style:'Setting style',
  work_stage:'Work stage',stone_origin:'Stone origin',
  stone_shape:'Stone shape',stone_cut:'Stone cut quality',
  stone_treatment:'Stone treatment',stone_lab:'Stone grading laboratory'};
 let html='<div class="wide section-title">Metal, design and stage <small>Use only applicable fields</small></div>';
 for(const [key,opts] of Object.entries(classOptions)){
   if(key==='stone_origin')html+='<div class="wide section-title">Stones and certification <small>Use reported grades, not guesses</small></div>';
   html+=formInput('class_'+key,labels[key]||key.replaceAll('_',' '),{options:[['','Not recorded'],...opts.map(x=>[x,x.replaceAll('_',' ')])],value:d[key]||''});
 }
 html+=formInput('class_stone_colour','Stone colour grade',{value:d.stone_colour||'',hint:'Record exactly as supplied by the grading report'})+
  formInput('class_stone_clarity','Stone clarity grade',{value:d.stone_clarity||'',hint:'Leave blank if not independently graded'})+
  formInput('class_stone_certificate','Stone certificate / report number',{value:d.stone_certificate||''});
 return html;
}
function extractClass(fd){return Object.fromEntries(classKeys.map(k=>[k,String(fd.get('class_'+k)||'')]));}

function imagePicker(){return `<div class="wide photo-picker"><label for="new-item-photos"><strong>Choose jewellery photographs</strong><span id="new-item-photo-help">JPEG, PNG or WebP · up to 8 photographs · 5 MB each</span></label><input id="new-item-photos" aria-describedby="new-item-photo-help photo-preview" type="file" accept="image/jpeg,image/png,image/webp" name="photos" multiple aria-label="Choose photos for this jewellery piece"><div id="photo-preview" class="photo-preview" aria-live="polite">No photos selected</div><small>Review photos before saving. Images are attached after the stock record is saved; EXIF/GPS metadata is stripped.</small></div>`;}
let photoPreviewUrls=[];
let photoPreviewGeneration=0;
function releasePhotoPreview(){
 photoPreviewGeneration++;
 for(const url of photoPreviewUrls)URL.revokeObjectURL(url);
 photoPreviewUrls=[];
}
function setPhotoValidity(message,target){
 const picker=$('#new-item-photos');
 if(picker){
  picker.setCustomValidity(message);
  picker.setAttribute('aria-invalid',String(Boolean(message)));
 }
 target.classList.toggle('photo-preview-error',Boolean(message)&&message!=='Checking selected photographs...');
}
async function supportedPhotoSignature(file){
 // WebView2 can omit File.type. Check the first bytes, not just the filename.
 try{
  if(typeof file.slice!=='function')return false;
  const bytes=new Uint8Array(await file.slice(0,16).arrayBuffer());
  const jpg=bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
  const png=bytes.length>=8&&[137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b);
  const webp=bytes.length>=12&&[82,73,70,70].every((b,i)=>bytes[i]===b)
    &&[87,69,66,80].every((b,i)=>bytes[i+8]===b);
  return jpg||png||webp;
 }catch{return false;}
}
function updatePhotoPreview(files){
 const target=$('#photo-preview');
 if(!target)return;
 releasePhotoPreview();
 const token=photoPreviewGeneration;
 target.replaceChildren();
 const chosen=Array.from(files||[]);
 const supported=['image/jpeg','image/png','image/webp'];
 const invalid=chosen.length>8?'Select at most eight images.':
  chosen.some(f=>(f.type&&!supported.includes(f.type))||(!f.type&&!/\.(jpe?g|png|webp)$/i.test(f.name)))?'Choose JPEG, PNG or WebP only.':
  chosen.some(f=>f.size<=0||f.size>5*1024*1024)?'Each photograph must be larger than zero and 5 MB or smaller.':'';
 setPhotoValidity(invalid,target);
 if(invalid){target.textContent=invalid;return;}
 if(!chosen.length){target.textContent='No photos selected';return;}
 setPhotoValidity('Checking selected photographs...',target);
 const message=document.createElement('p');
 message.textContent='Checking '+chosen.length+' photograph'+(chosen.length===1?'':'s')+'...';
 target.appendChild(message);
 const gallery=document.createElement('div');gallery.className='photo-preview-grid';
 let ready=0;
 let failed=false;
 function settle(ok,file){
  if(token!==photoPreviewGeneration||failed)return;
  if(!ok){
   failed=true;
   const error='Cannot preview '+file.name+'. Replace this photograph before saving.';
   setPhotoValidity(error,target);
   message.textContent=error;
   return;
  }
  ready++;
  if(ready===chosen.length){
   setPhotoValidity('',target);
   message.textContent=chosen.length+' photograph'+(chosen.length===1?'':'s')+' ready to upload after saving';
  }
 }
 for(const file of chosen){
  const frame=document.createElement('div');frame.className='photo-preview-frame';
  const thumb=document.createElement('img');
  const url=URL.createObjectURL(file);photoPreviewUrls.push(url);
  thumb.onload=async()=>{
   try{
    if(typeof thumb.decode==='function')await thumb.decode();
    if(!await supportedPhotoSignature(file))throw Error('Unsupported photo bytes');
    settle(true,file);
   }catch{settle(false,file);}
  };
  thumb.onerror=()=>settle(false,file);
  thumb.src=url;thumb.alt='Selected jewellery photograph: '+file.name;
  const caption=document.createElement('span');caption.textContent=file.name;
  frame.appendChild(thumb);frame.appendChild(caption);gallery.appendChild(frame);
 }
 target.appendChild(gallery);
}
async function uploadPhotos(itemId,files){
 for(const f of files){
  const body=new FormData();body.append('photo',f);
  const response=await fetch('/api/items/'+encodeURIComponent(itemId)+'/images',{
   method:'POST',credentials:'same-origin',headers:{'X-CSRF-Token':state.user.csrf},body});
  if(!response.ok){let error=await response.json().catch(()=>({detail:response.statusText}));throw Error(error.detail||'Photo upload failed');}
 }
}
function showModal(title,content){
 releasePhotoPreview();
 $('#modal-title').textContent=title;$('#modal-body').innerHTML=content;
 if(!$('#modal').open)$('#modal').showModal();
 $('#modal').scrollTop=0;
 requestAnimationFrame(()=>$('#modal-body input:not([type=hidden]), #modal-body select, #modal-body textarea, #modal-body button')?.focus({preventScroll:true}));
}
function formHtml(action,inner,submit='Save'){return `<form id="action-form" data-submit="${action}"><div class="formgrid">${inner}</div><p id="form-error" class="form-error" role="alert" tabindex="-1" hidden></p><div class="form-footer"><button type="button" class="outline" data-action="dismiss">Cancel</button><button class="primary" type="submit">${esc(submit)}</button></div></form>`;}
function openForm(action){
 if(action==='bulk'||action==='bulkphotos'){
   const sheet=action==='bulk';state.bulkReady=null;
   showModal(sheet?'Import up to 2,000 unique stock tags':'Attach photographs by filename',
    `<div class="explain">${sheet?'Download the CSV template (it also opens in Excel). Fill one row per unique piece. Use Preview to validate every row before applying. This imports unvalued opening stock, not supplier bills.':'Put up to 100 photos in a flat ZIP. Name each TAG.jpg or TAG__2.png, matching an existing inventory tag exactly. Review matches before applying.'}</div>`+
    (sheet?'<p><a href="/api/inventory/import/template" download>Download CSV template</a></p>':'')+
    `<label>Choose ${sheet?'CSV or XLSX spreadsheet':'ZIP of photographs'}<input id="bulk-file" type="file" accept="${sheet?'.csv,.xlsx':'.zip'}" required></label>`+
    `<div id="bulk-results" aria-live="polite"></div><div class="form-footer">${button('Preview & validate',sheet?'bulkpreview:sheet':'bulkpreview:photos','outline')}${button('Confirm & apply',sheet?'bulkapply:sheet':'bulkapply:photos','primary','disabled')}</div>`);return;
 }
 let title='',inner='',submit='Save';
 if(action==='party'){title='Add a person or business';inner=formInput('name','Person or business name',{required:true})+formInput('kind','What is their role?',{options:[['CUSTOMER','Customer / recipient'],['SUPPLIER','Supplier'],['KARIGAR','Artisan (Karigar)'],['BROKER','Broker'],['OTHER','Other']]})+formInput('phone','Phone number (optional)')+'';}
 if(action==='location'){title='New location';inner=formInput('code','Location code',{required:true,placeholder:'SHOP-02'})+formInput('name','Location name',{required:true})+formInput('kind','Location type',{options:['VAULT','SHOWROOM','DEPARTMENT','EXTERNAL']});}
 if(action==='item'){
  title='Add a unique stock piece';submit='Save this piece';inner=
  `<div class="wide onboarding-step"><span>STEP 1 · IDENTIFY EACH PIECE</span><strong>Identify and weigh the piece</strong><p>Record each physical piece separately. All sections are available below; complete only the details that apply to this piece.</p></div>`+
  formInput('tag','Unique stock tag',{required:true,placeholder:'RING-0001'})+
  formInput('sku','Design or style code (can repeat)',{required:true,placeholder:'CLASSIC-22K'})+
  formInput('description','Item description',{required:true,wide:true,placeholder:'22K gold ring with diamonds'})+
  formInput('kind','What are you recording?',{options:[['JEWELLERY','Finished jewellery — ring, bangle, etc.'],['DIAMOND','Loose diamond'],['GEMSTONE','Loose gemstone'],['BULLION','Gold/silver bar or coin'],['LOOSE_METAL','Loose metal / scrap'],['OTHER','Other']]})+
  `<div class="wide onboarding-step"><span>STEP 2 · PHOTOGRAPHS</span><strong>Photograph the piece</strong><p>Photos help identify stock accurately. This section is optional.</p></div>`+imagePicker()+
  formInput('metal','Primary metal',{options:['GOLD','SILVER','PLATINUM','NONE']})+
  formInput('purity','Metal purity (%)',{value:'91.6000',hint:'Use 0 for non-metal or mixed-metal jewellery'})+
  formInput('gross_g','Gross weight in grams',{required:true,placeholder:'e.g. 5.3750',type:'number',step:'0.0001',hint:'For jewellery, weigh the complete finished piece'})+
  formInput('diamond_ct','Total diamond carats',{value:'0',type:'number',step:'0.0001'})+
  formInput('pieces','Pieces (finished jewellery is always 1)',{value:'1',type:'number'})+
  formInput('location_id','Current location',{options:selectLocations()})+
  formInput('ownership','Ownership',{options:['OWNED','THIRD_PARTY']})+
  formInput('custody','Custody',{options:['OWN_STOCK','JANGAD_IN','CLIENT_SAFE_CUSTODY']})+
  formInput('custodian_party_id','Custodian / owner party',{options:[['','No assigned party'],...selectParties()]})+
  `<section class="wide form-expander" aria-labelledby="materials-heading"><h3 id="materials-heading">Materials & stones <small>Use for mixed-material jewellery</small></h3><div class="component-editor"><div class="section-title">Jewellery components <small>Optional for single-material items</small></div>
    <p class="hint">Build a detailed item with one line for each metal, diamond or gemstone component. Fine metal is computed only from metal component weights. Diamond carats must match the total above.</p>
    <div id="component-list"></div>
    <div class="row">${button('+ Metal component','addcompmetal','outline tiny')}${button('+ Diamond component','addcompdiamond','outline tiny')}${button('+ Gemstone component','addcompgemstone','outline tiny')}</div>
  </div></section>`+
  `<section class="wide form-expander" aria-labelledby="design-heading"><h3 id="design-heading">Design, size & hallmark <small>Identify this individual piece</small></h3><div class="formgrid">${detailsFields()}</div></section>`+
  `<section class="wide form-expander" aria-labelledby="classification-heading"><h3 id="classification-heading">Classification & grading <small>Metal, finish, diamonds and stones</small></h3><p class="section-help">Use the applicable grades. Leave unrelated fields unspecified; classifications never change the recorded weight.</p><div class="formgrid">${classFields()}</div></section>`;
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
     <div class="row">${button('+ Metal component','addcompmetal','outline tiny')}${button('+ Diamond component','addcompdiamond','outline tiny')}${button('+ Gemstone component','addcompgemstone','outline tiny')}</div></div>`+
    detailsFields()+classFields()+imagePicker()+
    formInput('net_cost_inr','Net purchase cost (INR)',{required:true,placeholder:'100000.00'})+
    formInput('inventory_account_id','INR inventory asset account',{required:true,options:acc('ASSET')})+
    formInput('payable_account_id','INR supplier payable account',{required:true,options:acc('LIABILITY')})+
    `<small class="muted">Internal purchase receipt only; not a tax invoice.</small>`;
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

  formInput('note','Dispatch notes',{wide:true});
 }
 if(action==='custody-issue'){
  title='Give tagged jewellery pieces to someone';submit='Confirm issue of all listed pieces';
  const recipients=state.parties.filter(p=>p.kind!=='KARIGAR').map(p=>[p.id,p.name+' ('+p.kind+')']);
  if(!recipients.length){
   showModal('Add the recipient first',`<div class="plain-tip">Before giving jewellery to someone, record who they are. This lets SMD track exactly what that person holds and what they return.</div><div class="form-footer">${button('Add person or business','party','primary')}</div>`);return;
  }
  inner=formInput('voucher_no','Unique issue voucher',{required:true,placeholder:'JNG-X-0001'})+
    formInput('party_id','Issue to party',{required:true,options:recipients,value:state.custodyParty||''})+
    `<label class="wide">Unique stock tags (paste or scan, one per line)<textarea name="tags" id="custody-tags" rows="7" placeholder="RING-0001\nRING-0002\nRING-0003" required></textarea><small>Scan or paste up to 250 tags. A quantity alone is not enough: each piece needs its own barcode.</small></label>`+
    `<div id="custody-tags-summary" class="wide scan-summary" role="status" aria-live="polite">No pieces scanned yet.</div>`+
    formInput('purpose','Purpose of issue',{required:true,options:[
      ['JANGAD','Returnable Jangad'],['EXHIBITION','Exhibition'],['EVENT','Event / display'],
      ['SAMPLE','Sample'],['APPROVAL','Customer approval'],['OTHER','Other returnable issue']]})+
    formInput('expected_return_date','Expected return date (optional)',{type:'date'})+
    `<div class="wide explain"><strong>Charge: ₹0 · Returnable.</strong> This is a custody handover, not an invoice. Original inventory value and ownership remain unchanged; outstanding tags must be returned or transferred through the Jangad register. Permanent giveaways are not supported here.</div>`+
    formInput('note','Additional instructions / event name',{wide:true});
 }
 if(action==='custody-return'){
  title='Receive selected items back from recipient';submit='Record physical receipt';
  inner=`<div class="wide explain"><b>${state.custodySelection.length} unique pieces</b> selected. Check the pieces and weights physically before saving.</div>`+
    formInput('voucher_no','Return voucher',{required:true,placeholder:'JNG-RET-0001'})+
    formInput('destination_location_id','Receive into internal location',{required:true,options:state.locations.filter(l=>l.kind!=='EXTERNAL').map(l=>[l.id,l.name])})+
    formInput('note','Received condition / discrepancies',{wide:true});
 }
 if(action==='custody-transfer'){
  title='Handover selected items to another recipient';submit='Post party-to-party handover';
  inner=`<div class="wide explain"><b>${state.custodySelection.length} unique pieces</b> selected. A handover changes the current holder, not SMD ownership.</div>`+
    formInput('voucher_no','Transfer voucher',{required:true,placeholder:'X-TO-Y-0001'})+
    formInput('to_party_id','New recipient',{required:true,options:state.parties.filter(p=>p.kind!=='KARIGAR').map(p=>[p.id,p.name])})+
    formInput('note','Handover notes',{wide:true});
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
 if(action.startsWith('classify:')){
  const id=action.split(':')[1];const i=state.detailItem?.id===id?state.detailItem:state.items.find(x=>x.id===id);if(!i)return;
  title='Edit classification · '+i.tag;inner=classFields(i.classification||{});submit='Save classification';
 }
 if(action.startsWith('details:')){
  const id=action.split(':')[1], i=state.items.find(x=>x.id===id);
  if(!i)return;title='Edit descriptive details · '+i.tag;submit='Save changes to details';
  inner=detailsFields(state.detailCache?.[id]||{});
 }
 if(action.startsWith('diamond:')){
  const id=action.split(':')[1];const i=state.detailItem?.id===id?state.detailItem:state.items.find(x=>x.id===id);if(!i)return;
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
 if(action.startsWith('details:')){
  const form=$('#action-form'), d=state.detailCache?.[action.split(':')[1]]||{};
  if(form && form.elements['detail_jewellery_type']) form.elements['detail_jewellery_type'].value=d.jewellery_type||'';
 }
}
async function openDetail(id){
 const i=await api('/api/items/'+encodeURIComponent(id));
 state.detailCache=state.detailCache||{};state.detailCache[id]=i.details||{};state.detailItem=i;
 const d=i.details||{};
 const entries=[['Tag',i.tag],['Description',i.description],['Kind / shared style',i.kind+' / '+i.sku],
 ['Jewellery type',d.jewellery_type||'—'],['Design code',d.design_code||'—'],['Collection',d.collection_name||'—'],
 ['Size',d.size_label?d.size_label+' '+(d.size_system||''):'—'],['HUID / hallmark',d.hallmark_huid||'—'],
 ['Metal / purity',i.metal+' / '+i.purity+'%'],['Gross weight',fmt(i.gross_g)+' g'],
 ['Fine metal',fmt(i.fine_g)+' g'],['Diamond carats',fmt(i.diamond_ct)+' ct'],
 ['Making charge',d.making_charge_inr?'₹'+d.making_charge_inr:'—'],
 ['Refinery / serial',[d.refinery_brand,d.refinery_serial].filter(Boolean).join(' / ')||'—'],
 ['Finish',d.finish||'—'],['Remarks',d.remarks||'—'],
 ['Location',i.location_id],['Custody',i.custody],['Ownership',i.ownership],
 ...Object.entries(i.classification||{}).filter(([k,v])=>!['item_id','updated_at'].includes(k)&&v!==null&&v!=='').map(([k,v])=>[k.replaceAll('_',' '),v])];
 const photoHtml=i.images.length?i.images.map(ph=>`<img class="detail-photo" alt="Photo of stock ${esc(i.tag)}" src="/api/items/${encodeURIComponent(i.id)}/images/${encodeURIComponent(ph.id)}">`).join(''):
 '<div class="no-photo">No photos attached yet</div>';
 const comps=i.components.length?`<h3>Material and stone breakdown</h3>`+table(['Material','Description','Gross (g)','Fine (g)','Carats','Count'],i.components.map(c=>`<tr><td>${esc(c.type==='METAL'?c.metal:c.type)}</td><td>${esc(c.description)}</td><td>${fmt(c.gross_g)}</td><td>${fmt(c.fine_g)}</td><td>${fmt(c.carats)}</td><td>${esc(c.pieces)}</td></tr>`).join('')):'';
 const history=i.movements.slice(0,8).map(m=>`<div class="history-line"><b>${esc(m.action)}</b> · ${esc(m.voucher_no)} · ${esc(m.created_at)}</div>`).join('');
 const btns=[button('Edit piece details','details:'+i.id,'outline'),button('Edit classification','classify:'+i.id,'outline'),button('Print QR label','labelone:'+i.tag,'outline'),button('Full lifecycle','life-trace:'+i.tag,'outline'),button('Transfer / Jangad','transfer:'+i.id,'outline'),
 button('Cut / split','split:'+i.id,'outline'),...(i.kind==='DIAMOND'?[button('Diamond grading','diamond:'+i.id,'outline')]:[])];
 showModal('Individual stock record · '+i.tag,`<div class="photo-gallery">${photoHtml}</div>
 <form id="photo-form" data-item-id="${esc(i.id)}"><div class="photo-uploader"><label>Add photos <input type="file" name="photos" multiple required accept="image/jpeg,image/png,image/webp"></label><button class="outline tiny" type="submit">Upload photos</button></div><p class="hint">Private images, 5 MB each, maximum 8. Photos are stored separately from audit history.</p></form>
 <div class="detail">${entries.map(x=>`<div><b>${esc(x[0])}</b><span>${esc(x[1])}</span></div>`).join('')}</div>
 ${comps}<h3>Recent stock history</h3>${history||'<p class="hint">No movements recorded.</p>'}
 <div class="form-footer">${btns.join('')}</div><p class="hint">Each item maintains an independent movement and reservation history. Descriptive corrections are audited.</p>`);

}
async function openTransfer(id){let i=await api('/api/items/'+encodeURIComponent(id));showModal('Transfer · '+i.tag,formHtml('transfer:'+id,
  formInput('location_id','New location',{options:selectLocations()})+
  formInput('custody','New custody',{options:['OWN_STOCK','JANGAD_OUT','JANGAD_IN','CLIENT_SAFE_CUSTODY']})+
  formInput('party_id','Custodian party',{options:[['','No party'],...selectParties()]})+
  formInput('voucher_no','Voucher number',{required:true,placeholder:'JNG-OUT-001'})+
  formInput('note','Movement remarks',{wide:true}),'Post transfer'));}
async function openSplit(id){let i=await api('/api/items/'+encodeURIComponent(id));showModal('Split metal · '+i.tag,formHtml('split:'+id,
  `<div class="wide explain">Parent available: <strong>${fmt(i.gross_g)} g</strong> / fine: <strong>${fmt(i.fine_g)} g</strong>. Quantity will be conserved across both stock tags.</div>`+
  formInput('child_tag','New child tag',{required:true,placeholder:i.tag+'-A'})+
  formInput('child_gross_g','Gross weight to split (g)',{required:true,placeholder:'10.5000'})+
  formInput('voucher_no','Split voucher',{required:true,placeholder:'CUT-001'})+
  formInput('note','Notes',{wide:true}),'Post split'));}
async function submitForm(e){
 if(e.target.id!=='action-form')return;e.preventDefault();
 const form=e.target,action=form.dataset.submit;
 if(form.dataset.busy==='true')return;
 const saveButton=form.querySelector('button[type="submit"]');
 const buttonCaption=saveButton?.textContent;
 form.dataset.busy='true';if(saveButton){saveButton.disabled=true;saveButton.textContent='Saving…';}
 const fd=new FormData(form),data=Object.fromEntries(fd.entries());
 let endpoint='',method='POST',body=data;
 const selectedPhotos=Array.from(form.querySelector('input[name="photos"]')?.files||[]);
 try{
  if(action==='party')endpoint='/api/parties';
  else if(action==='location')endpoint='/api/locations';
  else if(action==='item'){
   endpoint='/api/items';
   const keys=['tag','sku','description','kind','metal','purity','gross_g','diamond_ct','pieces','location_id','custody','ownership','custodian_party_id'];
   body=Object.fromEntries(keys.map(k=>[k,data[k]]));
   body.pieces=Number(body.pieces||1);body.custodian_party_id=body.custodian_party_id||null;
   body.components=extractComponents(form);body.details=extractDetails(fd);body.classification=extractClass(fd);

  }
  else if(action==='purchase'){
   endpoint='/api/purchases';
   const keys=['tag','sku','description','kind','metal','purity','gross_g','diamond_ct','pieces','location_id'];
   const item=Object.fromEntries(keys.map(k=>[k,data[k]]));
   item.pieces=Number(item.pieces||1);item.custody='OWN_STOCK';item.ownership='OWNED';
   item.components=extractComponents(form);item.details=extractDetails(fd);item.classification=extractClass(fd);
   body={receipt_no:data.receipt_no,supplier_id:data.supplier_id,
     supplier_invoice_no:data.supplier_invoice_no,item,
     net_cost_inr:data.net_cost_inr,input_tax_inr:data.input_tax_inr,
     inventory_account_id:data.inventory_account_id,payable_account_id:data.payable_account_id,
     input_tax_account_id:data.input_tax_account_id||null};
  }
  else if(action==='custody-issue'){
    endpoint='/api/party-custody/issue';
    body={voucher_no:data.voucher_no,party_id:data.party_id,
      tags:parseTagList(data.tags),purpose:data.purpose,
      expected_return_date:data.expected_return_date||null,
      returnable:true,charge_inr:'0',note:data.note||''};
    if(body.tags.length>250)throw Error('Scan no more than 250 pieces in one issue. Start another voucher for the remaining pieces.');
    if(new Set(body.tags.map(t=>t.toUpperCase())).size!==body.tags.length)throw Error('The tag list contains duplicates. Each piece can appear only once.');
  }
  else if(action==='custody-return'){
    endpoint='/api/party-custody/return';
    body={voucher_no:data.voucher_no,destination_location_id:data.destination_location_id,
      line_ids:[...state.custodySelection],note:data.note||''};
  }
  else if(action==='custody-transfer'){
    endpoint='/api/party-custody/transfer';
    body={voucher_no:data.voucher_no,to_party_id:data.to_party_id,
      line_ids:[...state.custodySelection],note:data.note||''};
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
  else if(action.startsWith('classify:')){
   endpoint='/api/items/'+action.split(':')[1]+'/classification';method='PUT';body=extractClass(fd);
  }
  else if(action.startsWith('details:')){
   endpoint='/api/items/'+action.split(':')[1]+'/details';method='PUT';body=extractDetails(fd);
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
  else if(action==='sales-return'){
   if(!confirm('Receive the selected tags back and post a reversing journal? No cash refund is issued automatically.'))return;
   endpoint='/api/sales/returns';
   body={return_no:data.return_no,invoice_id:data.invoice_id,
     tags:String(data.tags||'').split(/[\s,;]+/).map(t=>t.trim()).filter(Boolean),
     location_id:data.location_id,note:data.note};
  }
  else if(action==='newcount')endpoint='/api/stock-counts';
  else if(action.startsWith('transfer:')){
   endpoint='/api/items/'+action.split(':')[1]+'/transfer';body={...data,party_id:data.party_id||null};
  }
  else if(action.startsWith('split:'))endpoint='/api/items/'+action.split(':')[1]+'/split';
  else return;
  const result=await api(endpoint,method,body);
  let photoError=null;
  if((action==='item'||action==='purchase') && selectedPhotos.length){
   try{await uploadPhotos(action==='purchase'?result.item_id:result.id,selectedPhotos);}catch(error){photoError=error.message;}
  }
  $('#modal').close();
  alertToast(photoError?'Stock saved, but photo upload needs attention: '+photoError:'Saved and recorded successfully.',!!photoError);
  await refresh();
 }catch(err){
  const errorLine=form.querySelector('#form-error');
  if(errorLine){errorLine.textContent=err.message;errorLine.hidden=false;errorLine.focus({preventScroll:true});}
  alertToast(err.message,true);
 }finally{
  form.dataset.busy='false';if(saveButton){saveButton.disabled=false;saveButton.textContent=buttonCaption;}
 }
}
async function postBulkFile(url,file){
 const fd=new FormData();fd.append('file',file);
 const response=await fetch(url,{method:'POST',credentials:'same-origin',headers:{'X-CSRF-Token':state.user.csrf},body:fd});
 const json=await response.json().catch(()=>({detail:response.statusText}));
 if(!response.ok)throw Error(typeof json.detail==='string'?json.detail:JSON.stringify(json.detail));
 return json;
}
async function doBulk(mode,type){
 const file=$('#bulk-file')?.files?.[0];if(!file){alertToast('Choose a file first',true);return;}
 const path=type==='sheet'?'/api/inventory/import/':'/api/inventory/photos/';
 try{
   if(mode==='preview'){
     state.bulkReady=null;
     const r=await postBulkFile(path+'preview',file);
     const lines=r.errors?.length?`<p class="error">${r.errors.length} problems:</p><ul>${r.errors.slice(0,15).map(e=>`<li>${esc('Row '+(e.row||'-')+' / '+(e.tag||e.filename||'')+': '+e.error)}</li>`).join('')}</ul>`:'<p class="small">All records validated; no changes have been saved yet.</p>';
     $('#bulk-results').innerHTML=`<div class="explain"><b>${r.accepted_rows??r.matched_files??0}</b> validated / matched out of <b>${r.total_rows??r.total_files??0}</b> supplied.</div>`+lines;
     state.bulkReady=r.valid?{file,type}:null;
     const btn=$('[data-action="bulkapply:'+type+'"]');if(btn)btn.disabled=!r.valid;
   }else{
     if(!state.bulkReady||state.bulkReady.file!==file||state.bulkReady.type!==type)throw Error('Preview this exact file before applying');
     if(!confirm('Confirm bulk changes to stock records? This is recorded in the audit trail.'))return;
     const r=await postBulkFile(path+'apply',file);
     state.bulkReady=null;$('#modal').close();
     alertToast(type==='sheet'?`${r.imported} unique stock records imported.`:`${r.photos_attached} photos attached.`);
     await refresh();
   }
 }catch(e){alertToast(e.message,true);}
}

async function actionClick(action){
 if(action.startsWith('goto:')){if($('#modal').open)$('#modal').close();go(action.slice(5));return;}
 if(action==='inventory-reset'){
  state.invFilter=newInventoryFilters();
  // Detailed filters are always visible; resetting values simply re-renders the list.
  await render();return;
 }
 if(action.startsWith('hw-')){await hardwareAction(action);return;}
 if(action.startsWith('op-')){await opsAction(action);return;}
 if(action.startsWith('life-')){await lifecycleAction(action);return;}
 if(action.startsWith('bulkpreview:')){await doBulk('preview',action.split(':')[1]);return;}
 if(action.startsWith('bulkapply:')){await doBulk('apply',action.split(':')[1]);return;}
 if(action==='labelpage'){
   const tags=state.currentPageTags.slice(0,100);if(!tags.length){alertToast('No stock tags on this page',true);return;}
   window.open('/api/inventory/labels?tags='+encodeURIComponent(tags.join(',')),'_blank','noopener,noreferrer');return;
 }
 if(action.startsWith('labelone:')){
   window.open('/api/inventory/labels?tags='+encodeURIComponent(action.split(':').slice(1).join(':')),'_blank','noopener,noreferrer');return;
 }
 if(action.startsWith('custody-print:')){window.open('/api/party-custody/documents/'+encodeURIComponent(action.split(':')[1])+'/print','_blank','noopener,noreferrer');return;}
 if(action.startsWith('custody-page:')){state.custodyOffset=Number(action.split(':')[1]);await render();return;}
 if(['custody-return','custody-transfer'].includes(action)){
   const selected=Array.from(document.querySelectorAll('.custody-line:checked')).map(x=>x.value);
   if(!selected.length){alertToast('Select one or more outstanding stock tags',true);return;}
   const lines=selected.map(id=>state.custodyVisible?.find(l=>l.id===id));
   if(lines.some(l=>!l)||new Set(lines.map(l=>l.party_id)).size!==1){alertToast('Select tags belonging to one current recipient only',true);return;}
   state.custodySelection=selected;
   openForm(action);return;
 }
 if(action.startsWith('invpage:')){state.invFilter.offset=Number(action.split(':')[1]);await render();return;}

 if(['party','location','item','purchase','job','newcount','order','account','voucher','bulk','bulkphotos','custody-issue'].includes(action)||action.startsWith('classify:')||action.startsWith('details:')||action.startsWith('diamond:')||action.startsWith('dispatch:')){openForm(action);return;}
 if(action==='dismiss'){closeModalCarefully();return;}
 if(action.startsWith('detail:')){await openDetail(action.split(':')[1]);return;}
 if(action.startsWith('transfer:')){await openTransfer(action.split(':')[1]);return;}
 if(action.startsWith('split:')){await openSplit(action.split(':')[1]);return;}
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
 if(btn.dataset.action==='addcompgemstone'){document.querySelector('#component-list').insertAdjacentHTML('beforeend',compRow('GEMSTONE'));return;}
 if(btn.dataset.action==='rmcomponent'){btn.closest('.component-row').remove();return;}
 await actionClick(btn.dataset.action);
});
document.addEventListener('submit',async e=>{
 if(e.target.id==='login-form'){
  e.preventDefault();const data=Object.fromEntries(new FormData(e.target).entries());$('#login-error').textContent='';
  try{state.user=await api('/api/login','POST',data);showApp();await refresh();}
  catch(err){$('#login-error').textContent=err.message;}
 } else if(e.target.id==='photo-form'){
  e.preventDefault();const id=e.target.dataset.itemId,files=Array.from(e.target.querySelector('input[type="file"]').files||[]);
  try{await uploadPhotos(id,files);alertToast('Photo uploaded');await openDetail(id);await refresh();}
  catch(err){alertToast(err.message,true);}
 } else if(e.target.id==='action-form'){
  if(e.target.dataset.submit.startsWith('scan:')){
   e.preventDefault();const id=e.target.dataset.submit.split(':')[1];try{const tag=new FormData(e.target).get('tag');await api('/api/stock-counts/'+id+'/scan','POST',{tag});e.target.reset();e.target.querySelector('input[name="tag"]').focus();alertToast('Scan recorded: '+tag);}catch(err){alertToast(err.message,true);}
  }else{await submitForm(e);}
 }
});
$('#nav').addEventListener('click',e=>{const b=e.target.closest('button[data-view]');if(b)go(b.dataset.view);});
function closeModalCarefully(){
 const form=$('#modal')?.querySelector('form[data-dirty="true"]');
 if(form&&!confirm('Discard the unsaved details in this form?'))return false;
 $('#modal').close();return true;
}
$('#close-modal').addEventListener('click',()=>closeModalCarefully());
$('#modal').addEventListener('close',releasePhotoPreview);
$('#modal').addEventListener('cancel',e=>{
 const form=$('#modal').querySelector('form[data-dirty="true"]');
 if(form&&!confirm('Discard the unsaved details in this form?'))e.preventDefault();
});
$('#mobile-menu').addEventListener('click',()=>{const open=$('.sidebar').classList.toggle('open');$('#mobile-menu').setAttribute('aria-expanded',String(open));});
$('#help-shortcuts').addEventListener('click',()=>showModal('Getting started with SMD ERP',`
 <div class="guide-list">
 <div><strong>1. Add stock</strong><p>Give each physical piece a different tag. Add its photo and weight; use Excel import for large batches.</p></div>
 <div><strong>2. Give stock to someone</strong><p>Open Give / receive stock, choose the person, scan their tags, then post one issue voucher.</p></div>
 <div><strong>3. Receive stock back</strong><p>Filter by the holder, select exactly the returned pieces, and confirm the receipt.</p></div>
 <div><strong>4. Check what you have</strong><p>Open Count physical stock to scan the actual pieces in each location.</p></div>
 <div><strong>Find anything quickly</strong><p>Use the search bar at the top or press Ctrl+K. Press Enter to see matching pieces.</p></div>
 </div><div class="form-footer">${button('Go to stock inventory','goto:inventory','primary')}</div>`));
$('#global-find').addEventListener('keydown',e=>{
 if(e.key==='Enter'){
  e.preventDefault();const q=e.currentTarget.value.trim();
  if(!q){alertToast('Enter a stock tag, style or description.',true);return;}
  state.invFilter.q=q;state.invFilter.offset=0;
  if($('#modal').open)$('#modal').close();go('inventory');
 }
 if(e.key==='Escape')e.currentTarget.blur();
});
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
  e.preventDefault();$('#global-find').focus();$('#global-find').select();
 }
});
$('#logout').addEventListener('click',async()=>{if(typeof hardwareStopDevices==='function')hardwareStopDevices();try{await api('/api/logout','POST');}catch{}state.user=null;showLogin();});
let inventorySearchDebounce;
document.addEventListener('input',e=>{
 const modalForm=e.target.closest?.('#modal form');if(modalForm)modalForm.dataset.dirty='true';
 if(e.target.id==='custody-tags'){
  const tags=parseTagList(e.target.value),unique=new Set(tags.map(t=>t.toUpperCase()));
  const count=$('#custody-tags-summary');
  if(count){
   const repeated=tags.length-unique.size;
   count.textContent=tags.length?`${tags.length} piece(s) entered · ${repeated?'Please remove '+repeated+' repeated tag(s).':'Ready for the final stock validation when saved.'}`:'No pieces scanned yet.';
   count.classList.toggle('scan-error',Boolean(repeated||tags.length>250));
  }
 }
 if(e.target.id==='inventory-search'){
  state.invFilter.q=e.target.value;state.invFilter.offset=0;
  clearTimeout(inventorySearchDebounce);
  inventorySearchDebounce=setTimeout(()=>render(),300);
 }
});
document.addEventListener('change',e=>{
 if(e.target.id==='new-item-photos')updatePhotoPreview(e.target.files);
 const modalForm=e.target.closest?.('#modal form');if(modalForm)modalForm.dataset.dirty='true';
 if(e.target.matches('[data-inv-filter]')){
  state.invFilter[e.target.dataset.invFilter]=e.target.value;state.invFilter.offset=0;render();
 }
 if(e.target.id==='party-custody-filter'){state.custodyParty=e.target.value;state.custodyOffset=0;render();}
 if(e.target.id==='bulk-file'){state.bulkReady=null;const b=$('[data-action^="bulkapply:"]');if(b)b.disabled=true;}
 if(e.target.matches('#action-form select[name="kind"]')){
  const kind=e.target.value,form=e.target.form;
  const pieces=form.querySelector('input[name="pieces"]');if(pieces&&kind==='JEWELLERY')pieces.value='1';
  if(kind==='DIAMOND'||kind==='GEMSTONE'){
   const metal=form.querySelector('select[name="metal"]');const purity=form.querySelector('input[name="purity"]');
   if(metal)metal.value='NONE';if(purity)purity.value='0';
  }
 }
});
init();
