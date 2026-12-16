// Unrolls a print across the mesh (discrete exponential map): UVs follow distance along the fabric.
import * as T from 'three';
const graphs=new WeakMap(),Z=new T.Vector3(0,0,1);

function buildGraph(meshes){
 const box=new T.Box3();
 for(const m of meshes){m.geometry.computeBoundingBox();box.union(m.geometry.boundingBox)}
 const extent=box.getSize(new T.Vector3()).length(),tol=extent*1e-4,gap=extent*.006;
 const P=[],N=[],near=[],maps=[],cells=new Map(),uses=new Map();
 const key=(p,s,x=0,y=0,z=0)=>(Math.floor(p.x/s)+x)+','+(Math.floor(p.y/s)+y)+','+(Math.floor(p.z/s)+z);
 const link=(a,b)=>{if(a!==b){near[a].add(b);near[b].add(a)}};
 for(const {geometry:g} of meshes){
  if(!g.attributes.normal)g.computeVertexNormals();
  const pos=g.attributes.position,map=new Int32Array(pos.count);
  for(let i=0;i<pos.count;i++){
   const p=new T.Vector3().fromBufferAttribute(pos,i),n=new T.Vector3().fromBufferAttribute(g.attributes.normal,i).normalize(),k=key(p,tol);
   // Weld duplicate seam vertices, but never join the inner and outer layers.
   let id=cells.get(k)?.find(j=>N[j].dot(n)>0);
   if(id===undefined){id=P.push(p)-1;N.push(n);near.push(new Set());if(!cells.has(k))cells.set(k,[]);cells.get(k).push(id)}
   map[i]=id;
  }
  const index=g.index,count=index?index.count:pos.count;
  for(let i=0;i<count;i+=3){
   const t=[0,1,2].map(j=>map[index?index.getX(i+j):i+j]);
   for(let j=0;j<3;j++){const a=t[j],b=t[(j+1)%3];link(a,b);const e=a<b?a+':'+b:b+':'+a;uses.set(e,(uses.get(e)||0)+1)}
  }
  maps.push(map);
 }
 // Bridge small gaps between separately modelled panels.
 const open=new Set(),grid=new Map();
 for(const [e,n] of uses)if(n===1)e.split(':').forEach(i=>open.add(+i));
 for(const i of open){const k=key(P[i],gap);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(i)}
 for(const i of open)for(let x=-1;x<2;x++)for(let y=-1;y<2;y++)for(let z=-1;z<2;z++)
  for(const j of grid.get(key(P[i],gap,x,y,z))||[])if(P[i].distanceTo(P[j])<gap&&N[i].dot(N[j])>.5)link(i,j);
 return {P,N,near,maps};
}

/** Returns one [u,v,valid] array per mesh, in model units from the anchor. */
export function unwrap(meshes,point,orientation,radius,back){
 let graph=graphs.get(meshes[0].geometry);
 if(!graph)graphs.set(meshes[0].geometry,graph=buildGraph(meshes));
 const {P,N,near,maps}=graph;
 const facing=new T.Quaternion().setFromEuler(orientation),forward=Z.clone().applyQuaternion(facing);
 let seed=-1,best=Infinity;
 P.forEach((p,i)=>{const d=p.distanceToSquared(point);if(d<best&&N[i].dot(forward)>0){best=d;seed=i}});
 if(seed<0)return maps.map(m=>new Float32Array(m.length*3));
 // Upright direction on any surface, plus the roll chosen with the gizmo.
 const base=new T.Vector3(0,0,back?-1:1);
 const upright=n=>new T.Vector3(0,1,0).applyQuaternion(new T.Quaternion().setFromUnitVectors(base,n));
 const up=new T.Vector3(0,1,0).applyQuaternion(facing),from=upright(forward);
 const roll=Math.atan2(forward.dot(from.clone().cross(up)),from.dot(up));
 const n0=N[seed],Y=upright(n0).applyAxisAngle(n0,roll),X=Y.clone().cross(n0).normalize();
 const uv=new Array(P.length),dist=new Float64Array(P.length).fill(Infinity),done=new Uint8Array(P.length),heap=[];
 const push=(d,i)=>{let c=heap.push([d,i])-1;while(c){const up=(c-1)>>1;if(heap[up][0]<=d)break;heap[c]=heap[up];c=up}heap[c]=[d,i]};
 const pop=()=>{const top=heap[0],last=heap.pop();if(heap.length){let c=0;for(;;){let k=2*c+1;if(k>=heap.length)break;if(k+1<heap.length&&heap[k+1][0]<heap[k][0])k++;if(heap[k][0]>=last[0])break;heap[c]=heap[k];c=k}heap[c]=last}return top};
 const q=new T.Quaternion(),e=new T.Vector3();
 // Lay an edge flat in the tangent plane at u without changing its length.
 const step=(u,v)=>{e.subVectors(P[v],P[u]);const length=e.length();e.addScaledVector(N[u],-e.dot(N[u])).setLength(length).applyQuaternion(q.setFromUnitVectors(N[u],n0));return [e.dot(X),e.dot(Y)]};
 const offset=P[seed].clone().sub(point);
 dist[seed]=0;push(0,seed);
 while(heap.length){
  const [d,v]=pop();if(done[v])continue;
  if(v===seed)uv[v]=[offset.dot(X),offset.dot(Y)];
  else{
   let x=0,y=0,w=0;
   for(const u of near[v])if(done[u]){const s=step(u,v),k=1/(P[u].distanceTo(P[v])+1e-9);x+=(uv[u][0]+s[0])*k;y+=(uv[u][1]+s[1])*k;w+=k}
   uv[v]=[x/w,y/w];
  }
  done[v]=1;
  if(d>radius)continue;
  for(const u of near[v]){const next=d+P[v].distanceTo(P[u]);if(!done[u]&&next<dist[u]){dist[u]=next;push(next,u)}}
 }
 return maps.map(map=>{const out=new Float32Array(map.length*3);map.forEach((id,i)=>{if(done[id])out.set([uv[id][0],uv[id][1],1],i*3)});return out});
}

export function unwrapMaterial(){
 return new T.ShaderMaterial({
  uniforms:{artwork:{value:null},offset:{value:new T.Vector2()},dimensions:{value:new T.Vector2()},cs:{value:new T.Vector2()}},
  vertexShader:'attribute vec3 decalUV;varying vec3 d;void main(){d=decalUV;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`uniform sampler2D artwork;uniform vec2 offset,dimensions,cs;varying vec3 d;
   void main(){
    if(d.z<.999)discard;
    vec2 v=d.xy-offset,t=.5+vec2(dot(cs,v),dot(vec2(-cs.y,cs.x),v))/dimensions;
    if(any(lessThan(t,vec2(0)))||any(greaterThan(t,vec2(1))))discard;
    gl_FragColor=texture2D(artwork,t);
    if(gl_FragColor.a<.001)discard;
    #include <colorspace_fragment>
   }`,
  transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4});
}
