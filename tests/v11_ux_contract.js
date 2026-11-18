// Headless UI contract tests: exercise the exact rendered HTML-producing
// functions without needing a browser connection or live inventory records.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const code=fs.readFileSync(path.join(root,'static/app.js'),'utf8').replace(/\ninit\(\);\s*$/,'');
const ui=new Map();
function element(selector){
 if(!ui.has(selector))ui.set(selector,{
  innerHTML:'',value:'',textContent:'',hidden:false,open:false,
  classList:{add(){},remove(){},toggle(){}},
  addEventListener(name,fn){this.listeners=this.listeners||{};this.listeners[name]=fn;},focus(){},showModal(){this.open=true;},close(){this.open=false;this.listeners?.close?.();},
  attributes:{},setAttribute(name,value){this.attributes[name]=value;},removeAttribute(name){delete this.attributes[name];},getAttribute(name){return this.attributes[name]??null;},querySelector(){return null;},
  setCustomValidity(message){this.validationMessage=message;},
  replaceChildren(){this.children=[];this.textContent='';},
  appendChild(child){this.children=this.children||[];this.children.push(child);},
  setSelectionRange(){},scrollTop:0,
 });
 return ui.get(selector);
}
const fakeData={
 '/api/dashboard':{
  total_items:51,items_in_vault:1,jangad_out:50,reserved_items:0,
  fine_metal_g:{GOLD:'150.0000',SILVER:'0',PLATINUM:'0'},diamond_ct:'0',recent:[]
 },
};
const example={id:'item-1',tag:'RING-0001',sku:'R-STYLE',description:'Gold ring & stones <untrusted>',
 kind:'JEWELLERY',jewellery_type:'RING',metal:'GOLD',purity:'91.6000',purity_grade:'22K916',
 metal_colour:'YELLOW',gross_g:'5.2500',fine_g:'4.8090',diamond_ct:'0.5000',size_label:'12',
 custodian_name:'X',location_code:'PARTY-OUT',custody:'JANGAD_OUT',reserved_order_id:null,
};
const imageUrls=[];
const revokedUrls=[];
const jpegFile=(name='ring.jpg',type='image/jpeg')=>({
 name,type,size:2048,
 slice(){return {arrayBuffer:async()=>new Uint8Array([255,216,255,0,0,0,0,0,0,0,0,0]).buffer};}
});
const gifDisguised=(name='ring.webp',type='')=>({
 name,type,size:1024,
 slice(){return {arrayBuffer:async()=>new Uint8Array([71,73,70,56,57,97,0,0,0,0,0,0]).buffer};}
});
const ctx={jpegFile,gifDisguised,
 URL:{createObjectURL(file){const url='blob:photo-'+file.name+'-'+imageUrls.length;imageUrls.push(url);return url;},revokeObjectURL(url){revokedUrls.push(url);}},
 hardwareStation:async()=>'',productionView:async()=>'',reconciliationView:async()=>'',
 settlementsView:async()=>'',lifecycleView:async()=>'',salesReturnsView:async()=>'',
 URLSearchParams,Number,Array,Set,Object,Date,Math,console,
 window:{scrollTo(){},setTimeout(){},clearTimeout(){}},
 setTimeout(){},clearTimeout(){},
 requestAnimationFrame(){},
 document:{querySelector:element,addEventListener(){},activeElement:null,createElement(tag){return {tagName:tag,decode(){return Promise.resolve();},appendChild(child){this.children=this.children||[];this.children.push(child);}};}},
 fetch:async url=>({ok:true,json:async()=>url.startsWith('/api/inventory/search?')
   ?{items:[example],total:1,offset:0}:fakeData[url]||{}}),
};
vm.createContext(ctx);vm.runInContext(code,ctx);
async function run(){
 vm.runInContext(`state.user={username:'owner',csrf:'development-only'};state.locations=[{id:'vault-main',name:'Main Vault',code:'MAIN',kind:'VAULT'}];state.parties=[{id:'person-x',name:'X',kind:'CUSTOMER'}]`,ctx);
 const dashboard=await vm.runInContext('dashboard()',ctx);
 assert.match(dashboard,/<h1>Stock desk<\/h1>/);
 assert.equal((dashboard.match(/class="quick-task /g)||[]).length,0,'Task tiles must not push stock below the fold');
 assert.match(dashboard,/id="desk-stock-summary"/);
 assert.match(dashboard,/Loading stock totals|Total tags/);
 await Promise.resolve();
 const summary=vm.runInContext('stockSummaryMarkup()',ctx);
 assert.match(summary,/Total tags/);
 assert.match(summary,/At SMD \(OWN_STOCK\)/);
 assert.match(summary,/With parties/);
 assert.match(dashboard,/Issue Jangad/);
 const stockHeader=dashboard.match(/<header class="desk-header">([\s\S]*?)<\/header>/)?.[1]||'';
 assert.match(stockHeader,/<button[^>]*data-action="custody-issue"[^>]*>Issue Jangad<\/button>/);
 assert.match(stockHeader,/<button[^>]*data-action="goto:tarij"[^>]*>Physical count<\/button>/);
 assert.match(dashboard,/Receive \/ transfer/);
 assert.match(dashboard,/Scan tag/);
 assert.match(dashboard,/<h2>Stock register<\/h2>/);
 assert.match(dashboard,/RING-0001/);
 assert.match(dashboard,/Attach photos/);
 assert.match(dashboard,/All filters & grades/);
 assert(!dashboard.includes('id="inventory-advanced"'),'Full detailed filters belong on explicit stock register');
 assert(!dashboard.includes('class="welcome-banner"'),'Old promotional banner must be removed');
 assert(dashboard.indexOf('class="desk-register"') < dashboard.indexOf('class="desk-tool-directory"'),
  'The stock register must precede secondary workflow links');
 assert.match(dashboard,/Inventory tools by operation/);
 assert.match(dashboard,/Jangad &amp; return/);
 assert.match(dashboard,/Production stages/);
 assert.match(dashboard,/Scanners, scales &amp; labels/);
 assert.equal((dashboard.match(/class="workflow-row"/g)||[]).length,13);
 const ordinaryFetch=ctx.fetch;
 // Summary failure is not a register failure; both independently retain working controls.
 vm.runInContext('invalidateStockSummary()',ctx);
 ctx.fetch=async url=>url==='/api/dashboard'
   ?{ok:false,status:503,json:async()=>({detail:'Summary temporarily unavailable'})}
   :ordinaryFetch(url);
 const partial=await vm.runInContext('dashboard()',ctx);
 await Promise.resolve();
 assert.match(vm.runInContext('stockSummaryMarkup()',ctx),/Stock totals are temporarily unavailable/);
 assert.match(partial,/<h2>Stock register<\/h2>/);
 assert.match(partial,/RING-0001/);
 assert.match(partial,/id="desk-stock-summary"/);
 // The optional register may fail independently: desk actions and specialist tools stay.
 vm.runInContext('invalidateStockSummary()',ctx);
 ctx.fetch=async url=>url.startsWith('/api/inventory/search?')
   ?{ok:false,status:503,json:async()=>({detail:'Temporary register failure'})}
   :ordinaryFetch(url);
 const deskWithoutRegister=await vm.runInContext('dashboard()',ctx);
 assert.match(deskWithoutRegister,/Stock register is temporarily unavailable/);
 assert.match(deskWithoutRegister,/Retry stock register/);
 assert.match(deskWithoutRegister,/Issue Jangad/);
 assert.match(deskWithoutRegister,/Inventory tools by operation/);
 ctx.fetch=ordinaryFetch;
 vm.runInContext('invalidateStockSummary()',ctx);

 const accounting=vm.runInContext('accountingHome()',ctx);
 assert.match(accounting,/<h1>Accounting desk<\/h1>/);
 assert.match(accounting,/Recent journal vouchers/);
 assert.match(accounting,/No journal vouchers posted yet/);
 assert.match(accounting,/Receive purchase/);
 const accountingHeader=accounting.match(/<header class="desk-header">([\s\S]*?)<\/header>/)?.[1]||'';
 assert.match(accountingHeader,/<button[^>]*data-action="goto:settlements"[^>]*>Payments & receipts<\/button>/);
 assert.match(accounting,/Loaded vouchers \(max 300\)/);
 assert.match(accounting,/Loaded purchases \(max 300\)/);
 assert.match(accounting,/Loaded dispatches \(max 300\)/);
 vm.runInContext("state.vouchers=[{voucher_no:'JV-0001',description:'Supplier <untrusted>',posted_at:'2026-11-18T12:00:00Z',lines:[{code:'A100',side:'DR',amount:'100.00',unit:'INR'}]}]",ctx);
 const withVoucher=vm.runInContext('accountingHome()',ctx);
 assert.match(withVoucher,/JV-0001/);
 assert.match(withVoucher,/Supplier &lt;untrusted&gt;/);
 assert(!withVoucher.includes('Supplier <untrusted>'),'Accounting narration must be HTML escaped');
 assert.match(withVoucher,/A100 DR 100.00 INR/);
 vm.runInContext('state.vouchers=[]',ctx);
 assert.match(accounting,/Accounting tools by operation/);
 assert.match(accounting,/Accounts &amp; journals/);
 assert.match(accounting,/Sales &amp; procurement/);
 assert.equal((accounting.match(/class="workflow-row"/g)||[]).length,7);
 const inventory=await vm.runInContext('inventory()',ctx);
 assert(inventory.includes('Find &amp; manage jewellery'));
 assert.match(inventory,/RING-0001/);
 assert.match(inventory,/With recipient/);
 assert(inventory.includes('&amp; stones &lt;untrusted&gt;'));
 assert(!inventory.includes('Gold ring & stones <untrusted>'));
 assert.match(inventory,/<section class="advanced-filters"/);
 assert.match(inventory,/Metal, design and production stage/);
 assert.match(inventory,/Diamonds and stones/);
 assert.match(inventory,/Weight ranges and sort order/);
 assert.match(inventory,/Search jewellery/);
 assert.match(inventory,/Clear filters/);
 assert.match(inventory,/Attach stock photos/);
 assert.match(inventory,/Details & photos/);
 assert.match(inventory,/Print page labels/);
 assert.match(inventory,/Descending \(newest, largest or Z → A\)/);
 vm.runInContext("openForm('item')",ctx);
 const modal=element('#modal-body').innerHTML;
 assert.match(modal,/Identify and weigh the piece/);
 assert.match(modal,/Photograph the piece/);
 assert.match(modal,/Choose jewellery photographs/);
 assert(modal.indexOf('Choose jewellery photographs') < modal.indexOf('name="gross_g"'),
  'Photography should appear before the long technical weight and custody sections');
 assert.match(modal,/id="photo-preview"/);
 vm.runInContext("updatePhotoPreview([jpegFile()])",ctx);
 assert.match(element('#new-item-photos').validationMessage,/Checking selected photographs/);
 assert.equal(imageUrls.length,1);
 assert(element('#photo-preview').children.length>=2,'Selected preview frame not generated');
 const thumb=()=>element('#photo-preview').children[1].children[0].children[0];
 await thumb().onload();
 assert.equal(element('#new-item-photos').validationMessage,'');
 assert.equal(element('#new-item-photos').attributes['aria-invalid'],'false');
 vm.runInContext("updatePhotoPreview([{name:'ring.webp',type:'',size:200,slice(){return {arrayBuffer:async()=>new Uint8Array([82,73,70,70,0,0,0,0,87,69,66,80]).buffer};}}])",ctx);
 assert.match(element('#new-item-photos').validationMessage,/Checking selected photographs/);
 await thumb().onload();
 assert.equal(element('#new-item-photos').validationMessage,'','Extension-known WebP without MIME should be accepted after preview');
 vm.runInContext("updatePhotoPreview([gifDisguised()])",ctx);
 await thumb().onload();
 assert.match(element('#new-item-photos').validationMessage,/Cannot preview ring.webp/,'A GIF renamed to WebP must not be accepted');
 vm.runInContext("updatePhotoPreview([gifDisguised('mislabelled.jpg','image/jpeg')])",ctx);
 await thumb().onload();
 assert.match(element('#new-item-photos').validationMessage,/Cannot preview mislabelled.jpg/,'An advertised MIME type cannot override file bytes');
 vm.runInContext("updatePhotoPreview([jpegFile('damaged.jpg')])",ctx);
 thumb().decode=()=>Promise.reject(new Error('Corrupted image'));
 await thumb().onload();
 assert.match(element('#new-item-photos').validationMessage,/Cannot preview damaged.jpg/);
 assert.equal(element('#new-item-photos').attributes['aria-invalid'],'true');
 vm.runInContext("updatePhotoPreview([{name:'evil.svg',type:'image/svg+xml',size:200}])",ctx);
 assert.match(element('#new-item-photos').validationMessage,/JPEG, PNG or WebP/);
 assert(revokedUrls.includes(imageUrls[0]),'Old preview URL should be revoked when selecting new files');
 vm.runInContext("updatePhotoPreview(Array.from({length:9},(_,i)=>({name:i+'.jpg',type:'image/jpeg',size:100})))",ctx);
 assert.match(element('#new-item-photos').validationMessage,/at most eight/);
 vm.runInContext("updatePhotoPreview([jpegFile('one.jpg')])",ctx);
 const lastPreviewUrl=imageUrls[imageUrls.length-1];
 element('#modal').close();
 assert(revokedUrls.includes(lastPreviewUrl),'Closing the dialog must revoke its active preview URL');
 assert.match(modal,/type="file" accept="image\/jpeg,image\/png,image\/webp" name="photos"/);
 assert.match(modal,/value="JEWELLERY"/);
 assert(modal.includes("Design, size & hallmark"));
 assert.match(modal,/<section class="wide form-expander"/);
 assert(!modal.includes('<details class="wide form-expander"'));
 assert.match(modal,/Classification & grading/);
 assert.match(modal,/form-error/);
 assert.match(modal,/step="0.0001"/);
 vm.runInContext("state.parties=[];openForm('custody-issue')",ctx);
 assert.equal(element('#modal-title').textContent,'Add the recipient first');
 vm.runInContext("state.parties=[{id:'person-x',name:'X',kind:'CUSTOMER'}];openForm('custody-issue')",ctx);
 assert(element('#modal-body').innerHTML.includes('id="custody-tags"'));
 assert.match(element('#modal-body').innerHTML,/name="purpose"/);
 assert.match(element('#modal-body').innerHTML,/name="expected_return_date"/);
 assert.match(element('#modal-body').innerHTML,/Charge: ₹0/);
 assert(!modal.includes('name="gross_g" type="number"  value="0"'));
 const parsed=vm.runInContext("parseTagList('RING-0001, RING-0002\\nRING-0003')",ctx);
 assert.equal(parsed.length,3);
 const status=vm.runInContext("statusBadge('AT_KARIGAR')",ctx);
 assert.match(status,/With artisan/);
 const html=fs.readFileSync(path.join(root,'static/index.html'),'utf8');
 const views=[...html.matchAll(/data-view="([a-z-]+)"/g)].map(x=>x[1]);
 assert.equal(views.length,2);
 assert.equal(new Set(views).size,2);
 assert.equal(views[0],'inventory-home');
 assert.equal(views[1],'accounting-home');
 assert(html.includes('workspace-switcher') && html.includes('id="global-find"'));
 assert(html.includes('id="nav-inventory-heading">Inventory Management') && html.includes('id="nav-accounting-heading">Accounting'));
 assert(!html.includes('<summary>Jewellery Inventory'));
 const directoryTargets=[...vm.runInContext("workflowDirectory('inventory')",ctx).matchAll(/data-action="goto:([a-z]+)"/g),...vm.runInContext("workflowDirectory('accounting')",ctx).matchAll(/data-action="goto:([a-z]+)"/g)].map(x=>x[1]);
 const specialists=vm.runInContext('[...INVENTORY_PAGES,...ACCOUNTING_PAGES]',ctx);
 assert.equal(specialists.length,20);
 assert.equal(new Set(specialists).size,20);
 for(const destination of specialists){
  assert(directoryTargets.includes(destination),'Not in either workspace: '+destination);
 }
 assert.equal(directoryTargets.filter(x=>x==='issue').length,1);
 assert(html.includes('/static/ux.css'));
 assert(html.includes('aria-labelledby="modal-title"'));
 // Navigation removes the clicked directory button; keyboard focus must
 // follow the destination heading, but ordinary rerenders must not steal it.
 let headingFocuses=0;
 element('#content h1').focus=()=>{headingFocuses++};
 vm.runInContext("state.invFilter.q='previous';state.invFilter.location_id='vault-main';state.invFilter.purity_grade_filter='22K916';state.invFilter.min_gross_g='5';",ctx);
 await vm.runInContext("go('inventory-home')",ctx);
 assert.equal(vm.runInContext('state.invFilter.q',ctx),'');
 assert.equal(vm.runInContext('state.invFilter.location_id',ctx),'');
 assert.equal(vm.runInContext('state.invFilter.purity_grade_filter',ctx),'');
 assert.equal(vm.runInContext('state.invFilter.min_gross_g',ctx),'');

 assert.match(element('#content').innerHTML,/<h1(?:\s|>)/,'Inventory workspace has no focusable heading');
 assert.equal(headingFocuses,1,'Inventory workspace navigation did not focus its heading');
 await vm.runInContext("go('accounting-home')",ctx);
 assert.match(element('#content').innerHTML,/<h1(?:\s|>)/,'Accounting workspace has no focusable heading');
 assert.equal(headingFocuses,2,'Accounting workspace navigation did not focus its heading');
 await vm.runInContext("go('inventory')",ctx);
 assert.match(element('#content').innerHTML,/<h1(?:\s|>)/,'Stock view has no focusable heading');
 assert.equal(headingFocuses,3,'Inventory navigation did not focus its heading');
 assert.match(element('#content').innerHTML,/All inventory tools/);
 await vm.runInContext("render()",ctx);
 assert.equal(headingFocuses,3,'In-place inventory render stole keyboard focus');
 // Clearing filters must restore the clicked control, not lose keyboard focus.
 const contentRoot=element('#content');
 contentRoot.contains=node=>Boolean(node?.__insideContent);
 const clearButton=element('#content button[data-action="inventory-reset"]');
 clearButton.dataset={action:'inventory-reset'};clearButton.__insideContent=true;
 let clearFocuses=0;clearButton.focus=()=>{clearFocuses++;ctx.document.activeElement=clearButton;};
 ctx.document.activeElement=clearButton;
 await vm.runInContext('render()',ctx);
 assert.equal(clearFocuses,1,'Clearing stock filters must restore its keyboard target');
 // If focus moves while a slow request is outstanding, restore the new action.
 const printButton=element('#content button[data-action="labelpage"]');
 printButton.dataset={action:'labelpage'};printButton.__insideContent=true;
 let printFocuses=0;printButton.focus=()=>{printFocuses++;ctx.document.activeElement=printButton;};
 const normalFetch=ctx.fetch;
 let resumeFocusQuery;
 ctx.fetch=async url=>url.startsWith('/api/inventory/search?')
   ?new Promise(resolve=>{resumeFocusQuery=resolve;}):normalFetch(url);
 ctx.document.activeElement=clearButton;
 const slowFocusRender=vm.runInContext('render()',ctx);
 ctx.document.activeElement=printButton;
 resumeFocusQuery({ok:true,json:async()=>({items:[example],total:1,offset:0})});
 await slowFocusRender;
 assert.equal(printFocuses,1,'A later print-button focus must not be sent back to Clear filters');
 ctx.document.activeElement=null;ctx.fetch=normalFetch;
 // Two populated stock pages with offset-changing actions must keep pagination focus.
 ctx.fetch=async url=>{
  if(url.startsWith('/api/inventory/search?')){
   const offset=Number(url.match(/[?&]offset=(\\d+)/)?.[1]||0);
   return {ok:true,json:async()=>({items:[{...example,tag:'RING-PAGE-'+offset}],total:160,offset})};
  }
  return normalFetch(url);
 };
 vm.runInContext("state.view='inventory';state.invFilter.offset=0;",ctx);
 await vm.runInContext('render()',ctx);
 assert.match(element('#content').innerHTML,/RING-PAGE-0/);
 assert.match(element('#content').innerHTML,/data-page-control="next"/);
 assert.match(element('#content').innerHTML,/data-action="invpage:50"/);
 const firstNext=element('#content button[data-action="invpage:50"]');
 firstNext.dataset={action:'invpage:50',pageControl:'next'};firstNext.__insideContent=true;
 const nextAfterPaging=element('#content button[data-page-control="next"]:not(:disabled)');
 let nextPageFocuses=0;nextAfterPaging.focus=()=>{nextPageFocuses++;ctx.document.activeElement=nextAfterPaging;};
 ctx.document.activeElement=firstNext;
 vm.runInContext("state.invFilter.offset=50",ctx);
 await vm.runInContext('render()',ctx);
 assert.match(element('#content').innerHTML,/RING-PAGE-50/);
 assert.match(element('#content').innerHTML,/data-action="invpage:100"/);
 assert.equal(nextPageFocuses,1,'Next button should retain focus when its page offset changes');
 assert.deepEqual(Array.from(vm.runInContext('state.currentPageTags',ctx)),['RING-PAGE-50']);
 const oldPrevious=element('#content button[data-action="invpage:50"]');
 oldPrevious.dataset={action:'invpage:50',pageControl:'previous'};oldPrevious.__insideContent=true;
 const previousAfterPaging=element('#content button[data-page-control="previous"]:not(:disabled)');
 let previousPageFocuses=0;previousAfterPaging.focus=()=>{previousPageFocuses++;ctx.document.activeElement=previousAfterPaging;};
 ctx.document.activeElement=oldPrevious;
 vm.runInContext("state.invFilter.offset=100",ctx);
 await vm.runInContext('render()',ctx);
 assert.match(element('#content').innerHTML,/RING-PAGE-100/);
 assert.match(element('#content').innerHTML,/data-action="invpage:50"/);
 assert.equal(previousPageFocuses,1,'Previous button should retain focus when its page offset changes');
 ctx.document.activeElement=null;ctx.fetch=normalFetch;
 vm.runInContext("state.invFilter.offset=0",ctx);

 // The second (newer) inventory response must win even when the first request
 // returns late. This reproduces rapid sorting/searching on a slow work PC.
 let firstResolve,call=0;
 ctx.fetch=async url=>{
  if(url.startsWith('/api/inventory/search?')){
   call++;
   if(call===1)return new Promise(resolve=>{firstResolve=resolve});
   return {ok:true,json:async()=>({items:[{...example,tag:'RING-0002'}],total:1,offset:0})};
  }
  return {ok:true,json:async()=>fakeData[url]||{}};
 };
 const firstRender=vm.runInContext("state.view='inventory';render()",ctx);
 const secondRender=vm.runInContext('render()',ctx);
 await secondRender;
 const freshest=element('#content').innerHTML;
 assert(freshest.includes('RING-0002'));
 assert.deepEqual(Array.from(vm.runInContext('state.currentPageTags',ctx)),['RING-0002'],
   'Only the accepted displayed page should determine the printable labels');
 firstResolve({ok:true,json:async()=>({items:[example],total:1,offset:0})});
 await firstRender;
 assert.equal(element('#content').innerHTML,freshest);
 assert.deepEqual(Array.from(vm.runInContext('state.currentPageTags',ctx)),['RING-0002'],
   'A late stale query must not replace the printed-tag selection');
 let labelsUrl='';
 ctx.window.open=(url)=>{labelsUrl=url;};
 await vm.runInContext("actionClick('labelpage')",ctx);
 assert(labelsUrl.includes('RING-0002')&&!labelsUrl.includes('RING-0001'),'Label printing must follow visible page');
 await vm.runInContext("go('hardware')",ctx);
 assert.deepEqual(Array.from(vm.runInContext('state.currentPageTags',ctx)),['RING-0002'],
   'Opening scanner must retain last accepted printable inventory catalogue page');
 console.log('v1.1 UI contract: 10 generated interface / interaction groups passed');
}
run().catch(e=>{console.error(e);process.exitCode=1});
