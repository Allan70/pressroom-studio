import { neon } from '@neondatabase/serverless';
import { listItem, detail, shopSummary } from './contract.mjs';
import { PRODUCTS } from '../dist/products.js';

const wsProtocol='pressroom-events-v1';
const UUID='[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
const orderRoute=new RegExp('^/api/admin/orders(?:/('+UUID+')(?:/(quote|fulfil))?)?$','i');
const jobStatuses=new Set(['paid','production','quality_check','packed','dispatched','delivered']);
const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers});
const err=(status,error)=>json({error},status);
const now=()=>Math.floor(Date.now()/1000);
const base64url = s=>atob(s.replaceAll('-','+').replaceAll('_','/'));
async function staff(request, env, fetcher=fetch) {
  if(!env.FIREBASE_PROJECT_ID || !env.FIREBASE_WEB_API_KEY || !env.PRESSROOM_STAFF_UIDS) return 503;
  const token=request.headers.get('authorization')?.match(/^Bearer ([\w.-]{1,8192})$/)?.[1];
  if(!token)return 401;
  let claims;
  try{claims=JSON.parse(base64url(token.split('.')[1]));}catch{return 401;}
  // Claims are only prefilters. Google's project-scoped lookup must validate the
  // original token and return the same, enabled, email-verified account.
  if(!claims||claims.aud!==env.FIREBASE_PROJECT_ID||claims.firebase?.tenant||claims.iss!=='https://securetoken.google.com/'+env.FIREBASE_PROJECT_ID||
     typeof claims.sub!=='string'||!claims.sub||!Number.isInteger(claims.exp)||claims.exp<=now()||
     !Number.isInteger(claims.auth_time)||claims.auth_time>now())return 401;
  if(!env.PRESSROOM_STAFF_UIDS.split(',').map(v=>v.trim()).includes(claims.sub))return 403;
  try{
    const r=await fetcher('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{
      // Manual mode works on the pinned Worker runtime and never forwards the token.
      method:'POST',redirect:'manual',signal:AbortSignal.timeout(6000),headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token}),
    });
    if(r.status>=300&&r.status<400)return 503;
    if(!r.ok)return r.status>=500||r.status===429?503:401;
    const users=(await r.json()).users;
    const account=Array.isArray(users)&&users.length===1?users[0]:null;
    if(!account||account.localId!==claims.sub||account.disabled||account.emailVerified!==true||
       (Number(account.validSince)||0)>claims.auth_time)return 403;
    return {uid:claims.sub,expiry:claims.exp};
  }catch{return 503;}
}
const hub=env=>env.PRESSROOM_ADMIN_EVENTS.get(env.PRESSROOM_ADMIN_EVENTS.idFromName('staff-v1'));
const toHub=(path,init)=>new Request('https://pressroom-events.internal'+path,init);
const misconfig=()=>err(503,'Staff admin is not configured.');
const projectConfig=env=>{
 const projectId=env.FIREBASE_PROJECT_ID;
 return typeof projectId==='string'&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)&&env.FIREBASE_WEB_API_KEY
 ?{apiKey:env.FIREBASE_WEB_API_KEY,projectId,authDomain:projectId+'.firebaseapp.com'}:null;
};
const csp="default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
export async function handle(request,env,verify=staff){
 const {pathname:path,origin}=new URL(request.url);
 if(env.ADMIN_ORIGIN!==origin)return err(404,'Not found.');
 if(!path.startsWith('/api/')){
   if(!['/','/index.html','/console.css','/console.js','/firebase.js','/firebase.bundle.js'].includes(path)||request.method!=='GET')return err(404,'Not found.');
   const asset=await env.ASSETS.fetch(request);const response=new Response(asset.body,asset);
   const project=projectConfig(env);
   // Firebase loads Google's popup helper and embeds the configured project's OAuth iframe.
   const oauth=project?"; script-src 'self' https://apis.google.com; frame-src https://"+project.authDomain:"; frame-src 'none'";
   response.headers.set('Content-Security-Policy',csp+oauth+"; connect-src 'self' "+origin.replace(/^http/,'ws')+" https://identitytoolkit.googleapis.com https://securetoken.googleapis.com");
   response.headers.set('Referrer-Policy','no-referrer');response.headers.set('X-Content-Type-Options','nosniff');return response;
 }
 const browserOrigin=request.headers.get('origin');
 if(browserOrigin&&browserOrigin!==origin)return err(403,'Origin not allowed.');
 if(path==='/api/live'){
   if(request.method!=='GET'||browserOrigin!==origin||request.headers.get('upgrade')?.toLowerCase()!=='websocket')return err(403,'WebSocket upgrade required.');
   if(env.ADMIN_CATALOG_ONLY==='true'||!env.PRESSROOM_ADMIN_EVENTS)return misconfig();
   return hub(env).fetch(toHub('/connect',{headers:{Upgrade:'websocket','Sec-WebSocket-Protocol':request.headers.get('Sec-WebSocket-Protocol')||''}}));
 }
 if(request.headers.get('X-Pressroom-Console')!=='1')return err(403,'Console request required.');
 if(path==='/api/console'&&request.method==='GET'){const firebase=projectConfig(env);return firebase?json({firebase,...(env.ADMIN_CATALOG_ONLY==='true'?{catalogOnly:true}:{})}):misconfig();}
 const account=await verify(request,env);
 if(typeof account==='number')return err(account,account===503?'Staff sign-in is unavailable.':'Approved staff account required.');
 if(path==='/api/session'&&request.method==='GET')return json({ok:true});
 if(path==='/api/live-ticket'&&request.method==='POST'){
   if(env.ADMIN_CATALOG_ONLY==='true'||!env.PRESSROOM_ADMIN_EVENTS)return misconfig();
   return hub(env).fetch(toHub('/ticket',{method:'POST',body:JSON.stringify(account)}));
 }
 if(path==='/api/catalog'&&request.method==='GET')return json(PRODUCTS.map(({id,title,price})=>({id,title,price})));
 const order=path.match(orderRoute),shops=path==='/api/admin/shops';
 if(!order&&!shops)return err(404,'Not found.');
 // The first production phase can verify staff login without connecting live orders.
 if(env.ADMIN_CATALOG_ONLY==='true')return err(503,'Live orders and shops are not connected.');
 const write=Boolean(order?.[2]);
 if(request.method!==(write?'POST':'GET'))return err(405,'Method not allowed.');
 const readOnlyBridge=env.ADMIN_REQUIRE_READ_TOKEN==='true';
 if(write&&(readOnlyBridge||env.ADMIN_WRITES_ENABLED!=='true'))return err(403,'This admin is read-only.');
 // A production console configured for restricted reads must never fall back
 // to the legacy credential, which can also run fulfillment and reconciliation.
 const credential=readOnlyBridge?env.PRESSROOM_STAFF_READ_TOKEN:env.PRESSROOM_ADMIN_TOKEN;
 if(!env.PRESSROOM_COMMERCE_API||!credential||(readOnlyBridge&&credential.length<32))return misconfig();
 let body;
 if(write){
   if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return err(415,'Use JSON.');
   const reader=request.body?.getReader();if(!reader)return err(400,'Update required.');
   const decoder=new TextDecoder();let size=0;body='';
   for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();return err(413,'Update is too large.');}body+=decoder.decode(value,{stream:true});}
   body+=decoder.decode();
   try{const value=JSON.parse(body);const keys=order[2]==='quote'?['merchandiseKES','packagingKES','deliveryKES','packagingDescription','deliveryDescription','turnaround','terms','productionApproved','totalUSDMinor']:['status','note'];body=JSON.stringify(Object.fromEntries(keys.filter(k=>Object.hasOwn(value,k)).map(k=>[k,value[k]])));}catch{return err(400,'Invalid update.');}
 }
 try {
   const response=await env.PRESSROOM_COMMERCE_API.fetch(new Request('https://pressroom-commerce.internal'+path,{
     // Keep the internal bearer on the bound service, even if it returns a redirect.
     method:request.method,redirect:'manual',headers:{Authorization:'Bearer '+credential,...(write?{'Content-Type':'application/json'}:{})},body,
   }));
   if(response.status>=300&&response.status<400)return err(502,'Commerce service unavailable.');
   const data=await response.json();
   if(!response.ok)return err(response.status>=500?502:response.status,response.status>=500?'Commerce service unavailable.':(data?.error||'The request failed.'));
   return json(shops?data.map(shopSummary):order[1]?detail(data):data.map(listItem));
 }catch{return err(502,'Commerce service unavailable.');}
}
export {staff as verifyFirebaseStaff};

