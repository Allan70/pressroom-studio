import assert from 'node:assert/strict';
import test from 'node:test';
import {packArtwork,unpackArtwork,MAX_ARTWORK_BYTES} from '../dist/artwork-transport.js';

test('gzip transport restores every byte, with no pixel re-encoding',async()=>{
 // Synthetic transport fixture with a PNG signature; image decoding is a separate test.
 const original=new Uint8Array(4096);
 original.set([137,80,78,71,13,10,26,10]);
 const packed=await packArtwork(new Blob([original],{type:'image/png'}));
 assert.equal(packed.encoding,'gzip');
 assert.ok(packed.body.length<original.length);
 assert.deepEqual(await unpackArtwork(packed),original);
 await assert.rejects(unpackArtwork({...packed,originalBytes:2048}),/allowed file size/);
});
test('small files use identity and round-trip exactly',async()=>{
 const original=new Uint8Array([255,216,255,1,2,3,255,217]);
 const packed=await packArtwork(new Blob([original],{type:'image/jpeg'}));
 assert.equal(packed.encoding,'identity');
 assert.deepEqual(await unpackArtwork(packed),original);
 await assert.rejects(unpackArtwork({...packed,originalBytes:MAX_ARTWORK_BYTES+1}),/Invalid/);
});
test('declared image type must match its binary signature',async()=>{
 await assert.rejects(packArtwork(new Blob(['not a png'],{type:'image/png'})),/PNG or JPEG/);
 await assert.rejects(unpackArtwork({encoding:'identity',mime:'image/png',body:new Uint8Array([255,216,255]),originalBytes:3}),/PNG or JPEG/);
});
