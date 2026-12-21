import assert from 'node:assert/strict';
import test from 'node:test';
import {authorizePaidArtwork} from './paid-artwork-policy.mjs';

const request={orderID:'a',bytes:512,expectedDesign:'design-a'};
const paid={id:'a',status:'paid',payment:{receipt:'synthetic-receipt',at:123},artworkIntent:{design:'design-a',maxBytes:1024}};
test('only the paid order owner can receive upload access',()=>{
 assert.equal(authorizePaidArtwork(null,request).status,404);
 assert.equal(authorizePaidArtwork({...paid,id:'b'},request).status,404);
 for(const status of ['quote_requested','quote_ready','payment_pending','production','delivered']){
  assert.equal(authorizePaidArtwork({...paid,status},request).allowed,false);
 }
 assert.equal(authorizePaidArtwork({...paid,payment:null},request).allowed,false);
 assert.equal(authorizePaidArtwork({...paid,payment:{at:123}},request).allowed,false);
 assert.equal(authorizePaidArtwork(paid,request).allowed,true);
});
test('proof must match the paid design, and the declared cap holds',()=>{
 assert.equal(authorizePaidArtwork(paid,{...request,expectedDesign:'another-design'}).status,422);
 assert.equal(authorizePaidArtwork(paid,{...request,bytes:1025}).status,422);
 assert.equal(authorizePaidArtwork(paid,{...request,bytes:0}).status,422);
});
