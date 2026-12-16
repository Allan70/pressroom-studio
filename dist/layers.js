export function validLayers(layers){
 if(layers===undefined)return true;
 return Array.isArray(layers)&&layers.every(l=>
  l && (!l.placement||(['x','y','w','h','angle'].every(k=>Number.isFinite(l.placement[k]))&&l.placement.w>0&&l.placement.h>0)) &&
  (!l.areaSize||['w','h'].every(k=>Number.isFinite(l.areaSize[k])&&l.areaSize[k]>0)) &&
  (!l.mapping||['wrap','project'].includes(l.mapping)) &&
  typeof l.visible==='boolean' && typeof l.name==='string' &&
  typeof l.text==='string' && l.text.length<=1000 &&
  /^#[a-f0-9]{6}$/i.test(l.ink) &&
  (l.mode==='art'?typeof l.filename==='string'&&/^data:image\/(png|jpeg);base64,[a-z0-9+/=]+$/i.test(l.image):l.mode==='text'&&!l.image) &&
  ['x','y','zoom','rotation','opacity'].every(k=>Number.isFinite(l[k])) &&
  Math.abs(l.x)<=50 && Math.abs(l.y)<=50 && Math.abs(l.rotation)<=180 &&
  l.zoom>=1 && l.zoom<=200 && l.opacity>=0 && l.opacity<=100
 );
}

export function paintLayers(canvas,layers,p,paintText){
 const a=p.h/p.w;
 const detail=layers.reduce((n,l)=>Math.min(4096,Math.max(n,l.bitmap?.width||0,l.bitmap?.height||0)),2048);
 const w=canvas.width=Math.max(1,Math.round(detail/Math.max(1,a)));
 const h=canvas.height=Math.max(1,Math.round(detail*Math.min(1,a)));
 const ctx=canvas.getContext('2d');let overflow=false;
 ctx.imageSmoothingQuality='high';
 for(const l of layers){
  if(!l.visible||!l.opacity)continue;
  ctx.save();ctx.translate(w*(.5+l.x/100),h*(.5+l.y/100));
  ctx.rotate(l.rotation*Math.PI/180);ctx.scale(l.zoom/100,l.zoom/100);ctx.globalAlpha=l.opacity/100;
  if(l.bitmap){
   const img=l.bitmap,r=Math.min(w/img.width,h/img.height);
   ctx.drawImage(img,-img.width*r/2,-img.height*r/2,img.width*r,img.height*r);
  }else if(l.text){
   overflow=paintText(ctx,l.text,l.textStyle,{width:w,height:h,frameWidthMm:p.w,color:l.ink}).overflow||overflow;
  }
  ctx.restore();
 }
 return overflow;
}

export function validDecoration(data){
 if(data==null)return true;
 const vector=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(Number.isFinite);
 const p=data.pose;
 if(p&&(!vector(p.position,3)||!vector(p.scale,3)||!vector(p.rotation,4)||p.scale.some(v=>v<=0||v>12)))return false;
 if(data.atlas&&(!Array.isArray(data.atlas)||!data.atlas.every(a=>a&&Number.isInteger(a.mesh)&&a.mesh>=0&&typeof a.png==='string'&&/^data:image\/png;base64,[a-z0-9+/=]+$/i.test(a.png))))return false;
 return !data.stamps||Array.isArray(data.stamps)&&data.stamps.every(item=>item&&typeof item.name==='string'&&['front','back'].includes(item.side));
}
