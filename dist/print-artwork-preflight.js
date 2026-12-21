// Pure preflight for a ZIP already assembled in the browser. The caller must
// persist that exact ZIP and use it only after the server confirms payment.
export const MAX_ORDER_ARTWORK_ZIP_BYTES=10*1024*1024;
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
export function inspectLocalArtwork({archive,placements,requiresArt=true}={}){
 const issues=[];
 if(!(archive instanceof Blob)||!archive.size)
  return {ready:!requiresArt,issues:requiresArt?[{kind:'archive-missing'}]:[]};
 if(archive.size>MAX_ORDER_ARTWORK_ZIP_BYTES)
  return {ready:false,issues:[{kind:'archive-too-large',limit:MAX_ORDER_ARTWORK_ZIP_BYTES}]};
 for(const p of placements??[]){
  if(!p||!positive(p.targetDpi))continue;
  const {id,pixelWidth,pixelHeight,printWidthMm,printHeightMm,targetDpi}=p;
  if(![pixelWidth,pixelHeight,printWidthMm,printHeightMm].every(positive)){
    issues.push({kind:'resolution-unknown',id});continue;
  }
  // Use effective artwork dimensions in the final print layout, not the
  // mockup's pixels or the entire product dimensions. Do not upsample.
  const dpi=Math.floor(Math.min(pixelWidth*25.4/printWidthMm,pixelHeight*25.4/printHeightMm));
  if(dpi<targetDpi)issues.push({kind:'resolution-low',id,dpi,targetDpi});
 }
 return {ready:true,issues};
}

// Store and read back the same bytes before a payment initiation can proceed.
// Production supplies browser-local IndexedDB; this helper makes no network calls.
export async function retainLocalArtwork({key,archive,placements,storage}){
 const report=inspectLocalArtwork({archive,placements});
 if(!report.ready)return report;
 if(typeof key!=='string'||!key||!storage?.put||!storage?.get)
  return {ready:false,issues:[...report.issues,{kind:'local-storage-unavailable'}]};
 try{
  await storage.put(key,archive);
  const saved=await storage.get(key);
  if(!(saved instanceof Blob)||saved.size!==archive.size)throw Error('Local artwork was not recovered.');
  const original=new Uint8Array(await archive.arrayBuffer()), copy=new Uint8Array(await saved.arrayBuffer());
  if(!original.every((byte,index)=>byte===copy[index]))throw Error('Local artwork bytes changed.');
  return {...report,local:true};
 }catch{return {ready:false,issues:[...report.issues,{kind:'local-storage-unavailable'}]};}
}
