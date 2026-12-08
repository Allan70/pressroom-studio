import {readFile} from 'node:fs/promises';
const [action,id,arg]=process.argv.slice(2),api=(process.env.PRESSROOM_API_URL||'https://pressroomapi.torviantech.com').replace(/\/$/,''),token=process.env.PRESSROOM_ADMIN_TOKEN;
if(!token)throw Error('Set PRESSROOM_ADMIN_TOKEN in the local environment');
async function request(path,method='GET',data){
 const response=await fetch(api+path,{method,headers:{Authorization:'Bearer '+token,...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})});
 const result=await response.json().catch(()=>({error:'Invalid API response'}));if(!response.ok)throw Error(result.error||'Pressroom API request failed');return result;
}
try{
 if(action==='list'){
  const orders=await request('/api/admin/orders');console.log(JSON.stringify(orders.map(o=>({id:o.id,status:o.status,customer:o.customer?.name,email:o.customer?.email,createdAt:o.createdAt,totalKES:o.quote?.totalKES})),null,2));
 }else if(action==='show'&&id){console.log(JSON.stringify(await request('/api/admin/orders/'+encodeURIComponent(id)),null,2));
 }else if(action==='approve'&&id&&arg){const quote=JSON.parse(await readFile(arg,'utf8'));console.log(JSON.stringify(await request('/api/admin/orders/'+encodeURIComponent(id)+'/quote','POST',quote),null,2));
 }else if(action==='fulfil'&&id&&arg){const update=JSON.parse(await readFile(arg,'utf8'));console.log(JSON.stringify(await request('/api/admin/orders/'+encodeURIComponent(id)+'/fulfil','POST',update),null,2));
 }else if(action==='shops'){console.log(JSON.stringify(await request('/api/admin/shops'),null,2));
 }else if(action==='save-shop'&&id){const shop=JSON.parse(await readFile(id,'utf8'));console.log(JSON.stringify(await request('/api/admin/shops','POST',shop),null,2));
 }else{console.error('Usage: node worker-admin.mjs list | show ORDER_ID | approve ORDER_ID QUOTE.json | fulfil ORDER_ID UPDATE.json | shops | save-shop SHOP.json');process.exitCode=2}
}catch(error){console.error(error.message);process.exitCode=1}
