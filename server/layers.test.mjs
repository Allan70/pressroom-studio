import test from 'node:test';
import assert from 'node:assert/strict';
function input(){return {customer:{name:'Test Customer',email:'test@example.test',phone:'0712345678'},fulfilment:{method:'delivery_quote',city:'Nairobi',destination:'Test address'},packaging:{preference:'standard',notes:''},approvedDesign:true,items:[{productID:'tee',quantity:1,color:'#ffffff',size:'M',preview:'data:image/png;base64,aGVsbG8=',design:{schema:'pressroom-design-v1',product:'tee',surfaces:{front:{mode:'text',text:'Test',placement:{x:0,y:0,w:100,h:100,angle:0}}}}}]}}
test('order retains original artwork, text and layer order and rejects malformed layers',async()=>{
 const {validateOrder}=await import('./commerce.mjs');
 const request=input(),surface=request.items[0].design.surfaces.front;
 const base={visible:true,name:'Title',mode:'text',ink:'#223344',text:'Test',x:2,y:-5,zoom:70,opacity:90,rotation:4};
 surface.layers=[{...base,name:'Logo',mode:'art',text:'',filename:'logo.png',image:'data:image/png;base64,aGVsbG8='},base];
 const order=validateOrder(request);
 assert.deepEqual(order.items[0].design.surfaces.front.layers,surface.layers);
 surface.layers[0].image='https://example.com/logo.png';
 assert.throws(()=>validateOrder(request),/layers/);
});

test('preview paints visible layers bottom to top with individual transforms',async()=>{
 const {paintLayers}=await import('../dist/layers.js');
 const calls=[];
 const ctx={save(){},restore(){},translate(x,y){this.center=[x,y]},rotate(){},scale(){},
  drawImage(img){calls.push([img.name,this.globalAlpha,this.center])}};
 const layer={visible:true,opacity:50,x:25,y:0,zoom:100,rotation:0,bitmap:{width:40,height:80,name:'logo'}};
 paintLayers({getContext:()=>ctx},[layer,{...layer,visible:false},{...layer,bitmap:null,text:'Title',opacity:100,x:0}],{w:100,h:50},
  (c,text)=>{calls.push([text,c.globalAlpha,c.center]);return {overflow:false}});
 assert.deepEqual(calls,[['logo',.5,[1536,512]],['Title',1,[1024,512]]]);
});

test('order keeps each layer’s own placement and rejects invalid layer sizes',async()=>{
 const {validateOrder}=await import('./commerce.mjs');
 const request=input(),surface=request.items[0].design.surfaces.front;
 const base={visible:true,name:'Title',mode:'text',ink:'#223344',text:'Test',x:0,y:0,zoom:100,opacity:100,rotation:0};
 surface.layers=[
  {...base,placement:{x:-35,y:60,w:90,h:35,angle:0},mapping:'wrap',anchor:null},
  {...base,name:'Logo',mode:'art',text:'',filename:'logo.png',image:'data:image/png;base64,aGVsbG8=',
   placement:{x:0,y:0,w:22,h:44,angle:-15},mapping:'project',anchor:{point:[0,1,0],normal:[0,0,1]}}
 ];
 const saved=validateOrder(request).items[0].design.surfaces.front.layers;
 assert.deepEqual(saved,surface.layers);
 surface.layers[1].placement.w=-5;
 assert.throws(()=>validateOrder(request),/layers/);
});
