import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createAdmin} from './server.mjs';
import {consume,handle,verifyFirebaseStaff} from './worker.mjs';

test('local admin demo loads, protects its gateway and advances a paid order without a charge',async t=>{
 const server=createAdmin({demo:true}).listen(0,'127.0.0.1'); await once(server,'listening');t.after(()=>server.close());
 const base='http://127.0.0.1:'+server.address().port;const h={'X-Pressroom-Console':'1'};
 for(const asset of ['/','/console.css','/console.js'])assert.equal((await fetch(base+asset)).status,200);
 assert.equal((await fetch(base+'/api/admin/orders')).status,403);
 assert.equal((await fetch(base+'/api/admin/orders',{headers:{...h,Origin:'https://unrelated.example'}})).status,403);
 assert.equal((await fetch(base+'/api/orders',{headers:h})).status,404);
 const orders=await (await fetch(base+'/api/admin/orders',{headers:h})).json();
 const order=orders.find(x=>x.status==='paid');assert.ok(order);assert.equal(order.customer,undefined);
 const updated=await fetch(base+'/api/admin/orders/'+order.id+'/fulfil',{method:'POST',headers:{...h,'Content-Type':'application/json'},body:JSON.stringify({status:'production',note:'Printing started.'})});
 assert.equal(updated.status,200);assert.equal((await updated.json()).status,'production');
});
const origin='https://admin.example';
const headers={'X-Pressroom-Console':'1',Authorization:'Bearer fake'};
const staff=async()=>({uid:'staff',expiry:Math.floor(Date.now()/1000)+600});
const config={ADMIN_ORIGIN:origin,FIREBASE_PROJECT_ID:'pressroom-test',PRESSROOM_STAFF_UIDS:'staff',FIREBASE_WEB_API_KEY:'firebase-key'};
function token(claims={}){const t=Math.floor(Date.now()/1000);return 'header.'+Buffer.from(JSON.stringify({aud:'pressroom-test',iss:'https://securetoken.google.com/pressroom-test',sub:'staff',exp:t+300,auth_time:t-30,...claims})).toString('base64url')+'.sig';}
test('Firebase must validate the original token for an approved, verified, enabled staff account', async()=>{
 const request=(value)=>new Request(origin+'/api/session',{headers:{Authorization:'Bearer '+value}});
 let calls=0;
 const lookup=async(url,init)=>{calls++;assert.match(url,/accounts:lookup/);assert.ok(JSON.parse(init.body).idToken);return Response.json({users:[{localId:'staff',emailVerified:true}]});};
 for(const value of [token({aud:'other'}),token({exp:1}),token({firebase:{tenant:'other'}})])assert.equal(await verifyFirebaseStaff(request(value),config,lookup),401);
 assert.equal(await verifyFirebaseStaff(request(token({sub:'shopper'})),config,lookup),403);assert.equal(calls,0);
 assert.equal((await verifyFirebaseStaff(request(token()),config,lookup)).uid,'staff');
 assert.equal(await verifyFirebaseStaff(request(token()),config,async()=>Response.json({users:[{localId:'staff',emailVerified:true,disabled:true}]})),403);
 assert.equal(await verifyFirebaseStaff(request(token()),config,async()=>Response.json({error:{}},{status:400})),401);
});
test('Worker exposes no payment passthrough and defaults to read-only',async()=>{
 const env={...config,PRESSROOM_ADMIN_TOKEN:'internal-secret',PRESSROOM_COMMERCE_API:{fetch:async req=>{
  assert.equal(req.headers.get('Authorization'),'Bearer internal-secret');
  return Response.json([{id:'1',customer:{name:'Demo',email:'private@example.test'},items:[]}]);
 }}};
 const request=(path,opts={})=>new Request(origin+path,{headers,...opts});
 assert.equal((await handle(request('/api/admin/orders'),env,async()=>401)).status,401);
 assert.equal((await handle(request('/api/admin/payments/check'),env,staff)).status,404);
 const r=await handle(request('/api/admin/orders'),env,staff);const d=await r.json();assert.equal(d[0].name,'Demo');assert.equal(d[0].customer,undefined);assert.equal(r.headers.get('Cache-Control'),'no-store');
 assert.equal((await handle(request('/api/admin/orders/00000000-0000-4000-8000-000000000001/fulfil',{method:'POST'}),env,staff)).status,403);
 assert.equal((await handle(request('/api/live',{headers:{Origin:'https://unrelated.example',Upgrade:'websocket'}}),env,staff)).status,403);
});
test('consumer acknowledges only after Neon and the durable projection succeed',async()=>{
 const orderId='00000000-0000-4000-8000-000000000001';
 const job={v:1,id:orderId+':paid',orderId,status:'paid'};
 let history=[];
 const m=body=>({body,ack:()=>history.push('ack'),retry:()=>history.push('retry')});
 const env={PRESSROOM_ADMIN_EVENTS:{idFromName:x=>x,get:()=>({fetch:async()=>{history.push('hub');return Response.json({ok:true});}})}};
 await consume({messages:[m(job),m({...job,id:'incorrect'})]},env,async()=>history.push('db'));assert.deepEqual(history,['db','hub','ack','retry']);
 history=[];await consume({messages:[m(job)]},env,async()=>{throw Error('Database unavailable.');});assert.deepEqual(history,['retry']);
});

