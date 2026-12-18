export const titles={confirmed:'Nouvelle réservation détectée',cancelled:'Annulation détectée',changed:'Modification de réservation',completed:'Fin de location signalée',adjustment:'Ajustement signalé',payout:'Virement annoncé',conflict:'Risque de double réservation',departure:'Départ dans les 2 heures',return:'Retour dans l’heure',maintenance:'Échéance d’entretien à vérifier',sync:'Synchronisation Gmail à vérifier',test:'Notification TEST'};
export function validSubscription(s){
  if(!s||typeof s.endpoint!=='string'||s.endpoint.length>2048)return false;
  try{
    const u=new URL(s.endpoint);
    const ok=u.hostname==='fcm.googleapis.com'||u.hostname==='web.push.apple.com'||u.hostname==='updates.push.services.mozilla.com';
    if(!ok||u.protocol!=='https:'||u.port||u.username||u.password||u.hash||u.search||u.pathname.length<5||!/^\/[A-Za-z0-9_./~:%+-]+$/.test(u.pathname))return false;
    if(u.hostname==='fcm.googleapis.com'&&!u.pathname.startsWith('/fcm/send/'))return false;
    if(u.hostname==='updates.push.services.mozilla.com'&&!u.pathname.startsWith('/wpush/'))return false;
    return /^[A-Za-z0-9_-]{87}$/.test(s.keys?.p256dh||'')&&/^[A-Za-z0-9_-]{22}$/.test(s.keys?.auth||'');
  }catch{return false;}
}
const time=x=>typeof x==='string'?Date.parse(x):NaN;
const dayFmt=new Intl.DateTimeFormat('fr-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'});
function day(now){const p=Object.fromEntries(dayFmt.formatToParts(new Date(now)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;}
function plusMonths(d,m){if(!/^20\d\d-\d\d-\d\d$/.test(d)||!Number.isInteger(m)||m<1||m>240)return '';const [y,mo,j]=d.split('-').map(Number),x=new Date(Date.UTC(y,mo-1+m,1));x.setUTCDate(Math.min(j,new Date(Date.UTC(x.getUTCFullYear(),x.getUTCMonth()+1,0)).getUTCDate()));return x.toISOString().slice(0,10);}
const int=n=>n!==null&&n!==''&&Number.isInteger(Number(n))&&Number(n)>=0?Number(n):null;
export function computeEvents(data,mail,health,now,since){
  const events=[],add=(kind,key)=>events.push({kind,key:JSON.stringify([kind,key])});
  for(const e of mail||[])if(Object.hasOwn(titles,e.kind)&&['confirmed','cancelled','changed','completed','adjustment','payout'].includes(e.kind)&&time(e.inserted_at)>=since&&time(e.inserted_at)<=now)add(e.kind,e.message_key);
  const known=new Set((data?.vehicles||[]).map(v=>v.id));
  const rows=(data?.reservations||[]).filter(r=>r.status==='confirmed'&&known.has(r.vehicleId)&&['turo','getaround'].includes(r.platform)&&time(r.end)>now&&time(r.start)<time(r.end)).slice(0,500);
  for(const r of rows){
    if(time(r.start)>now&&time(r.start)-now<=7200000)add('departure',[r.id,r.start]);
    if(time(r.start)<=now&&time(r.end)-now<=3600000)add('return',[r.id,r.end]);
  }
  for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
    const a=rows[i],b=rows[j];if(a.vehicleId===b.vehicleId&&a.platform!==b.platform&&time(a.start)<time(b.end)&&time(b.start)<time(a.end))add('conflict',[[a.id,a.start,a.end],[b.id,b.start,b.end]].sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
  }
  const today=day(now);
  for(const v of (data?.vehicles||[]).slice(0,100))for(const r of (v.alertesConfig||[]).slice(0,100)){
    if(!r.id)continue;
    const due=r.echeanceDate||plusMonths(r.derniereDate,Number(r.intervalleMois));
    if(/^20\d\d-\d\d-\d\d$/.test(due)){
      const left=(time(due)-time(today))/86400000,t=left<=0?0:left<=7?7:left<=30?30:null;
      if(t!==null)add('maintenance',[v.id,r.id,'date',due,t]);
    }
    const last=int(r.dernierKm),interval=int(r.intervalleKm),reading=int(v.maintenanceOdometer?.km);
    if(last!==null&&interval>0&&reading!==null&&/^20\d\d-\d\d-\d\d$/.test(v.maintenanceOdometer?.date||'')&&v.maintenanceOdometer.date<=today){
      const target=last+interval,left=target-reading,t=left<=0?0:left<=500?500:left<=1000?1000:null;
      if(t!==null)add('maintenance',[v.id,r.id,'km',target,t]);
    }
  }
  if(health?.last_success_at&&now-time(health.last_success_at)>600000)add('sync',health.last_success_at);
  return [...new Map(events.map(e=>[e.key,e])).values()].slice(0,1000);
}