export class PressroomAdminEvents {
 constructor(ctx){this.ctx=ctx;ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS tickets(ticket TEXT PRIMARY KEY, expires INTEGER NOT NULL, socket_until INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS jobs(order_id TEXT PRIMARY KEY, stage INTEGER NOT NULL);');}
 async fetch(req){
   const sql=this.ctx.storage.sql,path=new URL(req.url).pathname;
   if(path==='/ticket'&&req.method==='POST'){
     const {expiry}=await req.json(),ts=now(),ticket=crypto.randomUUID();
     const until=Math.min(expiry,ts+300);if(!Number.isInteger(until)||until<=ts)return err(401,'Session expired.');
     sql.exec('DELETE FROM tickets WHERE expires <= ?',ts);
     sql.exec('INSERT INTO tickets VALUES (?, ?, ?)',ticket,Math.min(ts+30,until),until);
     return json({ticket});
   }
   if(path==='/connect'){
     const [p,ticket,extra]=(req.headers.get('Sec-WebSocket-Protocol')||'').split(',').map(x=>x.trim());
     if(p!==wsProtocol||!ticket||extra||!new RegExp('^'+UUID+'$','i').test(ticket))return err(401,'Ticket required.');
     // A single SQLite statement consumes the short-lived grant, even on retries.
     const grant=sql.exec('DELETE FROM tickets WHERE ticket = ? AND expires > ? RETURNING socket_until',ticket,now()).toArray()[0];
     if(!grant)return err(401,'Ticket expired.');
     const [client, server]=Object.values(new WebSocketPair());
     this.ctx.acceptWebSocket(server);server.serializeAttachment({until:grant.socket_until});
     return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':wsProtocol}});
   }
   if(path==='/project'&&req.method==='POST'){
     const job=await req.json();
     if(!validJob(job))return err(400,'Invalid job.');
     const stage=[...jobStatuses].indexOf(job.status)+1;
     const advanced=sql.exec('INSERT INTO jobs VALUES (?, ?) ON CONFLICT(order_id) DO UPDATE SET stage=excluded.stage WHERE excluded.stage > jobs.stage RETURNING stage',job.orderId,stage).toArray().length;
     if(advanced)for(const socket of this.ctx.getWebSockets()){
       try{if((socket.deserializeAttachment()?.until||0)<=now())socket.close(1008,'Refresh session');else socket.send('orders-changed');}catch{/* Best effort; clients also refresh from the API. */}
     }
     return json({ok:true});
   }
   return err(404,'Not found.');
 }
 webSocketMessage(socket){socket.close(1008,'Read-only connection');}
 webSocketClose(socket,code,reason){
   // 1005/1006 describe an absent or abnormal close, not a sendable frame.
   if(code===1006)return;
   if(code===1005)socket.close();else socket.close(code,reason);
 }
 webSocketError(){/* A disconnected listener cannot affect print jobs. */}
}
export function validJob(job){
 return !!job&&job.v===1&&typeof job.orderId==='string'&&new RegExp('^'+UUID+'$','i').test(job.orderId)&&jobStatuses.has(job.status)&&job.id===job.orderId+':'+job.status;
}
async function persistJob(job,env){
 if(!env.PRESSROOM_DATABASE_URL)throw Error('Print database not configured.');
 const sql=neon(env.PRESSROOM_DATABASE_URL,{fetchOptions:{signal:AbortSignal.timeout(10000)}});
 const stage=[...jobStatuses].indexOf(job.status)+1;
 await sql`SELECT pressroom.project_print_event(${job.orderId}::uuid,${stage}::smallint)`;
}
export async function consume(batch,env,persist=persistJob){
 for(const message of batch.messages){
   if(!validJob(message.body)){message.retry();continue;}
   try{await persist(message.body,env);const response=await hub(env).fetch(toHub('/project',{method:'POST',body:JSON.stringify(message.body)}));if(!response.ok)throw Error('Projection failed');message.ack();}catch{message.retry();}
 }
}
export default {fetch(request,env){return handle(request,env);},queue(batch,env){return consume(batch,env);}};