test('staging is closed by default and cannot bind to production commerce or payments', async()=>{
 const {readFile}=await import('node:fs/promises');
 const read=async path=>JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'));
 const [admin,commerce]=await Promise.all([read('./wrangler.stage.jsonc'),read('../server/wrangler.stage.jsonc')]);
 for(const config of [admin,commerce]){
  assert.match(config.name,/^pressroom-stage-/);
  assert.equal(config.workers_dev,false);
  assert.equal(config.preview_urls,false);
  assert.equal(config.route,undefined);
  assert.equal(config.routes,undefined);
 }
 assert.deepEqual(admin.services,[{binding:'PRESSROOM_COMMERCE_API',service:commerce.name}]);
 assert.equal(admin.vars.ADMIN_WRITES_ENABLED,'false');
 assert.equal(commerce.vars.PAYMENTS_ENABLED,'false');
 assert.equal(commerce.services,undefined);
 assert.equal(commerce.triggers,undefined);
 const [consumer]=admin.queues.consumers;
 const [producer]=commerce.queues.producers;
 assert.match(consumer.queue,/^pressroom-stage-/);
 assert.equal(consumer.queue,producer.queue);
 assert.equal(consumer.dead_letter_queue,consumer.queue+'-dlq');
});

test('only the configured project OAuth frame is permitted',async()=>{
 const request=(path,headers)=>new Request(origin+path,{headers});
 const env={...config,ASSETS:{fetch:async()=>new Response('ok')}};
 const publicConfig=await (await handle(request('/api/console',{'X-Pressroom-Console':'1'}),env)).json();
 assert.deepEqual(publicConfig.firebase,{apiKey:'firebase-key',projectId:'pressroom-test',authDomain:'pressroom-test.firebaseapp.com'});
 const page=await handle(request('/'),env);
 assert.match(page.headers.get('Content-Security-Policy'),/frame-src https:\/\/pressroom-test\.firebaseapp\.com(?:;|$)/);
 assert.equal((await handle(request('/firebase.bundle.js'),env)).status,200);
 const invalid={...env,FIREBASE_PROJECT_ID:'test; frame-src *'};
 assert.equal((await handle(request('/api/console',{'X-Pressroom-Console':'1'}),invalid)).status,503);
 assert.match((await handle(request('/'),invalid)).headers.get('Content-Security-Policy'),/frame-src 'none'/);
});

test('Google sign-in uses memory persistence and opens admin only after Worker approval',async()=>{
 const {startFirebase}=await import('./public/firebase.js');
 const elements=Object.fromEntries(['googleSignin','authError','signout'].map(k=>[k,{}]));
 const auth={},user={getIdToken:async()=>'test.firebase.token'};
 const provider=class {};
 const sdk={
  inMemoryPersistence:{},browserPopupRedirectResolver:{},GoogleAuthProvider:provider,
  initializeApp:opts=>opts,
  initializeAuth:(_app,opts)=>{assert.equal(opts.persistence,sdk.inMemoryPersistence);return auth;},
  signInWithPopup:async(_auth,selected)=>{assert.ok(selected instanceof provider);auth.currentUser=user;return {user};},
  signOut:async()=>{auth.currentUser=null;},
 };
 let status=403,current;
 const controller=startFirebase({},session=>{current=session;},{
  firebase:sdk,doc:{getElementById:key=>elements[key]},request:async(path,options)=>{
   assert.equal(path,'/api/session');assert.equal(options.headers.Authorization,'Bearer test.firebase.token');
   return new Response(null,{status});
  },
 });
 await elements.googleSignin.onclick();
 assert.equal(current,null);assert.equal(auth.currentUser,null);
 assert.match(elements.authError.textContent,/not approved/);
 status=200;
 await elements.googleSignin.onclick();
 const getToken=current;
 assert.equal(await getToken(),'test.firebase.token');
 await controller.signOut();
 await assert.rejects(getToken,/Sign in again/);
 assert.equal(current,null);
});

