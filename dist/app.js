import {createStack} from './easy-stack.js';
import {unitPrice,hasDesign,sizesFor,ALL_SIZES as SIZES} from './pricing.js';
import {icon as toolIcon} from './vendor/icons.js?v=rotate-match-2';
import {validLayers,validDecoration,paintLayers} from './layers.js?v=box';
import {openCheckout} from './checkout.js?v=box';
import './marketplace.js?v=foundation-1';
import {projectName,projectFilename} from './project-file.js';
import {ProjectAutosave} from './project-autosave.js';
import {EditHistory} from './edit-history.js';
import {createArtworkRenderer} from './artwork-renderer.js';
import {createSurfaceEditor} from './surface-editor.js?v=independent';
import {TEXT_DEFAULTS,paintText} from './text-layout.js';
import {PRODUCTS as products} from './products.js';
import {createStudio} from './engine.js?v=box';
const $=id=>document.getElementById(id);
const history=new EditHistory(50,true);let historyReady=false,historyApplying=false,historyTimer=0,historyGesture=false,queuedHistoryActions=[];
const autosave=new ProjectAutosave({onStatus:message=>{if($('autosaveStatus'))$('autosaveStatus').textContent=message}});
let autosaveTimer=0,projectLoading=false,manualSaving=false;
const easyMode=()=>document.body.classList.contains('easy');
const live=typeof BroadcastChannel==='function'?new BroadcastChannel('pressroom-pro-v1'):{postMessage(){}};
let syncing=false,dirty=false,waiting=false,conflict=false;
const recover=autosave.restore.bind(autosave);
autosave.restore=async()=>easyMode()?null:recover();
function notifyConflict(){
 conflict=true;
 $('autosaveStatus').textContent='Newer session in another tab';
 sessionButton.textContent='Resolve changes';
}
const sessionButton=document.createElement('button');
sessionButton.type='button';
sessionButton.textContent='Open linked tab';
const reset=document.createElement('button');
reset.type='button';
reset.textContent='Reset artwork';
reset.style.cssText='display:block;margin:18px auto 0;padding:10px 16px;border:1px solid var(--ds-line);border-radius:24px;background:var(--ds-surface);color:var(--ds-text);cursor:pointer';
const busySession=()=>!historyReady||projectLoading||manualSaving||historyApplying||restoring||historyGesture||$('scene').getAttribute('aria-busy')==='true';
async function receive(force=false){
 if(easyMode())return;
 if(syncing){setTimeout(()=>receive(force),400);return}
 if(busySession()||historyTimer){
  if(!waiting){waiting=true;setTimeout(()=>{waiting=false;receive(force)},400)}
  return;
 }
 syncing=true;
 try{
  await autosave.queue.catch(()=>{});
  const record=await autosave.store.read();
  if(!record?.state&&autosave.version==='entering-pro'){
   autosave.version=null;scheduleAutosave();return;
  }
  if(!record?.state||(!force&&(record.version??null)===autosave.version))return;
  if(easyMode())return;
  if(!force&&(dirty||historyTimer||busySession()))return notifyConflict();
  clearTimeout(autosaveTimer);autosaveTimer=0;
  projectLoading=true;
  try{
   await applyHistoryState(record.state);
   autosave.version=record.version;
   autosave.handle=record.handle||null;
   history.push(captureHistoryState());historyStatus();
   dirty=conflict=false;
   sessionButton.textContent='Open linked tab';
   $('autosaveStatus').textContent='Synced';
  }finally{projectLoading=false}
 }catch{toast('Could not sync this session.')}
 finally{syncing=false}
}
live.onmessage=()=>receive();
autosave.onConflict=notifyConflict;
autosave.onSaved=()=>{
 if(!autosaveTimer)dirty=false;
 live.postMessage('saved');
};
sessionButton.onclick=async()=>{
 if(busySession()||syncing)return;
 if(conflict){
  if(confirm('Load the saved Pro session and discard changes in this tab?'))await receive(true);
  else if(confirm('Use this design instead? This replaces the saved browser session.')){
   const record=await autosave.store.read();
   autosave.version=record?.version??null;autosave.handle=null;
   conflict=false;sessionButton.textContent='Open linked tab';
   await saveProgress();
  }
  return;
 }
 const tab=window.open('about:blank','_blank');
 if(!tab)return toast('Allow pop-ups to open a linked tab.');
 try{
  commitHistory();
  const saved=await saveProgress();
  if(!saved?.browserSaved)throw Error();
  const url=new URL(location.href);url.searchParams.set('editor','pro');
  tab.opener=null;tab.location.replace(url.href);
 }catch{tab.close();toast('Could not save the session. Check browser storage.')}
};
reset.onclick=async()=>{
 if(busySession()||syncing)return toast('Wait for the current edit to finish.');
 if(!confirm('Remove all pictures, words and stamps from both sides of every item in this session? Your bag and saved projects will stay unchanged.'))return;
 finishLayerTransform();
 commitHistory();
 const blank=captureHistoryState();
 blank.surfaces={};
 try{
  await applyHistoryState(blank);
  commitHistory();
  toast('Artwork cleared. Undo to restore it.');
 }catch{toast('Could not reset artwork.')}
};
document.addEventListener('studio-ready',()=>{
 $('saveProject').after(sessionButton);
 document.querySelector('.easy-body [data-slot="1"]').append(reset);
 if(!easyMode()){
  clearTimeout(autosaveTimer);autosaveTimer=0;dirty=false;
  receive();
 }
});
document.addEventListener('mode-changing',()=>{
 if(!easyMode()&&historyReady){
  commitHistory();
  if(dirty&&!conflict){const p=projectPayload();autosave.save(p.workspace,p)}
 }
});
document.addEventListener('mode-changed',()=>{
 if(!historyReady)return;
 if(easyMode()){clearTimeout(autosaveTimer);autosaveTimer=0;return}
 dirty=true;
 // Keep the Easy design until the user chooses which version to continue.
 autosave.handle=null;
 autosave.version='entering-pro';
 receive();
});
let mapEditor,textStyle={...TEXT_DEFAULTS};const productColors={};let savedColours=[];
try{const stored=JSON.parse(sessionStorage.getItem('pressroom-colours-v1')||'{}');savedColours=Array.isArray(stored.saved)?[...new Set(stored.saved.filter(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)).map(c=>c.toLowerCase()))]:[];for(const [id,c] of Object.entries(stored.products||{}))if(products.some(p=>p.id===id)&&Array.isArray(c)&&/^#[0-9a-f]{6}$/i.test(c[1]))productColors[id]=[String(c[0]),c[1]]}catch{}
let colourSaveTimer;
function persistColours(){clearTimeout(colourSaveTimer);colourSaveTimer=setTimeout(writeColours,150)}
function writeColours(){try{sessionStorage.setItem('pressroom-colours-v1',JSON.stringify({saved:savedColours,products:productColors}))}catch{}}
let savedColourKey='';
window.addEventListener('pagehide',writeColours);
function renderSavedColours(){
 const key=JSON.stringify([savedColours,color[1]]);if(key===savedColourKey)return;savedColourKey=key;
 const host=$('savedProductColours');
 host.innerHTML=savedColours.map(c=>`<div class="saved-colour"><button type="button" class="swatch" style="background:${c}" aria-label="Use saved colour ${c}" title="${c}" aria-pressed="${color[1].toLowerCase()===c}" data-saved-colour="${c}"></button><button type="button" class="remove-saved-colour" aria-label="Remove saved colour ${c}" title="Remove ${c}" data-remove-colour="${c}">×</button></div>`).join('');
 host.hidden=!savedColours.length;$('saveProductColour').disabled=savedColours.includes(color[1].toLowerCase());
 host.querySelectorAll('[data-saved-colour]').forEach(b=>b.onclick=()=>setCustomColour(product.id,b.dataset.savedColour));
 host.querySelectorAll('[data-remove-colour]').forEach(b=>b.onclick=()=>{
  const index=savedColours.indexOf(b.dataset.removeColour),restoreFocus=document.activeElement===b;
  savedColours=savedColours.filter(c=>c!==b.dataset.removeColour);persistColours();renderSavedColours();scheduleHistory();
  if(restoreFocus){const buttons=host.querySelectorAll('[data-remove-colour]');(buttons[Math.min(index,buttons.length-1)]||$('saveProductColour')).focus()}
  toast('Saved colour removed');
 });
}

function productPalette(p=product){return p.finishes||colors}
let paletteKey='';
function renderSwatches(){scheduleHistory();productColors[product.id]=color;persistColours();renderSavedColours();const palette=productPalette();const key=JSON.stringify(palette);if(key!==paletteKey){paletteKey=key;$('swatches').innerHTML=palette.map((c,i)=>`<button class="swatch ${color[1]===c[1]?'selected':''}" style="background:${c[1]}" aria-label="${c[0]}" aria-pressed="${color[1]===c[1]}" data-color="${i}"></button>`).join('')}for(const b of $('swatches').children){const selected=palette[+b.dataset.color][1]===color[1];b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',selected)}syncProductColour(product.id,color[1]);$('customProductColor').value=color[1];$('customProductHex').value=color[1];$('colorName').textContent=color[0];$('colorFieldLabel').textContent=product.finishes?'Metal finish':'Colour';document.querySelectorAll('[data-color]').forEach(b=>b.onclick=()=>{color=palette[+b.dataset.color];productColors[product.id]=color;renderSwatches();rebuild()})}

const colors=[['Neutral','#f4f2ec'],['Forest','#344c3d'],['Ink','#30363e'],['Oat','#e5ddc9'],['Lavender','#b4a4c6'],['Clay','#b76e55']];
let product=products[0],color=productColors[products[0].id]||colors[0],qty=1,artMode='art',uploaded=null,hasArt=false,back=false,bag=[];
const sizesFrom=(size='M',n=1)=>Object.fromEntries(SIZES.map(s=>[s,s===size?Math.min(50,n):0]));
let sizeQty=sizesFrom();
const totalQty=()=>product.apparel?sizesFor(product).reduce((sum,s)=>sum+sizeQty[s],0):qty;
// Current side comes from the live editor; other sides from their saved state.
function livePrice(){
 const others={...artByProduct[product.id]};delete others[activeSurface];
 return $('layers').dataset.printable==='true'||hasDesign({surfaces:others})?product.price:unitPrice(product,null);
}
function syncSizes(){
 let grid=$('sizeGrid');
 if(!grid){
  grid=document.createElement('fieldset');grid.id='sizeGrid';
  grid.innerHTML='<legend>Sizes and quantities</legend>'+SIZES.map(s=>'<label>'+s+'<input type="number" inputmode="numeric" min="0" max="50" data-size="'+s+'" aria-label="Quantity for size '+s+'"></label>').join('');
  grid.oninput=e=>{const s=e.target.dataset.size;sizeQty[s]=Math.max(0,Math.min(50,Math.floor(Number(e.target.value))||0));scheduleHistory();$('price').textContent=money(livePrice()*totalQty())};
  grid.onchange=e=>{e.target.value=sizeQty[e.target.dataset.size]};
  $('sizeWrap').parentNode.append(grid);
 }
 grid.hidden=!product.apparel;$('sizeWrap').hidden=true;$('qty').closest('label').hidden=product.apparel;
 grid.querySelectorAll('input').forEach(i=>{i.parentNode.hidden=!sizesFor(product).includes(i.dataset.size);i.value=sizeQty[i.dataset.size]});
 $('price').textContent=money(livePrice()*totalQty());
}
function icon(id){const p=products.find(p=>p.id===id);return `<img class="product-thumb" src="assets/thumbs/${id}.webp?v=${id==='quarter-zip'?'refined-2':'neutral-10'}" alt="${p?.title||'Product preview'}" loading="lazy" decoding="async" width="240" height="240">`}
$('products').innerHTML=products.map(p=>`<button class="product ${p.id==='tee'?'selected':''}" data-product="${p.id}" aria-pressed="${p.id==='tee'}">${icon(p.id)}${p.name}</button>`).join('');
$('catalog').innerHTML=products.map(p=>`<article class="collection-item"><button class="collection-product" data-product="${p.id}"><div class="tile-art" style="background:${p.bg}">${icon(p.id)}<span>↗</span></div><strong>${p.title}</strong><small>${p.desc}</small></button><div class="product-colour"><label for="colour-${p.id}">${p.finishes?'Metal colour':'Product colour'}</label><input type="color" id="colour-${p.id}" data-custom-colour="${p.id}" value="${(p.finishes||colors)[0][1]}" aria-label="${p.title} custom colour"><input class="product-hex" data-colour-hex="${p.id}" value="${(p.finishes||colors)[0][1]}" aria-label="${p.title} colour hex code" maxlength="7" spellcheck="false"></div></article>`).join('');
function syncProductColour(id,value){document.querySelectorAll('[data-custom-colour="'+id+'"],[data-colour-hex="'+id+'"]').forEach(input=>input.value=value)}
function setCustomColour(id,value){if(!/^#[0-9a-f]{6}$/i.test(value))return;productColors[id]=['Custom',value.toLowerCase()];syncProductColour(id,value);persistColours();if(product.id===id){color=productColors[id];renderSwatches();rebuild()}}
for(const [id,c] of Object.entries(productColors))syncProductColour(id,c[1]);
document.querySelectorAll('[data-custom-colour]').forEach(input=>input.oninput=()=>setCustomColour(input.dataset.customColour,input.value));
document.querySelectorAll('[data-colour-hex]').forEach(input=>{input.oninput=()=>setCustomColour(input.dataset.colourHex,input.value);input.onblur=()=>syncProductColour(input.dataset.colourHex,(productColors[input.dataset.colourHex]||productPalette(products.find(p=>p.id===input.dataset.colourHex))[0])[1])});
renderSwatches();
$('saveProductColour').onclick=()=>{const value=color[1].toLowerCase();if(!savedColours.includes(value))savedColours.push(value);persistColours();renderSavedColours();toast('Colour saved for this session')};
$('customProductColor').oninput=()=>setCustomColour(product.id,$('customProductColor').value);
$('customProductHex').oninput=()=>setCustomColour(product.id,$('customProductHex').value);
$('customProductHex').onblur=()=>{$('customProductHex').value=color[1]};
const money=n=>'KSh '+n.toLocaleString('en-KE');
let rebuild=()=>{},redraw=()=>{},rotate=()=>{},zoom=()=>{},save=()=>toast('The preview is still loading.');
function toast(t){$('toast').textContent=t;$('toast').classList.add('visible');clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),3500)}
function updateQuantity(){scheduleHistory();$('price').textContent=money(livePrice()*totalQty());$('qty').textContent=qty}
function update(){ renderSwatches(); $('modelDetails').textContent=product.note||'';$('modelDetails').hidden=!product.note; $('price').textContent=money(livePrice()*totalQty());$('qty').textContent=qty;$('modelNote').textContent=product.title+' / 0'+(products.indexOf(product)+1);syncSizes();document.querySelectorAll('#products button').forEach(b=>{let active=b.dataset.product===product.id;b.classList.toggle('selected',active);b.setAttribute('aria-pressed',active)});}
document.querySelectorAll('[data-product]').forEach(b=>b.onclick=()=>{if(b.dataset.product===product.id){if(b.closest('#catalog'))location.hash='studio';return}artRevision++;artSignature='';productColors[product.id]=color;product=products.find(p=>p.id===b.dataset.product);color=productColors[product.id]||productPalette()[0];update();rebuild();if(b.closest('#catalog'))location.hash='studio'});
$('plus').onclick=()=>{qty=Math.min(99,qty+1);updateQuantity()};$('minus').onclick=()=>{qty=Math.max(1,qty-1);updateQuantity()};
function setView(value){back=value;$('front').classList.toggle('selected',!back);$('back').classList.toggle('selected',back);rotate(back?Math.PI:0)}
$('front').onclick=()=>setView(false);$('back').onclick=()=>setView(true);$('reset').onclick=()=>{setView(false);zoom(0)};$('zoomIn').onclick=()=>zoom(-.5);$('zoomOut').onclick=()=>zoom(.5);
let layers=[], selected=-1;
const panel=document.createElement('div');
panel.id='layers';
$('textPanel').after(panel);
panel.innerHTML=`<div class="layerBar"><strong>Layers</strong><button id="addPicture">+ Image</button><button id="addWords">+ Text</button></div>
<div id="layerList"></div><div id="layerTools">
<div class="layer-transform" role="group" aria-label="Transform selected layer"></div>
<div id="transformHelp" hidden><span role="status"></span><button id="finishTransform">Done</button></div>
<input id="layerName" aria-label="Layer name" maxlength="100" placeholder="Layer name">
<div class="layerBar"><button id="raiseLayer">↑ Up</button><button id="lowerLayer">↓ Down</button><button id="copyLayer">Copy</button><button id="deleteLayer">Delete</button></div>
<details id="fineTransform"><summary>Fine adjustments</summary></details></div>`;
const ranges={x:['Left / right',-50,50],y:['Up / down',-50,50],zoom:['Size',1,200],rotation:['Turn',-180,180],opacity:['Opacity',0,100]};
for(const [key,[title,min,max]] of Object.entries(ranges)){
 const label=document.createElement('label');
 label.innerHTML=title+'<input type="range" min="'+min+'" max="'+max+'"><output></output>';
 $(key==='opacity'?'layerTools':'fineTransform').append(label);
 label.querySelector('input').oninput=e=>{
  const value=+e.target.value,p=currentPlacement;
  if(key==='x')place({x:value*spec.maxW/100});
  if(key==='y')place({y:-value*spec.maxH/100});
  if(key==='rotation')place({angle:-value});
  if(key==='zoom'){
   const factor=value*spec.w/(100*p.w);
   scaleLayerFonts(factor);
   place({w:p.w*factor,h:p.h*factor});
  }
  if(key==='opacity')layers[selected].opacity=value;
  syncRanges();redraw();
 };
}
function syncRanges(){
 const layer=layers[selected];if(!layer)return;
 Object.keys(ranges).forEach((key,i)=>{
  const label=$('layerTools').querySelectorAll('label')[i];
  const p=currentPlacement;
  const value=p&&spec?Math.round(({x:p.x*100/spec.maxW,y:-p.y*100/spec.maxH,rotation:-p.angle,zoom:p.w*100/spec.w,opacity:layer.opacity})[key]):layer[key];
  label.querySelector('input').value=value;
  const directions={x:['Left','Right'],y:['Up','Down'],rotation:['Left','Right']};
  const direction=value&&directions[key]?directions[key][Number(value>0)]+' ':'';
  label.querySelector('output').textContent=direction+Math.abs(value)+(key==='rotation'?'°':'%');
 });
}
function layerTitle(l){return l.name||l.filename||l.text.trim().slice(0,32)||'Text'}
const transformHints={
 translate:'Drag inside to move. Use ↕ for depth.',
 rotate:'Drag a round handle to rotate. Shift snaps to 15°.',
 scale:'Drag a corner to resize or a midpoint to stretch.'
};
let activeTool=null;
const productTools=document.createElement('div');
productTools.id='productTransform';productTools.className='product-transform';
productTools.innerHTML='<button id="editObject" aria-pressed="false">Transform product</button><button id="resetObject">Reset pose</button>';
$('swatches').before(productTools);
let objectEditing=false,decoration=null;
function toggleObject(enabled){
 objectEditing=enabled;
 $('editObject').setAttribute('aria-pressed',String(enabled));
 $('editObject').textContent=enabled?'Done transforming':'Transform product';
 engine?.setObjectMode(enabled);
}
$('editObject').onclick=()=>{
 if(!engine||!currentPlacement)return;
 const next=!objectEditing;
 finishLayerTransform();
 if(next)toggleObject(true);
};
$('resetObject').onclick=()=>{
 if(!engine)return;
 engine.setObjectPose(null);
 saveDecoration({pose:null});
};
function saveDecoration(patch){
 decoration={...decoration,...patch};
 const bank=artByProduct[product.id]??={};
 bank.front={...bank.front,decoration};
 snapshotSurface();commitHistory();
}
async function restoreDecoration(){
 decoration=artByProduct[product.id]?.front?.decoration||null;
 if(!validDecoration(decoration))throw Error('Invalid stamp data');
 engine.setObjectPose(decoration?.pose);
 await engine.restoreInk(decoration?.atlas);
}
async function stampSelected(){
 if(!layers[selected]||restoring||projectLoading||historyApplying)return;
 try{
  await flushArtwork();commitHistory();
  const atlas=engine.stamp();
  if(!atlas){toast('Move the design onto a printable surface.');return}
  const l=layers[selected];
  const stamp={side:activeSurface,name:layerTitle(l),filename:l.filename||'',...layerPose()};
  saveDecoration({atlas,stamps:[...(decoration?.stamps||[]),stamp]});
  toast('Stamped. Move the layer to place another copy.');
 }catch(error){console.error(error);toast('Unable to stamp this design.')}
}
function showLayerTool(mode){
 activeTool=mode;
 for(const button of panel.querySelectorAll('[data-layer-tool]')){
  button.setAttribute('aria-pressed',String(button.dataset.layerTool===mode));
 }
 $('transformHelp').hidden=!mode;
 $('transformHelp').querySelector('span').textContent=transformHints[mode]||'';
 const hint=document.querySelector('.easy-drag');
 if(hint)hint.textContent=transformHints[mode]||'Tap artwork to edit · drag to spin · pinch to zoom';
 document.dispatchEvent(new Event('transform-tools-changed'));
}
function finishLayerTransform(){
 if(objectEditing)toggleObject(false);
 if(!activeTool)return;
 $('freeTransform').checked=false;
 engine?.setFreeTransform(false);
 engine?.setGuides(step==='place'&&$('printGuides').checked);
 showLayerTool(null);
}
for(const tool of document.querySelectorAll('[data-transform-mode]')){
 const mode=tool.dataset.transformMode;
 const button=document.createElement('button');
 button.type='button';
 button.dataset.layerTool=mode;
 button.setAttribute('aria-pressed','false');
 button.innerHTML=toolIcon(mode==='translate'?'move':mode)+tool.textContent;
 button.onclick=()=>activeTool===mode?finishLayerTransform():useLayerTool(tool);
 panel.querySelector('.layer-transform').append(button);
}
$('finishTransform').onclick=finishLayerTransform;
document.addEventListener('finish-layer-transform',finishLayerTransform);
document.addEventListener('viewport-navigation',finishLayerTransform);
document.addEventListener('keydown',e=>{if(e.key==='Escape')finishLayerTransform()});
const layerPicker=document.createElement('select');
layerPicker.setAttribute('aria-label','Layer to position');
layerPicker.id='placementLayer';
const pickerLabel=document.createElement('label');
pickerLabel.htmlFor='placementLayer';
pickerLabel.className='control-label';
pickerLabel.textContent='Layer to position';
$('printSide').after(pickerLabel,layerPicker);
layerPicker.onchange=()=>{syncLayer();selectLayer(+layerPicker.value)};
function refreshPicker(){
 pickerLabel.hidden=layerPicker.hidden=layers.length<2;
 layerPicker.replaceChildren(...layers.map((l,i)=>new Option((i+1)+' · '+layerTitle(l),i)).reverse());
 layerPicker.value=String(selected);
}
function applyLock(){
 const locked=!!layers[selected]?.locked;
 engine?.setLocked(locked);
 for(const id of ['layerTools','textPanel'])$(id).inert=locked;
 for(const id of Object.values(numeric))if($(id))$(id).disabled=locked;
}

const stackHost=document.createElement('section');
stackHost.id='easyStack';
panel.before(stackHost);
let applyingStack=false;
const refreshStack=createStack(stackHost,layer=>{
 syncLayer();selectLayer(layers.indexOf(layer));
},next=>{
 finishLayerTransform();
 syncLayer();
 const current=layers[selected];
 layers=next;
 applyingStack=true;
 try {
   selectLayer(current && next.includes(current)?next.indexOf(current):next.length-1);
   scheduleHistory();
 } finally { applyingStack=false }
 return layers[selected];
});
function showStack(){
 if(!applyingStack && document.body.classList.contains('easy'))
   refreshStack(layers,layers[selected],activeSurface);
}
document.addEventListener('easy-enter',showStack);
$('designText').addEventListener('input',()=>{syncLayer();showStack()});
function drawList(){
 showStack();
 refreshPicker();
 const list=$('layerList');list.replaceChildren();
 layers.forEach((l,i)=>{
  const row=document.createElement('div'),pick=document.createElement('button'),eye=document.createElement('button');
  row.className='layerBar';pick.textContent=(l.mode==='text'?'T · ':'▧ · ')+layerTitle(l);
  pick.setAttribute('aria-pressed',String(i===selected));
  pick.onclick=()=>{syncLayer();selectLayer(i)};
  eye.textContent=l.visible?'Hide':'Show';
  eye.onclick=()=>{l.visible=!l.visible;drawList();redraw()};
  const tool=(label,path,run)=>{const b=document.createElement('button');b.type='button';b.className='layerIcon';b.title=label;b.setAttribute('aria-label',label+' · '+layerTitle(l));b.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="'+path+'"/></svg>';b.onclick=run;return b};
  const lock=tool(l.locked?'Unlock layer':'Lock layer',l.locked?'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4':'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8-1',()=>{finishLayerTransform();l.locked=!l.locked;drawList();scheduleHistory()});
  lock.setAttribute('aria-pressed',String(!!l.locked));
  const bin=tool('Delete layer','M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',()=>{syncLayer();selectLayer(i);removeLayer();scheduleHistory()});
  bin.disabled=!!l.locked;
  row.append(pick,eye,lock,bin);list.prepend(row);
 });
 applyLock();
 $('layerTools').hidden=selected<0;
 $('fineTransform').open=false;
 $('raiseLayer').disabled=selected===layers.length-1;
 $('lowerLayer').disabled=selected<=0;
 $('layerName').value=layers[selected]?.name||'';
 $('layerName').placeholder=layers[selected]?layerTitle(layers[selected]):'Layer name';
 syncRanges();
}
function layerPose(){
 return {placement:{...currentPlacement},anchor:engine.getPrintAnchor(),
  areaSize:engine.getPrintAreaSize(),mapping:engine.getMapping()};
}
function syncLayer(){
 const l=layers[selected];
 if(l&&currentPlacement&&engine&&!restoring)Object.assign(l,layerPose());
 if(l?.mode==='text'){
  Object.assign(l,{text:$('designText').value,ink:$('ink').value,textStyle:{...textStyle}});
  const b=$('layerList').querySelector('.layerBar > button:first-child[aria-pressed=true]');
  if(b)b.textContent='T · '+layerTitle(l);
 }
 hasArt=layers.some(l=>l.visible&&l.opacity>0&&(l.mode==='art'?l.bitmap:l.text.trim()));
 panel.dataset.printable=String(hasArt||!!decoration?.atlas?.length);$('price').textContent=money(livePrice()*totalQty());
}
function selectLayer(i){
 finishLayerTransform();
 selected=i;const l=layers[i];
 resizeOrigin=null;
 if(l?.placement&&engine){
  currentPlacement={...l.placement};
  engine.activateLayer(l);
  syncPrintAreaSize(engine.getPrintAreaSize());
  if($('surfaceMapping'))$('surfaceMapping').value=engine.getMapping();
  placementInputs();
 }
 artMode=l?.mode||'art';uploaded=l?.bitmap||null;
 $('designText').value=l?.text||'';$('ink').value=l?.ink||'#313e36';
 textStyle=sanitiseTextStyle(l?.textStyle);syncTextControls();
 $('artName').textContent=l?.filename||'No artwork selected';
 $('clearArt').disabled=!uploaded;
 for(const m of ['art','text']){
  $(m+'Panel').hidden=m!==artMode;$(m+'Tab').classList.toggle('selected',m===artMode);
 }
 drawList();syncLayer();
 if(!restoring){
  if(l&&layers.length>1)composite();
  redraw();
 }
}
function newLayer(mode,extra={}){
 syncLayer();
 layers.push({...layerPose(),mode,name:'',text:'',ink:'#313e36',visible:true,x:0,y:0,rotation:0,zoom:100,opacity:100,...extra});
 selectLayer(layers.length-1);
}
function tab(mode){
 syncLayer();
 const i=layers.findLastIndex(l=>l.mode===mode);
 if(i<0&&mode==='text')newLayer(mode);else selectLayer(i);
}
$('addPicture').onclick=()=>$('upload').click();
$('addWords').onclick=()=>{newLayer('text');$('designText').focus()};
$('layerName').onchange=e=>{layers[selected].name=e.target.value.trim();drawList();redraw()};
$('copyLayer').onclick=()=>{syncLayer();const l=layers[selected];newLayer(l.mode,{...l,name:layerTitle(l)+' copy'})};
function moveLayer(delta){
 syncLayer();const i=selected+delta;
 layers.splice(i,0,layers.splice(selected,1)[0]);selectLayer(i);
}
$('raiseLayer').onclick=()=>moveLayer(1);
$('lowerLayer').onclick=()=>moveLayer(-1);
function removeLayer(){
 finishLayerTransform();
 if(selected<0||layers[selected].locked)return;
 layers.splice(selected,1);selectLayer(Math.min(selected,layers.length-1));
}
$('deleteLayer').onclick=removeLayer;
async function loadLayers(data){
 if(!validLayers(data?.layers))throw Error('Invalid layers');
 const saved=data?.layers??(data?.hasArt?[{mode:data.mode,text:data.text,ink:data.ink,textStyle:data.textStyle,filename:'Uploaded image',image:data.mode==='art'?data.image:null}]:[]);
 layers=await Promise.all(saved.map(async l=>{
  const layer={placement:{...data.placement},mapping:data.mapping||'project',anchor:data.anchor||null,areaSize:data.areaSize||null,visible:true,x:0,y:0,zoom:100,rotation:0,opacity:100,name:'',...l,bitmap:null,textStyle:sanitiseTextStyle(l.textStyle)};
  if(l.mode==='art'){
   if(!/^data:image\/(png|jpeg);base64,/i.test(l.image))throw Error('Invalid image');
   layer.bitmap=new Image();layer.bitmap.src=l.image;await layer.bitmap.decode();
   layer.filename||='Uploaded image';
  }
  return layer;
 }));
 selectLayer(Number.isInteger(data?.selected)&&layers[data.selected]?data.selected:layers.length-1);
}
// Cache pixels independently so moving one projector never repaints its siblings.
const layerPixels=new WeakMap();
function layerCanvas(l){
 if(!l.visible||!l.opacity||(!l.bitmap&&!l.text.trim()))return null;
 const p=l.placement;
 const signature=JSON.stringify([p.w,p.h,l.text,l.textStyle,l.ink,l.zoom,l.rotation,l.x,l.y,l.opacity]);
 let entry=layerPixels.get(l);
 if(entry?.signature!==signature){
  const canvas=document.createElement('canvas');
  const overflow=paintLayers(canvas,[l],p,paintText);
  entry={canvas,signature,overflow};layerPixels.set(l,entry);
 }
 return entry.canvas;
}
function composite(){
 const entries=layers.map(l=>({...l,canvas:layerCanvas(l)}));
 if(selected<0)entries.push({...layerPose(),canvas:null});
 engine.setLayers(entries,selected<0?layers.length:selected);
 artSignature='';
 $('scene').dataset.artworkRenderer='main';
 $('textLayoutStatus').textContent=layerPixels.get(layers[selected])?.overflow?'Text reaches the edge of the design frame.':'';
 updateAnchorStatus(engine.getPrintAnchor());validatePlacement();snapshotSurface();mapEditor?.render();
}
function mapLayers(){
 if(layers.length===1&&selected===0)return [{placement:currentPlacement,canvas:hasArt?canvas:null}];
 return layers.map((l,i)=>({placement:i===selected?currentPlacement:l.placement,canvas:layerCanvas(l)}));
}

$('artTab').onclick=()=>tab('art');$('textTab').onclick=()=>tab('text');$('designText').oninput=()=>{hasArt=!!$('designText').value;redraw()};$('ink').oninput=()=>redraw();$('scale').oninput=()=>{$('scaleValue').textContent=$('scale').value+'%';redraw()};$('clearArt').onclick=removeLayer;
function file(f){if(!f)return;if(!['image/png','image/jpeg'].includes(f.type)||f.size>10*1024*1024){toast('Choose a PNG or JPG smaller than 10 MB.');return}const modelId=product.id,side=activeSurface;$('upload').value='';const reader=new FileReader();reader.onload=()=>{const img=new Image();img.onload=()=>{if(product.id!==modelId||side!==activeSurface)return toast('Choose the file again for this product.');newLayer('art',{bitmap:img,image:reader.result,filename:f.name});$('artName').textContent=f.name;const factor=Math.min(spec.maxW*.85/img.width,spec.maxH*.85/img.height);place({x:0,y:0,w:Math.max(10,img.width*factor),h:Math.max(10,img.height*factor),angle:0});$('artPanel').hidden=false;$('textPanel').hidden=true;$('artTab').classList.add('selected');$('textTab').classList.remove('selected');redraw();engine.focusDesign()};img.src=reader.result};reader.readAsDataURL(f)}

$('upload').onchange=e=>file(e.target.files[0]);const drop=document.querySelector('.upload');drop.ondragover=e=>{e.preventDefault();drop.style.background='var(--accent-bg)'};drop.ondragleave=()=>drop.style.background='';drop.ondrop=e=>{e.preventDefault();drop.style.background='';file(e.dataTransfer.files[0])};
$('download').onclick=()=>save();
function modal(title,html){$('modalTitle').textContent=title;$('modalBody').innerHTML=html;$('modal').showModal()};$('close').onclick=()=>$('modal').close();$('modal').onclick=e=>{if(e.target===$('modal'))$('modal').close()};
$('how').onclick=()=>modal('An idea. Made tangible.','<p>01 · Choose your merchandise and colour.</p><p>02 · Upload artwork or add your own words. Rotate the preview to explore your design.</p><p>03 · Review your design and pay the listed merchandise total with M-Pesa.</p><p><small>Packaging and delivery are not included in the merchandise payment and may cost extra before dispatch.</small></p>');
function bagView(){openCheckout(bag,index=>{bag.splice(index,1);$('count').textContent=bag.reduce((sum,item)=>sum+item.quantity,0)})}
$('bag').onclick=bagView;$('add').onclick=async()=>{
 if(!currentPlacement||$('scene').getAttribute('aria-busy')==='true')return toast('Your merchandise is still loading.');
 const order=product.apparel?sizesFor(product).filter(s=>sizeQty[s]>0).map(s=>[s,sizeQty[s]]):[['One size',qty]];
 if(!order.length)return toast('Enter a quantity for at least one size.');
 if(bag.length+order.length>80)return toast('Your order can hold up to 80 size lines.');
 const button=$('add');button.disabled=true;
 try{await flushArtwork();const payload=projectPayload(),{workspace,...design}=payload;const blob=await engine.capture({width:800,ratio:1,transparent:false});if(!blob)throw Error('Preview unavailable');const preview=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob)});for(const [size,quantity] of order)bag.push({productID:product.id,title:product.title,color:color[1],colorLabel:color[0],quantity,size,estimateKES:unitPrice(product,design)*quantity,design:structuredClone(design),preview});$('count').textContent=bag.reduce((sum,item)=>sum+item.quantity,0);bagView()}catch{toast('Could not prepare the design preview. Please try again.')}finally{button.disabled=false}
};$('creatorBtn').onclick=()=>{tab('text');$('designText').value='OFFLINE CLUB';product=products.find(p=>p.id==='hoodie');color=colors[1];document.querySelector('[data-color="1"]').click();update();rebuild();location.hash='studio';toast('Creator collection starter loaded. Make it your own.')};
let engine,currentModel=null,activeSurface='front',step='design',spec,currentPlacement,artByProduct={},restoring=false,captureURL=null;
const stepNames=['design','place','share'];
const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=1024;
const numeric={x:'posX',y:'posY',w:'printW',h:'printH',angle:'printAngle'};
function snapshotSurface(record=true){if(restoring||!currentPlacement)return;syncLayer();artByProduct[product.id]??={};artByProduct[product.id][activeSurface]={...(activeSurface==='front'&&decoration?{decoration}:{}),layers:layers.map(({bitmap,...l})=>({...l,textStyle:{...l.textStyle}})),selected,mode:artMode,hasArt,text:$('designText').value,ink:$('ink').value,image:null,scale:+$('scale').value,textStyle:{...textStyle},placement:{...currentPlacement},anchor:engine?.getPrintAnchor()||null,areaSize:engine?.getPrintAreaSize()||null,mapping:engine?.getMapping()||'wrap'};if(record)scheduleHistory()}
// Keep physical dimensions positive, including pasted values.
for(const id of ['printW','printH','printAreaWidth','printAreaHeight','textSize']){
 const input=$(id);
 input.addEventListener('beforeinput',event=>{
  if(event.data?.includes('-'))event.preventDefault();
 });
 input.addEventListener('input',()=>{
  if(input.valueAsNumber<0)input.value=input.min;
 },true);
 input.addEventListener('blur',()=>{
  if(id==='textSize')input.value=textStyle.size;
  else if(id==='printW'||id==='printH')placementInputs();
  else if(engine&&currentPlacement)syncPrintAreaSize(engine.getPrintAreaSize());
 });
}
function placementInputs(){if(!currentPlacement)return;syncRanges();$('visualRotation').value=currentPlacement.angle;const angle=Math.round(currentPlacement.angle);
 $('visualRotationValue').textContent=document.body.classList.contains('easy')&&angle?(angle<0?'Right ':'Left ')+Math.abs(angle)+'°':angle+'°';for(const [key,id] of Object.entries(numeric))$(id).value=Math.round(currentPlacement[key]*10)/10;}
function validatePlacement(){if(!spec||!currentPlacement)return;const p=currentPlacement,angle=p.angle*Math.PI/180,w=Math.abs(p.w*Math.cos(angle))+Math.abs(p.h*Math.sin(angle)),h=Math.abs(p.w*Math.sin(angle))+Math.abs(p.h*Math.cos(angle));const outside=Math.abs(p.x)+w/2>spec.maxW/2||Math.abs(p.y)+h/2>spec.maxH/2;$('placementStatus').textContent=outside?(engine?.getMapping()==='wrap'?'Artwork extends beyond the print guide and continues across the model surface.':'Artwork extends beyond the print boundary. The excess will be cropped; guide shapes are not printed.'):'';return engine?.getMapping()==='wrap'||!outside}
function place(p){currentPlacement={...currentPlacement,...p};placementInputs();engine?.place(currentPlacement);validatePlacement();snapshotSurface();mapEditor?.render()}
async function restoreSurface(surface,keepView=false){finishLayerTransform();artRevision++;artSignature='';restoring=true;activeSurface=surface;$('printSide').value=surface;engine.setSide(surface,keepView);const data=artByProduct[product.id]?.[surface];engine.setMapping(data?.mapping||(data?'project':'wrap'));if($('surfaceMapping'))$('surfaceMapping').value=engine.getMapping();engine.setPrintAnchor(data?.anchor||null);syncPrintAreaSize(engine.setPrintAreaSize(data?.areaSize||null));updateAnchorStatus(data?.anchor||null);currentPlacement={...(data?.placement||{x:0,y:0,w:spec.w,h:spec.h,angle:0})};await loadLayers(data);$('scale').value=100;placementInputs();engine.place(currentPlacement);updateAnchorStatus(engine.getPrintAnchor());restoring=false;redraw();validatePlacement()}
let artworkRenderer=createArtworkRenderer(),artRevision=0,artSignature='',renderFrame=0,renderPromise=Promise.resolve(),artworkSource=null,artworkSourceID=0;
function renderOnMainThread(){if(!engine||!currentPlacement)return;$('scene').dataset.artworkRenderer='main';const p=currentPlacement;const aspect=p.h/p.w;const detail=artMode==='art'&&uploaded?Math.min(4096,Math.max(1024,uploaded.naturalWidth,uploaded.naturalHeight)):2048;canvas.width=aspect>1?Math.max(1,Math.round(detail/aspect)):detail;canvas.height=aspect>1?detail:Math.max(1,Math.round(detail*aspect));const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.clearRect(0,0,w,h);let overflow=false;if(hasArt){ctx.save();ctx.translate(w/2,h/2);const scale=+$('scale').value/100;ctx.scale(scale,scale);if(artMode==='text'){overflow=paintText(ctx,$('designText').value,textStyle,{width:w,height:h,frameWidthMm:p.w,color:$('ink').value}).overflow}else if(uploaded){const r=Math.min(w/uploaded.width,h/uploaded.height);ctx.drawImage(uploaded,-uploaded.width*r/2,-uploaded.height*r/2,uploaded.width*r,uploaded.height*r)}ctx.restore()}$('textLayoutStatus').textContent=overflow?'Text reaches the edge of the design frame.':'';engine.setArtwork(canvas);validatePlacement();snapshotSurface();mapEditor?.render()};
function finishArtwork(overflow){$('scene').dataset.artworkRenderer='worker';$('textLayoutStatus').textContent=overflow?'Text reaches the edge of the design frame.':'';engine.setArtwork(canvas);validatePlacement();snapshotSurface();mapEditor?.render()}
// Grow the texture frame before drawing so canvas edges cannot crop the design.
function scaleLayerFonts(factor){
 syncLayer();
 const l=layers[selected];if(l?.mode==='text')l.textStyle.size=Math.max(8,l.textStyle.size*factor);
 if(artMode==='text'){textStyle={...layers[selected].textStyle};syncTextControls()}
}
function growArtworkFrame(){
 if(!hasArt||!currentPlacement)return;
 const p=currentPlacement,scale=+$('scale').value/100;
 if(scale!==1){
  scaleLayerFonts(scale);
  place({w:p.w*scale,h:p.h*scale});
  $('scale').value=100;$('scaleValue').textContent='100%';syncTextControls();
 }
 if(artMode==='text'){
  const ctx=canvas.getContext('2d');
  // Measure in millimetres; a second pass accounts for reflow after width growth.
  for(let i=0;i<2;i++){
   const p=currentPlacement,bounds=paintText(ctx,$('designText').value,textStyle,{width:p.w,height:p.h,frameWidthMm:p.w,color:$('ink').value,measureOnly:true});
   const w=Math.max(p.w,bounds.width),h=Math.max(p.h,bounds.height);
   if(w>p.w+.001||h>p.h+.001)place({w,h});
  }
 }
 // Projection mode also needs its guide to encompass the artwork.
 if(engine.getMapping()!=='wrap'){
  const p=currentPlacement,a=p.angle*Math.PI/180;
  const w=2*Math.abs(p.x)+Math.abs(p.w*Math.cos(a))+Math.abs(p.h*Math.sin(a));
  const h=2*Math.abs(p.y)+Math.abs(p.w*Math.sin(a))+Math.abs(p.h*Math.cos(a));
  if(w>spec.maxW||h>spec.maxH)syncPrintAreaSize(engine.setPrintAreaSize({w:Math.max(w,spec.maxW),h:Math.max(h,spec.maxH)}));
 }
}
async function renderArtwork(){
 if(!engine||!currentPlacement)return;
 syncLayer();growArtworkFrame();syncLayer();
 if(layers.length>1||selected<0&&layers.length)return composite();
 if(!hasArt){canvas.width=canvas.height=1;engine.setArtwork(null);artSignature='';$('textLayoutStatus').textContent='';validatePlacement();snapshotSurface();mapEditor?.render();return}
 const l=layers[0];if(l.x||l.y||l.rotation||l.zoom!==100||l.opacity!==100){const overflow=paintLayers(canvas,[l],currentPlacement,paintText);artSignature='';finishArtwork(overflow);return}
 const p=currentPlacement,aspect=p.h/p.w,detail=artMode==='art'&&uploaded?Math.min(4096,Math.max(1024,uploaded.naturalWidth,uploaded.naturalHeight)):2048;
 const data={width:aspect>1?Math.max(1,Math.round(detail/aspect)):detail,height:aspect>1?detail:Math.max(1,Math.round(detail*aspect)),source:artMode==='art'?uploaded?.src||null:null,mode:artMode,hasArt,text:$('designText').value,style:{...textStyle},frameWidth:artMode==='text'?p.w:0,color:$('ink').value,scale:+$('scale').value/100};
 if(data.source!==artworkSource){artworkSource=data.source;artworkSourceID++}
 const signature=product.id+activeSurface+JSON.stringify({...data,source:artworkSourceID});
 if(signature===artSignature){snapshotSurface();mapEditor?.render();return}
 const revision=artRevision;
 if(!artworkRenderer){renderOnMainThread();artSignature=signature;return}
 try{const result=await artworkRenderer.render(data);if(!result)return;if(revision!==artRevision){result.bitmap.close();return}canvas.width=data.width;canvas.height=data.height;canvas.getContext('2d').drawImage(result.bitmap,0,0);result.bitmap.close();finishArtwork(result.overflow);artSignature=signature}catch{artworkRenderer?.dispose();artworkRenderer=null;if(revision===artRevision){renderOnMainThread();artSignature=signature}}
}
redraw=()=>{artRevision++;cancelAnimationFrame(renderFrame);renderFrame=requestAnimationFrame(()=>{renderFrame=0;renderPromise=renderArtwork()})};
async function flushArtwork(){if(renderFrame){cancelAnimationFrame(renderFrame);renderFrame=0;renderPromise=renderArtwork()}await renderPromise}


function gotoStep(next){finishLayerTransform();if(next==='place')refreshPicker();if(next==='scene'){document.dispatchEvent(new CustomEvent('viewport-panel',{detail:'scene'}));return}step=next;if(next!=='place'){$('movePrintArea').checked=false;$('freeTransform').checked=false;engine?.setMoveArea(false);engine?.setFreeTransform(false)}document.querySelectorAll('[data-panel]').forEach(p=>p.hidden=p.dataset.panel!==next);document.querySelectorAll('[data-step]').forEach(b=>{b.classList.toggle('selected',b.dataset.step===next);b.setAttribute('aria-current',b.dataset.step===next?'step':'false')});const i=stepNames.indexOf(next);$('previousStep').disabled=i===0;$('nextStep').disabled=i===2;$('nextStep').textContent=['Edit placement →','Export mockup →','Ready to export'][i];engine?.setGuides(next==='place'&&$('printGuides').checked);$('studio').dataset.step=next;mapEditor?.render();}
document.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>gotoStep(b.dataset.step));$('previousStep').onclick=()=>gotoStep(stepNames[Math.max(0,stepNames.indexOf(step)-1)]);$('nextStep').onclick=()=>gotoStep(stepNames[Math.min(stepNames.length-1,stepNames.indexOf(step)+1)]);
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{engine?.view(b.dataset.view);document.querySelectorAll('[data-view]').forEach(x=>x.classList.toggle('selected',x===b))});
$('printSide').onchange=async()=>{snapshotSurface();await restoreSurface($('printSide').value)};
for(const [key,id] of Object.entries(numeric))$(id).oninput=()=>{const input=$(id);let value=Number(input.value);if(input.value===''||!Number.isFinite(value))return;if(key==='w'||key==='h')value=Math.max(.1,value);const p={[key]:value};if($('lockAspect').checked&&(key==='w'||key==='h')){const ratio=currentPlacement.w/currentPlacement.h;if(key==='w')p.h=Math.max(.1,value/ratio);else p.w=Math.max(.1,value*ratio)}place(p);redraw()};
document.querySelectorAll('[data-nudge]').forEach(b=>b.onclick=()=>{const delta=+$('nudgeStep').value;const vectors={up:[0,delta],down:[0,-delta],left:[-delta,0],right:[delta,0]},[x,y]=vectors[b.dataset.nudge];place({x:currentPlacement.x+x,y:currentPlacement.y+y})});
$('centerArt').onclick=()=>place({x:0,y:0});$('resetPlacement').onclick=()=>{place({x:0,y:0,w:spec.w,h:spec.h,angle:0});redraw()};$('printGuides').onchange=()=>engine?.setGuides($('printGuides').checked);
document.querySelectorAll('[data-place]').forEach(b=>b.onclick=()=>{if(!spec)return;const p=b.dataset.place;place(p==='left'?{x:-spec.maxW*.25,y:spec.maxH*.2,w:spec.maxW*.3,h:spec.maxW*.3,angle:0}:p==='chest'?{x:0,y:spec.maxH*.12,w:spec.w,h:spec.h,angle:0}:{x:0,y:0,w:spec.w,h:spec.h,angle:0});redraw()});
const sceneValues=()=>({light:$('lightPreset').value,intensity:+$('lightIntensity').value,azimuth:+$('lightAzimuth').value,elevation:+$('lightElevation').value,exposure:+$('exposure').value,background:$('backgroundColor').value,backgroundMode:$('backgroundMode').value,shadow:$('groundShadow').checked});
function updateScene(){engine?.settings(sceneValues());scheduleHistory();for(const id of ['lightIntensity','lightAzimuth','lightElevation','exposure'])$(id+'Value').textContent=$(id).value+(id==='lightAzimuth'||id==='lightElevation'?'°':'')}
for(const id of ['lightPreset','lightIntensity','lightAzimuth','lightElevation','exposure','backgroundColor','backgroundMode','groundShadow'])$(id).oninput=updateScene;
document.querySelectorAll('[data-bg]').forEach(b=>b.onclick=()=>{$('backgroundColor').value=b.dataset.bg;$('backgroundMode').value='solid';updateScene()});
for(const id of ['cameraAzimuth','cameraElevation'])$(id).oninput=()=>engine?.orbit(+$('cameraAzimuth').value,+$('cameraElevation').value);
function downloadBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000)}
async function capture(){if(!engine||!currentPlacement||$('scene').getAttribute('aria-busy')==='true'){toast('Your merchandise is still loading.');return}await flushArtwork();$('capture').disabled=true;$('capture').textContent='Creating your mockup…';try{const blob=await engine.capture({width:+$('exportSize').value,ratio:+$('exportRatio').value,transparent:$('exportTransparent').checked});if(!blob)throw Error('Capture failed');if(captureURL)URL.revokeObjectURL(captureURL);captureURL=URL.createObjectURL(blob);modal('Your vision, captured.',`<img class="capture-preview" id="capturedImage" alt="Your custom merchandise mockup"><div class="capture-actions"><button id="downloadCapture" class="primary">Download PNG</button><button id="shareCapture" class="secondary">Share image</button></div><p class="panel-help" id="shareHelp">Review the image before sharing. If image sharing is unavailable in this browser, download the PNG and send it in your favourite app.</p>`);$('capturedImage').src=captureURL;$('downloadCapture').onclick=()=>downloadBlob(blob,'pressroom-'+product.id+'-mockup.png');const f=new File([blob],'pressroom-'+product.id+'.png',{type:'image/png'});if(!navigator.canShare?.({files:[f]})){$('shareCapture').disabled=true;$('shareCapture').textContent='Download to share'}else $('shareCapture').onclick=async()=>{try{await navigator.share({files:[f],title:'My Pressroom design'})}catch(e){if(e.name!=='AbortError')toast('Sharing is unavailable. Download the PNG instead.')}}}catch(e){toast('Could not create the image. Try a smaller export.');console.error(e)}finally{$('capture').disabled=false;$('capture').innerHTML='<img src="assets/icons/camera.svg" alt="">Preview my mockup'}}
$('capture').onclick=capture;save=()=>{gotoStep('share');capture()};
function projectPayload(){snapshotSurface(false);return {schema:'pressroom-design-v1',name:projectName($('projectName').value),product:product.id,color:color[1],surfaces:artByProduct[product.id],scene:sceneValues(),camera:engine.getState().camera,export:{ratio:$('exportRatio').value,width:$('exportSize').value,transparent:$('exportTransparent').checked},workspace:captureHistoryState()}}
function scheduleAutosave(){if(easyMode()||conflict||!historyReady||historyApplying||projectLoading)return;if($('autosaveStatus'))$('autosaveStatus').textContent='Unsaved changes';clearTimeout(autosaveTimer);autosaveTimer=setTimeout(saveProgress,700)}
async function saveProgress(){
 clearTimeout(autosaveTimer);autosaveTimer=0;if(!historyReady||historyApplying||projectLoading||restoring||$('scene').getAttribute('aria-busy')==='true')return;
 if(easyMode()||conflict||syncing)return;
 await flushArtwork();if(projectLoading||historyApplying)return;
 const payload=projectPayload();return autosave.save(payload.workspace,payload);
}
$('saveDesign').onclick=async()=>{
 if(easyMode()||conflict)return toast('Use Pro and resolve any session changes first.');
 if(manualSaving)return;
 if(!currentPlacement||$('scene').getAttribute('aria-busy')==='true'){toast('Your merchandise is still loading.');return}
 manualSaving=true;
 try{
  // File pickers must run while the save click/keyboard gesture is active.
  if(window.showSaveFilePicker){
   if(autosave.handle){if(await autosave.handle.requestPermission({mode:'readwrite'})!=='granted')throw Error('File permission denied')}
   else autosave.handle=await window.showSaveFilePicker({suggestedName:projectFilename($('projectName').value),types:[{description:'Pressroom project',accept:{'application/json':['.pressroom.json']}}]});
  }
  await flushArtwork();$('projectName').value=projectName($('projectName').value);updateProjectTitle();
  const payload=projectPayload(),result=await autosave.save(payload.workspace,payload);
  if(result.conflict)return;
  if(!window.showSaveFilePicker){downloadBlob(new Blob([JSON.stringify(payload)],{type:'application/json'}),projectFilename(payload.name));toast('Project downloaded · progress autosaves in this browser')}
  else toast(result.fileSaved?'Project saved · future edits autosave to this file':'Progress saved in browser. File could not be updated; try Save project again.');
 }catch(error){if(error.name!=='AbortError')toast('Could not save the file. Use Save project to try again.')}finally{manualSaving=false}
};
let openingHandle=null;
document.addEventListener('open-project',async()=>{
 if(easyMode())return toast('Open saved projects in Pro.');
 if(!window.showOpenFilePicker){$('loadDesign').click();return}
 try{const [handle]=await window.showOpenFilePicker({types:[{description:'Pressroom project',accept:{'application/json':['.json']}}],multiple:false});openingHandle=handle;await $('loadDesign').onchange({target:{files:[await handle.getFile()],value:''}})}catch(error){openingHandle=null;if(error.name!=='AbortError')toast('Could not open the project file.')}
});
$('loadDesign').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>128*1024*1024)throw Error('File too large');const data=JSON.parse(await f.text());if(data.schema!=='pressroom-design-v1'||!products.some(p=>p.id===data.product)||!/^#[0-9a-f]{6}$/i.test(data.color))throw Error('Invalid design');for(const bank of [data.surfaces,...Object.values(data.workspace?.surfaces||{})])for(const s of Object.values(bank||{})){if(!validDecoration(s.decoration)||!validLayers(s.layers))throw Error('Invalid layers');if(!['art','text'].includes(s.mode)||typeof s.text!=='string'||s.text.length>1000||!/^#[0-9a-f]{6}$/i.test(s.ink)||s.image&&!/^data:image\/(png|jpeg);base64,/.test(s.image))throw Error('Invalid artwork');if(!Object.values(s.placement||{}).every(v=>typeof v==='number'&&Number.isFinite(v)&&Number.isFinite(v))||s.placement.w<=0||s.placement.h<=0)throw Error('Invalid placement')}
 projectLoading=true;clearTimeout(autosaveTimer);await autosave.queue.catch(()=>{});snapshotSurface();$('projectName').value=projectName(data.name);updateProjectTitle();product=products.find(p=>p.id===data.product);color=productPalette().find(c=>c[1]===data.color)||['Custom',data.color];artByProduct[product.id]=data.surfaces||{};currentModel=null;update();await rebuild();const ids={light:'lightPreset',intensity:'lightIntensity',azimuth:'lightAzimuth',elevation:'lightElevation',exposure:'exposure',background:'backgroundColor',backgroundMode:'backgroundMode'};for(const [key,id] of Object.entries(ids))if(data.scene?.[key]!==undefined)$(id).value=data.scene[key];$('groundShadow').checked=data.scene?.shadow??true;updateScene();if(data.export){$('exportRatio').value=String(data.export.ratio);$('exportSize').value=String(data.export.width);$('exportTransparent').checked=!!data.export.transparent}if(Array.isArray(data.camera?.position)&&data.camera.position.length===3&&data.camera.position.every(Number.isFinite)){const [x,y,z]=data.camera.position,r=Math.hypot(x,y,z);engine.restoreCamera(data.camera.position,data.camera.target)}if(data.workspace)await applyHistoryState(data.workspace);autosave.handle=openingHandle;openingHandle=null;history.entries=[];history.index=-1;gotoStep('place');toast('Project opened')}catch(e){toast('This file is not a supported Pressroom design.')}finally{openingHandle=null;projectLoading=false;e.target.value='';commitHistory()}};
