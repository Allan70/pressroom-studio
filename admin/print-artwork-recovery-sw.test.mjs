import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

test('artwork recovery worker only asks a controlled tab to recheck paid uploads',async()=>{
 const source=await readFile(new URL('../dist/print-artwork-recovery-sw.js',import.meta.url),'utf8');
 const listeners=new Map(), sent=[];
 const client=(url)=>({url,postMessage:msg=>sent.push({url,type:msg.type,fields:Object.keys(msg)})});
 const self={location:{origin:'https://pressroom.example'},addEventListener:(name,fn)=>listeners.set(name,fn),
  clients:{matchAll:async opts=>{
   assert.equal(opts.type,'window');
   assert.equal(opts.includeUncontrolled,undefined);
   return [client('https://pressroom.example/#checkout'),client('https://example.invalid/')];
  }}};
 vm.runInNewContext(source,{self,URL});
 assert.deepEqual([...listeners.keys()],['sync']);
 let pending;
 const wake=tag=>listeners.get('sync')({tag,waitUntil:x=>{pending=x}});
 wake('payment-retry');
 assert.equal(pending,undefined);
 wake('pressroom-paid-artwork-retry');
 await pending;
 assert.deepEqual(sent,[{url:'https://pressroom.example/#checkout',type:'pressroom-check-paid-artwork',fields:['type']}]);
});
