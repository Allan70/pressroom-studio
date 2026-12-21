import assert from 'node:assert/strict';
import test from 'node:test';
import {inspectCatalogGlb,MAX_GLB_BYTES} from './catalog-glb.mjs';
const fixture={asset:{version:'2.0'},meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{byteLength:4}]};
function pack(doc=fixture) {
 const body=Buffer.from(JSON.stringify(doc));
 const jsonLength=Math.ceil(body.length/4)*4;
 const bytes=Buffer.alloc(20+jsonLength+12);
 bytes.writeUInt32LE(0x46546c67,0);bytes.writeUInt32LE(2,4);bytes.writeUInt32LE(bytes.length,8);
 bytes.writeUInt32LE(jsonLength,12);bytes.writeUInt32LE(0x4e4f534a,16);
 bytes.fill(32,20,20+jsonLength);body.copy(bytes,20);
 bytes.writeUInt32LE(4,20+jsonLength);bytes.writeUInt32LE(0x004e4942,24+jsonLength);
 return bytes;
}
test('identifies an embedded GLB, including byte-offset views',()=>{
 const bytes=pack(), input=Buffer.concat([Buffer.alloc(9),bytes]).subarray(9);
 assert.deepEqual(inspectCatalogGlb(input),{mediaType:'model/gltf-binary',meshCount:1,byteLength:bytes.length});
});
test('rejects oversized, truncated and wrong-version input',()=>{
 assert.throws(()=>inspectCatalogGlb(new Uint8Array(MAX_GLB_BYTES+1)),/8 MiB/);
 assert.throws(()=>inspectCatalogGlb(pack().subarray(0,-1)),/complete GLB/);
 const bytes=pack();bytes.writeUInt32LE(1,4);
 assert.throws(()=>inspectCatalogGlb(bytes),/GLB 2.0/);
});
test('rejects external texture and buffer references before the editor previews them',()=>{
 assert.throws(()=>inspectCatalogGlb(pack({...fixture,images:[{uri:'https://fixtures.example/texture.png'}]})),/Embed all textures/);
 assert.throws(()=>inspectCatalogGlb(pack({...fixture,buffers:[{byteLength:4,uri:'mesh.bin'}]})),/Embed the geometry/);
});
test('rejects sizes that do not fit the embedded binary chunk',()=>{
 assert.throws(()=>inspectCatalogGlb(pack({...fixture,buffers:[{byteLength:24}]})),/Embed the geometry/);
});
