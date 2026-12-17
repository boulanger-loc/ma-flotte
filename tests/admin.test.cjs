const {readFileSync}=require("node:fs");
const vm=require("node:vm");
const assert=require("node:assert/strict");
const html=readFileSync(__dirname+"/../index.html","utf8");
const code=html.slice(html.indexOf("let adminLoadSerial = 0;"),html.indexOf("// ============================================================================\n// 2.",html.indexOf("let adminLoadSerial = 0;")));
const admin={id:"a",email:"admin@example.invalid",is_active:true,is_admin:true,vehicle_count:0};
const target={id:"b",email:"loueur@example.invalid",is_active:true,is_admin:false,vehicle_count:2};
const otherAdmin={id:"c",email:"admin2@example.invalid",is_active:true,is_admin:true,vehicle_count:1};
function harness(){
 const nodes=new Map();
 for(const id of ["adminUsersTable","adminAuditTable","adminSearchInput","adminKpis"])nodes.set(id,{innerHTML:"",value:""});
 const rpcCalls=[],toasts=[],alerts=[];
 let confirmCalls=0, response=null;
 const c=vm.createContext({
  sb:{rpc:async(name,args)=>{
    rpcCalls.push({name,args});
    if(response)return response(name,args);
    if(name==="admin_overview")return{data:[admin,target,otherAdmin],error:null};
    if(name==="admin_recent_audit")return{data:[{created_at:"2026-01-01T10:00:00Z",actor_email:"<script>alert(1)</script>",target_email:"loueur@example.invalid",new_active:false}],error:null};
    if(name==="admin_set_active")return{data:true,error:null};
    throw Error("Unexpected RPC");
  }},
  document:{getElementById:id=>nodes.get(id)||null},
  confirm:()=>{confirmCalls++;return true;},showToast:s=>toasts.push(s),alert:s=>alerts.push(s),
 });
 vm.runInContext('let currentUser={id:"a"},isCurrentUserAdmin=true,syncState={uid:"a"},adminUsersCache=[];function isCurrentState(state){return state===syncState&&state.uid===currentUser?.id} function escapeHTML(str){return String(str||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\x27/g,"&#39;")}',c);
 vm.runInContext(code,c);
 return {c,nodes,rpcCalls,toasts,alerts,get confirmCalls(){return confirmCalls},setResponse:r=>response=r,run:s=>vm.runInContext(s,c)};
}
async function check(name,fn){await fn();console.log("PASS",name);}
(async()=>{
 await check("aperçu limité aux RPC et nombre de véhicules correct",async()=>{
  let h=harness();await h.run("loadAdminUsers()");assert.deepEqual(h.rpcCalls.map(x=>x.name),["admin_overview","admin_recent_audit"]);assert(h.nodes.get("adminUsersTable").innerHTML.includes("loueur@example.invalid"));assert(h.nodes.get("adminKpis").innerHTML.includes("Véhicules Cumulés"));
 });
 await check("journal échappé contre injection HTML",async()=>{
  let h=harness();await h.run("loadAdminUsers()");let t=h.nodes.get("adminAuditTable").innerHTML;assert(!t.includes("<script>"));assert(t.includes("&lt;script&gt;"));
 });
 await check("non administrateur et comptes protégés",async()=>{
  let h=harness();await h.run("loadAdminUsers()");await h.run('toggleUserActive("a",false)');await h.run('toggleUserActive("c",false)');assert.equal(h.confirmCalls,0);assert(!h.rpcCalls.some(x=>x.name==="admin_set_active"));h.run("isCurrentUserAdmin=false");await h.run("loadAdminUsers()");assert.equal(h.rpcCalls.length,2);
 });
 await check("activation confirmée, journal rafraîchi",async()=>{
  let h=harness();await h.run("loadAdminUsers()");await h.run('toggleUserActive("b",false)');let call=h.rpcCalls.find(x=>x.name==="admin_set_active");assert.equal(call.args.p_target,"b");assert.equal(call.args.p_active,false);assert.equal(call.args.p_expected_active,true);assert(h.toasts.some(x=>x.includes("journalisée")));assert.equal(h.rpcCalls.filter(x=>x.name==="admin_recent_audit").length,2);
 });
 await check("double clic ne répète pas la mutation",async()=>{
  let h=harness();await h.run("loadAdminUsers()");let release;h.setResponse(n=>n==="admin_set_active"?new Promise(r=>release=r):Promise.resolve({data:[],error:null}));let p=h.run('toggleUserActive("b",false)');await h.run('toggleUserActive("b",false)');assert.equal(h.rpcCalls.filter(x=>x.name==="admin_set_active").length,1);release({data:true,error:null});await p;
 });
 await check("erreur serveur : aucun succès annoncé",async()=>{
  let h=harness();await h.run("loadAdminUsers()");h.setResponse(n=>Promise.resolve(n==="admin_set_active"?{data:null,error:{message:"refusé"}}:{data:[],error:null}));await h.run('toggleUserActive("b",false)');assert.equal(h.toasts.length,0);assert.equal(h.alerts.length,1);
 });
 await check("réponse d'une ancienne session ignorée",async()=>{
  let h=harness();let release;h.setResponse(n=>n==="admin_overview"?new Promise(r=>release=r):Promise.resolve({data:[],error:null}));let p=h.run("loadAdminUsers()");h.run("syncState={uid:'autre'};isCurrentUserAdmin=false");release({data:[target],error:null});await p;assert(!h.nodes.get("adminUsersTable").innerHTML.includes("loueur@example.invalid"));
 });
})().catch(e=>{console.error(e);process.exit(1)});
