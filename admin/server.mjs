import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PRODUCTS } from '../dist/products.js';
import {listItem,detail,shopSummary} from './contract.mjs';
import { approveQuote, fulfilOrder } from '../server/commerce.mjs';

const assets = new Map([['/', ['index.html', 'text/html']], ['/console.css', ['console.css', 'text/css']], ['/console.js', ['console.js', 'text/javascript']]]);
const allowed = /^\/api\/admin\/(?:orders(?:\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?:\/(?:quote|fulfil))?)?|shops)$/i;
const fail = (status, message) => Object.assign(new Error(message), { status });

function demoUpstream() {
  const now = Date.now();
  const orders = ['quote_requested','paid','production','dispatched','delivered'].map((status,i) => ({
    id: '0000000'+(i+1)+'-0000-4000-8000-000000000000', status, createdAt: now - i * 86400000, events:[{status,at:now - i * 86400000}],
    customer:{name:['Mara Studio','Fieldwork Club','Frame & Form','Northline','Press Lab'][i],email:'sample@example.test',phone:''},
    fulfilment:{city:['Nairobi','Eldoret','Nakuru','Nairobi','Kisumu'][i],destination:'Demo destination'},
    items:[{title:PRODUCTS[i % PRODUCTS.length].title,quantity:i+2,color:'Natural',size:'M'}],
    quote:i ? {totalKES:(i+2)*1400,merchandiseKES:(i+2)*1400} : null,
    payment:i?{method:'mpesa',currency:'KES',amount:(i+2)*1400}:null,
  }));
  const store = {transaction:fn=>fn(),order:id=>orders.find(o=>o.id===id), attempts:()=>[],saveOrder:()=>{}};
  return async (path, method, data) => {
    const [, , , area, id, action] = path.split('/');
    if(area==='shops') return [{slug:'frame-and-form',name:'Frame & Form',status:'draft',listings:[{status:'draft'}]}];
    if(!id) return orders;
    if(method==='POST') return action==='quote' ? approveQuote(store,id,data) : fulfilOrder(store,id,data.status,data.note);
    const order=store.order(id);if(!order) throw fail(404,'Order not found');return order;
  };
}

export function createAdmin({ api, token, demo = false, fetcher = fetch } = {}) {
  if (!demo && !token) throw Error('Set PRESSROOM_ADMIN_TOKEN or start with --demo.');
  const remote = new URL(api || 'https://pressroomapi.torviantech.com');
  if (remote.protocol !== 'https:' || remote.username || remote.password || remote.pathname !== '/' || remote.search || remote.hash) throw Error('Use an HTTPS API origin.');
  const call = demo ? demoUpstream() : async (path, method, data) => {
    const response = await fetcher(new URL(path, remote), {
      method, redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + token, ...(data && {'Content-Type':'application/json'}) },
      body: data && JSON.stringify(data),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw fail(response.status, response.status === 401 ? 'The admin API rejected the configured token.' : (result?.error || 'The admin API request failed.'));
    return result;
  };
  const server = createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const send = (status, body) => {res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(body));};
    try {
      // The shared Worker bearer must stay server-side. Reject foreign Host/Origin,
      // disable CORS, and require a non-simple header on every protected request.
      const host = '127.0.0.1:' + server.address().port;
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://'+host) ||
          req.headers['sec-fetch-site'] === 'cross-site') return send(403,{error:'Open the console at its local address.'});
      const path = new URL(req.url, 'http://'+host).pathname;
      if (req.method==='GET' && assets.has(path)) {
        const [file,type] = assets.get(path);
        res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});
        return res.end(await readFile(new URL('public/'+file,import.meta.url)));
      }
      if (!path.startsWith('/api/')) return send(404,{error:'Not found'});
      if (req.headers['x-pressroom-console'] !== '1') return send(403,{error:'Console request required.'});
      if (req.method==='GET' && path==='/api/console') return send(200,{demo});
      if (req.method==='GET' && path==='/api/catalog') return send(200, PRODUCTS.map(({id,title,price})=>({id,title,price})));
      if (!allowed.test(path)) return send(404,{error:'Not found'});
      const action = /\/(quote|fulfil)$/.test(path);
      if (req.method !== (action?'POST':'GET')) return send(405,{error:'Method not allowed'});
      let data;
      if (action) {
        if (!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) return send(415,{error:'Use JSON.'});
        let size=0;const chunks=[];
        for await(const chunk of req) {size+=chunk.length;if(size>16384)return send(413,{error:'Update is too large.'});chunks.push(chunk);}
        try {data=JSON.parse(Buffer.concat(chunks));} catch {return send(400,{error:'Invalid JSON.'});}
      }
      const result = await call(path,req.method,data);
      if(path.endsWith('/shops')) return send(200,result.map(shopSummary));
      return send(200,path.endsWith('/orders')?result.map(listItem):detail(result));
    } catch (error) {
      send(error.status||502,{error:error.status?error.message:'Could not reach the Pressroom service.'});
    }
  });
  server.requestTimeout=20000;
  return server;
}
if(process.argv[1] && process.argv[1]===fileURLToPath(import.meta.url)){
  const demo=process.argv.includes('--demo');
  const server=createAdmin({demo,api:process.env.PRESSROOM_API_URL,token:process.env.PRESSROOM_ADMIN_TOKEN});
  server.listen(Number(process.env.PRESSROOM_CONSOLE_PORT||4190),'127.0.0.1',()=>console.log('Pressroom admin: http://127.0.0.1:'+server.address().port+(demo?' (demo)':'')));
}
