// Pages cutover test against the public dist tree or an immutable hosted deployment.
// No external services, admin, orders, credentials or payment traffic.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve,sep,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(resolve(process.argv[2])).href);
const dist=resolve('dist');
const media={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.webmanifest':'application/manifest+json','.glb':'model/gltf-binary','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.ico':'image/x-icon','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  const pathname=url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname);
  const file=resolve(dist,'.'+pathname);
  if(!file.startsWith(dist+sep)||url.pathname.startsWith('/api/')||!['GET','HEAD'].includes(req.method))throw Error('Not a public asset');
  const bytes=await readFile(file);
  res.writeHead(200,{'content-type':media[extname(file)]||'application/octet-stream'}).end(req.method==='HEAD'?undefined:bytes);
 }catch{res.writeHead(404).end();}
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const hosted=process.argv[3];
const preview='https://67a33d37.pressroom-studio.pages.dev';
const canonical='https://pressroom.torviantech.com';
if(hosted)assert.ok([preview,canonical].includes(hosted),'only the reviewed preview and canonical storefront');
const origin=hosted||'http://127.0.0.1:'+server.address().port;
let browser;
try{
 const manifest=JSON.parse(await readFile(resolve(dist,'manifest.webmanifest'),'utf8'));
 assert.equal(manifest.scope,'./');
 for(const icon of manifest.icons)assert.ok((await readFile(resolve(dist,icon.src))).length>0);
 browser=await chromium.launch({args:['--disable-background-networking','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 for(const [width,height,colorScheme] of [[390,844,'light'],[1440,900,'dark']]){
  const ctx=await browser.newContext({viewport:{width,height},colorScheme,serviceWorkers:'block'});
  try{
   const unexpected=[],errors=[],servedModels=[],assetChecks=[],seenScripts=new Set();
   let configProbes=0;
   await ctx.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    // Marketplace startup reads configuration even on a static preview.
    // Answer locally with the feature disabled; no API or provider is contacted.
    if((url.origin===origin||(origin===canonical&&url.origin==='https://pressroomapi.torviantech.com'))&&req.method()==='GET'&&url.pathname==='/api/config'&&!url.search){
     configProbes++;
     return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({marketplaceEnabled:false})});
    }
    if(url.origin===origin&&['GET','HEAD'].includes(req.method())&&!url.pathname.startsWith('/api/'))return route.continue();
    if(url.origin===origin||['xhr','fetch','websocket'].includes(req.resourceType()))unexpected.push([req.method(),url.origin,url.pathname]);
    return route.abort();
   });
   const page=await ctx.newPage();
   page.on('pageerror',error=>errors.push(error.message));
   page.on('response',response=>{
    const u=new URL(response.url());
    if(u.origin!==origin)return;
    if(response.status()>=400)errors.push(response.status()+' '+u.pathname);
    if(response.ok()&&u.pathname.endsWith('.glb'))servedModels.push(u.pathname);
    if(hosted&&response.ok()&&(u.pathname.endsWith('.glb')||['/app.js','/vendor/three.module.js'].includes(u.pathname))){
     if(u.pathname.endsWith('.js'))seenScripts.add(u.pathname);
     assetChecks.push((async()=>{try{assert.equal(sha(await response.body()),sha(await readFile(resolve(dist,'.'+u.pathname))),'hosted asset equals reviewed artifact: '+u.pathname);return null}catch(e){return String(e.message).slice(0,200)}})());
    }
   });
   const initial=await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
   assert.equal(initial.status(),200);
   // The canonical zone may inject Cloudflare-managed HTML markup, so compare exact
   // public HTML only on the immutable deployment and validate loaded scripts/models on both.
   if(hosted===preview)assert.equal(sha(await initial.body()),sha(await readFile(resolve(dist,'index.html'))),'deployed storefront HTML equals the reviewed artifact');
   try{
    await page.locator('body[data-startup="ready"]').waitFor({timeout:60000});
    assert.ok(await page.locator('#scene canvas').count()>0,'3D rendering canvas');
    assert.ok(await page.locator('#products button').count()>=4,'product options');
    assert.ok(servedModels.length>0,'same-origin 3D model loaded');
    if(hosted)assert.ok(seenScripts.has('/app.js')&&seenScripts.has('/vendor/three.module.js'),'reviewed studio scripts loaded');
    assert.deepEqual((await Promise.all(assetChecks)).filter(Boolean),[],'hosted asset bytes');
    assert.equal(await page.locator('main').getAttribute('inert'),null);
    assert.ok(await page.locator('#startupScreen').isHidden(),'startup overlay removed');
    // The static preview must not initiate ordering or payment on page load.
    assert.equal(configProbes,1,'one local read-only config probe');
    assert.equal(await page.locator('.creator-marketplace').count(),0,'marketplace stays disabled');
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS',hosted?'hosted':'local','public static storefront',width,colorScheme,servedModels.length,'model responses');
   }catch(error){
    console.error('Static studio fixture',JSON.stringify({width,startup:await page.locator('body').getAttribute('data-startup'),errors,servedModels,unexpected,configProbes}));
    throw error;
   }
  }finally{await ctx.close();}
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
