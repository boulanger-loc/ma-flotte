/* Flotte Gérance TEST — opt-in per browser, no notification data in browser storage. */
let pushCtx=null,pushBusy=false,pushEpoch=0;
const pushEl=id=>document.getElementById(id);
function pushReset(){pushEpoch++;pushCtx=null;pushBusy=false;const local=pushEl('pushLocalStatus');if(local)local.textContent='';const p=pushEl('pushPanel');if(p)p.hidden=true;pushEl('pushDeviceList')?.replaceChildren();}
function pushValid(c){return !!c&&pushCtx===c&&isCurrentState(c.state)&&c.state.ready;}
function pushMsg(t){const el=pushEl('pushMessage');if(el)el.textContent=t;}
async function pushCall(c,payload){
  if(!pushValid(c))throw Error('Session expirée.');
  const {data,error}=await sb.auth.getSession();if(error||!data.session||data.session.user.id!==c.state.uid||!pushValid(c))throw Error('Session expirée.');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);let r;
  try{r=await fetch(SUPABASE_URL+'/functions/v1/push-test',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+data.session.access_token,'apikey':SUPABASE_KEY},body:JSON.stringify(payload),cache:'no-store',signal:controller.signal});}finally{clearTimeout(timer);}
  const x=await r.json();if(!pushValid(c))throw Error('Session expirée.');
  if(!r.ok){const msgs={device_already_bound:'Cet abonnement appartient à un autre compte. Désactivez-le depuis ce compte avant de recommencer.',maximum_devices:'Limite de 5 appareils atteinte.',device_changed_revoke_first:'Supprimez cet appareil de la liste puis réactivez-le.',subscription:'Abonnement non reconnu par le serveur.',confirm_test:'Envoyez et confirmez d’abord la notification TEST.'};throw Error(msgs[x.error]||'Service de notifications indisponible ('+r.status+').');}return x;
}
function pushKey(s){const x=atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4));return Uint8Array.from(x,c=>c.charCodeAt(0));}
async function pushId(sub){if(!sub)return null;return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sub.endpoint)))).map(n=>n.toString(16).padStart(2,'0')).join('');}
function pushPermission(c){return c.supported?Notification.permission:'unsupported';}
function pushStatus(c){
  if(!c.supported)return 'Notifications indisponibles ici. Sur Android, ouvrez le site dans Chrome ; sur iPhone, ouvrez son icône installée depuis Safari.';
  const device=(c.devices||[]).find(d=>d.id===c.currentId);
  if(device?.last_status==='expired')return 'Abonnement expiré : cliquez sur Réinitialiser cet appareil, puis activez-le de nouveau.';
  if(pushPermission(c)==='denied')return 'Notifications bloquées : autorisez-les dans les réglages du site et du téléphone, puis actualisez.';
  if(!device)return 'Cet appareil n’est pas inscrit. Activez les notifications et acceptez la demande du navigateur.';
  if(device.automatic_since)return 'Alertes automatiques actives sur cet appareil.';
  if(device.last_test_at)return 'Si vous avez reçu le test, confirmez sa réception pour activer les alertes automatiques.';
  return 'Envoyez un test puis confirmez uniquement après réception.';
}
// Local diagnostic: displays a notification on this browser only, without Supabase or FCM.
function pushLocalInfo(c){
  const permission={granted:'Autorisée',denied:'Bloquée',default:'Non demandée',unsupported:'Non compatible'}[pushPermission(c)]||'Inconnue';
  const standalone=window.matchMedia?.('(display-mode: standalone)').matches||navigator.standalone===true;
  return 'Autorisation du site : '+permission+' · '+(standalone?'Application installée':'Navigateur');
}
function pushLocalMessage(c,message){if(pushValid(c)&&pushEl('pushLocalStatus'))pushEl('pushLocalStatus').textContent=message;}
function pushShowLocal(reg){
  return reg.showNotification('Flotte Gérance TEST — test local',{body:'Notification créée directement sur cet appareil, sans serveur.',icon:'/push-icon-192.png',badge:'/push-icon-192.png',tag:'flotte-local-diagnostic',renotify:true});
}
async function pushLocalTest(){
  const c=pushCtx;
  if(!pushValid(c)||c.localBusy)return;
  c.localBusy=true;pushRender(c);
  try{
    if(!c.supported)throw Error('Ce navigateur ne prend pas en charge les notifications. Ouvrez Chrome sur Android.');
    let permission=Notification.permission;
    if(permission==='default')permission=await Notification.requestPermission();
    if(permission!=='granted')throw Error('Autorisation refusée. Vérifiez les paramètres de notifications du site et du téléphone.');
    pushLocalMessage(c,'Création de la notification locale…');
    if(!c.reg?.active){
      const reg=await navigator.serviceWorker.register('/push-sw.js',{scope:'/'});
      if(reg.scope!==location.origin+'/')throw Error('Service worker incorrect.');
      c.reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Service worker non prêt.')),8000))]);
    }
    if(!pushValid(c))return;
    if(typeof c.reg.showNotification!=='function')throw Error('Affichage local non compatible.');
    await pushShowLocal(c.reg);
    pushLocalMessage(c,'Test local accepté par le navigateur. Regardez dans le volet de notifications du téléphone. S’il est absent, vérifiez les autorisations Android pour Chrome et Flotte TEST.');
  }catch(e){pushLocalMessage(c,'Test local impossible : '+(e.message||'erreur du navigateur'));}
  finally{c.localBusy=false;if(pushValid(c))pushRender(c);}
}
function pushRender(c){
  if(!pushValid(c))return;
  const p=pushEl('pushPanel');p.hidden=false;
  const localButton=pushEl('pushLocalTest'),localInfo=pushEl('pushLocalInfo');
  if(localButton)localButton.disabled=!!c.localBusy;
  if(localInfo)localInfo.textContent=pushLocalInfo(c);
  const list=pushEl('pushDeviceList'),current=c.currentId,devices=c.devices||[],thisDevice=devices.find(d=>d.id===current);
  pushEl('pushEnable').disabled=pushBusy||!c.reg||!c.publicKey||!c.supported||!!thisDevice||pushPermission(c)==='denied';
  pushEl('pushTest').disabled=pushBusy||!thisDevice||thisDevice.last_status==='expired'||pushPermission(c)==='denied';
  pushEl('pushLabel').disabled=pushBusy||!!thisDevice;
  const button=pushEl('pushEnable');button.textContent=pushBusy?'Veuillez patienter…':thisDevice?.last_status==='expired'?'Abonnement expiré':thisDevice?'Cet appareil est inscrit':'Activer sur cet appareil';
  const emp=pushEl('pushService');emp.textContent=c.lastTick?'Dernière vérification serveur : '+new Date(c.lastTick).toLocaleString('fr-FR',{timeZone:'Europe/Paris'}):'Vérification serveur en attente.';
  list.replaceChildren();
  if(!devices.length){const p=document.createElement('p');p.className='pro-note';p.textContent='Aucun appareil inscrit.';list.append(p);}
  for(const d of devices){
    const row=document.createElement('div');row.className='push-device';
    const body=document.createElement('div'),strong=document.createElement('strong'),meta=document.createElement('p');
    strong.textContent=d.label+(d.id===current?' · Cet appareil':'');
    const status={accepted:'Envoi accepté par le service push',failed:'Dernier envoi échoué',expired:'Abonnement expiré',registered:'En attente du test'};
    meta.textContent=(d.automatic_since?'Alertes automatiques actives':'Alertes automatiques en pause')+' · '+(status[d.last_status]||'État inconnu');meta.className='pro-note';body.append(strong,meta);row.append(body);
    const actions=document.createElement('div');actions.className='push-actions';
    if(d.id===current&&d.last_test_at&&!d.automatic_since&&d.last_status!=='expired'&&pushPermission(c)!=='denied'){
      const b=document.createElement('button');b.type='button';b.className='btn btn-primary';b.textContent='Test reçu : activer les alertes';b.dataset.action='push-auto-on';b.dataset.pushId=d.id;b.disabled=pushBusy;actions.append(b);
    }
    if(d.automatic_since){const b=document.createElement('button');b.type='button';b.className='btn btn-outline';b.textContent='Mettre en pause';b.dataset.action='push-auto-off';b.dataset.pushId=d.id;b.disabled=pushBusy;actions.append(b);}
    const b=document.createElement('button');b.type='button';b.className='btn btn-outline';b.textContent=d.last_status==='expired'?(d.id===current?'Réinitialiser cet appareil':'Retirer l’abonnement expiré'):'Désinscrire';b.dataset.action='push-revoke';b.dataset.pushId=d.id;b.disabled=pushBusy;actions.append(b);row.append(actions);list.append(row);
  }
}
async function pushPanelRefresh(force=false){
  const state=syncState;if(!sb||!isCurrentState(state)||!state.ready){pushReset();return;}
  if(pushCtx?.state!==state){pushReset();pushCtx={state,devices:[],last:0,supported:!!(window.isSecureContext&&'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window),reg:null,publicKey:null};}
  const c=pushCtx;if(pushBusy||(!force&&Date.now()-c.last<30000))return;
  pushBusy=true;pushRender(c);
  try{
    if(!c.supported){pushMsg(pushStatus(c));return;}
    if(force||!c.reg)pushMsg('Vérification des notifications en cours…');
    const conf=await pushCall(c,{action:'config'});c.publicKey=conf.publicKey;c.lastTick=conf.lastTick;
    if(!c.reg){const reg=await navigator.serviceWorker.register('/push-sw.js',{scope:'/'});if(reg.scope!==location.origin+'/')throw Error('Portée du service worker incorrecte.');
      c.reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Service worker non prêt.')),8000))]);}
    c.sub=await c.reg.pushManager.getSubscription();c.currentId=await pushId(c.sub);
    c.devices=(await pushCall(c,{action:'list'})).devices;
    pushMsg(pushStatus(c));
  }catch(e){if(pushValid(c))pushMsg(e.message||'Impossible de préparer les notifications.');}
  finally{if(pushValid(c)){pushBusy=false;c.last=Date.now();pushRender(c);}}
}
async function pushAction(action,id){
  const c=pushCtx;if(!pushValid(c)){pushMsg('Connectez-vous puis actualisez les notifications.');return;}if(pushBusy){pushMsg('Une vérification est en cours. Patientez quelques secondes.');return;}
  pushBusy=true;pushRender(c);
  try{
    if(action==='push-enable'){
      if(!c.reg||!c.publicKey)throw Error('Notifications non prêtes. Cliquez sur Actualiser.');
      if(pushPermission(c)==='denied')throw Error('Notifications bloquées. Autorisez-les dans les réglages du navigateur.');
      // Subscribe from the real button gesture; browser owns permission prompt.
      let sub=c.sub;
      if(!sub)sub=await c.reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:pushKey(c.publicKey)});
      if(!pushValid(c))return;
      const label=pushEl('pushLabel').value.trim()||'Téléphone';
      const x=await pushCall(c,{action:'register',subscription:sub.toJSON(),label});c.sub=sub;c.currentId=x.id;
      pushMsg('Appareil inscrit. Envoyez une notification TEST.');
    }else if(action==='push-test'){
      if(c.devices.find(d=>d.id===c.currentId)?.last_status==='expired')throw Error('Réinitialisez cet appareil avant de renvoyer un test.');
      const x=await pushCall(c,{action:'test',id:c.currentId});
      pushMsg(x.status==='accepted'?'Envoi accepté. Vérifiez la notification sur le téléphone.':x.status==='duplicate'?'Un test a déjà été tenté cette minute. Attendez une minute.':'Le test a échoué ou l’abonnement a expiré.');
    }else if(action==='push-revoke'){
      if(!confirm('Désinscrire cet appareil des notifications TEST ?'))return;
      await pushCall(c,{action:'revoke',id});
      if(id===c.currentId){const sub=await c.reg?.pushManager.getSubscription();if(sub)await sub.unsubscribe();c.currentId=null;c.sub=null;}
      pushMsg('Appareil désinscrit. Pour le réactiver, cliquez sur Activer sur cet appareil.');
    }else if(action==='push-auto-on'){
      if(c.devices.find(d=>d.id===id)?.last_status==='expired')throw Error('Réinitialisez cet appareil et recevez un nouveau test.');
      if(!confirm('Confirmez-vous avoir reçu la notification TEST sur cet appareil ?'))return;
      await pushCall(c,{action:'automatic',id,enabled:true,confirmed:true});pushMsg('Alertes automatiques activées sur cet appareil.');
    }else if(action==='push-auto-off'){
      await pushCall(c,{action:'automatic',id,enabled:false});pushMsg('Alertes automatiques mises en pause.');
    }
    if(pushValid(c))c.devices=(await pushCall(c,{action:'list'})).devices;
  }catch(e){if(pushValid(c))pushMsg(e.message||'Action impossible.');}
  finally{if(pushValid(c)){pushBusy=false;pushRender(c);}}
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-action^="push-"]');if(!b)return;if(b.dataset.action==='push-local-test')void pushLocalTest();else if(b.dataset.action==='push-refresh')void pushPanelRefresh(true);else void pushAction(b.dataset.action,b.dataset.pushId);});
setInterval(()=>{if(activeTabId==='dashboard'&&!document.hidden)void pushPanelRefresh();},30000);
void pushPanelRefresh();
