import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import binary from '@sparticuz/chromium';
const valid={enabled:true,projectId:'pressroom-customers-fixture',authDomain:'pressroom-customers-fixture.firebaseapp.com',appId:'1:123:web:abcd',apiKey:'AIza'+'A'.repeat(35)};
let config=null, sdkLoads=0;
const server=createServer(async(req,res)=>{
 const p=new URL(req.url,'http://localhost').pathname;
 if(p==='/customer-auth-config.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(config));}
 try{const assets={'/account.html':'text/html','/customer-account.js':'text/javascript','/customer-account.css':'text/css','/style.css':'text/css'};
 if(!assets[p])throw Error();
 res.setHeader('Content-Type',assets[p]);res.end(await readFile(new URL('../dist'+p,import.meta.url)));
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({executablePath:await binary.executablePath(),args:['--no-sandbox','--disable-dev-shm-usage'],timeout:20_000});
 for(const width of [390,1440]){
  config=null;
  const page=await browser.newPage({viewport:{width,height:900}});
  page.setDefaultTimeout(6000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.route('https://www.gstatic.com/**',r=>{
   sdkLoads++;
   const body=r.request().url().includes('firebase-app')?'export const initializeApp=()=>({})':`let changed; export const getAuth=()=>({});export class GoogleAuthProvider{};export function onAuthStateChanged(_,cb){changed=cb;cb(null)};export async function signInWithPopup(){changed({displayName:'Synthetic Customer'})};export async function signOut(){changed(null)}`;
   return r.fulfill({contentType:'text/javascript',body,headers:{'Access-Control-Allow-Origin':'*'}});
  });
  const signIn=page.getByRole('button',{name:'Continue with Google'});
  const previous=sdkLoads;
  await page.goto(origin+'/account.html');
  await page.getByText('Sign-in is not available right now.').waitFor();
  assert.equal(await signIn.count(),0);
  config={...valid,projectId:'printroom-1f675',authDomain:'printroom-1f675.firebaseapp.com'};
  await page.reload();await page.getByText('Sign-in is not available right now.').waitFor();
  assert.equal(sdkLoads,previous);
  config=valid;await page.reload();
  await signIn.click();
  await page.getByText('Signed in as Synthetic Customer.').waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
  await page.getByRole('button',{name:'Sign out'}).click();
  await signIn.waitFor();
  await page.close();
  console.log(width+' px: off, wrong project, sign-in, sign-out and width pass');
 }
}finally{await browser?.close();server.closeAllConnections();server.close();}
