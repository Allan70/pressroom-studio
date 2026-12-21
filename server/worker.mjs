import {approveQuote,createCommerce,fulfilOrder} from './commerce.mjs';
import {providerConfig,paymentProviders} from './providers.mjs';
import {createMarketplace} from './marketplace.mjs';

class DurableCommerceStore {
 constructor(storage,printEvents=false){
  this.storage=storage;this.printEvents=printEvents;
  storage.sql.exec('CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, token TEXT NOT NULL, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS attempts(id TEXT PRIMARY KEY, order_id TEXT NOT NULL, receipt TEXT UNIQUE, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS shops(id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, body TEXT NOT NULL);');
  if(printEvents)storage.sql.exec('CREATE TABLE IF NOT EXISTS print_event_outbox(id TEXT PRIMARY KEY, body TEXT NOT NULL)');
 }
 saveOrder(order){this.storage.sql.exec('INSERT INTO orders(id,token,body) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET token=excluded.token,body=excluded.body',order.id,order.tokenHash,JSON.stringify(order))
  // Paid settlement and fulfilment already run in synchronous transactions.
  // Record only operational facts; never enqueue artwork, customer or payment details.
  if(this.printEvents&&['paid','production','quality_check','packed','dispatched','delivered'].includes(order.status)){
   const event={v:1,id:order.id+':'+order.status,orderId:order.id,status:order.status};
   this.storage.sql.exec('INSERT OR IGNORE INTO print_event_outbox VALUES (?, ?)',event.id,JSON.stringify(event));
  }
 }
 async flushPrintEvents(queue){
  if(!this.printEvents||!queue)return;
  const rows=this.storage.sql.exec('SELECT id,body FROM print_event_outbox ORDER BY rowid LIMIT 50').toArray();
  if(!rows.length)return;
  // If send succeeds and deletion is interrupted, retry is safe at the consumer.
  await queue.sendBatch(rows.map(row=>({body:JSON.parse(row.body)})));
  for(const row of rows)this.storage.sql.exec('DELETE FROM print_event_outbox WHERE id=?',row.id);
 }
 order(id){const rows=this.storage.sql.exec('SELECT body FROM orders WHERE id=?',id).toArray();return rows.length?JSON.parse(rows[0].body):null}
 orders(){return this.storage.sql.exec('SELECT body FROM orders ORDER BY rowid').toArray().map(row=>JSON.parse(row.body))}
 saveAttempt(attempt){this.storage.sql.exec('INSERT INTO attempts(id,order_id,receipt,body) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET receipt=excluded.receipt,body=excluded.body',attempt.id,attempt.orderID,attempt.receipt||null,JSON.stringify(attempt))}
 attempts(orderID){return this.storage.sql.exec('SELECT body FROM attempts WHERE order_id=? ORDER BY rowid',orderID).toArray().map(row=>JSON.parse(row.body))}
 callback(token){const rows=this.storage.sql.exec('SELECT body FROM attempts').toArray();for(const row of rows){const attempt=JSON.parse(row.body);if(attempt.callbackToken===token)return attempt}return null}
 saveShop(shop){this.storage.sql.exec('INSERT INTO shops(id,slug,body) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET slug=excluded.slug,body=excluded.body',shop.id,shop.slug,JSON.stringify(shop));return shop}
 shopBySlug(slug){const rows=this.storage.sql.exec('SELECT body FROM shops WHERE slug=?',slug).toArray();return rows.length?JSON.parse(rows[0].body):null}
 shops(){return this.storage.sql.exec('SELECT body FROM shops ORDER BY rowid').toArray().map(row=>JSON.parse(row.body))}
 transaction(fn){return this.storage.transactionSync(fn)}
}

const uuid='[a-z0-9-]{36}';
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...headers}});
function sameSecret(a,b){if(typeof a!=='string'||typeof b!=='string')return false;const x=new TextEncoder().encode(a),y=new TextEncoder().encode(b);let diff=x.length^y.length;for(let i=0;i<Math.max(x.length,y.length);i++)diff|=(x[i]||0)^(y[i]||0);return diff===0}