rebuild=async()=>{if(!engine)return;if(currentModel===product.id){engine.setColor(color[1]);return}currentModel=product.id;try{await engine.setProduct(product.id,color[1])}catch{currentModel=null;toast('The model could not load. Choose another product or reload.')}};
rotate=a=>engine?.view(a===Math.PI?'back':'front');zoom=d=>engine?.zoom(d);
async function pickViewportLayer(surface,indices,repeat){
 if(restoring||projectLoading||historyApplying||$('scene').getAttribute('aria-busy')==='true')return;
 const mode=activeTool||'translate';
 if(surface!==activeSurface){
  snapshotSurface();
  await restoreSurface(surface,true);
  await flushArtwork();
 }
 const editable=indices.filter(i=>layers[i]?.visible&&layers[i].opacity&&!layers[i].locked);
 if(!editable.length)return;
 const index=repeat?editable[(editable.indexOf(selected)+1)%editable.length]:editable[0];
 syncLayer();
 if(index!==selected)selectLayer(index);
 if(document.body.classList.contains('easy')){
  document.dispatchEvent(new Event('edit-viewport-layer'));
 }else if(step!=='design')gotoStep('design');
 useLayerTool(document.querySelector('[data-transform-mode="'+mode+'"]'));
 const easy=document.body.classList.contains('easy');
 const item=easy?document.querySelector('#easyStack .lname[aria-pressed=true]'):
  $('layerList').querySelector('.layerBar > button:first-child[aria-pressed=true]');
 item?.scrollIntoView({block:'nearest'});
}
async function initialize(){engine=await createStudio($('scene'),{onLayerPick:pickViewportLayer,onStamp:stampSelected,onObjectChange:pose=>saveDecoration({pose}),onCamera:({azimuth,elevation})=>{$('cameraReadout').textContent=azimuth+'° / '+elevation+'°';$('cameraAzimuth').value=azimuth;$('cameraElevation').value=elevation;$('cameraAzimuthValue').textContent=azimuth+'°';$('cameraElevationValue').textContent=elevation+'°';scheduleAutosave()},onModel:async info=>{spec=info.spec;$('freeTransform').checked=false;$('movePrintArea').checked=false;$('printSide').options[0].textContent=spec.surfaceName||'Front';$('printSide').options[1].disabled=product.supportsBack===false;$('printSide').options[1].hidden=product.supportsBack===false;for(const [key,id] of Object.entries(numeric)){if(key==='w'||key==='h')$(id).min=.1;else $(id).removeAttribute('min');$(id).removeAttribute('max')}$('printAreaInfo').textContent='Print guide: '+spec.maxW+' × '+spec.maxH+' mm. Check final placement with your printer before production.';currentPlacement=info.placement;await restoreDecoration();await restoreSurface('front');await flushArtwork();if(product.supportsBack!==false&&artByProduct[product.id]?.back){await restoreSurface('back');await flushArtwork();await restoreSurface('front');await flushArtwork()}engine.setGuides(step==='place'&&$('printGuides').checked)},onPrintAnchor:anchor=>{
 updateAnchorStatus(anchor);syncPrintAreaSize(engine.getPrintAreaSize());snapshotSurface()},onTransform:({anchor,placement:p,interactive})=>{const old=currentPlacement;currentPlacement=p;if(artMode==='text'&&old&&Math.abs(p.w-old.w)>.01){textStyle.size=Math.max(8,textStyle.size*p.w/old.w);}if(!interactive){syncTextControls();placementInputs();updateAnchorStatus(anchor);redraw();validatePlacement();snapshotSurface()}},onError:message=>{$('placementStatus').textContent=message}});mapEditor=createSurfaceEditor($('printMap'),{read:()=>({spec,placement:currentPlacement,artLayers:mapLayers(),hasArtwork:hasArt,side:activeSurface,product,mapping:engine?.getMapping()}),onChange:p=>{if(p.w&&artMode==='text'){textStyle.size=Math.max(8,textStyle.size*p.w/currentPlacement.w);syncTextControls()}place(p);redraw()},onFile:file,onFocus:()=>engine.focusDesign()});$('scene').ondragover=e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()};$('scene').ondrop=e=>{e.preventDefault();file(e.dataTransfer.files[0])};document.dispatchEvent(new CustomEvent('studio-loading',{detail:'Preparing the first model and materials…'}));await rebuild();if(!currentPlacement)throw new Error('Initial model unavailable');gotoStep('design');updateScene();await flushArtwork();await document.fonts.ready;await Promise.all([...document.querySelectorAll('#products img')].filter(img=>img.complete).map(img=>img.decode().catch(()=>{})));await new Promise(requestAnimationFrame);$('loading')?.remove();updateProjectTitle();try{const recovered=await autosave.restore();if(recovered?.state){projectLoading=true;await applyHistoryState(recovered.state);const camera=recovered.payload?.camera;if(camera?.position&&camera?.target)engine.restoreCamera(camera.position,camera.target);toast('Recovered your autosaved project')}}catch{toast('Browser recovery is unavailable. Save your project to keep a copy.')}finally{projectLoading=false}historyReady=true;
