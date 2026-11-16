/* SMD Hardware Station. Zero third-party JavaScript. Physical devices require on-site validation. */
const hw = {
  scanned:new Map(), records:[], lastFrame:'', lastWeight:null, scaleStatus:'Disconnected',
  scalePort:null,scaleReader:null,scaleRunning:false,scaleBaud:9600,
  cameraStream:null,cameraActive:false,cameraBusy:false,cameraHandle:null
};

function hwSafeTag(raw){
  let tag=String(raw||'').trim().toUpperCase();
  if(tag.startsWith('SMD-STOCK:'))tag=tag.substring('SMD-STOCK:'.length).trim();
  if(!/^[A-Z0-9._/-]{3,80}$/.test(tag))throw Error('Use an SMD stock tag or SMD-STOCK: QR code.');
  return tag;
}
function hwRows(){
 const list=[...hw.scanned.values()];
 return list.map((r,i)=>`<tr><td>${i+1}</td><td><strong class="code">${esc(r.tag)}</strong></td><td>${esc(r.description)}</td><td>${esc(r.location_code)}</td><td>${esc(r.holder||r.custody)}</td><td>${fmt(r.gross_g)} g</td><td>${button('Remove','hw-remove:'+r.tag,'outline tiny')}</td></tr>`).join('');
}
function hwInfo(){
 const n=hw.scanned.size, summary=document.querySelector('#hw-summary'),listing=document.querySelector('#hw-list');
 if(summary)summary.textContent=n+' unique tags scanned · '+[...hw.scanned.values()].filter(x=>x.ownership==='OWNED'&&x.custody==='OWN_STOCK'&&!x.reserved_order_id).length+' free for issue';
 if(listing)listing.innerHTML=hwRows()||`<tr><td colspan="7" class="muted">No tags scanned. Scan with a USB scanner or enter a tag and press Enter.</td></tr>`;
 const select=document.querySelector('#hw-weight-tag');
 if(select){const current=select.value;select.innerHTML='<option value="">Select a scanned tag…</option>'+[...hw.scanned.values()].map(r=>`<option value="${esc(r.tag)}">${esc(r.tag)} · ${esc(r.description.slice(0,28))}</option>`).join('');select.value=hw.scanned.has(current)?current:'';}
}

