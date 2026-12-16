import * as T from 'three';

// The live mesh, the picking ray and the UV bake share one projection frame.
export function planarProjection(point,orientation,size,placement,unit,map,circle){
 const inverse=new T.Matrix4().makeRotationFromEuler(orientation).setPosition(point).invert();
 const angle=placement.angle*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
 const offset=new T.Vector2(placement.x*unit,placement.y*unit);
 const dimensions=new T.Vector2(placement.w*unit,placement.h*unit);
 return {
  uniforms:{artwork:{value:map},inverseFrame:{value:inverse},volume:{value:size},offset:{value:offset},
   dimensions:{value:dimensions},cs:{value:new T.Vector2(c,s)},circle:{value:circle}},
  uv(world){
   const p=world.clone().applyMatrix4(inverse);
   if(Math.abs(p.z)>size.z/2||Math.abs(p.x)>size.x/2||Math.abs(p.y)>size.y/2||
    circle&&Math.hypot(p.x,p.y)>size.x/2)return [-1,-1];
   const x=p.x-offset.x,y=p.y-offset.y;
   return [.5+(c*x+s*y)/dimensions.x,.5+(c*y-s*x)/dimensions.y];
  },
  fragmentShader:`uniform sampler2D artwork;uniform mat4 inverseFrame;uniform vec3 volume;
   uniform vec2 offset,dimensions,cs;uniform bool circle;varying vec3 surfacePosition;
   void main(){
    vec3 p=(inverseFrame*vec4(surfacePosition,1.)).xyz;
    if(any(greaterThan(abs(p),volume*.5))||(circle&&length(p.xy)>volume.x*.5))discard;
    vec2 v=p.xy-offset;
    vec2 tex=.5+vec2(dot(cs,v),dot(vec2(-cs.y,cs.x),v))/dimensions;
    if(any(lessThan(tex,vec2(0)))||any(greaterThan(tex,vec2(1))))discard;
    gl_FragColor=texture2D(artwork,tex);
    if(gl_FragColor.a<.001)discard;
    #include <colorspace_fragment>
   }`
 };
}
export function planarMaterial(projection){
 return new T.ShaderMaterial({uniforms:projection.uniforms,// Skip only surfaces facing clearly away, so folds and sides stay covered.
  fragmentShader:projection.fragmentShader.replace('void main(){','void main(){if((mat3(inverseFrame)*normalize(cross(dFdx(surfacePosition),dFdy(surfacePosition)))).z<-.2)discard;'),
  vertexShader:'varying vec3 surfacePosition;void main(){surfacePosition=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4});
}
