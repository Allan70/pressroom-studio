import {validLayers,validDecoration} from '../dist/layers.js';
import {randomUUID,createHash} from 'node:crypto';
import {PRODUCTS} from '../dist/products.js';

const fail=(status,message)=>Object.assign(Error(message),{status});
const text=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.trim().length<=max;
const slugPattern=/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/;

export function createMarketplace(store){
 function validateShop(input,previous=null){
  if(!input||typeof input!=='object')throw fail(400,'Store details are required');
  const slug=String(input.slug||previous?.slug||'').trim().toLowerCase();
  if(!slugPattern.test(slug)||['api','admin','assets','studio','collection','checkout','shop'].includes(slug))throw fail(400,'Choose a valid store address');
  if(!text(input.name,80))throw fail(400,'Store name must be 1–80 characters');
  if(input.description!==undefined&&typeof input.description!=='string'||(input.description||'').length>500)throw fail(400,'Store description must be at most 500 characters');
  const status=input.status||previous?.status||'draft';
  if(!['draft','published','suspended'].includes(status))throw fail(400,'Invalid store status');
  const listings=input.listings??previous?.listings??[];
  if(!Array.isArray(listings)||listings.length>100)throw fail(400,'A store can have at most 100 listings');
  const shop={id:previous?.id||randomUUID(),slug,name:input.name.trim(),description:(input.description??previous?.description??'').trim(),status,createdAt:previous?.createdAt||Date.now(),updatedAt:Date.now(),listings:listings.map((listing,index)=>validateListing(listing,index))};
  if(JSON.stringify(shop).length>20_000_000)throw fail(413,'Store data is too large');
  return shop;
 }
 function validateListing(input,index){
  if(!input||typeof input!=='object')throw fail(400,'Listing details are required');
  const product=PRODUCTS.find(item=>item.id===input.productID);if(!product)throw fail(400,'Listing product is not available');
  if(!text(input.title,100))throw fail(400,'Listing title must be 1–100 characters');
  const design=input.design;if(!design||design.schema!=='pressroom-design-v1'||design.product!==product.id||!design.surfaces||typeof design.surfaces!=='object'||Array.isArray(design.surfaces))throw fail(400,'A saved Pressroom design for this product is required');
  if(!Object.values(design.surfaces).every(s=>s&&validDecoration(s.decoration)&&validLayers(s.layers)))throw fail(400,'Invalid layers');
  const serialized=JSON.stringify(design);if(serialized.length>16_000_000)throw fail(413,'Design file is too large');
  if(typeof input.preview!=='string'||!/^data:image\/png;base64,[a-z0-9+/=]+$/i.test(input.preview)||input.preview.length>2_000_000)throw fail(400,'A PNG mockup preview is required');
  const designRevision=createHash('sha256').update(serialized).digest('hex');
  if(!['draft','published','archived'].includes(input.status||'draft'))throw fail(400,'Invalid listing status');
  return {id:input.id||randomUUID(),title:input.title.trim(),description:typeof input.description==='string'?input.description.slice(0,500):'',productID:product.id,productTitle:product.title,designRevision,design:structuredClone(design),preview:input.preview,priceKES:product.price,status:input.status||'draft',position:Number.isInteger(input.position)?input.position:index,updatedAt:Date.now()};
 }
 return {
  upsert(input){const current=store.shopBySlug(String(input?.slug||'').trim().toLowerCase());const shop=validateShop(input,current);return store.saveShop(shop)},
  listAdmin(){return store.shops()},
  getPublic(slug){const shop=store.shopBySlug(slug);if(!shop||shop.status!=='published')return null;return {id:shop.id,slug:shop.slug,name:shop.name,description:shop.description,listings:shop.listings.filter(item=>item.status==='published').sort((a,b)=>a.position-b.position).map(({id,title,description,productID,productTitle,designRevision,preview,priceKES})=>({id,title,description,productID,productTitle,designRevision,preview,priceKES}))};},
  listPublic(){return store.shops().filter(shop=>shop.status==='published').map(({id,slug,name,description,listings})=>({id,slug,name,description,listings:listings.filter(item=>item.status==='published').length}));}
 };
}
