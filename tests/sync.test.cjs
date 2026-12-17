const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const html=readFileSync(__dirname+'/../index.html','utf8');
const code=html.slice(html.indexOf('async function verifyUserProfile(user)'),html.indexOf('// ============================================================================\n// 1B.',html.indexOf('async function verifyUserProfile(user)')));
function harness() {
  const local=new Map(), events={}, network={row:null,profile:{is_active:true,is_admin:false},writes:0,reads:0,profileError:null,readError:null,callbacks:{},delay:null,authCalls:0};
  const get=(k)=>local.has(k)?local.get(k):null;
  function query(table){
    let action='select',vals=null,filter={};
    async function run(){
      if(table==='profiles'){network.authCalls++;return {data:network.profile,error:network.profileError};}
      if(action==='select'){network.reads++;return {data:network.row?JSON.parse(JSON.stringify(network.row)):null,error:network.readError};}
      if(network.delay)await network.delay();
      if(action==='insert'&&network.row)return {data:null,error:{code:'23505'}};
      if(action==='update'&&(!network.row||filter.updated_at!==network.row.updated_at||filter.id!=='u1'))return {data:null,error:null};
      network.writes++;network.row={data:JSON.parse(JSON.stringify(vals.data)),updated_at:vals.updated_at};
      return {data:{updated_at:network.row.updated_at},error:null};
    }
    const q={select:()=>q,eq:(k,v)=>(filter[k]=v,q),is:(k,v)=>(filter[k]=v,q),insert:(v)=>(action='insert',vals=v,q),update:(v)=>(action='update',vals=v,q),maybeSingle:run,single:run};
    return q;
  }
  const sb={from:query,auth:{onAuthStateChange:fn=>network.authCallback=fn,signOut:async()=>({error:null})},removeChannel:async()=>{},channel:()=>{const c={on:(ev,filter,fn)=>(network.callbacks[filter.table]=fn,c),subscribe:()=>c};return c;}};
  let timer=0,queue=new Map();const doc={getElementById:()=>null};
  const c=vm.createContext({sb,network,document:doc,window:{addEventListener:(k,fn)=>events[k]=fn},localStorage:{getItem:get,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)},setTimeout:(fn)=>{queue.set(++timer,fn);return timer},clearTimeout:id=>queue.delete(id),confirm:()=>true,log:[],setCloudStatus:s=>c.log.push(s),showAuthModal:s=>c.log.push(s),showResetPasswordModal:()=>{},showToast:()=>{},showTab:()=>{},renderActiveView:()=>{},markAllDirty:()=>{},backupJSON:()=>{},loadAdminUsers:async()=>{}});
  vm.runInContext('let currentUser=null, isCurrentUserAdmin=false, adminUsersCache=[], realtimeChannel=null, activeTabId="dashboard", syncTimer=null, db={year:2026, vehicles:[], mensuel:{}}; function getStorageKey(){return "flotte_test_data_"+(currentUser?.id||"guest")}',c);
  vm.runInContext(html.slice(html.indexOf('const bookingZone ='),html.indexOf('let bookingWeekStart=')),c);
  vm.runInContext(code,c);
  return {c,network,local,queue,eval:s=>vm.runInContext(s,c),state:()=>vm.runInContext('syncState',c),data:()=>vm.runInContext('db',c),signIn:()=>vm.runInContext('handleAuthEvent("SIGNED_IN",{user:{id:"u1",email:"fictif@example.invalid"}})',c)};
}
const version='2026-01-01T10:00:00.000Z';
const make=(value)=>({year:2026,vehicles:[{id:"fictif",modele:value}],mensuel:{}});
async function check(name,fn){await fn();console.log('PASS',name);}
(async()=>{
 await check('connexion vérifiée et sauvegarde conditionnelle normale',async()=>{
   let h=harness();h.network.row={data:make('A'),updated_at:version};await h.signIn();assert(h.state().ready);h.eval('db.vehicles[0].modele="B";saveDB()');await h.eval('pushToCloud()');assert.equal(h.network.row.data.vehicles[0].modele,'B');assert.equal(h.state().pending,false);assert.equal(h.local.size,0);
 });
 await check('deux appareils : conflit sans écrasement',async()=>{
   let h=harness();h.network.row={data:make('A'),updated_at:version};await h.signIn();h.eval('db.vehicles[0].modele="B";saveDB()');h.network.row={data:make('C'),updated_at:'2026-01-02T10:00:00.000Z'};await h.eval('pushToCloud()');assert.equal(h.network.row.data.vehicles[0].modele,'C');assert(h.state().conflict);assert.equal(h.data().vehicles[0].modele,'B');assert(JSON.parse(h.local.get('flotte_test_data_u1:draft-v2')).conflict);
 });
 await check('brouillon concurrent réouvert et non renvoyé',async()=>{
   let h=harness();h.network.row={data:make('C'),updated_at:'2026-01-02T10:00:00.000Z'};h.local.set('flotte_test_data_u1:draft-v2',JSON.stringify({exists:true,version,conflict:true,data:make('B')}));await h.signIn();assert(h.state().conflict);await h.eval('pushToCloud()');assert.equal(h.network.writes,0);assert.equal(h.data().vehicles[0].modele,'B');
 });
 await check('première sauvegarde concurrente refusée',async()=>{
   let h=harness();await h.signIn();h.eval('db.vehicles.push({id:"fictif",modele:"B"});saveDB()');h.network.row={data:make('C'),updated_at:version};await h.eval('pushToCloud()');assert(h.state().conflict);assert.equal(h.network.row.data.vehicles[0].modele,'C');
 });
 await check('modification pendant une sauvegarde conservée',async()=>{
   let h=harness();h.network.row={data:make('A'),updated_at:version};await h.signIn();h.eval('db.vehicles[0].modele="B";saveDB()');let release,first=true;h.network.delay=()=>first?(first=false,new Promise(r=>release=r)):Promise.resolve();let pending=h.eval('pushToCloud()');h.eval('db.vehicles[0].modele="C";saveDB()');release();await pending;assert(h.state().pending);assert.equal(h.network.row.data.vehicles[0].modele,'B');await h.eval('pushToCloud()');assert.equal(h.network.row.data.vehicles[0].modele,'C');
 });
 await check('erreur réseau initiale conserve le brouillon',async()=>{
   let h=harness();let draft=JSON.stringify({exists:true,version,data:make('B')});h.local.set('flotte_test_data_u1:draft-v2',draft);h.network.readError={message:'offline'};await h.signIn();assert.equal(h.local.get('flotte_test_data_u1:draft-v2'),draft);assert.equal(h.state(),null);
 });
 await check('profil absent, erreur ou désactivé : accès fermé',async()=>{
   for (let profile of [null,{is_active:false,is_admin:true}]){let h=harness();h.network.profile=profile;await h.signIn();assert.equal(h.state(),null);assert.equal(h.network.reads,0)}
   let h=harness();h.network.profileError={message:'offline'};await h.signIn();assert.equal(h.state(),null);assert.equal(h.network.reads,0);
 });
 await check('callback auth synchrone et rafraîchissement ne réinitialise pas le brouillon',async()=>{
   let h=harness();h.network.row={data:make('A'),updated_at:version};let result=h.network.authCallback('SIGNED_IN',{user:{id:'u1'}});assert.equal(result,undefined);assert.equal(h.network.authCalls,0);await h.signIn();h.eval('db.vehicles[0].modele="B";saveDB()');await h.eval('handleAuthEvent("TOKEN_REFRESHED",{user:{id:"u1"}})');assert.equal(h.data().vehicles[0].modele,'B');assert(h.state().pending);
 });
 await check('mise à jour temps réel n’efface pas de brouillon',async()=>{
   let h=harness();h.network.row={data:make('A'),updated_at:version};await h.signIn();h.eval('db.vehicles[0].modele="B";saveDB()');h.network.row={data:make('C'),updated_at:'2026-01-02T10:00:00.000Z'};h.network.callbacks.flotte_sync({new:h.network.row});assert.equal(h.data().vehicles[0].modele,'B');
 });
 await check('planning : sauvegarde des réservations et lecture sur un second appareil',async()=>{
   let h=harness();h.network.row={data:make('A'),updated_at:version};await h.signIn();h.eval('db.reservations=[{id:"test",vehicleId:"fictif",vehicleLabel:"Clio",platform:"turo",status:"confirmed",start:"2026-12-17T09:00:00.000Z",end:"2026-12-17T10:00:00.000Z",reference:""}];saveDB()');await h.eval('pushToCloud()');assert.equal(h.network.row.data.reservations.length,1);let phone=harness();phone.network.row=h.network.row;await phone.signIn();assert.equal(phone.data().reservations[0].id,'test');
 });
 await check('planning : une réservation concurrente non synchronisée conserve le brouillon',async()=>{
   let h=harness();h.network.row={data:make('A'),updated_at:version};await h.signIn();h.eval('db.reservations=[{id:"local",vehicleId:"fictif",vehicleLabel:"Clio",platform:"getaround",status:"confirmed",start:"2026-12-17T09:00:00.000Z",end:"2026-12-17T10:00:00.000Z",reference:""}];saveDB()');h.network.row={data:{...make('A'),reservations:[{...h.data().reservations[0],id:"remote"}]},updated_at:'2026-12-17T08:01:00.000Z'};await h.eval('pushToCloud()');assert(h.state().conflict);assert.equal(h.network.row.data.reservations[0].id,'remote');assert.equal(JSON.parse(h.local.get('flotte_test_data_u1:draft-v2')).data.reservations[0].id,'local');
 });
 await check('ancienne copie locale traitée comme conflit',async()=>{
   let h=harness();h.network.row={data:make('A'),updated_at:version};h.local.set('flotte_test_data_u1',JSON.stringify(make('X')));await h.signIn();assert(h.state().conflict);assert.equal(h.data().vehicles[0].modele,'X');assert.equal(h.network.writes,0);
 });
})().catch(e=>{console.error(e);process.exit(1)});