// Only the staff read routes accept the optional restricted credential. The
// existing scheduler, quote and payment paths continue to use their old token.
function canReadStaff(token,env){
 const read=env.PRESSROOM_STAFF_READ_TOKEN;
 return (Boolean(env.PRESSROOM_ADMIN_TOKEN)&&sameSecret(token,env.PRESSROOM_ADMIN_TOKEN))
   || (typeof read==='string'&&read.length>=32&&sameSecret(token,read));
}
export class PressroomCommerce {
 constructor(ctx,env){
  this.ctx=ctx;this.env=env;this.store=new DurableCommerceStore(ctx.storage,env.PRINT_EVENTS_ENABLED==='true'&&Boolean(env.PRESSROOM_PRINT_EVENTS));this.providers=paymentProviders(providerConfig(env));this.commerce=createCommerce({store:this.store,providers:this.providers});this.marketplace=createMarketplace(this.store);this.limits=new Map();
 }
 cors(request){
  const origin=request.headers.get('Origin');if(!origin)return {};
  const allowed=[this.env.PUBLIC_URL,this.env.API_PUBLIC_URL].filter(Boolean).map(value=>new URL(value).origin);
  if(!allowed.includes(origin))return null;
  return {'Access-Control-Allow-Origin':origin,'Vary':'Origin','Access-Control-Allow-Headers':'Content-Type, Authorization, Idempotency-Key','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
 }
 async readBody(request,max=32*1024*1024){
  if(!(request.headers.get('Content-Type')||'').startsWith('application/json'))throw Object.assign(Error('Use JSON content'),{status:415});
  const raw=await request.text();if(new TextEncoder().encode(raw).byteLength>max)throw Object.assign(Error('Order is too large; reduce artwork size'),{status:413});
  try{return JSON.parse(raw)}catch{throw Object.assign(Error('Invalid JSON'),{status:400})}
 }
 rateLimit(request){
  const key=request.headers.get('CF-Connecting-IP')||'unknown',now=Date.now();let limit=this.limits.get(key);
  if(!limit||now-limit.at>60000){limit={at:now,count:0,creates:0};this.limits.set(key,limit)}
  if(++limit.count>90)return false;
  if(this.limits.size>10000)for(const [ip,value]of this.limits)if(now-value.at>60000)this.limits.delete(ip);
  return limit;
 }
 async fetch(request){
  const url=new URL(request.url),path=url.pathname;
  if(path==='/internal/reconcile'&&request.method==='POST'){
   if(!this.env.PRESSROOM_ADMIN_TOKEN||!sameSecret(request.headers.get('Authorization')?.replace(/^Bearer /,''),this.env.PRESSROOM_ADMIN_TOKEN))return json({error:'Not authorized'},401);
   try{await this.commerce.reconcileAll();}
   finally{try{await this.store.flushPrintEvents(this.env.PRESSROOM_PRINT_EVENTS);}catch{console.error('Print event delivery deferred; outbox retained.');}}
   return json({ok:true});
  }
  const cors=this.cors(request);if(cors===null)return json({error:'Request origin is not allowed'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  try{
   if(path==='/api/health'&&request.method==='GET')return json({ok:true},200,cors);
   if(path==='/api/config'&&request.method==='GET')return json({quoteFirst:true,paymentMethods:this.providers.methods(),marketplaceEnabled:this.env.MARKETPLACE_ENABLED==='true'},200,cors);
   if(this.env.MARKETPLACE_ENABLED==='true'&&path==='/api/shops'&&request.method==='GET')return json(this.marketplace.listPublic(),200,{...cors,'Cache-Control':'public, max-age=60'});
   const publicShop=path.match(/^\/api\/shops\/([a-z0-9-]{1,40})$/);
   if(this.env.MARKETPLACE_ENABLED==='true'&&publicShop&&request.method==='GET'){const shop=this.marketplace.getPublic(publicShop[1]);return shop?json(shop,200,{...cors,'Cache-Control':'public, max-age=60'}):json({error:'Store not found'},404,cors)}
   const limit=this.rateLimit(request);if(!limit)return json({error:'Too many requests; please wait a minute'},429,cors);
   const callback=path.match(/^\/api\/payments\/mpesa\/callback\/([a-f0-9]{64})$/);
   if(callback&&request.method==='POST'){await this.commerce.callback(callback[1],await this.readBody(request,16384));return json({ResultCode:0,ResultDesc:'Accepted'},200,cors)}
   const token=(request.headers.get('Authorization')||'').replace(/^Bearer /,'');
   if(path==='/api/orders'&&request.method==='POST'){
    if(++limit.creates>3)return json({error:'Too many order requests; please wait'},429,cors);
    return json(this.commerce.create(await this.readBody(request),token,request.headers.get('Idempotency-Key')||''),201,cors);
   }
   if(path==='/api/admin/orders'&&request.method==='GET'){
    if(!canReadStaff(token,this.env))return json({error:'Not authorized'},401,cors);
    return json(this.store.orders().map(order=>this.commerce.view(order)),200,cors);
   }
   if(path==='/api/admin/shops'&&(request.method==='GET'||request.method==='POST')){
    if(!(request.method==='GET'?canReadStaff(token,this.env):sameSecret(request.headers.get('Authorization')?.replace(/^Bearer /,''),this.env.PRESSROOM_ADMIN_TOKEN)))return json({error:'Not authorized'},401,cors);
    if(request.method==='GET')return json(this.marketplace.listAdmin(),200,cors);
    return json(this.marketplace.upsert(await this.readBody(request,20*1024*1024)),201,cors);
   }
   if(path==='/api/admin/payments/check'&&request.method==='GET'){
    if(!sameSecret(request.headers.get('Authorization')?.replace(/^Bearer /,''),this.env.PRESSROOM_ADMIN_TOKEN))return json({error:'Not authorized'},401,cors);
    try{const response=await this.env.TORVIAN_PAYMENTS.fetch(new Request('https://torvian-payments.aabere70.workers.dev/v1/payments/pressroom-readonly-connectivity-check',{headers:{Authorization:'Bearer '+this.env.TORVIAN_API_KEY},redirect:'error',signal:AbortSignal.timeout(25000)}));return json({ok:response.status===404,service:'service_binding',providerStatus:response.status},response.status===404?200:502,cors)}catch(error){return json({ok:false,service:'service_binding',failureName:String(error.name||'Error').slice(0,48),failureText:String(error.message||'').replace(/[\r\n]/g,' ').slice(0,240)},502,cors)}
   }
   const admin=path.match(new RegExp('^/api/admin/orders/('+uuid+')(?:/(quote|fulfil))?$','i'));
   if(admin){
    const [,id,action]=admin;
    const isRead=request.method==='GET'&&!action;
    if(!(isRead?canReadStaff(token,this.env):sameSecret(token,this.env.PRESSROOM_ADMIN_TOKEN)))return json({error:'Not authorized'},401,cors);
    if(request.method==='GET'&&!action){const order=this.store.order(id);if(!order)return json({error:'Order not found'},404,cors);return json(this.commerce.view(order),200,cors)}
    if(request.method==='POST'&&action==='quote'){const order=approveQuote(this.store,id,await this.readBody(request,16384));return json(this.commerce.view(order),200,cors)}
    if(request.method==='POST'&&action==='fulfil'){const data=await this.readBody(request,16384),order=fulfilOrder(this.store,id,data.status,data.note);return json(this.commerce.view(order),200,cors)}
   }
   const route=path.match(new RegExp('^/api/orders/('+uuid+')(?:/(payments|paypal-capture))?$','i'));
   if(route){const [,id,action]=route;if(request.method==='GET'&&!action)return json(await this.commerce.get(id,token),200,cors);if(request.method==='POST'&&action==='payments')return json(await this.commerce.pay(id,token,await this.readBody(request,16384)),200,cors);if(request.method==='POST'&&action==='paypal-capture')return json(await this.commerce.capture(id,token),200,cors)}
   return json({error:'Endpoint not found'},404,cors);
  }catch(error){return json({error:error.status?error.message:'The request could not be completed; please try again'},error.status||500,cors)}
 }
}

export default {
 async fetch(request,env){
  const id=env.PRESSROOM_COMMERCE.idFromName('pressroom-orders-v1');
  return env.PRESSROOM_COMMERCE.get(id).fetch(request);
 },
 async scheduled(_controller,env,ctx){
  if(!env.PRESSROOM_ADMIN_TOKEN){console.error('Payment reconciliation skipped: PRESSROOM_ADMIN_TOKEN is not configured');return}
  const id=env.PRESSROOM_COMMERCE.idFromName('pressroom-orders-v1');
  const request=new Request('https://pressroom-internal/internal/reconcile',{method:'POST',headers:{Authorization:'Bearer '+env.PRESSROOM_ADMIN_TOKEN}});
  ctx.waitUntil(env.PRESSROOM_COMMERCE.get(id).fetch(request).then(async response=>{
   if(!response.ok)throw Error('Payment reconciliation endpoint returned '+response.status);
  }).catch(error=>console.error('Scheduled payment reconciliation failed',error)));
 }
};
