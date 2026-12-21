// The preview may be resampled, but this module never decodes artwork pixels.
export const MAX_ARTWORK_BYTES=10*1024*1024;
const types=new Set(['image/png','image/jpeg']);
const png=[137,80,78,71,13,10,26,10], jpeg=[255,216,255];
function checkType(bytes,mime){
 const signature=mime==='image/png'?png:jpeg;
 if(!types.has(mime)||!signature.every((v,i)=>bytes[i]===v))throw Error('Choose a PNG or JPEG artwork file.');
}
async function bounded(stream,max){
 const reader=stream.getReader(), chunks=[];let size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;
   size+=value.byteLength;
   if(size>max){await reader.cancel();throw new RangeError('Artwork exceeds the allowed file size.');}
   chunks.push(value);
  }
 }finally{reader.releaseLock();}
 const out=new Uint8Array(size);let offset=0;
 for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.byteLength;}
 return out;
}
export async function packArtwork(file){
 if(!(file instanceof Blob)||!types.has(file.type)||!file.size||file.size>MAX_ARTWORK_BYTES)
  throw Error('Choose a PNG or JPEG artwork file no larger than 10 MiB.');
 const mime=file.type,raw=new Uint8Array(await file.arrayBuffer());
 checkType(raw,mime);
 // PNG/JPEG are already compressed, so skip gzip if the result isn't smaller.
 if(typeof CompressionStream==='function'){
  let compressed;
  try{compressed=await bounded(file.stream().pipeThrough(new CompressionStream('gzip')),raw.length-1);}
  catch(error){if(!(error instanceof RangeError))throw error;}
  if(compressed) return {encoding:'gzip',mime,originalBytes:raw.length,body:compressed};
 }
 return {encoding:'identity',mime,originalBytes:raw.length,body:raw};
}
export async function unpackArtwork({encoding,mime,originalBytes,body}){
 if(!(body instanceof Uint8Array)||!body.byteLength||body.byteLength>MAX_ARTWORK_BYTES||
    !Number.isSafeInteger(originalBytes)||originalBytes<1||originalBytes>MAX_ARTWORK_BYTES||!types.has(mime)||
    !['identity','gzip'].includes(encoding)||
    (encoding==='identity'?body.byteLength!==originalBytes:body.byteLength>=originalBytes))
  throw Error('Invalid artwork transport.');
 const raw=encoding==='gzip'?
  await bounded(new Blob([body]).stream().pipeThrough(new DecompressionStream('gzip')),originalBytes):body;
 if(raw.length!==originalBytes)throw Error('Artwork size does not match the upload.');
 checkType(raw,mime);
 return raw;
}
