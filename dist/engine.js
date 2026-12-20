import {createViewportCursor} from './viewport-cursor.js?v=rotate-match-2';
import {exposedSurfaceHits,pickSurfaceLayer,artworkPivot} from './surface-picking.js';
import {createProjectorControls} from './projector-controls.js?v=upright';
import {wrapUV,wrapFrame,createWrapMaterial,updateWrapMaterial} from './surface-wrap.js?v=box';
import {ProjectionCache} from './projection-cache.js';
import {PRODUCTS} from './products.js';
import * as T from 'three';
import {GLTFLoader} from './vendor/addons/loaders/GLTFLoader.js';
import {OrbitControls} from './vendor/addons/controls/OrbitControls.js';
import {unwrap,unwrapMaterial} from './surface-unwrap.js';
import {planarMaterial,planarProjection} from './planar-projection.js?v=fill';
import {createAlbedoBaker} from './albedo.js';
import {RoomEnvironment} from './vendor/addons/environments/RoomEnvironment.js';
import {MeshoptDecoder} from './vendor/meshopt_decoder.mjs';

export async function createStudio(host,{onCamera,onModel,onError,onPrintAnchor,onTransform,onLayerPick,onStamp,onObjectChange}){
 const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;host.append(renderer.domElement);const cursor=createViewportCursor(renderer.domElement);new MutationObserver(()=>cursor.busy(host.getAttribute('aria-busy')==='true')).observe(host,{attributes:true,attributeFilter:['aria-busy']});
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.1,100);camera.position.set(0,.15,7.5);const pmrem=new T.PMREMGenerator(renderer),room=new RoomEnvironment(),studioEnvironment=pmrem.fromScene(room,.04).texture;room.dispose();pmrem.dispose();
 const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.enablePan=true;controls.minDistance=4;controls.maxDistance=13;controls.minPolarAngle=.001;controls.maxPolarAngle=Math.PI-.001;controls.target.set(0,0,0);
 const ambient=new T.HemisphereLight(0xffffff,0x8b8d84,2);scene.add(ambient);const key=new T.DirectionalLight(0xffffff,3),fill=new T.DirectionalLight(0xffffff,1),rim=new T.DirectionalLight(0xffffff,2);scene.add(key,fill,rim);fill.position.set(-4,1,3);rim.position.set(2,3,-4);
 const loader=new GLTFLoader(),cache=new Map(),preparedModels=new Map();if(MeshoptDecoder.supported){try{MeshoptDecoder.useWorkers(Math.min(2,Math.max(1,(navigator.hardwareConcurrency||2)-1)))}catch{}loader.setMeshoptDecoder(MeshoptDecoder)}let model=new T.Group(),decals=new T.Group();const rig=new T.Group();scene.add(rig);rig.add(model,decals);let meshes=[],id='tee',tint='#e5ddc9',serial=0,unit=.005,texture,side='front',placement={x:0,y:0,w:160,h:180,angle:0},guides=false,surfaces={},drawingActive=true,mugAxisX=0,printAnchor=null,moveArea=false,areaDragging=false,areaFrame=0,pendingArea=null,areaSize=null,freePick=false,pickLayer=0,pickHits=[],lastFrame=null;let mapping='wrap';let modelBounds=new T.Box3();const wrapOverlays=new Map();const surfaceMaps=new Map(),projectionCache=new ProjectionCache(),defaultHits=new Map();
 let exportQuality=false;
 let settings={background:'#202127',backgroundMode:'solid',light:'neutral',intensity:3,azimuth:-35,elevation:45,exposure:1,shadow:true};
 const shadowCanvas=document.createElement('canvas');shadowCanvas.width=256;shadowCanvas.height=256;const c=shadowCanvas.getContext('2d'),g=c.createRadialGradient(128,128,0,128,128,128);g.addColorStop(0,'rgba(25,35,20,.24)');g.addColorStop(1,'rgba(25,35,20,0)');c.fillStyle=g;c.fillRect(0,0,256,256);const shadow=new T.Mesh(new T.PlaneGeometry(3.7,1.1),new T.MeshBasicMaterial({map:new T.CanvasTexture(shadowCanvas),transparent:true,depthWrite:false}));shadow.position.set(0,-1.7,-.4);shadow.rotation.x=-Math.PI/2.5;scene.add(shadow);
 const guide=new T.Group();rig.add(guide);
 const baker=createAlbedoBaker(renderer);
 let activeProjection=null,objectMode=false;
 const localProxies=new WeakMap();
 function localProxy(mesh){
  if(!localProxies.has(mesh))localProxies.set(mesh,new T.Mesh(mesh.geometry,mesh.material));
  return localProxies.get(mesh);
 }
 function setObjectPose(pose){
  rig.position.fromArray(pose?.position||[0,0,0]);
  rig.quaternion.fromArray(pose?.rotation||[0,0,0,1]).normalize();
  rig.scale.fromArray(pose?.scale||[1,1,1]);
  rig.updateMatrixWorld(true);invalidate();
 }
 function objectPose(){
  return {position:rig.position.toArray(),rotation:rig.quaternion.toArray(),scale:rig.scale.toArray()};
 }
 const specs=Object.fromEntries(PRODUCTS.map(p=>[p.id,p.print]));
 function clean(group){for(const ch of [...group.children]){ch.traverse(o=>{if(o.userData.preparedModel)return;if(!o.userData.cachedProjection&&!o.userData.sharedSurface)o.geometry?.dispose();if(o.material&&!Array.isArray(o.material))o.material.dispose()});group.remove(ch)}}
 function lighting(){invalidate();const a=T.MathUtils.degToRad(settings.azimuth),e=T.MathUtils.degToRad(settings.elevation);key.position.set(5*Math.cos(e)*Math.sin(a),5*Math.sin(e),5*Math.cos(e)*Math.cos(a));key.intensity=settings.intensity;ambient.intensity=settings.light==='dramatic'?.65:1.8;fill.intensity=settings.light==='dramatic'?.2:1;key.color.set(settings.light==='warm'?'#ffdcac':settings.light==='cool'?'#c9dfff':'#ffffff');rim.intensity=settings.light==='dramatic'?3:1.4;renderer.toneMappingExposure=settings.exposure;shadow.visible=settings.shadow;
 scene.background=settings.backgroundMode==='transparent'?null:new T.Color(settings.background);host.style.background=settings.backgroundMode==='transparent'?'repeating-conic-gradient(#e8e8e8 0% 25%,#fff 0% 50%) 0/24px 24px':settings.background;}

 // One active projector drives the handles. Sibling projectors retain their own poses.
 const stacks=new Map();
 let projectionSlot,layerOrder;
 function releaseStack(s){
  const stack=stacks.get(s);
  if(!stack)return;
  for(const entry of stack)entry?.texture?.dispose();
  stacks.delete(s);
 }
 function activateLayer(layer){
  placement={...layer.placement};
  mapping=layer.mapping==='project'?'project':'wrap';
  printAnchor=normaliseAnchor(layer.anchor);
  areaSize=layer.areaSize?normaliseArea(layer.areaSize):null;
  pickHits=[];pickLayer=0;
 }
 function setLayers(entries,index){
  const old=stacks.get(side)||[];
  const available=new Map([texture,...old.map(e=>e?.texture)].filter(Boolean).map(t=>[t.image,t]));
  const stack=entries.map((entry,i)=>{
   const {canvas}=entry;
   let map=null;
   if(canvas){
    map=available.get(canvas)||new T.CanvasTexture(canvas);
    available.delete(canvas);
    map.colorSpace=T.SRGBColorSpace;
   }
   if(i===index){texture=map;return null}
   return {texture:map,placement:entry.placement,anchor:normaliseAnchor(entry.anchor),
    size:entry.areaSize,mapping:entry.mapping};
  });
  for(const t of available.values())t.dispose();
  stacks.set(side,stack);
  project();
 }
 function drawStack(s,activeData,isActive){
  const stack=stacks.get(s)||[null];
  for(let i=0;i<stack.length;i++){
   const data=stack[i]||activeData;
   drawingActive=isActive&&!stack[i];
   if(!data.texture&&!drawingActive)continue;
   side=s;projectionSlot=s+':'+i;layerOrder=i+1;
   texture=data.texture;placement=data.placement;printAnchor=data.anchor||null;
   areaSize=data.size||null;mapping=data.mapping||'wrap';
   projectSurface();
  }
 }
 function project(){activeProjection=null;invalidate();if(!meshes.length)return;surfaces[side]={texture,placement:{...placement},anchor:printAnchor,size:areaSize,mapping};for(const ch of [...decals.children]){if(ch.userData.sharedSurface){ch.visible=false;continue}if(!ch.userData.cachedProjection)ch.geometry?.dispose();ch.material?.dispose();decals.remove(ch)}clean(guide);const active={side,texture,placement,printAnchor,areaSize,mapping};for(const [s,data] of Object.entries(surfaces))drawStack(s,data,s===active.side);({side,texture,placement,printAnchor,areaSize,mapping}=active);for(const [key,overlay]of wrapOverlays){if(!overlay.visible){overlay.material.dispose();decals.remove(overlay);wrapOverlays.delete(key)}}manipulator.sync()}
 function surfaceMap(spec){const detailLimit=manipulator.dragging?1024:exportQuality?4096:2048,key=projectionSlot,signature=detailLimit+(texture?.uuid||'blank')+JSON.stringify(placement)+JSON.stringify(areaSize);const cached=surfaceMaps.get(key);if(cached?.signature===signature)return cached.map;cached?.map.dispose();if(!texture){const blank=document.createElement('canvas');blank.width=blank.height=1;const map=new T.CanvasTexture(blank);surfaceMaps.set(key,{signature,map});return map}
 const canvas=document.createElement('canvas'),limit=Math.min(detailLimit,renderer.capabilities.maxTextureSize),density=Math.min(16,limit/spec.maxW,limit/spec.maxH);canvas.width=Math.max(1,Math.round(spec.maxW*density));canvas.height=Math.max(1,Math.round(spec.maxH*density));const ctx=canvas.getContext('2d'),px=canvas.width/spec.maxW;ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 if(spec.shape==='circle'){ctx.beginPath();ctx.arc(canvas.width/2,canvas.height/2,canvas.width/2,0,Math.PI*2);ctx.clip()}
 if(texture){ctx.translate(canvas.width/2+placement.x*px,canvas.height/2-placement.y*px);ctx.rotate(-T.MathUtils.degToRad(placement.angle));ctx.drawImage(texture.image,-placement.w*px/2,-placement.h*px/2,placement.w*px,placement.h*px)}
 const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=Math.min(16,renderer.capabilities.getMaxAnisotropy());map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;
surfaceMaps.set(key,{signature,map});return map}
 function defaultHit(side,ray,targets){if(!defaultHits.has(side))defaultHits.set(side,ray.intersectObjects(targets.map(localProxy),false)[0]);return defaultHits.get(side)}
 function projectSurface(){model.updateMatrixWorld(true);const spec=effectiveSpec();
 const map=spec.shape==='wrap'&&mapping!=='wrap'?surfaceMap(spec):texture;
 if(spec.shape==='wrap'&&mapping!=='wrap'){
  if(drawingActive){const a=spec.start+spec.arc*.5;lastFrame={point:new T.Vector3(mugAxisX+spec.radiusMm*unit*Math.sin(a),printAnchor?.point[1]||0,spec.radiusMm*unit*Math.cos(a)),quaternion:new T.Quaternion().setFromEuler(new T.Euler(0,a,0))}}
  const r=spec.radiusMm*unit+.002;const geo=new T.CylinderGeometry(r,r,spec.maxH*unit,256,1,true,spec.start,spec.arc);const m=new T.Mesh(geo,new T.MeshBasicMaterial({map,toneMapped:false,transparent:true,depthWrite:false,side:T.FrontSide,polygonOffset:true,polygonOffsetFactor:-2}));m.position.x=mugAxisX;m.position.y=printAnchor?.point[1]||0;m.userData.printSide=side;m.renderOrder=layerOrder;m.userData.ownedMap=true;decals.add(m);
  if(guides&&drawingActive&&!manipulator.enabled){const rr=r+.006,h=spec.maxH*unit/2;for(const yy of [-h,h]){const points=Array.from({length:129},(_,i)=>{const angle=spec.start+spec.arc*i/128;return new T.Vector3(mugAxisX+rr*Math.sin(angle),(printAnchor?.point[1]||0)+yy,rr*Math.cos(angle))});const line=new T.Line(new T.BufferGeometry().setFromPoints(points),new T.LineDashedMaterial({color:0x72984c,dashSize:.03,gapSize:.02}));line.computeLineDistances();guide.add(line)}}if(drawingActive)onError?.('');return;
 }
 const direction=side==='front'?-1:1;let targets=id==='magnet'&&side==='front'?meshes.filter(m=>m.name.includes('Print_Face')):meshes.filter(m=>!m.name.includes('Epoxy_Dome'));
 if(printAnchor?.free&&Number.isInteger(printAnchor.meshIndex)&&meshes[printAnchor.meshIndex])targets=[meshes[printAnchor.meshIndex]];
 const ray=new T.Raycaster(new T.Vector3(spec.cx||0,spec.cy,-direction*8),new T.Vector3(0,0,direction)),hit=printAnchor?{point:new T.Vector3(...printAnchor.point)}:defaultHit(side,ray,targets);if(!hit){if(drawingActive)onError?.('This print surface could not be located.');return}if(drawingActive)onError?.('');
 let orientation=new T.Euler(0,side==='back'?Math.PI:0,0);if(printAnchor){const frame=new T.Object3D();frame.position.copy(hit.point);frame.lookAt(hit.point.clone().add(new T.Vector3(...printAnchor.normal)));orientation=frame.rotation.clone();if(printAnchor.quaternion)orientation.setFromQuaternion(new T.Quaternion(...printAnchor.quaternion).normalize())}if(spec.shape==='wrap'&&!printAnchor){const a=spec.start+spec.arc*.5;hit.point.set(mugAxisX+spec.radiusMm*unit*Math.sin(a),0,spec.radiusMm*unit*Math.cos(a));orientation.set(0,a,0)}if(drawingActive)lastFrame={point:hit.point.clone(),quaternion:new T.Quaternion().setFromEuler(orientation)};const size=new T.Vector3(spec.maxW*unit,spec.maxH*unit,printAnchor?.free?(printAnchor.depthMm||20)*unit:Math.min(.7,Math.max(.08,spec.maxW*unit*.5)));
 if(mapping==='wrap'&&spec.shape==='wrap'){
  if(texture){const center=modelBounds.getCenter(new T.Vector3()),extent=modelBounds.getSize(new T.Vector3());if(specs[id].shape==='wrap')center.set(mugAxisX,center.y,0);const radius=specs[id].shape==='wrap'?specs[id].radiusMm*unit:Math.max(.001,(extent.x+extent.z)/4);const radii=specs[id].shape==='wrap'?[radius,radius]:printAnchor?.wrapRadii||wrapShape(hit.point,orientation);const frame=wrapFrame(center,hit.point,orientation,radius,placement,unit,radii);
   for(const mesh of targets){const key=projectionSlot+mesh.uuid;let overlay=wrapOverlays.get(key);if(!overlay){overlay=new T.Mesh(mesh.geometry,createWrapMaterial({map:texture,center:center.clone(),frame}));overlay.matrixAutoUpdate=false;overlay.matrix.copy(mesh.matrix);overlay.userData.sharedSurface=true;overlay.renderOrder=1;wrapOverlays.set(key,overlay);decals.add(overlay)}else updateWrapMaterial(overlay.material,{map:texture,center,frame});overlay.geometry=mesh.geometry;
   if(drawingActive)activeProjection={targets,uniforms:overlay.material.uniforms,fragmentShader:overlay.material.fragmentShader};
   overlay.userData.printSide=side;overlay.userData.wrapFrame=frame;overlay.renderOrder=layerOrder;overlay.visible=true}
  }
 }else{
 if(texture){
  if(spec.shape!=='circle'&&spec.shape!=='wrap'){
   const angle=placement.angle*Math.PI/180,radius=(Math.hypot(placement.w,placement.h)/2+Math.hypot(placement.x,placement.y))*unit*1.25;
   const fields=unwrap(targets,hit.point,orientation,radius,side==='back');
   targets.forEach((mesh,i)=>{
    const key='unwrap:'+projectionSlot+mesh.uuid;let overlay=wrapOverlays.get(key);
    if(!overlay){overlay=new T.Mesh(new T.BufferGeometry(),unwrapMaterial());overlay.userData.sharedSurface=true;decals.add(overlay);wrapOverlays.set(key,overlay)}
    const g=overlay.geometry;g.setAttribute('position',mesh.geometry.attributes.position);g.setIndex(mesh.geometry.index);
    const old=g.getAttribute('decalUV');
    if(old&&old.array.length===fields[i].length){old.array.set(fields[i]);old.needsUpdate=true}else g.setAttribute('decalUV',new T.BufferAttribute(fields[i],3));
    const u=overlay.material.uniforms;u.artwork.value=texture;u.offset.value.set(placement.x*unit,placement.y*unit);u.dimensions.value.set(placement.w*unit,placement.h*unit);u.cs.value.set(Math.cos(angle),Math.sin(angle));
    overlay.userData.printSide=side;overlay.renderOrder=layerOrder;overlay.visible=true;
   });
  }else{
  const proj=planarProjection(hit.point,orientation,size,placement,unit,texture,spec.shape==='circle');
  if(drawingActive)activeProjection={...proj,targets};
  for(const mesh of targets){
   const key='plane:'+projectionSlot+mesh.uuid;
   let overlay=wrapOverlays.get(key);
   if(!overlay){
    overlay=new T.Mesh(mesh.geometry,planarMaterial(proj));
    overlay.userData.sharedSurface=true;decals.add(overlay);wrapOverlays.set(key,overlay);
   }
   overlay.geometry=mesh.geometry;
   for(const [name,u] of Object.entries(proj.uniforms))overlay.material.uniforms[name].value=u.value;
   overlay.userData.plane=proj;overlay.userData.printSide=side;
   overlay.renderOrder=layerOrder;overlay.visible=true;
  }
  }
 }
 }
 if(guides&&drawingActive&&!manipulator.enabled){const w=spec.maxW*unit,h=spec.maxH*unit,normal=new T.Vector3(0,0,1).applyEuler(orientation),center=hit.point.clone().addScaledVector(normal,.015+(printAnchor?.offsetMm||0)*unit);const local=spec.shape==='circle'?Array.from({length:65},(_,i)=>[w/2*Math.cos(i*Math.PI/32),h/2*Math.sin(i*Math.PI/32)]):[[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2],[-w/2,-h/2]];const points=local.map(([x,y])=>new T.Vector3(x,y,0).applyEuler(orientation).add(center));const line=new T.Line(new T.BufferGeometry().setFromPoints(points),new T.LineDashedMaterial({color:0x79a44b,dashSize:.035,gapSize:.02,depthTest:false}));line.computeLineDistances();guide.add(line)}

 }
 function wrapShape(point,orientation){const inverse=new T.Quaternion().setFromEuler(orientation).invert(),center=modelBounds.getCenter(new T.Vector3()),local=point.clone().sub(center).applyQuaternion(inverse);let a=.001;for(const x of [modelBounds.min.x,modelBounds.max.x])for(const y of [modelBounds.min.y,modelBounds.max.y])for(const z of [modelBounds.min.z,modelBounds.max.z])a=Math.max(a,Math.abs(new T.Vector3(x,y,z).sub(center).applyQuaternion(inverse).x));const b=Math.max(.001,Math.abs(local.z)/Math.sqrt(Math.max(.1,1-(local.x/a)**2)));return [a,b]}
 function trimModels(){while(preparedModels.size>2){const entry=[...preparedModels].find(([key,value])=>key!==id&&!value.compiling);if(!entry)break;const [key,value]=entry;for(const m of value.meshes){m.geometry.dispose();m.material.dispose()}preparedModels.delete(key)}}
 async function loadProduct(next,color){id=next;tint=color;const token=++serial;host.setAttribute('aria-busy','true');try{
 let asset=cache.get(next);if(!asset){const original='./assets/'+next+'.glb?v='+(next==='quarter-zip'?'refined-2':'neutral-10');asset=MeshoptDecoder.supported?loader.loadAsync('./assets/optimized/'+next+'.glb?v=meshopt-1').catch(()=>loader.loadAsync(original)):loader.loadAsync(original);cache.set(next,asset);asset.catch(()=>cache.delete(next))}asset=await asset;if(token!==serial)return;
 baker.reset();setObjectPose(null);objectMode=false;clean(decals);wrapOverlays.clear();projectionCache.clear();defaultHits.clear();clean(model);meshes=[];const prepared=preparedModels.get(next);if(prepared){preparedModels.delete(next);preparedModels.set(next,prepared);for(const m of prepared.meshes){model.add(m);meshes.push(m);if(m.userData.tintable)m.material.color.set(tint)}unit=prepared.unit;mugAxisX=prepared.mugAxisX}else{const root=asset.scene;root.updateMatrixWorld(true);root.traverse(o=>{if(!o.isMesh)return;const geometry=o.geometry.clone();if(o.isSkinnedMesh){const a=geometry.attributes.position,v=new T.Vector3();for(let i=0;i<a.count;i++){v.fromBufferAttribute(a,i);o.applyBoneTransform(i,v);a.setXYZ(i,v.x,v.y,v.z)}}geometry.applyMatrix4(o.matrixWorld);
 geometry.morphAttributes={};geometry.computeBoundingBox();geometry.computeBoundingSphere();let material;
 if(next==='magnet'&&o.name.includes('Epoxy_Dome'))material=new T.MeshPhysicalMaterial({color:'#ffffff',transmission:1,roughness:.075,ior:1.48,thickness:.09,clearcoat:1,clearcoatRoughness:.04,envMapIntensity:1.1,side:T.FrontSide});
 else if(next==='magnet'&&o.name.includes('Back_'))material=new T.MeshStandardMaterial({color:'#171b22',metalness:.2,roughness:.65});
 else if(next==='quarter-zip'&&!Array.isArray(o.material)&&o.material.name.includes('Brushed zipper metal'))material=new T.MeshStandardMaterial({color:'#858b88',metalness:.85,roughness:.3});else if(next==='quarter-zip'&&!Array.isArray(o.material)&&o.material.name.includes('Dark zipper tape'))material=new T.MeshStandardMaterial({color:'#282d2b',roughness:.85});else if(!Array.isArray(o.material)&&o.material.name.toLowerCase().includes('lining'))material=new T.MeshStandardMaterial({color:'#858a80',roughness:.95,side:T.DoubleSide});else material=new T.MeshStandardMaterial({color:tint,roughness:next==='magnet'?.23:next==='mug'?.24:.87,metalness:next==='magnet'?1:0,envMapIntensity:1,side:T.DoubleSide});const m=new T.Mesh(geometry,material);m.name=o.name;m.userData.rebuildNormals=!!o.isSkinnedMesh;m.userData.tintable=!(next==='quarter-zip'&&!Array.isArray(o.material)&&/Brushed zipper metal|Dark zipper tape/.test(o.material.name))&&!o.name.includes('Epoxy_Dome')&&!o.name.includes('Back_')&&!(!Array.isArray(o.material)&&o.material.name.toLowerCase().includes('lining'));model.add(m);meshes.push(m)});
 // All bundled source GLBs use metres and Y-up. The imported blanks share the same front orientation.
 
 let box=new T.Box3().setFromObject(model),extent=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3());const scale=3/Math.max(extent.x,extent.y,extent.z);unit=scale/1000;mugAxisX=-center.x*scale+(specs[next].axisMmX||0)*unit;scene.environment=next==='magnet'?studioEnvironment:null;
 for(const m of meshes){m.geometry.translate(-center.x,-center.y,-center.z);m.geometry.scale(scale,scale,scale);if(m.userData.rebuildNormals||!m.geometry.getAttribute('normal'))m.geometry.computeVertexNormals()}
 for(const m of meshes)m.userData.preparedModel=true;preparedModels.set(next,{meshes:[...meshes],unit,mugAxisX});trimModels()}scene.environment=next==='magnet'?studioEnvironment:null;
 model.updateMatrixWorld(true);modelBounds.setFromObject(model);const spec=specs[next];for(const data of Object.values(surfaces))data.texture?.dispose();surfaces={};for(const s of stacks.keys())releaseStack(s);for(const v of surfaceMaps.values())v.map.dispose();surfaceMaps.clear();manipulator.enable(false);printAnchor=null;areaSize=null;areaDragging=false;pickHits=[];texture=null;placement={x:0,y:0,w:spec.w,h:spec.h,angle:0};side='front';view('front');project();await onModel?.({id:next,spec,placement:{...placement},unit});if(token!==serial)return;const entry=preparedModels.get(next);entry.compiling=true;try{await renderer.compileAsync(model,camera,scene)}finally{entry.compiling=false;trimModels()}invalidate();if(token===serial)host.setAttribute('aria-busy','false');
 }catch(e){host.setAttribute('aria-busy','false');onError?.('The model could not load. Please retry or choose another product.');throw e}}
 function view(name){const r=camera.position.distanceTo(controls.target);const vectors={front:[0,.04,1],back:[0,.04,-1],left:[-1,.04,0],right:[1,.04,0],top:[0,1,.001],bottom:[0,-1,.001],angle:[.65,.28,1]};const v=vectors[name]||vectors.front;camera.position.copy(new T.Vector3(...v).normalize().multiplyScalar(r).add(controls.target));controls.update()}
 controls.addEventListener('start',()=>cursor.navigating(true));controls.addEventListener('end',()=>cursor.navigating(false));
 controls.addEventListener('change',()=>{invalidate();onCamera?.({azimuth:Math.round(T.MathUtils.radToDeg(controls.getAzimuthalAngle())),elevation:Math.round(90-T.MathUtils.radToDeg(controls.getPolarAngle()))})});

 function effectiveSpec(){const base=specs[id];return {...base,...(printAnchor?.free?{shape:base.shape==='circle'?'circle':'rect',surfaceName:'Free surface decal'}:{}),maxW:areaSize?.w||base.maxW,maxH:areaSize?.h||base.maxH,arc:base.shape==='wrap'?base.arc*(areaSize?.w||base.maxW)/base.maxW:base.arc,start:base.shape==='wrap'?base.start+(base.arc-(base.arc*(areaSize?.w||base.maxW)/base.maxW))/2:base.start}}
 function normaliseArea(value){const base=specs[id];let w=Number(value?.w)||base.maxW,h=Number(value?.h)||base.maxH;w=T.MathUtils.clamp(w,1,base.shape==='wrap'&&!printAnchor?.free?base.maxW:5000);h=T.MathUtils.clamp(h,1,base.shape==='wrap'&&!printAnchor?.free?105:5000);if(base.shape==='circle')h=w;return {w,h}}
 function validAnchor(a){return !!a&&Array.isArray(a.point)&&Array.isArray(a.normal)&&a.point.length===3&&a.normal.length===3&&a.point.every(v=>Number.isFinite(v)&&Math.abs(v)<10)&&a.normal.every(v=>Number.isFinite(v)&&Math.abs(v)<=1.001)&&new T.Vector3(...a.normal).length()>.01}
 function normaliseAnchor(value){if(!validAnchor(value))return null;const result={point:[...value.point],normal:new T.Vector3(...value.normal).normalize().toArray()};if(Array.isArray(value.wrapRadii)&&value.wrapRadii.length===2&&value.wrapRadii.every(v=>Number.isFinite(v)&&v>0&&v<100))result.wrapRadii=[...value.wrapRadii];if(value.free){result.free=true;result.depthMm=T.MathUtils.clamp(Number(value.depthMm)||20,.1,500);result.offsetMm=T.MathUtils.clamp(Number(value.offsetMm)||0,-100,100);if(Number.isInteger(value.meshIndex)&&value.meshIndex>=0&&value.meshIndex<meshes.length)result.meshIndex=value.meshIndex;if(Array.isArray(value.quaternion)&&value.quaternion.length===4&&value.quaternion.every(Number.isFinite)&&Math.hypot(...value.quaternion)>.01){const q=new T.Quaternion(...value.quaternion).normalize();result.quaternion=q.toArray();result.normal=new T.Vector3(0,0,1).applyQuaternion(q).toArray()}}return result}
 // Sample the same texture coordinates as the renderer. A transparent pixel
 // lets the pointer reach artwork underneath, even on a curved wrap.
 let lastPick=null;
 function pickArtwork(e){
  const rect=renderer.domElement.getBoundingClientRect(),ray=new T.Raycaster();
  ray.setFromCamera(new T.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2),camera);
  decals.updateMatrixWorld(true);
  const front=ray.intersectObjects(meshes.filter(m=>!m.name.includes('Epoxy_Dome')),false)[0];
  const hits=ray.intersectObjects(decals.children.filter(m=>m.visible&&m.userData.printSide),false);
  const candidates=new Map();
  for(const hit of hits){
   if(front&&hit.distance>front.distance+.002)continue;
   const obj=hit.object,frame=obj.userData.wrapFrame,material=obj.material;
   const map=material.uniforms?.artwork?.value||material.map;
   const local=rig.worldToLocal(hit.point.clone());
   const d=obj.geometry.getAttribute('decalUV'),f=obj.material.uniforms;
   let u,v;
   if(d){
    // Interpolate the same three components used by the unwrap shader.
    const pos=obj.geometry.getAttribute('position');
    const point=obj.worldToLocal(hit.point.clone());
    const weights=T.Triangle.getBarycoord(point,
     ...[hit.face.a,hit.face.b,hit.face.c].map(i=>new T.Vector3().fromBufferAttribute(pos,i)),
     new T.Vector3());
    if(!weights)continue;
    const sample=key=>weights.x*d[key](hit.face.a)+weights.y*d[key](hit.face.b)+weights.z*d[key](hit.face.c);
    if(sample('getZ')<.999)continue;
    const x=sample('getX')-f.offset.value.x,y=sample('getY')-f.offset.value.y,c=f.cs.value;
    u=.5+(c.x*x+c.y*y)/f.dimensions.value.x;
    v=.5+(c.x*y-c.y*x)/f.dimensions.value.y;
   }else{
    [u,v]=obj.userData.plane?obj.userData.plane.uv(local):frame?wrapUV(local,material.uniforms.wrapCenter.value,frame):[hit.uv.x,hit.uv.y];
   }
   if(!(u>=0&&u<=1&&v>=0&&v<=1))continue;
   const image=map.image;
   const x=Math.min(image.width-1,Math.floor(u*image.width));
   const y=Math.min(image.height-1,Math.floor((map.flipY?1-v:v)*image.height));
   if(!image.getContext('2d').getImageData(x,y,1,1).data[3])continue;
   const side=obj.userData.printSide,index=obj.renderOrder-1;
   candidates.set(side+':'+index,{side,index});
  }
  const ordered=[...candidates.values()].sort((a,b)=>b.index-a.index);
  if(!ordered.length){lastPick=null;return}
  const side=ordered[0].side;
  const indices=ordered.filter(item=>item.side===side).map(item=>item.index);
  const signature=side+':'+indices.join(',');
  const now=performance.now();
  const repeat=lastPick?.signature===signature&&now-lastPick.time<1500&&
   Math.hypot(e.clientX-lastPick.x,e.clientY-lastPick.y)<10;
  lastPick={signature,time:now,x:e.clientX,y:e.clientY};
  onLayerPick?.(side,indices,repeat);
 }
 let tap=null;
 const viewport=renderer.domElement;
 viewport.addEventListener('pointerdown',e=>{
  tap=e.isPrimary&&e.button===0&&!moveArea?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;
 },true);
 viewport.addEventListener('pointermove',e=>{
  if(tap&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>5)tap=null;
 },true);
 viewport.addEventListener('pointercancel',()=>{tap=null},true);
 viewport.addEventListener('pointerup',e=>{
  const start=tap;tap=null;
  if(!start||start.id!==e.pointerId||moveArea||manipulator.dragging||
    Math.hypot(e.clientX-start.x,e.clientY-start.y)>5)return;
  pickArtwork(e);
 },true);
 function hitArea(e){const rect=renderer.domElement.getBoundingClientRect(),ray=new T.Raycaster();ray.setFromCamera(new T.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2),camera);model.updateMatrixWorld(true);const targets=id==='magnet'?meshes.filter(m=>m.name.includes('Print_Face')):meshes.filter(m=>!m.name.includes('Epoxy_Dome'));pickHits=exposedSurfaceHits(ray.intersectObjects(targets,false),ray.ray.direction);return pickSurfaceLayer(pickHits,pickLayer)}
 function applyArea(hit){if(!hit)return;hit={...hit,point:rig.worldToLocal(hit.point.clone())};const normal=hit.face.normal.clone();if(normal.dot(rig.worldToLocal(camera.position.clone()).sub(hit.point))<0)normal.negate();if(specs[id].shape==='wrap'&&!freePick&&!printAnchor?.free){const margin=Math.max(0,(110-effectiveSpec().maxH)/2)*unit;printAnchor={point:[mugAxisX,T.MathUtils.clamp(hit.point.y,-margin,margin),0],normal:[0,0,1]}}else printAnchor={point:hit.point.toArray(),normal:normal.toArray(),...(freePick||printAnchor?.free?{free:true,depthMm:printAnchor?.depthMm||20,offsetMm:printAnchor?.offsetMm||0,meshIndex:meshes.indexOf(hit.object)}:{})};if(printAnchor.free){const frame=new T.Object3D();frame.position.copy(hit.point);frame.up.set(0,1,0).applyQuaternion(camera.quaternion);frame.lookAt(hit.point.clone().add(normal));printAnchor.quaternion=frame.quaternion.toArray()}printAnchor.wrapRadii=wrapShape(hit.point,new T.Euler().setFromQuaternion(new T.Quaternion(...(printAnchor.quaternion||[0,0,0,1]))));project();onPrintAnchor?.(structuredClone(printAnchor))}
 function enableFree(){if(!printAnchor){if(!lastFrame)return;printAnchor={point:lastFrame.point.toArray(),normal:new T.Vector3(0,0,1).applyQuaternion(lastFrame.quaternion).toArray(),quaternion:lastFrame.quaternion.toArray()}}printAnchor={...printAnchor,wrapRadii:printAnchor.wrapRadii||wrapShape(lastFrame.point,new T.Euler().setFromQuaternion(lastFrame.quaternion)),free:true,depthMm:printAnchor.depthMm||20,offsetMm:printAnchor.offsetMm||0};project();onPrintAnchor?.(structuredClone(printAnchor))}
 function projectorFrame(){if(!lastFrame||!placement)return null;const quaternion=lastFrame.quaternion;return {point:artworkPivot(lastFrame.point,quaternion,placement,unit,printAnchor?.offsetMm||0).toArray(),quaternion:quaternion.toArray(),scale:[placement.w*unit,placement.h*unit,(printAnchor?.depthMm||20)*unit]}}
 function applyProjector(value){if(value.meshIndex!==undefined)printAnchor={...printAnchor,meshIndex:value.meshIndex};const q=new T.Quaternion(...value.quaternion).normalize(),normal=new T.Vector3(0,0,1).applyQuaternion(q),offset=new T.Vector3(placement.x*unit,placement.y*unit,(printAnchor?.offsetMm||0)*unit).applyQuaternion(q),point=new T.Vector3(...value.point).sub(offset).clampScalar(-9,9);placement={...placement,w:Math.max(.1,Math.abs(value.scale[0])/unit),h:Math.max(.1,Math.abs(value.scale[1])/unit)};printAnchor={...printAnchor,point:point.toArray(),normal:normal.toArray(),quaternion:q.toArray(),depthMm:T.MathUtils.clamp(Math.abs(value.scale[2])/unit,.1,500),free:true};project();onTransform?.({anchor:structuredClone(printAnchor),placement:{...placement},interactive:manipulator.dragging})}
 function finishArea(){if(pendingArea){cancelAnimationFrame(areaFrame);areaFrame=0;applyArea(hitArea(pendingArea));pendingArea=null}areaDragging=false}
 renderer.domElement.addEventListener('pointerdown',e=>{if(!moveArea||e.button!==0)return;const hit=hitArea(e);if(!hit)return;areaDragging=true;renderer.domElement.setPointerCapture(e.pointerId);applyArea(hit);e.preventDefault();e.stopImmediatePropagation()},{capture:true});
 renderer.domElement.addEventListener('pointermove',e=>{if(!areaDragging)return;pendingArea={clientX:e.clientX,clientY:e.clientY};if(!areaFrame)areaFrame=requestAnimationFrame(()=>{areaFrame=0;const point=pendingArea;pendingArea=null;if(point)applyArea(hitArea(point))});e.preventDefault();e.stopImmediatePropagation()},{capture:true});
 for(const event of ['pointerup','pointercancel','lostpointercapture'])renderer.domElement.addEventListener(event,finishArea);

 let locked=false;
 function readState(){
  if(locked&&!objectMode)return null;
  const dimensions=modelBounds.getSize(new T.Vector3());
  if(objectMode)return {...objectPose(),mode:'object',flat:false,scale:dimensions.multiply(rig.scale).toArray()};
  const f=projectorFrame();
  if(!f||!texture)return null;
  const q=rig.quaternion.clone().multiply(new T.Quaternion(...f.quaternion));
  const position=rig.localToWorld(new T.Vector3(...f.point));
  return {flat:specs[id].shape!=='wrap',mode:'decal',position:position.toArray(),rotation:q.toArray(),
   scale:new T.Vector3(...f.scale).multiply(rig.scale).toArray()};
 }
 function transformState(state){
  if(state.mode==='object'){
   const size=modelBounds.getSize(new T.Vector3()).max(new T.Vector3(.001,.001,.001));
   const scale=new T.Vector3(...state.scale).divide(size).clampScalar(.02,12).toArray();
   setObjectPose({...state,scale});return;
  }
  const q=rig.quaternion.clone().invert().multiply(new T.Quaternion(...state.rotation));
  applyProjector({point:rig.worldToLocal(new T.Vector3(...state.position)).toArray(),
   quaternion:q.toArray(),scale:new T.Vector3(...state.scale).divide(rig.scale).toArray(),meshIndex:state.meshIndex});
 }
 function surfaceAt(x,y){
  const hit=hitArea({clientX:x,clientY:y});if(!hit)return null;
  const normal=hit.face.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(hit.object.matrixWorld));
  if(normal.dot(camera.position.clone().sub(hit.point))<0)normal.negate();
  return {point:hit.point.toArray(),normal:normal.toArray(),meshIndex:meshes.indexOf(hit.object)};
 }
 let renderFrame=0,inViewport=true;const manipulator=createProjectorControls({scene,camera,element:renderer.domElement,orbit:controls,invalidate,onCursor:state=>cursor.transform(state),read:readState,onChange:transformState,surfaceAt,onTap:pickArtwork,onStamp,onEnd:()=>{
 if(objectMode){onObjectChange?.(objectPose());return}
 project();onTransform?.({anchor:printAnchor?structuredClone(printAnchor):null,placement:{...placement},interactive:false})}});
 function invalidate(){if(renderFrame||!inViewport||document.hidden)return;renderFrame=requestAnimationFrame(draw)}
 function draw(){renderFrame=0;if(document.hidden||!inViewport)return;manipulator.flush();const moving=controls.update();camera.updateMatrixWorld();manipulator.sync();renderer.render(scene,camera);if(moving)invalidate()}
 function resize(){const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();invalidate()}new ResizeObserver(resize).observe(host);
 new IntersectionObserver(([entry])=>{inViewport=entry.isIntersecting;if(inViewport)invalidate()},{rootMargin:'100px'}).observe(host);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)invalidate()});resize();lighting();
 return {
 setObjectPose,objectPose,
 setObjectMode(value){manipulator.enable(false);objectMode=value;moveArea=false;controls.enabled=true;manipulator.enable(value)},
 stamp(){manipulator.flush();const images=baker.stamp(activeProjection,meshes);project();return images},
 async restoreInk(images){await baker.restore(images,meshes);project()},
 setLocked(value){locked=value;manipulator.sync();invalidate()},getMapping(){return mapping},setMapping(value){mapping=value==='project'?'project':'wrap';project()},resetSurfaces(){baker.reset();for(const data of Object.values(surfaces))data.texture?.dispose();surfaces={};for(const s of stacks.keys())releaseStack(s);texture=null;side='front';printAnchor=null;areaSize=null;mapping='wrap';project()},setNavigation(mode){controls.mouseButtons.LEFT=mode==='pan'?T.MOUSE.PAN:mode==='zoom'?T.MOUSE.DOLLY:T.MOUSE.ROTATE;controls.touches.ONE=mode==='pan'?T.TOUCH.PAN:T.TOUCH.ROTATE;cursor.navigation(mode)},setProduct:loadProduct,setColor(color){if(tint===color)return;invalidate();tint=color;meshes.filter(m=>m.userData.tintable).forEach(m=>m.material.color.set(color))},activateLayer,setLayers,setArtwork(canvas){releaseStack(side);texture?.dispose();if(!canvas){texture=null;project();return}const copy=document.createElement('canvas');copy.width=canvas.width;copy.height=canvas.height;copy.getContext('2d').drawImage(canvas,0,0);texture=new T.CanvasTexture(copy);texture.colorSpace=T.SRGBColorSpace;project()},
 place(p){if(Object.entries(p).every(([key,value])=>placement[key]===value))return;placement={...placement,...p};project()},setSide(s,keepView=false){surfaces[side]={texture,placement:{...placement},anchor:printAnchor,size:areaSize,mapping};side=s;pickHits=[];pickLayer=0;printAnchor=surfaces[s]?.anchor||null;areaSize=surfaces[s]?.size||null;mapping=surfaces[s]?.mapping||'wrap';texture=surfaces[s]?.texture||null;placement={...(surfaces[s]?.placement||{x:0,y:0,w:specs[id].w,h:specs[id].h,angle:0})};if(!keepView)view(s);project()},setGuides(v){if(guides===v)return;guides=v;project()},view,setPrintAnchor(value){printAnchor=normaliseAnchor(value);if(!value){pickHits=[];pickLayer=0;if(areaSize&&specs[id].shape==='wrap')areaSize=normaliseArea(areaSize)}project()},setPrintAreaSize(value){areaSize=value?normaliseArea(value):null;if(printAnchor&&!printAnchor.free&&specs[id].shape==='wrap'){const margin=Math.max(0,(110-effectiveSpec().maxH)/2)*unit;printAnchor.point[1]=T.MathUtils.clamp(printAnchor.point[1],-margin,margin)}project();return {w:effectiveSpec().maxW,h:effectiveSpec().maxH}},getSurfaceSpec(){return effectiveSpec()},getPrintAreaSize(){return {w:effectiveSpec().maxW,h:effectiveSpec().maxH}},getPrintAnchor(){return printAnchor?structuredClone(printAnchor):null},setMoveArea(value,free=false){moveArea=!!value;freePick=free;if(moveArea)manipulator.enable(false);controls.enabled=!moveArea;cursor.picking(moveArea);if(!moveArea)finishArea()},
 setFreeTransform(value){objectMode=false;moveArea=false;cursor.picking(false);controls.enabled=true;manipulator.enable(value);if(value)enableFree();else project()},getProjectorState(){const frame=projectorFrame();if(!frame)return null;const e=new T.Euler().setFromQuaternion(new T.Quaternion(...frame.quaternion));return {x:frame.point[0]/unit,y:frame.point[1]/unit,z:frame.point[2]/unit,rx:T.MathUtils.radToDeg(e.x),ry:T.MathUtils.radToDeg(e.y),rz:T.MathUtils.radToDeg(e.z)}},setProjectorPose(value){enableFree();const frame=projectorFrame(),e=new T.Euler().setFromQuaternion(new T.Quaternion(...frame.quaternion));for(const [i,key] of ['x','y','z'].entries())if(Number.isFinite(value[key]))frame.point[i]=T.MathUtils.clamp(value[key]*unit,-9,9);for(const key of ['x','y','z'])if(Number.isFinite(value['r'+key]))e[key]=T.MathUtils.degToRad(value['r'+key]);frame.quaternion=new T.Quaternion().setFromEuler(e).toArray();applyProjector(frame)},setTransformMode(value){manipulator.mode(value)},setTransformSpace(value){manipulator.space(value)},setTransformSnap(value){manipulator.snap(value,unit)},setPickLayer(value){pickLayer=Math.max(0,Math.floor(Number(value)||0));freePick=true;if(pickHits.length)applyArea(pickHits[Math.min(pickLayer,pickHits.length-1)])},getPickInfo(){return {count:pickHits.length,index:Math.min(pickLayer,Math.max(0,pickHits.length-1))}},setProjectorOptions(value){enableFree();printAnchor=normaliseAnchor({...printAnchor,...value});project();onPrintAnchor?.(structuredClone(printAnchor))},
 orbit(az,el){const radius=camera.position.distanceTo(controls.target);const phi=T.MathUtils.degToRad(90-el),theta=T.MathUtils.degToRad(az);camera.position.setFromSphericalCoords(radius,phi,theta).add(controls.target);controls.update()},restoreCamera(position,target){if(Array.isArray(target)&&target.length===3&&target.every(v=>Number.isFinite(v)&&Math.abs(v)<1000))controls.target.fromArray(target);else controls.target.set(0,0,0);const v=new T.Vector3(...position).sub(controls.target);if(v.length()<.01)return;v.setLength(T.MathUtils.clamp(v.length(),4,13));camera.position.copy(v.add(controls.target));controls.update()},zoom(delta){const offset=camera.position.clone().sub(controls.target),distance=delta===0?7.5:T.MathUtils.clamp(offset.length()+delta,4,13);if(delta===0)controls.target.set(0,0,0);camera.position.copy(offset.setLength(distance).add(controls.target));controls.update()},
 focusDesign(){if(printAnchor?.free){camera.position.copy(rig.localToWorld(new T.Vector3(...printAnchor.point)).addScaledVector(new T.Vector3(...printAnchor.normal).applyQuaternion(rig.quaternion),7.5));controls.update()}else if(specs[id].shape==='wrap'){const a=specs[id].start+specs[id].arc*(.5+placement.x/specs[id].maxW);camera.position.set(Math.sin(a)*7.5,.2,Math.cos(a)*7.5);controls.update()}else view(side)},settings(next){settings={...settings,...next};lighting()},async capture({width=1600,ratio=1,transparent=false}={}){const oldSize=renderer.getSize(new T.Vector2()),oldRatio=renderer.getPixelRatio(),oldAspect=camera.aspect,oldBG=scene.background,oldGuides=guide.visible,oldShadow=shadow.visible,restoreManipulator=manipulator.hide();try{exportQuality=true;project();guide.visible=false;if(transparent){scene.background=null;shadow.visible=false}renderer.setPixelRatio(1);renderer.setSize(width,Math.round(width/ratio),false);camera.aspect=ratio;camera.updateProjectionMatrix();renderer.render(scene,camera);return await new Promise(r=>renderer.domElement.toBlob(r,'image/png'))}finally{renderer.setPixelRatio(oldRatio);renderer.setSize(oldSize.x,oldSize.y,false);camera.aspect=oldAspect;camera.updateProjectionMatrix();scene.background=oldBG;guide.visible=oldGuides;shadow.visible=oldShadow;restoreManipulator();exportQuality=false;project();invalidate()}},getState(){return {product:id,color:tint,side,placement:{...placement},scene:{...settings},camera:{position:camera.position.toArray(),target:controls.target.toArray()}}}
 };
}
