// Shared by the browser and the order server, so both charge the same amount.
export const PLAIN_TEE_KES=800;
const PLAIN_PRICED=['tee','tee-fitted'];
export function hasDesign(design){
 return Object.values(design?.surfaces||{}).some(s=>{
  if(!s)return false;
  if(s.decoration?.atlas?.length)return true;
  if(s.layers?.length)return s.layers.some(l=>l.visible!==false&&l.opacity!==0&&(l.mode==='art'?!!l.image:!!l.text?.trim()));
  if(s.layers)return false;
  return s.mode==='text'?!!s.text?.trim():!!s.image;
 });
}
export const unitPrice=(product,design)=>PLAIN_PRICED.includes(product.id)&&!hasDesign(design)?PLAIN_TEE_KES:product.price;
const ADULT=['S','M','L','XL','2XL'];
const TEE_SIZES=['NB','3M','6M','12M','18M','24M','XS',...ADULT,'3XL','4XL','5XL','6XL'];
export const ALL_SIZES=TEE_SIZES;
export const sizesFor=product=>PLAIN_PRICED.includes(product.id)?TEE_SIZES:ADULT;
