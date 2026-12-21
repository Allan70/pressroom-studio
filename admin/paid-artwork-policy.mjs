// Pass only the order returned by the existing server ownership check; never
// accept an order, payment flag, or receipt from the browser as evidence.
export function authorizePaidArtwork(ownedOrder,{orderID,bytes,expectedDesign}={}){
 if(!ownedOrder || ownedOrder.id!==orderID)return {allowed:false,status:404};
 // Once production starts, the accepted print package cannot be replaced.
 if(ownedOrder.status!=='paid'||!ownedOrder.payment?.at||!ownedOrder.payment?.receipt)
  return {allowed:false,status:409};
 const artwork=ownedOrder.artworkIntent;
 // A client must not switch from a plain-price order to printed merchandise.
 // Recompute actual design and price at intake before attaching the ZIP.
 if(!artwork||artwork.design!==expectedDesign||!Number.isSafeInteger(bytes)||bytes<1||
    !Number.isSafeInteger(artwork.maxBytes)||bytes>artwork.maxBytes||bytes>10*1024*1024)
  return {allowed:false,status:422};
 return {allowed:true,status:200};
}
