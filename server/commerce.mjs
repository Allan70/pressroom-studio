import {validLayers,validDecoration} from '../dist/layers.js';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {PRODUCTS} from '../dist/products.js';
import {unitPrice,sizesFor} from '../dist/pricing.js';
export const digest=value=>createHash('sha256').update(value).digest('hex');
const fault=(status,message)=>Object.assign(Error(message),{status});
const check=(condition,message,status=400)=>{if(!condition)throw fault(status,message)};
const text=(value,max=300)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const active=new Set(['initiating','pending','uncertain']);
export function validateOrder(input){
 check(input&&typeof input==='object','Order details are required');
 check(text(input.customer?.name,100)&&text(input.customer?.email,200)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.customer.email),'Enter your name and email');
 check(text(input.customer?.phone,30),'Enter a contact phone number');
 check(input.approvedDesign===true,'Approve the design preview first');
 check(input.fulfilment?.method==='delivery_quote','Request a delivery quote to confirm fulfilment before payment');
 check(text(input.fulfilment.city,100),'Enter the delivery town or city');
 check(text(input.fulfilment.destination,500),'Enter the delivery town and address');
 check(['standard','gift','custom'].includes(input.packaging?.preference),'Choose a packaging preference');
 check(!input.packaging.notes||text(input.packaging.notes,500),'Packaging notes are too long');
 check(Array.isArray(input.items)&&input.items.length>0&&input.items.length<=80&&new Set(input.items.map(i=>JSON.stringify(i?.design))).size<=5,'Choose up to five designs and 80 size lines');
 const items=input.items.map(item=>{
  const product=PRODUCTS.find(p=>p.id===item.productID);check(product,'Product not found');
  check(Number.isInteger(item.quantity)&&item.quantity>=1&&item.quantity<=50,'Quantity must be between 1 and 50');
  check(/^#[a-f0-9]{6}$/i.test(item.color),'Choose a product colour');
  check(product.apparel?sizesFor(product).includes(item.size):item.size==='One size','Choose a valid product size');
  check(item.design?.schema==='pressroom-design-v1'&&item.design.product===product.id,'The saved design must match the product');
  check(item.design.surfaces&&typeof item.design.surfaces==='object'&&!Array.isArray(item.design.surfaces),'Design surfaces are required');
  for(const [side,surface]of Object.entries(item.design.surfaces)){
   check(['front','back'].includes(side)&&surface&&['art','text'].includes(surface.mode),'Invalid design surface');
   check(typeof surface.text==='string'&&surface.text.length<=1000,'Invalid design text');
   check(surface.placement&&['x','y','w','h','angle'].every(k=>Number.isFinite(surface.placement[k]))&&surface.placement.w>0&&surface.placement.h>0,'Invalid design placement');
   check(validDecoration(surface.decoration)&&validLayers(surface.layers),'Invalid design layers');
   check(!surface.image||/^data:image\/(png|jpeg);base64,[a-z0-9+/=]+$/i.test(surface.image),'Use PNG or JPEG artwork');
  }
  check(typeof item.preview==='string'&&/^data:image\/png;base64,[a-z0-9+/=]+$/i.test(item.preview)&&item.preview.length<=2000000,'A valid design preview is required');
  return {productID:product.id,title:product.title,quantity:item.quantity,color:item.color,size:item.size,preview:item.preview,design:structuredClone(item.design),designHash:digest(JSON.stringify(item.design)),estimateKES:unitPrice(product,item.design)*item.quantity};
 });
 return {customer:{name:input.customer.name.trim(),email:input.customer.email.trim(),phone:input.customer.phone.trim()},fulfilment:{method:'delivery_quote',city:input.fulfilment.city.trim(),destination:input.fulfilment.destination.trim()},packaging:{preference:input.packaging.preference,notes:input.packaging.notes||''},items};
}
export function approveQuote(store,id,input,now=Date.now()){
 return store.transaction(()=>{
  const order=store.order(id);check(order,'Order not found',404);check(['quote_requested','quote_ready'].includes(order.status),'Order cannot be repriced now',409);
  check(!store.attempts(id).some(a=>active.has(a.status)),'Resolve the active payment before repricing',409);
  for(const k of ['merchandiseKES','packagingKES','deliveryKES'])check(Number.isSafeInteger(input[k])&&input[k]>=0,'Quote amounts must be whole nonnegative KES');
  const totalKES=input.merchandiseKES+input.packagingKES+input.deliveryKES;check(totalKES>0&&totalKES<=300000,'Quote total must be between KES 1 and 300,000');
  check(text(input.packagingDescription,1000)&&text(input.deliveryDescription,1000)&&text(input.turnaround,500)&&text(input.terms,3000),'Describe packaging, delivery, turnaround and purchase terms');
  check(input.productionApproved===true,'Confirm production can fulfil the approved artwork');
  if(input.totalUSDMinor!==undefined)check(Number.isSafeInteger(input.totalUSDMinor)&&input.totalUSDMinor>0&&input.totalUSDMinor<=3000000,'USD amount must be positive cents');
  order.quote={...input,totalKES,version:randomUUID(),expiresAt:now+24*60*60*1000};order.status='quote_ready';order.events.push({status:order.status,at:now});store.saveOrder(order);return order;
 });
}
function directPaymentSummary(order,now){
 const merchandiseKES=order.items.reduce((sum,item)=>sum+item.estimateKES,0);
 check(Number.isSafeInteger(merchandiseKES)&&merchandiseKES>0&&merchandiseKES<=300000,'Order total must be between KES 1 and 300,000');
 return {directPayment:true,merchandiseKES,packagingKES:0,deliveryKES:0,totalKES:merchandiseKES,version:randomUUID(),expiresAt:now+24*60*60*1000,packagingDescription:'Packaging is not included in this payment; any additional charge will be confirmed separately.',deliveryDescription:'Delivery is not included in this payment; any additional charge will be confirmed separately before dispatch.',turnaround:'Production and dispatch timing will be confirmed after payment.',terms:'This payment covers merchandise only. Packaging and delivery are excluded and may require a separate payment before dispatch.'};
}
export function fulfilOrder(store,id,status,note){
 const steps={paid:'production',production:'quality_check',quality_check:'packed',packed:'dispatched',dispatched:'delivered'};
 return store.transaction(()=>{const order=store.order(id);check(order,'Order not found',404);check(steps[order.status]===status,'Fulfilment must follow the paid production sequence',409);check(text(note,1000),'Include a fulfilment update');order.status=status;order.events.push({status,note,at:Date.now()});store.saveOrder(order);return order});
}
export function createCommerce({store,providers,now=Date.now}){
 const locks=new Map();
 const withLock=(id,fn)=>{if(locks.has(id))return locks.get(id);const promise=fn().finally(()=>locks.delete(id));locks.set(id,promise);return promise};
 function authorized(id,token){const order=store.order(id);check(order&&token&&order.tokenHash===digest(token),'Order not found',404);return order}
 function view(order){const {tokenHash,requestKey,fingerprint,...safe}=order;safe.attempt=store.attempts(order.id).map(a=>({id:a.id,method:a.method,status:a.status,approvalURL:a.approvalURL||null,failureMessage:a.failureMessage||null,failureCode:a.failureCode||null,providerStatus:a.providerStatus||null})).at(-1)||null;safe.paymentMethods=providers.methods().filter(method=>method.id!=='paypal'||order.quote?.totalUSDMinor);return safe}
 function settle(attempt,result){
  store.transaction(()=>{
   const latest=store.attempts(attempt.orderID).find(a=>a.id===attempt.id);if(latest.status==='paid')return;
   const order=store.order(attempt.orderID);latest.lastCheckedAt=now();delete latest.failureMessage;delete latest.failureCode;delete latest.providerStatus;
   if(result.status==='paid'){
    // STK query is authenticated against the initiated amount. Receipt metadata is an extra match, not a substitute for the query.
    if(latest.callback){const cb=latest.callback,items=cb.CallbackMetadata?.Item||[],get=name=>items.find(i=>i.Name===name)?.Value;if(cb.CheckoutRequestID!==latest.providerID||cb.MerchantRequestID!==latest.merchantID||String(cb.ResultCode)!=='0'||Number(get('Amount'))!==order.quote.totalKES||String(get('PhoneNumber'))!==latest.phone)throw Error('M-Pesa callback mismatch');latest.receipt=String(get('MpesaReceiptNumber')||'')||undefined}
    latest.status='paid';latest.receipt=result.receipt||latest.receipt;order.status='paid';order.payment={method:latest.method,currency:latest.method==='mpesa'?'KES':'USD',amount:latest.method==='mpesa'?order.quote.totalKES:order.quote.totalUSDMinor/100,receipt:latest.receipt||null,at:now()};order.events.push({status:'paid',at:now()});
   }else if(result.status==='failed'){latest.status='failed';latest.failureMessage=result.message||'Payment was not completed. You can try again.';if(order.status==='payment_pending')order.status='quote_ready'}
   store.saveAttempt(latest);store.saveOrder(order);
  });
 }
 async function reconcile(attempt,{capture=false}={}){
  return withLock(attempt.id,async()=>{
   // If an isolate stopped between persisting an attempt and saving the provider
   // ID, retry M-Pesa creation with the same attempt UUID/idempotency key.
   if(!active.has(attempt.status)||(!attempt.providerID&&!(attempt.method==='mpesa'&&['initiating','uncertain'].includes(attempt.status))))return;
   const order=store.order(attempt.orderID);let result;
   try{
    if(!attempt.providerID){const remote=await providers.startMpesa(order,attempt);Object.assign(attempt,remote,{status:'pending',failureMessage:undefined,failureCode:undefined,providerStatus:undefined});store.saveAttempt(attempt)}
    result=attempt.method==='mpesa'?await providers.queryMpesa(attempt):capture?await providers.capturePaypal(order,attempt):await providers.queryPaypal(order,attempt);settle(attempt,result)
   }catch(error){const current=store.attempts(attempt.orderID).find(a=>a.id===attempt.id);current.lastCheckedAt=now();current.failureMessage=error.safeMessage||'We could not confirm the payment request. Please wait while we check its status.';if(typeof error.failureCode==='string')current.failureCode=error.failureCode;if(Number.isInteger(error.providerStatus))current.providerStatus=error.providerStatus;if(error.definitive&&!current.providerID){current.status='failed';const refreshed=store.order(attempt.orderID);if(refreshed.status==='payment_pending')refreshed.status='quote_ready';store.saveOrder(refreshed)}store.saveAttempt(current)}
  });
 }
 return {
  authorized,view,
  create(input,token,requestKey){check(/^[a-f0-9]{64}$/.test(token||'')&&/^[a-z0-9-]{36}$/i.test(requestKey||''),'Invalid order request');const data=validateOrder(input),fingerprint=digest(JSON.stringify(data));return store.transaction(()=>{const existing=store.orders().find(o=>o.requestKey===requestKey);if(existing){check(existing.tokenHash===digest(token)&&existing.fingerprint===fingerprint,'Order request has changed',409);return view(existing)}const order={id:randomUUID(),tokenHash:digest(token),requestKey,fingerprint,...data,status:'quote_ready',quote:null,events:[{status:'quote_ready',at:now()}],createdAt:now()};order.quote=directPaymentSummary(order,now());store.saveOrder(order);return view(order)})},
  async get(id,token){let order=authorized(id,token);const noActiveAttempt=!store.attempts(id).some(attempt=>active.has(attempt.status));if((order.status==='quote_requested'&&!order.quote)||(order.status==='quote_ready'&&order.quote?.directPayment&&order.quote.expiresAt<=now()&&noActiveAttempt)){order.quote=directPaymentSummary(order,now());order.status='quote_ready';order.events.push({status:'quote_ready',at:now()});store.saveOrder(order)}const attempt=store.attempts(id).at(-1);if((attempt?.providerID||attempt?.method==='mpesa'&&['initiating','uncertain'].includes(attempt?.status))&&active.has(attempt.status)&&now()-(attempt.lastCheckedAt||attempt.startedAt)>15000)await reconcile(attempt);return view(store.order(order.id))},
  async pay(id,token,input){
   let order=authorized(id,token);check(input.acceptedTerms===true,'Accept the final quote and terms');check(providers.methods().some(m=>m.id===input.method),'This payment method is not configured',503);
   const existing=store.attempts(id).find(a=>active.has(a.status));if(existing)return view(order);
   check(order.status==='quote_ready'&&order.quote?.version===input.quoteVersion,'Review the current quote first',409);check(order.quote.expiresAt>now(),'Quote expired; request a new quote',409);check(input.method!=='paypal'||order.quote.totalUSDMinor,'USD quote is not available');
   const phone=String(input.phone||'').replace(/[+\s-]/g,'').replace(/^0/,'254');if(input.method==='mpesa')check(/^254[17]\d{8}$/.test(phone),'Enter a valid Kenyan M-Pesa number');
   const attempt={id:randomUUID(),orderID:id,method:input.method,status:'initiating',phone,paymentReference:randomBytes(6).toString('hex').toUpperCase(),callbackToken:randomBytes(32).toString('hex'),startedAt:now()};
   store.transaction(()=>{order=store.order(id);check(order.status==='quote_ready'&&!store.attempts(id).some(a=>active.has(a.status)),'Payment already started',409);order.status='payment_pending';store.saveOrder(order);store.saveAttempt(attempt)});
   try{const remote=input.method==='mpesa'?await providers.startMpesa(order,attempt):await providers.startPaypal(order,attempt);Object.assign(attempt,remote,{status:'pending',callback:store.attempts(id).find(a=>a.id===attempt.id)?.callback})}catch(error){attempt.status=error.definitive?'failed':'uncertain';attempt.failureMessage=error.safeMessage||'We could not confirm the payment request. Please wait while we check its status.';if(typeof error.failureCode==='string')attempt.failureCode=error.failureCode;if(Number.isInteger(error.providerStatus))attempt.providerStatus=error.providerStatus;if(attempt.status==='failed'){order.status='quote_ready';store.saveOrder(order)}}store.saveAttempt(attempt);
   return view(store.order(id));
  },
  async capture(id,token){const order=authorized(id,token),attempt=store.attempts(id).at(-1);check(attempt?.method==='paypal'&&attempt.providerID,'PayPal checkout not found',409);await reconcile(attempt,{capture:true});return view(store.order(order.id))},
  async callback(token,body){const attempt=store.callback(token);if(!attempt)return;const cb=body?.Body?.stkCallback;if(!cb||!text(cb.CheckoutRequestID,200))return;if(attempt.providerID&&attempt.providerID!==cb.CheckoutRequestID)return;if(attempt.merchantID&&attempt.merchantID!==cb.MerchantRequestID)return;if(attempt.status==='paid')return;attempt.callback=cb;store.saveAttempt(attempt);await reconcile(attempt)},
  async reconcileAll(){for(const order of store.orders()){for(const attempt of store.attempts(order.id))if(active.has(attempt.status)&&now()-(attempt.lastCheckedAt||attempt.startedAt)>15000)await reconcile(attempt)}}
 };
}
