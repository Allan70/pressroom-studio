import {Vector3,Quaternion,Plane,Raycaster,MathUtils} from 'three';

const vec=a=>new Vector3().fromArray(a);
const quat=a=>new Quaternion().fromArray(a);
const rad=Math.PI/12;
const clamp=MathUtils.clamp;
const snap=(v,interval)=>Math.round(v/interval)*interval;
const boxSigns=[[-1,1],[1,1],[1,-1],[-1,-1]];
const paths={
 depth:'M8 20V4m-4 4 4-4 4 4m4-4v16m-4-4 4 4 4-4',
 roll:'M5 9a8 8 0 1 1 1 9M5 3v6h6',
 pitch:'M9 4c10-3 10 19 0 16M6 8l3-4 4 3M11 9v6',
 yaw:'M4 13c-3-10 19-10 16 0M8 16l-4-3 3-4M9 12h6'
};

// A DOM overlay keeps every grip the same size in CSS pixels at any zoom.
/** @param {import('./manipulator-types').ManipulatorBindings & Record<string,any>} bindings */
export function createProjectorControls(bindings){
 const {camera,element,orbit,invalidate,read,onChange,onEnd,surfaceAt,onCursor}=bindings;
 const overlay=document.createElement('div');
 overlay.className='selection-box';
 overlay.hidden=true;
 overlay.innerHTML='<svg class="selection-wire" aria-hidden="true"><path/></svg>';
 element.parentNode.append(overlay);
 const lines=overlay.querySelectorAll('path');
 let enabled=false,drag=null,pending=null,stickySnap=false,unit=.001,space='local',layout,hidden=false;
 const ray=new Raycaster();
 function grip(type,label,icon){
  const el=document.createElement('button');
  el.type='button';el.dataset.handle=type;el.title=label;el.setAttribute('aria-label',label);
  if(icon)el.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[icon]+'"/></svg>';
  overlay.append(el);
  el.addEventListener('pointerdown',e=>start(e,type));
  return el;
 }
 const corners=Array.from({length:4},(_,i)=>grip('uniform','Scale uniformly '+(i+1)));
 const edges=boxSigns.map((_,i)=>i%2?grip('width','Stretch width'):grip('height','Stretch height'));
 const turns=['roll','yaw','pitch','yaw'].map(t=>grip(t,'Rotate · '+t,t));
 const depth=grip('depth','Drag vertically for depth','depth');
 const locate=(node,x,y,deg=0)=>{node.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-50%) rotate('+deg+'deg)'};
 const wire=points=>'M'+points.map(p=>p.join(',')).join('L')+'Z';
 function project(v,w,h){
  const p=v.project(camera);return [(1+p.x)*w/2,(1-p.y)*h/2];
 }
 function sync(){
  const state=enabled&&!hidden?read():null;
  overlay.hidden=!state;
  if(!state){layout=null;return}
  const w=element.clientWidth,h=element.clientHeight;
  if(!w||!h)return;
  const center=vec(state.position),q=quat(state.rotation);
  const [cx,cy]=project(center.clone(),w,h);
  const [sx,sy,sz]=state.scale;
  const points=[];
  const flat2d=state.mode==='decal'&&state.flat;
  for(const z of state.mode==='decal'?[0]:[1,-1])for(const [x,y] of boxSigns){
   points.push(project(new Vector3(x*sx/2,y*sy/2,z*sz/2).applyQuaternion(q).add(center),w,h));
  }
  // The box follows the on-screen roll, so its width/height grips match local X/Y.
  const half=Math.max(sx,sy)/2;
  const axis=(x,y)=>{const p=project(new Vector3(x,y,0).multiplyScalar(half).applyQuaternion(q).add(center),w,h);return [p[0]-cx,p[1]-cy]};
  const ax=axis(1,0),ay=axis(0,1);
  // Use whichever axis is less foreshortened.
  const tilt=Math.hypot(...ax)>=Math.hypot(...ay)?Math.atan2(ax[1],ax[0]):Math.atan2(ay[1],ay[0])+Math.PI/2;
  // Reset the handles when the drag ends, preserving the artwork rotation.
  const roll=drag?.displayRoll ?? 0;
  const swapped=Math.abs(Math.sin(tilt-roll))>Math.SQRT1_2;
  const c=Math.cos(roll),s=Math.sin(roll);
  const local=([x,y])=>[(x-cx)*c+(y-cy)*s,(y-cy)*c-(x-cx)*s];
  const screen=(u,v)=>[cx+u*c-v*s,cy+u*s+v*c];
  const flat=points.map(local),xs=flat.map(p=>p[0]),ys=flat.map(p=>p[1]);
  const left=Math.min(-27,...xs),right=Math.max(27,...xs);
  const top=Math.min(-27,...ys),bottom=Math.max(27,...ys);
  const a=[screen(left,top),screen(right,top),screen(right,bottom),screen(left,bottom)];
  lines[0].setAttribute('d',wire(a));
  const deg=roll*180/Math.PI;
  // Point each resize cursor along its handle's drag direction on screen.
  const resize=(el,angle)=>{el.style.cursor=['ew','nwse','ns','nesw'][((Math.round(angle/45)%4)+4)%4]+'-resize'};
  a.forEach(([x,y],i)=>{locate(corners[i],x,y,deg+i*90);resize(corners[i],deg+225+i*90)});
  const midX=(left+right)/2,midY=(top+bottom)/2;
  [screen(midX,top),screen(right,midY),screen(midX,bottom),screen(left,midY)].forEach(([x,y],i)=>{locate(edges[i],x,y,deg+i*90);resize(edges[i],deg+270+i*90)});
  const place=(el,u,v,pad=16)=>{const [x,y]=screen(u,v);locate(el,clamp(x,pad,w-pad),clamp(y,16,h-16))};
  place(depth,left-25,top-28);
  place(turns[0],midX,top-39);place(turns[1],right+39,midY);
  place(turns[2],midX,bottom+29);place(turns[3],left-30,midY);
  depth.hidden=flat2d;
  turns.forEach((el,i)=>{el.hidden=flat2d&&i>0});
  layout={left,right,top,bottom,cx,cy,c,s,swapped};
 }
 function pointerRay(x,y,r){
  ray.setFromCamera({x:(x-r.left)*2/r.width-1,y:1-(y-r.top)*2/r.height},camera);
  return ray.ray;
 }
 function inside(e){
  if(!layout||!enabled||hidden)return false;
  const r=element.getBoundingClientRect(),dx=e.clientX-r.left-layout.cx,dy=e.clientY-r.top-layout.cy;
  const x=dx*layout.c+dy*layout.s,y=dy*layout.c-dx*layout.s;
  return x>=layout.left&&x<=layout.right&&y>=layout.top&&y<=layout.bottom;
 }
 function start(e,type){
  if(!enabled||drag||e.button!==0||!e.isPrimary||!layout)return;
  const state=read();if(!state)return;
  const rect=element.getBoundingClientRect(),pos=vec(state.position);
  const plane=new Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new Vector3()),pos);
  const grab=pointerRay(e.clientX,e.clientY,rect).intersectPlane(plane,new Vector3());
  if(!grab)return;
  e.preventDefault();e.stopImmediatePropagation();
  const target=e.currentTarget;
  target.setPointerCapture(e.pointerId);
  const x0=e.clientX,y0=e.clientY,cx=layout.cx+rect.left,cy=layout.cy+rect.top;
  drag={type,target,c:layout.c,s:layout.s,swapped:layout.swapped,id:e.pointerId,state,rect,plane,grab,pos,x0,y0,cx,cy,wasEnabled:orbit.enabled,
    angle:Math.atan2(y0-cy,x0-cx),roll:0,moved:false};
  orbit.enabled=false;
  overlay.dataset.dragging=type;
  onCursor?.({enabled:true,dragging:true,mode:'translate'});
 }
 function change(e){
  const d=drag;if(!d)return;
  const {type,state,rect,plane,pos,x0,y0,cx,cy}=d;
  const dx=e.clientX-x0,dy=e.clientY-y0;
  const next={...state,scale:[...state.scale]};
  const q=quat(state.rotation);
  if(type==='move'){
   const now=pointerRay(e.clientX,e.clientY,rect).intersectPlane(plane,new Vector3());
   if(!now)return;
   const p=now.sub(d.grab).add(pos);
   if(stickySnap)p.toArray().forEach((v,i)=>p.setComponent(i,snap(v,unit)));
   next.position=p.toArray();
   if(state.mode==='decal'){
    const hit=surfaceAt(cx+dx,cy+dy);
    if(hit){
     next.position=hit.point;next.meshIndex=hit.meshIndex;
     const normal=vec(hit.normal);
     if(!d.normal)d.normal=vec(surfaceAt(cx,cy)?.normal||new Vector3(0,0,1).applyQuaternion(q).toArray());
     next.rotation=q.premultiply(new Quaternion().setFromUnitVectors(d.normal,normal)).toArray();
    }
   }
  }else if(type==='depth'){
   const direction=pos.clone().sub(camera.position).normalize();
   const amount=dy*2*pos.distanceTo(camera.position)*Math.tan(MathUtils.degToRad(camera.fov/2))/rect.height;
   next.position=pos.clone().addScaledVector(direction,stickySnap?snap(amount,unit):amount).toArray();
  }else if(['roll','pitch','yaw'].includes(type)){
   const a=Math.atan2(e.clientY-cy,e.clientX-cx);
   d.roll+=Math.atan2(Math.sin(d.angle-a),Math.cos(d.angle-a));d.angle=a;
   let angle=type==='roll'?d.roll:(type==='pitch'?dy:dx)*Math.PI/160;
   if(e.shiftKey||stickySnap)angle=snap(angle,rad);
   if(type==='roll' && state.mode==='decal' && document.body.classList.contains('easy')){
    d.displayRoll=-angle;
   }
   const axis=new Vector3(...({roll:[0,0,1],pitch:[1,0,0],yaw:[0,1,0]})[type]);
   const turn=new Quaternion().setFromAxisAngle(axis,angle);
   next.rotation=(space==='local'?q.multiply(turn):q.premultiply(turn)).normalize().toArray();
  }else{
   const x=x0-cx,y=y0-cy;
   const {c,s}=d;
   let f=type==='width'?1+(dx*c+dy*s)/(x*c+y*s||1):type==='height'?1+(dy*c-dx*s)/(y*c-x*s||1):1+(dx*x+dy*y)/Math.max(1,x*x+y*y);
   f=clamp(stickySnap?snap(f,.1):f,.02,20);
   for(let i=0;i<3;i++)if(type==='uniform'||i===((type==='width')!==d.swapped?0:1))next.scale[i]=Math.max(.0001,state.scale[i]*f);
  }
  onChange(next);
 }
 function flush(){if(pending){const e=pending;pending=null;change(e)}}
 function move(e){
  if(!drag||e.pointerId!==drag.id)return;
  e.stopImmediatePropagation();
  if(!drag.moved&&Math.hypot(e.clientX-drag.x0,e.clientY-drag.y0)<3)return;
  drag.moved=true;pending=drag.last=e;invalidate();
 }
 function finish(e){
  if(!drag||e&&e.pointerId!==drag.id)return;
  e?.stopImmediatePropagation();
  const d=drag;
  try{
   if(d.moved&&e?.type==='pointerup')pending=e;
   flush();
  }finally{
   drag=null;pending=null;delete overlay.dataset.dragging;
   orbit.enabled=d.wasEnabled;
   if(d.target.hasPointerCapture(d.id))d.target.releasePointerCapture(d.id);
   onCursor?.({enabled,mode:'translate',dragging:false});
  }
  if(d.moved){
   onEnd();
   if(document.body.classList.contains('easy'))sync();
  }
  else if(d.type==='move'&&e?.type==='pointerup')bindings.onTap?.(e);
  invalidate();
 }
 element.addEventListener('pointerdown',e=>{if(inside(e))start(e,'move')},true);
 for(const node of [element,overlay]){
  node.addEventListener('pointermove',move,true);
  for(const event of ['pointerup','pointercancel','lostpointercapture'])node.addEventListener(event,finish,true);
 }
 window.addEventListener('blur',()=>finish());
 // Pressing or releasing Shift re-snaps a rotation without moving the pointer.
 const modifier=e=>{
  const last=drag?.last;
  if(e.key!=='Shift'||!last)return;
  pending={clientX:last.clientX,clientY:last.clientY,shiftKey:e.type==='keydown'};
  invalidate();
 };
 window.addEventListener('keydown',modifier);window.addEventListener('keyup',modifier);
 return {
  sync,flush,
  enable(value){if(!value)finish();enabled=!!value;sync();onCursor?.({enabled,mode:'translate',dragging:false});invalidate()},
  mode(value){overlay.dataset.emphasis=value;invalidate()},
  space(value){space=value},snap(value,u){stickySnap=value;unit=u},
  hide(){hidden=true;sync();return()=>{hidden=false;sync()}},
  get dragging(){return !!drag},get enabled(){return enabled}
 };
}