async function hardwareStation(){
 const records=await api('/api/hardware/weighings?limit=20');
 hw.records=records;
 const openCounts=state.counts.filter(c=>c.status==='OPEN');
 setTimeout(()=>{if(state.view==='hardware')hwInfo();},0);
 return header('Barcode / scale / labels','Hardware station','Scan unique stock tags, capture operator-checked scale readings, and print jewellery labels.')+
 `<div class="explain"><strong>Hardware setup:</strong> Ordinary USB barcode scanners typically act like a keyboard. Focus the scan field and scan. For a camera or USB/serial scale, use a supported browser on HTTPS or localhost. We never silently change booked stock weights or custody.</div>`+
 `<div class="hardware-grid"><section class="card hardware-panel"><div class="section-title">1 · Scan unique stock tags</div>
 <form id="hw-scan-form" class="hardware-inline"><label class="filter-label">Barcode / QR text<input id="hw-scan-tag" autocomplete="off" spellcheck="false" placeholder="Focus here and scan · Enter to add" autofocus required></label><button class="primary" type="submit">Add scan</button></form>
 <div class="row hardware-wrap">${button('Start phone camera','hw-camera-start','outline tiny')}${button('Stop camera','hw-camera-stop','outline tiny')}${button('Clear scans','hw-clear','outline tiny')}</div>
 <div id="hw-camera-box" class="camera-box" hidden><video id="hw-camera-video" autoplay muted playsinline aria-label="Camera scanning preview"></video><p class="hint">Align the SMD QR / barcode in the camera. Camera decoding is browser-dependent; a USB scanner always remains available.</p></div>
 <p class="hint" id="hw-summary" aria-live="polite"></p>
 <div class="table-wrap"><table><thead><tr>${['#','Tag','Description','Location','Holder','Gross',''].map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody id="hw-list"></tbody></table></div>
 <div class="hardware-actions">${button('Issue these pieces on Jangad','hw-issue','outline')}${button('Open most recent piece','hw-detail','outline')}</div>
 <div class="hardware-inline"><label class="filter-label">Open stock count<select id="hw-count-id"><option value="">Choose an open count</option>${openCounts.map(c=>`<option value="${esc(c.id)}">${esc(c.location_name)} · ${esc(c.started_at.slice(0,10))}</option>`).join('')}</select></label>${button('Record scanned tags into count','hw-count','outline')}</div>
 </section>
 <section class="card hardware-panel"><div class="section-title">2 · Digital weighing scale</div>
 <p class="hint">Supports compatible USB-serial/RS-232 ASCII scales via user-approved Web Serial. The operator reviews each reading; the existing stock weight is never overwritten.</p>
 <div class="hardware-inline"><label class="filter-label">Serial baud rate<select id="hw-baud"><option value="9600">9600 (common default)</option><option value="4800">4800</option><option value="2400">2400</option><option value="19200">19200</option><option value="38400">38400</option><option value="115200">115200</option></select></label>
 ${button('Connect scale','hw-connect','primary')}${button('Disconnect','hw-disconnect','outline')}</div>
 <p class="hint" id="hw-connection" role="status">${esc(hw.scaleStatus)}</p>
 <div class="scale-display"><div class="eyebrow">Last received frame</div><strong id="hw-scale-value">${esc(hw.lastWeight||'—')}</strong><code id="hw-scale-raw">${esc(hw.lastFrame||'No scale input yet')}</code></div>
 <div class="formgrid" style="margin-top:15px"><label class="wide">Stock tag for the weighing<select id="hw-weight-tag"><option value="">Select a scanned tag…</option></select></label>
 <label class="wide">Scale frame for manual fallback (e.g. ST,GS,+5.250 g)<input id="hw-manual-frame" placeholder="ST,GS,+5.250 g"><small>Only for demonstration/unsupported scales. Manually entered readings remain operator-attested, not device-certified.</small></label>
 <label class="wide">Allowed difference in grams<input id="hw-tolerance" type="number" step="0.0001" min="0" max="1" value="0.0200"></label></div>
 <div class="hardware-actions">${button('Capture & compare to inventory','hw-capture','primary')}${button('Use stable reading for a new piece','hw-prefill-new','outline')}</div>
 <p class="hint" id="hw-weighing-result" role="status">A comparison requires your explicit confirmation. Unstable or unverified readings will be flagged.</p>
 </section>
 <section class="card hardware-panel"><div class="section-title">3 · Jewellery barcode label printer</div>
 <div class="formgrid"><label>Label stock tags<select id="hw-label-source"><option value="scanned">Scanned selection</option><option value="page">Current inventory catalogue page</option></select></label>
 <label>Paper / label stock<select id="hw-label-layout"><option value="a4">A4 sheet (3 columns)</option><option value="thermal_60x40">Thermal: 60 × 40 mm</option><option value="thermal_50x30">Thermal: 50 × 30 mm</option></select></label>
 <label>Copies per tag<input id="hw-label-copies" type="number" min="1" max="5" value="1"></label></div>
 <div class="explain">Labels are printed through the operating-system printer driver. Select the actual printer in your browser's Print dialog; use Actual size / 100% and match the paper to your printer. No raw USB printer commands are sent.</div>
 ${button('Open print-ready labels','hw-print','primary')}
 </section>
 <section class="card hardware-panel"><div class="section-title">Recorded scale observations</div>
 <p class="hint">Observations are an audit trail, not permission to change inventory weights. A mismatch must be investigated before stock reconciliation.</p>
 <div class="table-wrap"><table><thead><tr>${['Tag','Measured g','Booked g','Difference g','Stability','Result'].map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody id="hw-weighings">${hw.records.map(x=>`<tr><td>${esc(x.tag_snapshot)}</td><td>${esc(x.measured_g)}</td><td>${esc(x.recorded_g)}</td><td>${esc(x.difference_g)}</td><td>${esc(x.stability)}</td><td><span class="pill ${x.assessment==='MATCH'?'own':'out'}">${esc(x.assessment)}</span></td></tr>`).join('')||'<tr><td colspan="6" class="muted">No readings yet</td></tr>'}</tbody></table></div>
 </section></div>`;
}

