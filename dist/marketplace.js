const apiBase=location.hostname==='pressroom.torviantech.com'?'https://pressroomapi.torviantech.com/api':'/api';
const stylesheet=document.createElement('link');stylesheet.rel='stylesheet';stylesheet.href='marketplace.css?v=foundation-1';document.head.append(stylesheet);
const escapeText=value=>String(value??'');
function node(tag,className,text){const el=document.createElement(tag);if(className)el.className=className;if(text!==undefined)el.textContent=text;return el}
function kes(value){return 'KSh '+Number(value).toLocaleString('en-KE')}
async function load(){
 const collection=document.getElementById('collection'),catalog=document.getElementById('catalog');if(!collection||!catalog)return;
 try{
  const configResponse=await fetch(apiBase+'/config',{signal:AbortSignal.timeout(8000)});if(!configResponse.ok)return;
  const config=await configResponse.json();if(config.marketplaceEnabled!==true)return;
  const response=await fetch(apiBase+'/shops',{signal:AbortSignal.timeout(8000)});if(!response.ok)return;
  const shops=await response.json();if(!Array.isArray(shops)||!shops.length)return;
  const section=node('section','creator-marketplace');section.setAttribute('aria-label','Creator storefronts');
  const heading=node('div','collection-head'),intro=node('div');intro.append(node('div','eyebrow','MADE BY OUR COMMUNITY'),node('h2','', 'Creator storefronts.'));heading.append(intro,node('p','', 'Independent designs, hosted by Pressroom.'));section.append(heading);
  const grid=node('div','creator-shops');grid.setAttribute('aria-live','polite');section.append(grid);const detail=node('div','creator-shop-detail');detail.hidden=true;section.append(detail);
  for(const shop of shops){const card=node('article','creator-shop-card');card.append(node('h3','',escapeText(shop.name)),node('p','',escapeText(shop.description)),node('small','',`${Number(shop.listings)||0} designs`));const button=node('a','secondary','Visit storefront ↗');button.href='#/shop/'+encodeURIComponent(shop.slug);card.append(button);grid.append(card)}
  catalog.after(section);
  const routeShop=()=>{const match=location.hash.match(/^#\/shop\/([a-z0-9-]{1,40})$/);if(match){const slug=decodeURIComponent(match[1]);setTimeout(()=>showShop(slug,detail),60)}else detail.hidden=true};
  window.addEventListener('hashchange',routeShop);routeShop();
 }catch{}
}
async function showShop(slug,host){
 host.hidden=false;host.replaceChildren(node('p','panel-help','Loading storefront…'));
 try{
  const response=await fetch(apiBase+'/shops/'+encodeURIComponent(slug),{signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('Store not found');const shop=await response.json();
  const heading=node('div','creator-shop-heading'),back=node('button','secondary','← All stores');back.type='button';back.onclick=()=>{host.hidden=true};heading.append(back,node('h3','',shop.name),node('p','',shop.description||''));host.replaceChildren(heading);
  const listings=node('div','creator-listings');
  for(const listing of shop.listings||[]){const item=node('article','creator-listing');const image=node('img');image.src=listing.preview||`assets/thumbs/${encodeURIComponent(listing.productID)}.webp`;image.alt=listing.title+' merchandise design';image.loading='lazy';item.append(image,node('h4','',listing.title),node('p','',listing.description||listing.productTitle),node('strong','',kes(listing.priceKES)));listings.append(item)}
  host.append(listings);
  const note=node('p','marketplace-status','Storefront preview. Creator checkout and order fulfillment will open after seller accounts, payouts and delivery are connected.');note.setAttribute('role','status');host.append(note);host.scrollIntoView({behavior:'smooth',block:'start'});
 }catch{host.replaceChildren(node('p','marketplace-status','This storefront could not be loaded. Please try again later.'))}
}
load();
