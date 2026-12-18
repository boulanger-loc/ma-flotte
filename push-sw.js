/* No offline cache, no user data, no network interception. */
self.addEventListener('push',event=>{
  let d={};try{d=event.data?.json()||{};}catch{}
  const body=typeof d.body==='string'?d.body.slice(0,120):'Consultez votre tableau de bord.';
  event.waitUntil(self.registration.showNotification('Flotte Gérance TEST',{body,icon:'/push-icon-192.png',badge:'/push-icon-192.png',tag:typeof d.tag==='string'?d.tag.slice(0,64):'flotte-test'}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});const tab=tabs.find(c=>new URL(c.url).origin===self.location.origin);if(tab)return tab.focus();return self.clients.openWindow('/');})());
});
