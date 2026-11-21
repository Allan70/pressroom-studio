import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createStore} from './store.mjs';
import {createCommerce} from './commerce.mjs';
import {providerConfig,paymentProviders} from './providers.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../dist');
const types={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.glb':'model/gltf-binary','.json':'application/json','.html':'text/html','.woff2':'font/woff2'};
export function makeServer({store,providers,config}){
 const commerce=createCommerce({store,providers}),limits=new Map();
 const reply=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
 async function body(req,max=32*1024*1024){if(!String(req.headers['content-type']||'').startsWith('application/json'))throw Object.assign(Error('Use JSON content'),{status:415});let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>max)throw Object.assign(Error('Order is too large; reduce artwork size'),{status:413});chunks.push(chunk)}try{return JSON.parse(Buffer.concat(chunks).toString())}catch{throw Object.assign(Error('Invalid JSON'),{status:400})}}
 const server=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
  try{
   const url=new URL(req.url,'http://localhost'),path=url.pathname;
   if(path.startsWith('/api/')){
    const allowedOrigins=[new URL(config.publicURL).origin,new URL(config.apiURL||config.publicURL).origin];
    if(req.headers.origin&&!allowedOrigins.includes(req.headers.origin))return reply(res,403,{error:'Request origin is not allowed'});
    if(req.headers.origin){res.setHeader('Access-Control-Allow-Origin',req.headers.origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization, Idempotency-Key');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS')}
    if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
    const callback=path.match(/^\/api\/payments\/mpesa\/callback\/([a-f0-9]{64})$/);
    if(callback&&req.method==='POST'){const data=await body(req,16384);await commerce.callback(callback[1],data);return reply(res,200,{ResultCode:0,ResultDesc:'Accepted'})}
    // Trust the Cloudflare client IP only on loopback when cloudflared is the sole public ingress.
    const ip=req.socket.remoteAddress,key=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(ip)?String(req.headers['cf-connecting-ip']||ip):ip;
    const now=Date.now();let limit=limits.get(key);if(!limit||now-limit.at>60000){limit={at:now,count:0,creates:0};limits.set(key,limit)}
    if(++limit.count>90)return reply(res,429,{error:'Too many requests; please wait a minute'});
    if(limits.size>10000)for(const [key,value]of limits)if(now-value.at>60000)limits.delete(key);
    if(path==='/api/health'&&req.method==='GET')return reply(res,200,{ok:true});
    if(path==='/api/config'&&req.method==='GET')return reply(res,200,{quoteFirst:true,paymentMethods:providers.methods()});
    const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
    if(path==='/api/orders'&&req.method==='POST'){if(++limit.creates>3)return reply(res,429,{error:'Too many order requests; please wait'});return reply(res,201,commerce.create(await body(req),token,String(req.headers['idempotency-key']||'')))}
    const match=path.match(/^\/api\/orders\/([a-z0-9-]{36})(?:\/(payments|paypal-capture))?$/i);
    if(match){const [,id,action]=match;if(req.method==='GET'&&!action)return reply(res,200,await commerce.get(id,token));if(req.method==='POST'&&action==='payments')return reply(res,200,await commerce.pay(id,token,await body(req,16384)));if(req.method==='POST'&&action==='paypal-capture')return reply(res,200,await commerce.capture(id,token))}
    return reply(res,404,{error:'Endpoint not found'});
   }
   if(!['GET','HEAD'].includes(req.method))return reply(res,405,{error:'Method not allowed'});
   const file=resolve(root,'.'+decodeURIComponent(path==='/'?'/index.html':path));if(!file.startsWith(root+'/'))return reply(res,403,{error:'Access denied'});
   if(!(await stat(file)).isFile())return reply(res,404,{error:'Not found'});
   res.setHeader('Content-Type',types[extname(file)]||'application/octet-stream');res.setHeader('Cache-Control',/\.(js|html|css)$/.test(file)?'no-cache':'public, max-age=3600');res.end(req.method==='HEAD'?undefined:await readFile(file));
  }catch(error){reply(res,error.status||(error.code==='ENOENT'?404:500),{error:error.status?error.message:error.code==='ENOENT'?'Not found':'The request could not be completed; please try again'})}
 });
 server.requestTimeout=60000;server.headersTimeout=15000;
 return {server,commerce};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const config=providerConfig(),providers=paymentProviders(config),store=createStore(process.env.DATABASE_PATH||resolve(dirname(fileURLToPath(import.meta.url)),'data/commerce.sqlite'));
 const {server,commerce}=makeServer({store,providers,config});server.listen(Number(process.env.PORT||4180),process.env.HOST||'127.0.0.1',()=>console.log('Pressroom storefront and API listening on port '+(process.env.PORT||4180)));
 const timer=setInterval(()=>commerce.reconcileAll().catch(()=>console.error('Payment reconciliation needs attention')),60000);timer.unref();
 for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{clearInterval(timer);server.close(()=>{store.close();process.exit(0)})});
}
