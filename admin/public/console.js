const $ = id => document.getElementById(id);
const el = (tag, text, cls) => {const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const sections = {
  overview:['Overview','See what needs quoting, producing or dispatching.'],
  orders:['Orders','Review customer orders and quotes.'],
  production:['Production','Track paid jobs through delivery.'],
  shops:['Shops','Review marketplace shops and listing counts.'],
  catalog:['Catalog','Products available to the Pressroom editor.'],
};
const steps={paid:'production',production:'quality_check',quality_check:'packed',packed:'dispatched',dispatched:'delivered'};
const statusLabels={quote_requested:'Quote requested',quote_ready:'Awaiting payment',payment_pending:'Payment pending',paid:'Paid',production:'In production',quality_check:'Quality check',packed:'Packed',dispatched:'Dispatched',delivered:'Delivered'};
const label = v=>statusLabels[v] || String(v||'Unknown').replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());
const money = v=>Number.isFinite(v)?new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES',maximumFractionDigits:0}).format(v):'Not quoted';
const date = v=>Number.isFinite(v)?new Intl.DateTimeFormat('en-KE',{dateStyle:'medium',timeZone:'Africa/Nairobi'}).format(v):'';
const badge = value=>{const n=el('span',null,'s '+(['delivered','paid','published'].includes(value)?'ok':value==='suspended'?'err':['quote_requested','payment_pending'].includes(value)?'warn':''));n.append(el('i'),label(value));return n;};
const state={route:'overview',query:'',filter:'',page:0,revision:0,detailRevision:0,token:null};
let signIn, liveSocket, reloadTimer, reconnectTimer, connecting=false, refreshPending=false;
// Socket messages are hints, not order state. Keep one pending refresh while
// the drawer is open or the tab is hidden; never overwrite an in-progress form.
function scheduleLiveRefresh(){
 if(!state.token)return;
 refreshPending=true;
 if($('drawer').open||document.visibilityState!=='visible'||reloadTimer)return;
 reloadTimer=setTimeout(()=>{
  reloadTimer=undefined;
  if(!refreshPending||!state.token||$('drawer').open||document.visibilityState!=='visible')return;
  refreshPending=false;
  void refresh({quiet:true});
 },600);
}
function resumeLiveRefresh(){if(refreshPending)scheduleLiveRefresh();}
function clearLiveRefresh(){clearTimeout(reloadTimer);reloadTimer=undefined;refreshPending=false;}
document.addEventListener('visibilitychange',resumeLiveRefresh);
async function api(path,body){
  const token=state.token ? await state.token() : null;
  const response=await fetch(path,{method:body?'POST':'GET',headers:{'X-Pressroom-Console':'1',...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store'});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Could not load Pressroom.');return result;
}
function table(columns,rows){
 const wrap=el('div',null,'tw');wrap.tabIndex=0;wrap.setAttribute('aria-label','Scrollable results');const t=el('table');t.setAttribute('role','table');const head=el('thead');head.setAttribute('role','rowgroup');const headings=el('tr');headings.setAttribute('role','row');for(const title of columns){const th=el('th',title);th.scope='col';th.setAttribute('role','columnheader');headings.append(th);}head.append(headings);const body=el('tbody');body.setAttribute('role','rowgroup');
 for(const values of rows){const tr=el('tr');tr.setAttribute('role','row');for(const [index,val] of values.entries()){const td=el('td');td.setAttribute('role','cell');td.dataset.label=columns[index];td.append(val instanceof Node?val:document.createTextNode(String(val??'')));tr.append(td);}body.append(tr);}
 t.append(head,body);wrap.append(t);return wrap;
}
function stats(orders){
 const bar=el('div',null,'stats');for(const [title,count] of [['Orders',orders.length],['Quotes to review',orders.filter(o=>o.status==='quote_requested').length],['Production queue',orders.filter(o=>['paid','production','quality_check','packed'].includes(o.status)).length],['Delivered',orders.filter(o=>o.status==='delivered').length]]){const n=el('div');n.append(el('span',title),el('b',count));bar.append(n);}return bar;
}
function button(text,fn,cls='btn sm'){const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;}
function orderRows(orders){return orders.map(o=>[el('b',o.id.slice(0,8)),o.name||'Unknown',o.city||'',badge(o.status),money(o.totalKES),date(o.createdAt),button('View',()=>openOrder(o.id))]);}
function filterOrders(root,orders){
 const tools=el('div',null,'toolbar');const search=el('input');search.type='search';search.placeholder='Search order, customer or town';search.setAttribute('aria-label',search.placeholder);search.value=state.query;
 const filter=el('select');filter.setAttribute('aria-label','Filter status');filter.append(new Option('All statuses',''));for(const k of [...new Set(orders.map(o=>o.status))])filter.append(new Option(label(k),k));filter.value=state.filter;
 const results=el('div');tools.append(search,filter);root.append(tools,results);
 function update(){const q=state.query.trim().toLowerCase();const filtered=orders.filter(o=>(!state.filter||o.status===state.filter)&&[o.id,o.name,o.city].some(v=>String(v||'').toLowerCase().includes(q)));const pages=Math.max(1,Math.ceil(filtered.length/12));state.page=Math.min(state.page,pages-1);results.replaceChildren();
 if(!filtered.length){results.append(el('p','No matching orders.','empty'));return;}
 results.append(table(['Order','Customer','Town','Status','Total','Date','Action'],orderRows(filtered.slice(state.page*12,state.page*12+12))));
 const p=el('div',null,'row pager');const prev=button('Previous',()=>{state.page--;update();}),next=button('Next',()=>{state.page++;update();});prev.disabled=state.page===0;next.disabled=state.page>=pages-1;p.append(prev,el('span',`Page ${state.page+1} of ${pages}`,'sub'),next);results.append(p);}
 search.oninput=()=>{state.query=search.value;state.page=0;update();};filter.onchange=()=>{state.filter=filter.value;state.page=0;update();};update();
}
async function refresh({quiet=false}={}){
 const route=state.route,rev=++state.revision;const [title,subtitle]=sections[route];$('title').textContent=$('crumb').textContent=title;$('subtitle').textContent=subtitle;
 for(const a of document.querySelectorAll('nav a')){if(a.hash==='#'+route)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
 const v=$('view');if(!quiet){v.replaceChildren();$('notice').textContent='Loading…';}
 try{
 if(route==='catalog'){const items=await api('/api/catalog');if(rev!==state.revision)return;v.replaceChildren();const cards=el('div',null,'cards catalog');for(const item of items){const c=el('article',null,'card');c.append(el('h3',item.title),el('small',item.id),el('b',money(item.price)));cards.append(c);}v.append(cards);}
 else if(route==='shops'){const shops=await api('/api/admin/shops');if(rev!==state.revision)return;v.replaceChildren(shops.length?table(['Shop','Address','Status','Listings','Published'],shops.map(s=>[s.name,s.slug,badge(s.status),s.listings,s.published])):el('p','No marketplace shops yet.','empty'));}
 else {let orders=await api('/api/admin/orders');if(rev!==state.revision)return;orders.sort((a,b)=>b.createdAt-a.createdAt);v.replaceChildren();
 if(route==='overview'){v.append(stats(orders),el('h2','Recent orders'));v.append(orders.length?table(['Order','Customer','Town','Status','Total','Date','Action'],orderRows(orders.slice(0,6))):el('p','No orders yet.','empty'));}
 else filterOrders(v,route==='production'?orders.filter(o=>Object.hasOwn(steps,o.status)):orders);}
 $('notice').textContent='';
 }catch(error){if(rev===state.revision)$('notice').textContent=error.message;}
}
function field(form,name,caption,{type='text',value='',max=1000}={}){
 const wrapper=el('label',caption,type==='checkbox'?'check':null);
 const input=el(type==='textarea'?'textarea':'input');input.name=name;input.required=true;if(type!=='textarea')input.type=type;
 if(type==='number'){input.min=0;input.max=max;input.step=1;}else if(type!=='checkbox')input.maxLength=max;
 input.value=value;wrapper.append(input);form.append(wrapper);return input;
}
function actionForm(parent,order,next){
 const box=el('section',null,'drawer-section');const form=el('form',null,'fs actionForm');let build, action, caption;
 if(next){caption='Mark '+label(next).toLowerCase();action='fulfil';field(form,'note','Update for the customer',{type:'textarea'});build=fd=>({status:next,note:String(fd.get('note')).trim()});}
 else if(['quote_requested','quote_ready'].includes(order.status)&&!['initiating','pending','uncertain'].includes(order.attemptStatus)){
   caption='Save quote';action='quote';
   for(const [k,l] of [['merchandiseKES','Merchandise (KES)'],['packagingKES','Packaging (KES)'],['deliveryKES','Delivery (KES)']])field(form,k,l,{type:'number',max:300000,value:order.quote?.[k]??0});
   for(const [k,l,max] of [['packagingDescription','Packaging',1000],['deliveryDescription','Delivery',1000],['turnaround','Turnaround',500],['terms','Terms',3000]])field(form,k,l,{value:order.quote?.[k]??'',max});
   const usd=field(form,'totalUSDMinor','PayPal total (USD cents, optional)',{type:'number',max:3000000,value:order.quote?.totalUSDMinor??''});usd.min=1;usd.required=false;
   field(form,'productionApproved','Artwork is ready for production',{type:'checkbox'});
   build=fd=>{const d=Object.fromEntries(fd);for(const k of ['merchandiseKES','packagingKES','deliveryKES'])d[k]=Number(d[k]);d.productionApproved=fd.has('productionApproved');
   if(d.totalUSDMinor)d.totalUSDMinor=Number(d.totalUSDMinor);else delete d.totalUSDMinor;
   return d;};
 }else return;
 const save=el('button',caption,'btn pri');save.type='submit';form.append(save);box.append(el('h3',next?'Next production step':'Quote'),form);parent.append(box);
 form.onsubmit=async e=>{e.preventDefault();save.disabled=true;$('drawerNotice').textContent='Saving…';try{const updated=await api('/api/admin/orders/'+order.id+'/'+action,build(new FormData(form)));if($('drawer').open&&$('drawer').dataset.order===order.id){renderDetail(updated);$('drawerNotice').textContent='Saved.';}void refresh({quiet:true});}catch(error){$('drawerNotice').textContent=error.message;}finally{save.disabled=false;}};
}
function renderDetail(o){
 $('drawerTitle').textContent=o.id.slice(0,8);const root=$('detail');root.replaceChildren();const intro=el('div',null,'row');intro.append(badge(o.status),el('b',money(o.totalKES)));root.append(intro);
 const c=el('section',null,'drawer-section');c.append(el('h3','Customer and delivery'));for(const x of [o.customer?.name,o.customer?.email,o.customer?.phone,o.fulfilment?.city,o.fulfilment?.destination])if(x)c.append(el('p',x));root.append(c);
 const lines=el('section',null,'drawer-section');lines.append(el('h3','Print items'));for(const i of o.items){const row=el('div',null,'item');if(/^data:image\/png;base64,[a-z0-9+/=]+$/i.test(i.preview||'')){const img=el('img');img.src=i.preview;img.alt=i.title+' artwork preview';row.append(img);}row.append(el('span',[i.quantity+' × '+i.title,i.color,i.size].filter(Boolean).join(' · ')));lines.append(row);}root.append(lines);
 if(o.payment){const p=el('section',null,'drawer-section');p.append(el('h3','Payment'),el('p',`${String(o.payment.method).toUpperCase()} · ${o.payment.currency} ${o.payment.amount}`));root.append(p);}
 if(o.events?.length){const h=el('section',null,'drawer-section');const list=el('ol',null,'timeline');for(const e of [...o.events].reverse())list.append(el('li',[label(e.status),date(e.at),e.note].filter(Boolean).join(' · ')));h.append(el('h3','History'),list);root.append(h);}
 actionForm(root,o,steps[o.status]);
}
async function openOrder(id){
 const rev=++state.detailRevision;$('drawer').dataset.order=id;$('drawerTitle').textContent=id.slice(0,8);$('detail').replaceChildren();$('drawerNotice').textContent='Loading…';if(!$('drawer').open)$('drawer').showModal();
 try{const order=await api('/api/admin/orders/'+id);if(rev!==state.detailRevision)return;renderDetail(order);$('drawerNotice').textContent='';}catch(error){if(rev===state.detailRevision)$('drawerNotice').textContent=error.message;}
}
$('close').onclick=()=>$('drawer').close();
$('drawer').addEventListener('close',()=>{state.detailRevision++;delete $('drawer').dataset.order;$('detail').replaceChildren();resumeLiveRefresh();});
$('refresh').onclick=()=>void refresh();
function route(){const candidate=location.hash.slice(1);state.route=catalogOnly?'catalog':Object.hasOwn(sections,candidate)?candidate:'overview';state.query=state.filter='';state.page=0;if(!signIn||state.token)void refresh();}
window.addEventListener('hashchange',route);
async function liveUpdates(){
 if(!state.token||connecting||liveSocket?.readyState===0||liveSocket?.readyState===1)return;
 connecting=true;
 try{const {ticket}=await api('/api/live-ticket',{});if(!state.token)return;
 const socket=new WebSocket(new URL('/api/live',location.href).href.replace(/^http/,'ws'),['pressroom-events-v1',ticket]);liveSocket=socket;
 socket.onmessage=()=>{if(liveSocket===socket)scheduleLiveRefresh();};
 socket.onclose=()=>{if(state.token)reconnectTimer=setTimeout(()=>void liveUpdates(),5000);};
 }catch{if(state.token)reconnectTimer=setTimeout(()=>void liveUpdates(),15000);}finally{connecting=false;}
}
let catalogOnly=false;
async function boot(){
 const cfg=await api('/api/console');catalogOnly=cfg.catalogOnly===true;
 $('mode').textContent=cfg.demo?'Demo':catalogOnly?'Catalog only':'Staff';$('demo').hidden=!cfg.demo;
 if(catalogOnly){
  $('demo').textContent='Catalog only. Live orders, shops and production updates are not connected.';
  $('demo').hidden=true;
  document.querySelectorAll('nav[aria-label="Admin"] a:not([href="#catalog"])').forEach(link=>{link.hidden=true;});
 }
 if(cfg.firebase){
  const {startFirebase}=await import('/firebase.js');
  signIn=startFirebase(cfg.firebase, token=>{
   state.token=token;
   if(token){$('signin').hidden=true;if(catalogOnly)$('demo').hidden=false;route();if(!catalogOnly&&(!liveSocket||liveSocket.readyState>1))void liveUpdates();}
   else {if(catalogOnly)$('demo').hidden=true;state.revision++;clearLiveRefresh();clearTimeout(reconnectTimer);liveSocket?.close();$('view').replaceChildren();$('notice').textContent='';$('signin').hidden=false;if($('drawer').open)$('drawer').close();}
  });
 }else route();
}
function refreshWhenIdle(){
 if(state.token&&document.visibilityState==='visible'&&!$('drawer').open&&!document.activeElement?.matches('input, select'))void refresh({quiet:true});
}
window.addEventListener('focus',refreshWhenIdle);
setInterval(refreshWhenIdle,45000);
boot().catch(error=>{$('notice').textContent=error.message;});
