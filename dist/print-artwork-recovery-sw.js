// Browser recovery hint only. No fetch handler, Cache Storage, background
// order submission, payment replay, or stored credentials. A foreground tab
// still checks the authoritative paid state and obtains scoped upload access.
self.addEventListener('sync', event=>{
 if(event.tag!=='pressroom-paid-artwork-retry')return;
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window'});
  for(const client of windows){
   if(new URL(client.url).origin!==self.location.origin)continue;
   client.postMessage({type:'pressroom-check-paid-artwork'});
  }
 })());
});
