// Bounded intake for the GLB editor already uses. This does not replace the
// same-loader preview: a well-formed container can still be a bad print model.
export const MAX_GLB_BYTES=8*1024*1024;
const GLB=0x46546c67, JSON_CHUNK=0x4e4f534a, BIN_CHUNK=0x004e4942;
const reject=(message)=>{throw new Error(message);};

export function inspectCatalogGlb(bytes) {
 if(!(bytes instanceof Uint8Array) || bytes.byteLength<24 || bytes.byteLength>MAX_GLB_BYTES)
  reject('Choose a GLB model no larger than 8 MiB.');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const u32=(offset)=>view.getUint32(offset,true);
 if(u32(0)!==GLB || u32(4)!==2 || u32(8)!==bytes.byteLength)reject('Use a complete GLB 2.0 file.');
 const jsonLength=u32(12), jsonEnd=20+jsonLength;
 if(u32(16)!==JSON_CHUNK || jsonLength%4 || jsonEnd+8>bytes.byteLength)
  reject('The GLB JSON chunk is missing or incomplete.');
 if(u32(jsonEnd+4)!==BIN_CHUNK || u32(jsonEnd)%4 || jsonEnd+8+u32(jsonEnd)!==bytes.byteLength)
  reject('Embed the geometry and textures in one GLB.');
 let doc;
 try { doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(20,jsonEnd))); }
 catch { reject('The GLB has invalid JSON.'); }
 if(doc?.asset?.version!=='2.0' || !Array.isArray(doc.buffers) || doc.buffers.length!==1 ||
    !Array.isArray(doc.meshes) || !doc.meshes.length ||
    (doc.images!==undefined && !Array.isArray(doc.images)))
  reject('The model must contain embedded 3D geometry.');
 const buffer=doc.buffers[0], packedLength=u32(jsonEnd);
 if(!buffer || Object.hasOwn(buffer,'uri') || !Number.isSafeInteger(buffer.byteLength) ||
    buffer.byteLength<1 || buffer.byteLength>packedLength || packedLength-buffer.byteLength>3)
  reject('Embed the geometry in the GLB instead of linking files.');
 const images=doc.images??[];
 if(images.some(image=>!image || typeof image!=='object' || Object.hasOwn(image,'uri') ||
   !Number.isSafeInteger(image.bufferView) || image.bufferView<0 || !doc.bufferViews?.[image.bufferView]))
  reject('Embed all textures in the GLB instead of linking files.');
 return {mediaType:'model/gltf-binary',byteLength:bytes.byteLength,meshCount:doc.meshes.length};
}