async function hwAddTag(raw){
 const tag=hwSafeTag(raw);
 if(hw.scanned.has(tag)){
  alertToast('Already scanned: '+tag,true);return;
 }
 if(hw.scanned.size>=250)throw Error('A scan batch is limited to 250 unique pieces. Record this batch first.');
 const item=await api('/api/hardware/lookup?tag='+encodeURIComponent(tag));
 hw.scanned.set(tag,item);hwInfo();
 const input=document.querySelector('#hw-scan-tag');if(input&&state.view==='hardware')input.focus();
 alertToast('Scanned '+tag+' · '+item.custody);
}

function hwLastFrame(raw){
 const text=String(raw||'').trim().replace(/[\u0002\u0003]/g,'');
 if(!text||text.length>160)return;
 hw.lastFrame=text;
 const match=text.match(/([+-]?(?:\d+(?:\.\d{1,4})?|\.\d{1,4}))\s*(g|kg)\b/i);
 hw.lastWeight=match?(Number(match[1])*(match[2].toLowerCase()==='kg'?1000:1)).toFixed(4)+' g':'Unrecognized frame';
 const value=document.querySelector('#hw-scale-value'),rawEl=document.querySelector('#hw-scale-raw');
 if(value)value.textContent=hw.lastWeight;
 if(rawEl)rawEl.textContent=text;
}
function hwConnection(text){hw.scaleStatus=text;const x=document.querySelector('#hw-connection');if(x)x.textContent=text;}

async function hwScaleConnect(){
 if(!window.isSecureContext||!('serial' in navigator))throw Error('Web Serial requires a supported Chromium browser on HTTPS or localhost. Use an ASCII USB/RS-232 serial scale.');
 if(hw.scaleRunning)throw Error('A scale is already connected.');
 const baud=Number(document.querySelector('#hw-baud')?.value||9600);
 if(![2400,4800,9600,19200,38400,115200].includes(baud))throw Error('Unsupported baud rate.');
 // requestPort MUST originate from the user click; no intermediary network calls.
 const port=await navigator.serial.requestPort();
 await port.open({baudRate:baud,dataBits:8,stopBits:1,parity:'none',flowControl:'none'});
 hw.scalePort=port;hw.scaleRunning=true;hw.scaleBaud=baud;
 hwConnection('Connected at '+baud+' baud · waiting for ASCII gram frames');
 (async()=>{
  let buffer='';const decoder=new TextDecoder('utf-8');
  try{
   while(hw.scaleRunning&&port.readable){
    const reader=port.readable.getReader();hw.scaleReader=reader;
    try{
     while(hw.scaleRunning){
      const {value,done}=await reader.read();if(done)break;
      buffer+=decoder.decode(value,{stream:true});
      if(buffer.length>2048)buffer=buffer.slice(-320);
      let index;
      while((index=buffer.search(/[\r\n]/))>=0){
       const line=buffer.slice(0,index);buffer=buffer.slice(index+1);
       if(line.trim())hwLastFrame(line);
      }
     }
    }finally{try{reader.releaseLock();}catch{}hw.scaleReader=null;}
    break;
   }
  }catch(e){if(hw.scaleRunning)hwConnection('Scale read error: '+e.message);}
  finally{
   hw.scaleRunning=false;
   try{await port.close();}catch{}
   if(hw.scalePort===port)hw.scalePort=null;
   if(document.querySelector('#hw-connection'))hwConnection('Disconnected');
  }
 })();
}
async function hwScaleDisconnect(){
 hw.scaleRunning=false;
 try{if(hw.scaleReader)await hw.scaleReader.cancel();}catch{}
 if(!hw.scaleReader&&hw.scalePort){try{await hw.scalePort.close();}catch{}hw.scalePort=null;}
 hwConnection('Disconnected');
}
async function hwCameraStop(){
 hw.cameraActive=false;
 if(hw.cameraHandle){clearTimeout(hw.cameraHandle);hw.cameraHandle=null;}
 if(hw.cameraStream){for(const t of hw.cameraStream.getTracks())t.stop();hw.cameraStream=null;}
 const box=document.querySelector('#hw-camera-box'),video=document.querySelector('#hw-camera-video');
 if(video)video.srcObject=null;if(box)box.hidden=true;
}
async function hwCameraStart(){
 if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia||!('BarcodeDetector' in window))
   throw Error('Camera decoding is unavailable in this browser. Use a USB keyboard barcode scanner instead.');
 if(hw.cameraActive)return;
 const formats=await BarcodeDetector.getSupportedFormats();
 const supported=['qr_code','code_128'].filter(f=>formats.includes(f));
 if(!supported.length)throw Error('This browser cannot decode SMD QR or Code128 labels.');
 const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
 hw.cameraStream=stream;hw.cameraActive=true;
 const video=document.querySelector('#hw-camera-video'),box=document.querySelector('#hw-camera-box');
 if(!video){await hwCameraStop();return;}
 video.srcObject=stream;box.hidden=false;await video.play();
 const detector=new BarcodeDetector({formats:supported});let lastTag='',lastAt=0;
 const tick=async()=>{
  if(!hw.cameraActive)return;
  if(!hw.cameraBusy&&video.readyState>=2){
   hw.cameraBusy=true;
   try{
    const found=await detector.detect(video);
    for(const barcode of found){
      let tag;try{tag=hwSafeTag(barcode.rawValue);}catch{continue;}
      const now=Date.now();if(tag===lastTag&&now-lastAt<1400)continue;
      lastTag=tag;lastAt=now;
      if(!hw.scanned.has(tag))await hwAddTag(tag);
      break;
    }
   }catch(e){if(hw.cameraActive)hwConnection('Camera issue: '+e.message);}
   finally{hw.cameraBusy=false;}
  }
  if(hw.cameraActive)hw.cameraHandle=setTimeout(tick,220);
 };
 tick();
}
function hardwareStopDevices(){hwCameraStop();hwScaleDisconnect();}

