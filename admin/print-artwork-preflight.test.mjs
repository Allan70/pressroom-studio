import assert from 'node:assert/strict';
import test from 'node:test';
import {inspectLocalArtwork,retainLocalArtwork,MAX_ORDER_ARTWORK_ZIP_BYTES} from '../dist/print-artwork-preflight.js';

const archive=new Blob([new Uint8Array([80,75,3,4,9])],{type:'application/zip'});
test('preflight refuses missing or oversized order artwork',()=>{
 assert.equal(inspectLocalArtwork().ready,false);
 assert.equal(inspectLocalArtwork({requiresArt:false}).ready,true);
 const big=new Blob([new Uint8Array(MAX_ORDER_ARTWORK_ZIP_BYTES+1)]);
 assert.equal(inspectLocalArtwork({archive:big}).issues[0].kind,'archive-too-large');
});
test('print resolution uses original pixels and calibrated physical placement',()=>{
 const x=inspectLocalArtwork({archive,placements:[
  {id:'front',pixelWidth:400,pixelHeight:400,printWidthMm:101.6,printHeightMm:50.8,targetDpi:300},
  {id:'back',pixelWidth:400,printWidthMm:100,targetDpi:300},
 ]});
 assert.equal(x.ready,true);
 assert.deepEqual(x.issues,[{kind:'resolution-low',id:'front',dpi:100,targetDpi:300},{kind:'resolution-unknown',id:'back'}]);
});
test('payment preflight trusts only a byte-identical locally stored package',async()=>{
 let saved;
 const storage={put:async (_key,value)=>{saved=value},get:async()=>saved};
 assert.equal((await retainLocalArtwork({key:'checkout-rev-1',archive,storage})).local,true);
 storage.get=async()=>new Blob([new Uint8Array([80,75,3,4,8])]);
 assert.equal((await retainLocalArtwork({key:'checkout-rev-1',archive,storage})).ready,false);
 storage.put=async()=>{throw Error('Quota exhausted')};
 assert.equal((await retainLocalArtwork({key:'checkout-rev-1',archive,storage})).issues[0].kind,'local-storage-unavailable');
});
