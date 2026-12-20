import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('..',import.meta.url));
const require=createRequire(new URL('../server/package.json',import.meta.url));
const { Miniflare, convertV4MiniflareOptions }=require('miniflare');
const bundle=mkdtempSync(join(tmpdir(),'pressroom-worker-smoke-'));
const wrangler=join(root,'server','node_modules','wrangler','bin','wrangler.js');
const build=spawnSync(process.execPath,[wrangler,'deploy','--dry-run','--config','admin/wrangler.example.jsonc','--outdir',bundle],{
 cwd:root,encoding:'utf8',env:{...process.env,XDG_CONFIG_HOME:bundle,WRANGLER_SEND_METRICS:'false'},
});
if(build.status!==0){rmSync(bundle,{recursive:true,force:true});throw Error(build.stderr||build.stdout||'Worker bundle failed');}
const origin='https://admin.example.test';
const protocols='pressroom-events-v1';
const epoch=Math.floor(Date.now()/1000);
const staffToken='test.'+Buffer.from(JSON.stringify({aud:'test',iss:'https://securetoken.google.com/test',sub:'staff',exp:epoch+90,auth_time:epoch-5})).toString('base64url')+'.test';
let sqlCalls=0, upstreamErrors=[], firebaseRedirect=false;
const mf=new Miniflare(convertV4MiniflareOptions({
  modules:true, modulesRoot:bundle, scriptPath:join(bundle,'worker.js'),compatibilityDate:'2026-12-06',
  bindings:{ADMIN_ORIGIN:origin,FIREBASE_PROJECT_ID:'test',FIREBASE_WEB_API_KEY:'test',PRESSROOM_STAFF_UIDS:'staff',PRESSROOM_DATABASE_URL:'postgresql://runtime:synthetic@db.example.test/stage'},
  durableObjects:{PRESSROOM_ADMIN_EVENTS:{className:'PressroomAdminEvents',useSQLite:true}},
  queueProducers:{TEST_QUEUE:'print-test'},queueConsumers:{'print-test':{maxBatchSize:1,maxBatchTimeout:0.1, maxRetries:0}},
  outboundService:async req=>{
    try {
      const url=new URL(req.url);
      if(url.hostname==='identitytoolkit.googleapis.com') {
        assert.equal((await req.json()).idToken,staffToken);
        if(firebaseRedirect)return Response.redirect('https://should-not-be-called.example.test/',302);
        return Response.json({users:[{localId:'staff',emailVerified:true}]});
      }
      assert.equal(url.pathname,'/sql');
      assert.match((await req.json()).query,/pressroom.project_print_event/);
      sqlCalls++;
      return Response.json({command:'SELECT',rowCount:0,fields:[],rows:[]});
    }catch(e){upstreamErrors.push(String(e));return new Response('Fixture rejected request',{status:500});}
  }
}));
const timer=setTimeout(()=>{console.error({sqlCalls,upstreamErrors});process.exit(9)},18000);
try{
 const request=(path,options)=>mf.dispatchFetch(origin+path,options);
 const base={'X-Pressroom-Console':'1'};
 const auth={...base,Authorization:'Bearer '+staffToken};
 const mint=()=>request('/api/live-ticket',{method:'POST',headers:auth}).then(async r=>{assert.equal(r.status,200);return (await r.json()).ticket;});
 const open=(ticket)=>request('/api/live',{headers:{Origin:origin,Upgrade:'websocket','Sec-WebSocket-Protocol':protocols+', '+ticket}});
 assert.equal((await request('/api/live-ticket',{method:'POST',headers:base})).status,401);
 const session=await request('/api/session',{headers:auth}); assert.equal(session.status,200,JSON.stringify(upstreamErrors));
 firebaseRedirect=true;
 assert.equal((await request('/api/session',{headers:auth})).status,503);
 assert.deepEqual(upstreamErrors,[]);
 firebaseRedirect=false;
 const ticket=await mint(), connection=await open(ticket);
 assert.equal(connection.status,101);
 const ws=connection.webSocket; ws.accept();
 assert.equal((await open(ticket)).status,401);
 const hints=[];
 ws.addEventListener('message',e=>hints.push(e.data));
 const producer=await mf.getQueueProducer('TEST_QUEUE');
 const orderId='00000000-0000-4000-8000-000000000001';
 const send=status=>producer.send({v:1,id:orderId+':'+status,orderId,status});
 const waitFor=async condition=>{let limit=Date.now()+4000;while(!condition()){if(Date.now()>limit)assert.fail(JSON.stringify({sqlCalls,upstreamErrors,hints}));await new Promise(r=>setTimeout(r,25));}};
 await send('production');await waitFor(()=>hints.length===1);
 await send('production');await send('paid');await waitFor(()=>sqlCalls>=3);
 await send('quality_check');await waitFor(()=>hints.length>=2);
 assert.deepEqual(hints,['orders-changed','orders-changed']);
 assert.equal(sqlCalls,4);
 assert.deepEqual(upstreamErrors,[]);
 const closed=new Promise(resolve=>ws.addEventListener('close',resolve,{once:true}));
 ws.close(1000,'Test complete');
 await closed;
 console.log('workerd smoke passed: session, single-use socket, actual queue, Neon SQL request, ordered generic hints');
}finally{try{await mf.dispose();}finally{clearTimeout(timer);rmSync(bundle,{recursive:true,force:true});}}
