import * as T from 'three';

// These blanks have no UV attribute. Split vertices at projection seams and
// give each signed dominant normal a separate tile in the product atlas.
function atlasGeometry(mesh){
 if(mesh.userData.inkUV)return mesh.geometry;
 const source=mesh.geometry;
 const geo=source.index?source.toNonIndexed():source;
 const p=geo.attributes.position,uv=new Float32Array(p.count*2);
 geo.computeBoundingBox();
 const min=geo.boundingBox.min,size=geo.boundingBox.getSize(new T.Vector3());
 const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
 for(let i=0;i<p.count;i+=3){
  a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);c.fromBufferAttribute(p,i+2);
  const normal=b.sub(a).cross(c.sub(a));
  const x=Math.abs(normal.x),y=Math.abs(normal.y),z=Math.abs(normal.z);
  const axis=z>=x&&z>=y?2:x>=y?0:1,sign=normal.getComponent(axis)<0?1:0;
  const u=axis===0?2:0,v=axis===1?2:1;
  for(let j=i;j<i+3;j++){
   a.fromBufferAttribute(p,j).sub(min);
   uv[j*2]=(sign+.004+.992*a.getComponent(u)/Math.max(size.getComponent(u),1e-8))/2;
   uv[j*2+1]=(axis+.004+.992*a.getComponent(v)/Math.max(size.getComponent(v),1e-8))/3;
  }
 }
 geo.setAttribute('uv',new T.BufferAttribute(uv,2));
 mesh.geometry=geo;mesh.userData.inkUV=true;
 return geo;
}

// Rasterize product-space projection into the UV plane, not the screen.
// Texture row 0, WebGL framebuffer row 0 and canvas row 0 all represent v=0.
function raster(renderer,mesh,projection,width,height){
 const geometry=atlasGeometry(mesh);
 const material=new T.ShaderMaterial({
  side:T.DoubleSide,depthTest:false,depthWrite:false,blending:T.NoBlending,
  vertexShader:'varying vec3 surfacePosition;void main(){surfacePosition=position;gl_Position=vec4(uv*2.0-1.0,0.,1.);}',
  uniforms:projection.uniforms,fragmentShader:projection.fragmentShader
 });
 const target=new T.WebGLRenderTarget(width,height,{depthBuffer:false,colorSpace:T.SRGBColorSpace});
 const quad=new T.Mesh(geometry,material);quad.frustumCulled=false;
 const old=renderer.getRenderTarget(),color=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha();
 const pixels=new Uint8Array(width*height*4);
 try{
  renderer.setRenderTarget(target);renderer.setClearColor(0,0);renderer.clear();
  renderer.render(quad,new T.Camera());
  renderer.readRenderTargetPixels(target,0,0,width,height,pixels);
 }finally{
  renderer.setRenderTarget(old);renderer.setClearColor(color,alpha);material.dispose();target.dispose();
 }
 const words=new Uint32Array(pixels.buffer);
 if(!words.some(n=>n!==0))return null;
 // One texel of bleed protects chart boundaries under linear filtering.
 const copy=words.slice();
 for(let i=width;i<words.length-width;i++){
  if(!copy[i])words[i]=copy[i-1]||copy[i+1]||copy[i-width]||copy[i+width];
 }
 const layer=document.createElement('canvas');layer.width=width;layer.height=height;
 layer.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer),width,height),0,0);
 return layer;
}

function inkMaterial(shader){
 shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
  #ifdef USE_MAP
   vec4 ink=texture2D(map,vMapUv);
   diffuseColor.rgb=mix(diffuseColor.rgb,ink.rgb,ink.a);
  #endif
 `);
}

export function createAlbedoBaker(renderer){
 const records=new Map();
 function reset(){
  for(const [mesh,entry] of records){
   mesh.material.map=null;mesh.material.needsUpdate=true;
   entry.texture.dispose();
  }
  records.clear();
 }
 function attach(mesh,canvas){
  atlasGeometry(mesh);
  const texture=new T.CanvasTexture(canvas);
  texture.flipY=false;texture.colorSpace=T.SRGBColorSpace;
  texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  mesh.material.onBeforeCompile=inkMaterial;
  mesh.material.map=texture;mesh.material.needsUpdate=true;
  records.set(mesh,{canvas,texture});
 }
 function stamp(projection,meshes){
  if(!projection)return false;
  const updates=[];
  for(const mesh of projection.targets){
   const size=mesh.geometry.attributes.position.count>5000?1024:512;
   const layer=raster(renderer,mesh,projection,size*2,size*3);
   if(layer)updates.push([mesh,layer]);
  }
  for(const [mesh,layer] of updates){
   const record=records.get(mesh);
   if(!record)attach(mesh,layer);
   else{
    record.canvas.getContext('2d').drawImage(layer,0,0);
    record.texture.needsUpdate=true;
   }
  }
  if(!updates.length)return null;
  return [...records].map(([mesh,entry])=>({mesh:meshes.indexOf(mesh),png:entry.canvas.toDataURL('image/png')}));
 }
 async function restore(images,meshes){
  reset();
  for(const {mesh:index,png} of images||[]){
   const mesh=meshes[index];if(!mesh||!/^data:image\/png;base64,/.test(png))continue;
   const image=new Image();image.src=png;await image.decode();
   if(image.width>2048||image.height>3072)throw Error('Invalid stamp atlas size');
   const canvas=document.createElement('canvas');
   canvas.width=image.width;canvas.height=image.height;
   canvas.getContext('2d').drawImage(image,0,0);attach(mesh,canvas);
  }
 }
 return {reset,stamp,restore};
}