test('private bootstrap retains stage service and assets but removes queue configuration', async () => {
 const {bootstrapConfig}=await import('./staging-bootstrap.mjs');
 const {readFile}=await import('node:fs/promises');
 const read=async path=>JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'));
 const [admin,commerce]=await Promise.all([read('./wrangler.stage.jsonc'),read('../server/wrangler.stage.jsonc')]);
 const a=bootstrapConfig(admin,'admin'),c=bootstrapConfig(commerce,'commerce');
 assert.equal(a.queues,undefined); assert.equal(c.queues,undefined);
 assert.equal(c.vars.PRINT_EVENTS_ENABLED,'false');
 assert.equal(commerce.vars.PRINT_EVENTS_ENABLED,'true');
 assert.deepEqual(a.services,admin.services);
 assert.deepEqual(a.assets,admin.assets);
 assert.deepEqual(c.migrations,commerce.migrations);
 assert.throws(()=>bootstrapConfig({...admin,routes:[]},'admin'),/closed/);
 assert.throws(()=>bootstrapConfig({...admin,services:[{binding:'PRESSROOM_COMMERCE_API',service:'pressroom-commerce'}]},'admin'),/staging-only/);
 assert.throws(()=>bootstrapConfig({...commerce,vars:{...commerce.vars,PAYMENTS_ENABLED:'true'}},'commerce'),/without payments/);
});

test('Pressroom socket hints coalesce and resume when the drawer closes or the tab returns', async()=>{
 const {readFile}=await import('node:fs/promises');
 const {createContext,runInContext}=await import('node:vm');
 const client=await readFile(new URL('./public/console.js',import.meta.url),'utf8');
 const timers=new Map(), listeners={}, drawerListeners={};
 const fixture={drawer:{open:true,dataset:{},addEventListener:(name,fn)=>{drawerListeners[name]=fn;}},close:{},refresh:{},detail:{replaceChildren(){}}};
 const document={visibilityState:'visible',getElementById:id=>fixture[id],addEventListener:(name,fn)=>{listeners[name]=fn;}};
 let nextTimer=0, reads=0, socket;
 const context=createContext({
  document,window:{addEventListener(){}},location:{href:'https://console.example/'},URL,
  setInterval(){},setTimeout(fn,delay){assert.equal(delay,600);timers.set(++nextTimer,fn);return nextTimer;},
  clearTimeout(id){timers.delete(id);},fetch:()=>new Promise(()=>{}),
  WebSocket:class {constructor(){socket=this;this.readyState=1;}},
  count:({quiet})=>{assert.equal(quiet,true);reads++;}
 });
 runInContext(client,context);
 await runInContext("refresh=count; api=async()=>({ticket:'fixture'}); state.token=()=>null; liveUpdates()",context);
 const flush=()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn();}};
 socket.onmessage();socket.onmessage();flush();assert.equal(reads,0);
 fixture.drawer.open=false;drawerListeners.close();
 socket.onmessage();assert.equal(timers.size,1);flush();assert.equal(reads,1);
 socket.onmessage();fixture.drawer.open=true;flush();assert.equal(reads,1);
 fixture.drawer.open=false;drawerListeners.close();flush();assert.equal(reads,2);
 document.visibilityState='hidden';socket.onmessage();flush();assert.equal(reads,2);
 document.visibilityState='visible';listeners.visibilitychange();flush();assert.equal(reads,3);
 socket.onmessage();runInContext('state.token=null; clearLiveRefresh()',context);flush();
 listeners.visibilitychange();flush();assert.equal(reads,3);
});

test('read-only console uses only the dedicated read credential and fails closed',async()=>{
 let calls=0;
 const env={...config,ADMIN_REQUIRE_READ_TOKEN:'true',ADMIN_WRITES_ENABLED:'true',PRESSROOM_ADMIN_TOKEN:'legacy-writer',
  PRESSROOM_COMMERCE_API:{fetch:async req=>{calls++;assert.equal(req.method,'GET');assert.equal(req.headers.get('Authorization'),'Bearer '+'r'.repeat(40));return Response.json([]);}}};
 const read=()=>new Request(origin+'/api/admin/orders',{headers});
 assert.equal((await handle(read(),env,staff)).status,503);
 env.PRESSROOM_STAFF_READ_TOKEN='r'.repeat(40);
 assert.equal((await handle(read(),env,staff)).status,200);
 const write=new Request(origin+'/api/admin/orders/00000000-0000-0000-0000-000000000001/fulfil',{method:'POST',headers});
 assert.equal((await handle(write,env,staff)).status,403);
 assert.equal(calls,1);
});
