import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createStore} from './store.mjs';
import {approveQuote,fulfilOrder} from './commerce.mjs';
const store=createStore(process.env.DATABASE_PATH||resolve(dirname(fileURLToPath(import.meta.url)),'data/commerce.sqlite'));
try{
 const [command,id,input]=process.argv.slice(2);
 if(command==='list')console.log(JSON.stringify(store.orders().map(o=>({id:o.id,status:o.status,createdAt:o.createdAt})),null,2));
 else if(command==='show'){const order=store.order(id);if(!order)throw Error('Order not found');const {tokenHash,requestKey,fingerprint,...safe}=order;console.log(JSON.stringify(safe,null,2))}
 else if(command==='approve'){approveQuote(store,id,JSON.parse(readFileSync(input,'utf8')));console.log('Quote approved. Customer can review the final total before payment.')}
 else if(command==='fulfil'){const data=JSON.parse(readFileSync(input,'utf8'));fulfilOrder(store,id,data.status,data.note);console.log('Fulfilment updated.')}
 else throw Error('Usage: node server/manage.mjs list | show ORDER | approve ORDER quote.json | fulfil ORDER update.json');
}finally{store.close()}