const start=captureHistoryState();
if(Object.values(start.surfaces).some(bank=>hasDesign({surfaces:bank})))history.push({...start,surfaces:{}});
commitHistory();document.dispatchEvent(new Event('studio-ready'))}

function sanitiseTextStyle(value){const s={...TEXT_DEFAULTS,...value};s.font=['Arial','Georgia','Courier New','Verdana'].includes(s.font)?s.font:'Arial';s.size=Math.max(8,Number(s.size)||32);s.align=['left','center','right','justify'].includes(s.align)?s.align:'center';s.lineHeight=Math.max(1,Math.min(2,Number(s.lineHeight)||1.25));return s}
function syncTextControls(){$('textFont').value=textStyle.font;$('textSize').value=textStyle.size;$('textLineHeight').value=textStyle.lineHeight;for(const key of ['bold','italic','underline']){const b=$('text'+key[0].toUpperCase()+key.slice(1));b.classList.toggle('selected',!!textStyle[key]);b.setAttribute('aria-pressed',!!textStyle[key])}document.querySelectorAll('[data-align]').forEach(b=>{b.classList.toggle('selected',b.dataset.align===textStyle.align);b.setAttribute('aria-pressed',b.dataset.align===textStyle.align)});$('textHex').value=$('ink').value}
for(const key of ['bold','italic','underline'])$('text'+key[0].toUpperCase()+key.slice(1)).onclick=()=>{textStyle[key]=!textStyle[key];syncTextControls();redraw()};
document.querySelectorAll('[data-align]').forEach(b=>b.onclick=()=>{textStyle.align=b.dataset.align;syncTextControls();redraw()});
$('textFont').onchange=()=>{textStyle.font=$('textFont').value;redraw()};$('textSize').oninput=()=>{textStyle.size=Math.max(8,+$('textSize').value||32);redraw()};$('textLineHeight').onchange=()=>{textStyle.lineHeight=+$('textLineHeight').value;redraw()};$('ink').oninput=()=>{$('textHex').value=$('ink').value;redraw()};$('textHex').oninput=()=>{if(/^#[0-9a-f]{6}$/i.test($('textHex').value)){$('ink').value=$('textHex').value;redraw()}};$('textHex').onblur=()=>{$('textHex').value=$('ink').value};
let resizeOrigin=null;$('visualSize').onpointerdown=()=>{resizeOrigin={...currentPlacement}};$('visualSize').oninput=()=>{if(!currentPlacement)return;resizeOrigin??={...currentPlacement};const factor=+$('visualSize').value/100;const w=Math.max(.1,resizeOrigin.w*factor),h=Math.max(.1,resizeOrigin.h*factor);scaleLayerFonts(w/currentPlacement.w);place({w,h});redraw()};$('visualSize').onpointerup=()=>{resizeOrigin=null;$('visualSize').value=100};$('visualRotation').oninput=()=>place({angle:+$('visualRotation').value});$('zeroRotation').onclick=()=>place({angle:0});syncTextControls();
$('growArtwork').onclick=()=>{place({w:currentPlacement.w*1.25,h:currentPlacement.h*1.25});redraw()};$('shrinkArtwork').onclick=()=>{place({w:Math.max(.1,currentPlacement.w*.8),h:Math.max(.1,currentPlacement.h*.8)});redraw()};update();initialize().catch(e=>{document.dispatchEvent(new Event('studio-error'));console.error(e)});



function updateAnchorStatus(anchor){const pose=engine?.getProjectorState();if(pose)for(const key of ['x','y','z','rx','ry','rz']){const input=$('decal-'+key);if(document.activeElement!==input)input.value=Math.round(pose[key]*10)/10}const pick=engine?.getPickInfo();if(pick?.count){$('surfaceLayer').innerHTML=Array.from({length:pick.count},(_,i)=>'<option value="'+i+'">'+(i===0?'Visible surface':'Surface '+(i+1)+' · behind overlap')+'</option>').join('');$('surfaceLayer').value=String(pick.index);$('surfacePickStatus').textContent='Surface '+(pick.index+1)+' of '+pick.count+' at the picked point.'}else{$('surfaceLayer').innerHTML='<option value="0">Visible surface · pick a point first</option>';$('surfacePickStatus').textContent='Click the model, then select a deeper surface if parts overlap.'}$('projectorDepth').disabled=engine?.getMapping()==='wrap';$('projectorOffset').disabled=engine?.getMapping()==='wrap';$('projectorDepth').value=anchor?.depthMm||20;$('projectorOffset').value=anchor?.offsetMm||0;$('printAnchorStatus').textContent=anchor?'Print area moved on the model. Saved with this surface.':'Print area at its default position.';}
$('movePrintArea').onchange=()=>{finishLayerTransform();$('freeTransform').checked=false;engine?.setFreeTransform(false);engine?.setMoveArea($('movePrintArea').checked);engine?.setGuides(true);$('printGuides').checked=true};
$('resetPrintArea').onclick=()=>{$('freeTransform').checked=false;$('movePrintArea').checked=false;engine?.setFreeTransform(false);engine?.setMoveArea(false);engine?.setPrintAnchor(null);syncPrintAreaSize(engine.getPrintAreaSize());updateAnchorStatus(null);snapshotSurface()};

function syncPrintAreaSize(size){spec={...product.print,...engine?.getSurfaceSpec(),maxW:size.w,maxH:size.h};$('printAreaWidth').value=Math.round(size.w*10)/10;$('printAreaHeight').value=Math.round(size.h*10)/10;$('printAreaWidth').max=spec.shape==='wrap'?product.print.maxW:5000;$('printAreaHeight').max=spec.shape==='wrap'?105:5000;$('printAreaHeight').disabled=product.print.shape==='circle';$('printAreaInfo').textContent='Print guide: '+Math.round(size.w)+' × '+Math.round(size.h)+' mm. The model clips artwork where there is no surface. Check final dimensions with your printer.';mapEditor?.render()}
for(const id of ['printAreaWidth','printAreaHeight'])$(id).oninput=()=>{if(!engine||!$(id).value)return;const w=+$('printAreaWidth').value,h=+$('printAreaHeight').value;if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)return;syncPrintAreaSize(engine.setPrintAreaSize({w,h}));snapshotSurface();validatePlacement()};
$('resetPrintAreaSize').onclick=()=>{syncPrintAreaSize(engine.setPrintAreaSize(null));snapshotSurface();validatePlacement()};

$('freeTransform').onchange=()=>{showLayerTool($('freeTransform').checked?document.querySelector('[data-transform-mode].selected')?.dataset.transformMode:null);$('movePrintArea').checked=false;engine?.setMoveArea(false);engine?.setFreeTransform($('freeTransform').checked);engine?.setGuides(true);$('printGuides').checked=true};
$('pickFreeSurface').onclick=()=>{finishLayerTransform();$('freeTransform').checked=false;engine?.setFreeTransform(false);$('movePrintArea').checked=true;engine?.setMoveArea(true,true);engine?.setGuides(true);$('printGuides').checked=true;toast('Click the model to pick a print surface. Orbit first to reach hidden sides.')};
function useLayerTool(tool){
 if(objectEditing)toggleObject(false);
 if(!engine)return;
 for(const button of document.querySelectorAll('[data-transform-mode]')){
  button.classList.toggle('selected',button===tool);
 }
 engine.setTransformMode(tool.dataset.transformMode);
 if(!$('freeTransform').checked){
  $('freeTransform').checked=true;
  $('freeTransform').onchange();
 }else showLayerTool(tool.dataset.transformMode);
}
for(const tool of document.querySelectorAll('[data-transform-mode]')){
 tool.onclick=()=>useLayerTool(tool);
}
$('transformSpace').onchange=()=>engine?.setTransformSpace($('transformSpace').value);
$('transformSnap').onchange=()=>engine?.setTransformSnap($('transformSnap').checked);
$('surfaceLayer').onchange=()=>engine?.setPickLayer($('surfaceLayer').value);
for(const id of ['projectorDepth','projectorOffset'])$(id).oninput=()=>{const v=Number($(id).value);if($(id).value!==''&&Number.isFinite(v))engine?.setProjectorOptions({[id==='projectorDepth'?'depthMm':'offsetMm']:v})};

for(const key of ['x','y','z','rx','ry','rz'])$('decal-'+key).oninput=()=>{const input=$('decal-'+key),value=Number(input.value);if(input.value!==''&&Number.isFinite(value))engine?.setProjectorPose({[key]:value})};

document.addEventListener('viewport-navigation',e=>{if(!engine)return;$('freeTransform').checked=false;$('movePrintArea').checked=false;engine.setFreeTransform(false);engine.setMoveArea(false);engine.setNavigation(e.detail)});

document.addEventListener('wheel',e=>{if(e.target.matches('input[type=number]')&&document.activeElement===e.target)e.target.blur()},{passive:true,capture:true});


function copyBanks(banks){return Object.fromEntries(Object.entries(banks).map(([id,surfaces])=>[id,{...surfaces}]))}
function captureHistoryState(){
 snapshotSurface(false);
 return {name:projectName($('projectName').value),product:product.id,color:[...color],colours:Object.fromEntries(Object.entries(productColors).map(([id,c])=>[id,[...c]])),savedColours:[...savedColours],surfaces:copyBanks(artByProduct),side:activeSurface,scene:sceneValues(),quantity:Math.max(1,Math.min(99,totalQty())),size:$('size').value,sizes:{...sizeQty},export:{ratio:$('exportRatio').value,width:$('exportSize').value,transparent:$('exportTransparent').checked}};
}
function historyStatus(){for(const [id,enabled] of [['undoEdit',history.canUndo],['redoEdit',history.canRedo]])if($(id))$(id).disabled=historyApplying||$('scene').getAttribute('aria-busy')==='true'||!enabled;}
function commitHistory(){clearTimeout(historyTimer);historyTimer=0;if(!historyReady||historyApplying||restoring||$('scene').getAttribute('aria-busy')==='true')return;const changed=history.push(captureHistoryState());historyStatus();if(changed){dirty=true;scheduleAutosave()}}
function scheduleHistory(){if(!historyReady||historyApplying||historyGesture)return;clearTimeout(historyTimer);historyTimer=setTimeout(commitHistory,300)}
async function applyHistoryState(state){
 const focused=document.activeElement;if(focused?.matches('input,textarea,select'))focused.blur();
 historyApplying=true;historyStatus();artRevision++;cancelAnimationFrame(renderFrame);renderFrame=0;
 try{
  $('projectName').value=projectName(state.name);updateProjectTitle();artByProduct=copyBanks(state.surfaces);savedColours=[...state.savedColours];for(const key of Object.keys(productColors))delete productColors[key];for(const [id,c]of Object.entries(state.colours))productColors[id]=[...c];
  const changed=product.id!==state.product;product=products.find(p=>p.id===state.product);color=[...state.color];qty=state.quantity;$('size').value=state.size;sizeQty=state.sizes?{...sizesFrom(),...state.sizes}:sizesFrom(state.size,state.quantity);update();
  if(changed){currentModel=null;await rebuild()}else{engine.setColor(color[1]);engine.resetSurfaces();await restoreDecoration();await restoreSurface('front');await flushArtwork();if(artByProduct[product.id]?.back){await restoreSurface('back');await flushArtwork()}}
  await restoreSurface(state.side);await flushArtwork();
  const ids={light:'lightPreset',intensity:'lightIntensity',azimuth:'lightAzimuth',elevation:'lightElevation',exposure:'exposure',background:'backgroundColor',backgroundMode:'backgroundMode'};for(const [key,id]of Object.entries(ids))$(id).value=state.scene[key];$('groundShadow').checked=state.scene.shadow;updateScene();
  $('exportRatio').value=state.export.ratio;$('exportSize').value=state.export.width;$('exportTransparent').checked=state.export.transparent;
  $('freeTransform').checked=false;$('movePrintArea').checked=false;engine.setFreeTransform(false);engine.setMoveArea(false);persistColours();
 }finally{historyApplying=false;historyStatus();if(focused?.isConnected&&focused.checkVisibility())focused.focus({preventScroll:true});document.dispatchEvent(new Event('history-restored'));scheduleAutosave()}
}
async function historyAction(action){if(historyApplying){if(queuedHistoryActions.length<50)queuedHistoryActions.push(action);return}if(!historyReady||$('scene').getAttribute('aria-busy')==='true')return;commitHistory();const state=action==='undo'?history.undo():history.redo();if(state)try{await applyHistoryState(state)}catch(error){toast('Could not restore this edit.');console.error(error)}const next=queuedHistoryActions.shift();if(next)await historyAction(next)}
document.addEventListener('click',e=>{const button=e.target.closest('#undoEdit,#redoEdit');if(button){historyAction(button.id==='undoEdit'?'undo':'redo');return}if(e.target.closest('.editor-screen,.collection-screen,.easy-app'))scheduleHistory()});
document.addEventListener('input',e=>{if(!e.target.matches('#assetSearch'))scheduleHistory()});
document.addEventListener('change',scheduleHistory);
document.addEventListener('pointerdown',e=>{if(e.button===0&&e.target.closest('.editor-screen,.collection-screen,.easy-app')&&!e.target.closest('#undoEdit,#redoEdit')){commitHistory();historyGesture=true}},true);
for(const type of ['pointerup','pointercancel'])document.addEventListener(type,()=>{if(historyGesture){historyGesture=false;scheduleHistory()}},true);
window.addEventListener('blur',()=>{historyGesture=false;scheduleHistory()});
document.addEventListener('keydown',e=>{if(!(e.ctrlKey||e.metaKey)||e.altKey||e.isComposing||$('modal').open||document.body.dataset.screen!=='studio'||e.target.matches('#assetSearch'))return;const key=e.key.toLowerCase();if(key==='z'||key==='y'&&!e.metaKey){e.preventDefault();historyGesture=false;historyAction(key==='y'||e.shiftKey?'redo':'undo')}});
document.addEventListener('change',e=>{if(e.target.id==='surfaceMapping'){engine?.setMapping(e.target.value);snapshotSurface();validatePlacement();$('projectorDepth').disabled=e.target.value==='wrap';$('projectorOffset').disabled=e.target.value==='wrap';mapEditor?.render()}});

new MutationObserver(()=>{historyStatus();if($('scene').getAttribute('aria-busy')==='false')scheduleHistory()}).observe($('scene'),{attributes:true,attributeFilter:['aria-busy']});

function updateProjectTitle(){const input=$('projectName');document.title=projectName(input.value)+' — Pressroom';input.style.setProperty('--project-title-width',Math.max(16,input.value.length+2)+'ch')}
document.addEventListener('input',e=>{if(e.target.id==='projectName')updateProjectTitle()});
document.addEventListener('focusout',e=>{if(e.target.id==='projectName'){e.target.value=projectName(e.target.value);updateProjectTitle()}});
document.addEventListener('keydown',e=>{if(e.target.id==='projectName'&&e.key==='Enter'&&!e.isComposing){e.preventDefault();e.target.blur();return}if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='s'&&!e.isComposing&&document.body.dataset.startup==='ready'){e.preventDefault();if(document.activeElement===$('projectName'))$('projectName').blur();$('saveDesign').click()}});
document.addEventListener('keydown',event=>{
 if(document.body.dataset.startup!=='ready'||document.body.dataset.screen!=='studio'||$('modal').open||event.isComposing)return;
 if((event.ctrlKey||event.metaKey)&&!event.altKey&&event.key.toLowerCase()==='o'){event.preventDefault();document.dispatchEvent(new Event('open-project'));return}
 if(event.target.closest('input,textarea,select,[contenteditable],dialog'))return;
 if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&['Delete','Backspace'].includes(event.key)&&hasArt&&$('scene').getAttribute('aria-busy')!=='true'){event.preventDefault();commitHistory();removeLayer()}
});

document.addEventListener('reset-artwork-size',()=>{
 if(!currentPlacement||!spec)return;
 if(artMode==='text'){textStyle.size=TEXT_DEFAULTS.size;syncTextControls()}
 $('scale').value=100;$('scaleValue').textContent='100%';$('visualSize').value=100;resizeOrigin=null;
 place({w:spec.w,h:spec.h});redraw();
});

document.addEventListener('visibilitychange',()=>{
 if(easyMode())return;
 if(document.hidden){if(autosaveTimer||dirty)saveProgress()}
 else receive();
});
window.addEventListener('beforeunload',event=>{if(autosaveTimer){event.preventDefault();event.returnValue='';saveProgress()}});