async function hardwareAction(action){
 try{
  if(action==='hw-camera-start'){await hwCameraStart();return;}
  if(action==='hw-camera-stop'){await hwCameraStop();return;}
  if(action==='hw-connect'){await hwScaleConnect();return;}
  if(action==='hw-disconnect'){await hwScaleDisconnect();return;}
  if(action==='hw-clear'){hw.scanned.clear();hwInfo();return;}
  if(action.startsWith('hw-remove:')){hw.scanned.delete(action.slice(10));hwInfo();return;}
  if(action==='hw-detail'){
   const latest=[...hw.scanned.values()].at(-1);if(!latest)throw Error('Scan a piece first.');await openDetail(latest.id);return;
  }
  if(action==='hw-issue'){
   if(!hw.scanned.size)throw Error('Scan the stock tags you want to issue first.');
   const invalid=[...hw.scanned.values()].filter(x=>x.ownership!=='OWNED'||x.custody!=='OWN_STOCK'||x.reserved_order_id);
   if(invalid.length)throw Error('Some scanned tags are not freely available for issue: '+invalid.map(x=>x.tag).join(', '));
   openForm('custody-issue');const textarea=document.querySelector('#action-form textarea[name="tags"]');
   if(textarea)textarea.value=[...hw.scanned.keys()].join('\n');return;
  }
  if(action==='hw-count'){
   const id=document.querySelector('#hw-count-id')?.value;
   if(!id)throw Error('Select an open stock count first.');
   if(!hw.scanned.size)throw Error('Scan at least one tag.');
   if(!confirm('Record '+hw.scanned.size+' unique scans into this count? Successful scans are recorded individually.'))return;
   let done=0,errors=[];
   for(const tag of hw.scanned.keys()){
    try{await api('/api/stock-counts/'+encodeURIComponent(id)+'/scan','POST',{tag});done++;}
    catch(e){errors.push(tag+': '+e.message);}
   }
   alertToast(done+' count scans recorded. '+(errors.length?errors.length+' failed — review before closing.':''),!!errors.length);return;
  }
  if(action==='hw-print'){
   const source=document.querySelector('#hw-label-source')?.value;
   const tags=source==='page'?state.currentPageTags:[...hw.scanned.keys()];
   if(!tags.length)throw Error(source==='page'?'Open Stock Inventory to select a page, or scan some tags first.':'Scan tags to print.');
   if(tags.length>100)throw Error('Print a maximum of 100 tags per batch.');
   const layout=document.querySelector('#hw-label-layout')?.value;
   const copies=Number(document.querySelector('#hw-label-copies')?.value);
   if(!Number.isInteger(copies)||copies<1||copies>5)throw Error('Choose 1–5 copies.');
   const params=new URLSearchParams({tags:tags.join(','),layout,copies:String(copies)});
   window.open('/api/inventory/labels?'+params,'_blank','noopener,noreferrer');
   return;
  }
  if(action==='hw-prefill-new'){
   const manual=document.querySelector('#hw-manual-frame')?.value.trim();
   const raw=manual||hw.lastFrame;
   if(!raw)throw Error('Connect the scale and receive a reading first.');
   const parsed=await api('/api/hardware/parse','POST',{raw_frame:raw});
   if(parsed.stability!=='STABLE')throw Error('Only a frame marked STABLE can prefill new stock. Check the balance and its protocol.');
   if(!confirm('Use '+parsed.measured_g+' g as the initial gross weight for a NEW stock item? Verify scale calibration and item identity before saving.'))return;
   openForm('item');
   const gross=document.querySelector('#action-form input[name="gross_g"]');if(gross)gross.value=parsed.measured_g;
   alertToast('Gross weight prefilled from stable reading; review the complete item before saving.');return;
  }
  if(action==='hw-capture'){
   const tag=document.querySelector('#hw-weight-tag')?.value;
   if(!tag)throw Error('Scan the piece and select its tag first.');
   const manual=document.querySelector('#hw-manual-frame')?.value.trim();
   const raw=manual||hw.lastFrame;
   if(!raw)throw Error('No serial reading is available. Connect the scale or supply an example frame.');
   const item=hw.scanned.get(tag);const tolerance=document.querySelector('#hw-tolerance')?.value;
   const origin=manual?'manually entered':'received through the selected serial port';
   if(!confirm('Record '+origin+' reading for '+tag+'?\n'+raw+'\nBook gross: '+item.gross_g+' g\nStock weight will NOT be changed.'))return;
   const result=await api('/api/hardware/weighings','POST',{tag,raw_frame:raw,
        device_label:manual?'Operator-typed frame':'Browser USB serial scale',tolerance_g:tolerance});
   const x=document.querySelector('#hw-weighing-result');
   if(x)x.textContent=result.assessment+': '+result.measured_g+' g measured vs '+result.recorded_g+
     ' g booked (difference '+result.difference_g+' g, '+result.stability+'). No stock amount changed.';
   if(result.assessment==='MISMATCH'||result.stability!=='STABLE')alertToast('Reading requires review: '+result.assessment+' / '+result.stability,true);
   else alertToast('Stable scale reading matched book weight.');
   hw.records=await api('/api/hardware/weighings?limit=20');
   const list=document.querySelector('#hw-weighings');
   if(list)list.innerHTML=hw.records.map(r=>`<tr><td>${esc(r.tag_snapshot)}</td><td>${esc(r.measured_g)}</td><td>${esc(r.recorded_g)}</td><td>${esc(r.difference_g)}</td><td>${esc(r.stability)}</td><td>${esc(r.assessment)}</td></tr>`).join('');
   return;
  }
 }catch(e){alertToast(e.message,true);}
}

let hwScanQueue=Promise.resolve();
document.addEventListener('submit',async event=>{
 if(event.target?.id!=='hw-scan-form')return;
 event.preventDefault();
 const input=document.querySelector('#hw-scan-tag');const text=input?.value||'';if(input)input.value='';
 hwScanQueue=hwScanQueue.then(()=>hwAddTag(text)).catch(e=>alertToast(e.message,true));
 await hwScanQueue;
});
// Keep the last scanner batch only in page memory, never persist tags or camera video.
