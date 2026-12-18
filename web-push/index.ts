import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import webpush from "npm:web-push@3.6.7";
import { validSubscription, computeEvents, titles } from "./rules.mjs";
const ORIGIN="https://flotte-gerance-pro-test.parteddune256.chatgpt.site";
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
const cors={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin","Cache-Control":"no-store"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,"0")).join("");
function same(a:string,b:string){if(a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
async function config(){
  const q=await db.from("push_test_config").select("vapid_public,vapid_private,cron_token,last_tick,last_cron_slot").eq("id",1).single();
  if(q.error||!q.data)throw Error("config");return q.data;
}
async function keys(){
  let c=await config();
  if(!c.vapid_public){
    const generated=webpush.generateVAPIDKeys();
    const res=await db.from("push_test_config").update({vapid_public:generated.publicKey,vapid_private:generated.privateKey}).eq("id",1).is("vapid_public",null);
    if(res.error)throw Error("config");c=await config();
  }
  if(!c.vapid_public||!c.vapid_private)throw Error("keys");return c;
}
async function active(uid:string){const q=await db.from("profiles").select("is_active").eq("id",uid).maybeSingle();return !q.error&&q.data?.is_active===true;}
async function send(device:any,kind:string,key:string,c:any){
  const eventKey=await hash(key);
  // Atomic reservation: concurrent cron/manual calls cannot send a duplicate event.
  const booking=await db.from("push_test_deliveries").insert({device_id:device.id,event_key:eventKey});
  if(booking.error){if(booking.error.code==="23505")return "duplicate";throw Error("delivery");}
  let status="failed";
  const subscription={endpoint:device.endpoint,keys:{p256dh:device.p256dh,auth:device.auth_key}};
  try{
    if(!validSubscription(subscription))throw Error("endpoint");
    const payload=JSON.stringify({title:"Flotte Gérance TEST",body:titles[kind as keyof typeof titles]||"Consultez le tableau de bord.",tag:eventKey.slice(0,32)});
    const details=webpush.generateRequestDetails(subscription,payload,{TTL:300,urgency:"normal",vapidDetails:{subject:ORIGIN,publicKey:c.vapid_public,privateKey:c.vapid_private}});
    // Exact allowlisted HTTPS origin, never follow redirects from endpoints.
    const headers=new Headers(details.headers as Record<string,string>);headers.delete("content-length");
    const response=await fetch(details.endpoint,{method:"POST",headers,body:details.body,redirect:"error",signal:AbortSignal.timeout(5000)});
    status=response.ok?"accepted":response.status===404||response.status===410?"expired":"failed";
    await response.body?.cancel();
  }catch{status="failed";}
  await db.from("push_test_deliveries").update({status}).eq("device_id",device.id).eq("event_key",eventKey);
  const changes:any={last_status:status};
  if(kind==="test"&&status==="accepted")changes.last_test_at=new Date().toISOString();
  if(status==="expired")changes.automatic_since=null;
  await db.from("push_test_devices").update(changes).eq("id",device.id);
  return status;
}
async function tick(c:any){
  const t=new Date().toISOString(),now=Date.now();
  // No devices enabled => no outbound notification. Bound each run.
  const list=await db.from("push_test_devices").select("*").not("automatic_since","is",null).order("created_at").limit(15);
  if(list.error)throw Error("devices");let sent=0,failed=0;
  if(list.data?.length&&c.vapid_public&&c.vapid_private){
    for(const device of list.data){
      if(!await active(device.owner_id))continue;
      const since=Math.max(Date.parse(device.automatic_since),now-86400000);
      const [fleet,mail,health]=await Promise.all([
        db.from("flotte_sync").select("data").eq("id",device.owner_id).maybeSingle(),
        db.from("mail_sync_events").select("message_key,kind,inserted_at").eq("owner_id",device.owner_id).gte("inserted_at",new Date(since).toISOString()).order("inserted_at").limit(100),
        db.from("mail_sync_health").select("last_success_at").eq("owner_id",device.owner_id).maybeSingle()
      ]);
      if(fleet.error||mail.error||health.error){failed++;continue;}
      let count=0;
      const candidates=await Promise.all(computeEvents(fleet.data?.data,mail.data,health.data,now,since).map(async event=>({...event,digest:await hash(event.key)})));
      const seen=new Set<string>();let lookupFailed=false;
      for(let i=0;i<candidates.length;i+=40){const q=await db.from("push_test_deliveries").select("event_key").eq("device_id",device.id).in("event_key",candidates.slice(i,i+40).map(e=>e.digest));if(q.error){lookupFailed=true;break;}for(const r of q.data||[])seen.add(r.event_key);}
      if(lookupFailed){failed++;continue;}
      for(const event of candidates.filter(e=>!seen.has(e.digest))){
        if(count>=2||sent+failed>=4)break;
        const result=await send(device,event.kind,event.key,c);
        if(result==="duplicate")continue;
        count++;if(result==="accepted")sent++;else failed++;
        if(result==="expired")break;
      }
    }
  }
  await db.from("push_test_config").update({last_tick:t}).eq("id",1);
  // Deduplication history has a finite retention; old events cannot be replayed via email window.
  // Keep the rows for persistent maintenance/conflict alerts to avoid repetitive alerts.
  return {sent,failed};
}
Deno.serve(async(req)=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(req.method!=="POST")return reply({error:"method"},405);
  const origin=req.headers.get("origin");if(origin&&origin!==ORIGIN)return reply({error:"origin"},403);
  const cron=req.headers.get("x-flotte-push-proof");
  try{
    if(cron){
      const [slotText,proof]=cron.split(":");const slot=Number(slotText),current=Math.floor(Date.now()/120000);
      if(!/^\d+$/.test(slotText)||!Number.isSafeInteger(slot)||slot<current-1||slot>current||!/^([a-f0-9]{64})$/.test(proof||""))return reply({error:"auth"},401);
      let c=await config();
      const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(c.cron_token),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
      const expected=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(slotText)))).map(x=>x.toString(16).padStart(2,"0")).join("");
      if(!same(proof,expected))return reply({error:"auth"},401);
      const claim=await db.from("push_test_config").update({last_cron_slot:slot}).eq("id",1).lt("last_cron_slot",slot).select("id").maybeSingle();
      if(claim.error)throw Error("claim");if(!claim.data)return reply({ok:true});
      if(!c.vapid_public)c=await keys();await tick(c);return reply({ok:true});
    }
    const auth=req.headers.get("authorization")||"";if(!auth.startsWith("Bearer "))return reply({error:"auth"},401);
    const u=await db.auth.getUser(auth.slice(7));const uid=u.data.user?.id;
    if(u.error||!uid||!await active(uid))return reply({error:"auth"},401);
    const text=await req.text();if(text.length>10000)return reply({error:"size"},413);
    let b:any;try{b=JSON.parse(text);}catch{return reply({error:"json"},400);}
    if(b.action==="config"){const c=await keys();return reply({publicKey:c.vapid_public,lastTick:c.last_tick});}
    if(b.action==="list"){
      const q=await db.from("push_test_devices").select("id,label,automatic_since,last_test_at,last_status").eq("owner_id",uid).order("created_at");
      if(q.error)throw Error("list");return reply({devices:q.data});
    }
    if(b.action==="register"){
      if(!validSubscription(b.subscription))return reply({error:"subscription"},400);
      const s=b.subscription,id=await hash(s.endpoint),label=String(b.label||"Téléphone").trim().slice(0,60)||"Téléphone";
      const existing=await db.from("push_test_devices").select("id,owner_id,p256dh,auth_key").eq("id",id).maybeSingle();
      if(existing.error)throw Error("device");
      if(existing.data&&existing.data.owner_id!==uid)return reply({error:"device_already_bound"},409);
      if(existing.data&&(existing.data.p256dh!==s.keys.p256dh||existing.data.auth_key!==s.keys.auth))return reply({error:"device_changed_revoke_first"},409);
      if(!existing.data){
        const n=await db.from("push_test_devices").select("id",{count:"exact",head:true}).eq("owner_id",uid);
        if(n.error||(n.count??0)>=5)return reply({error:"maximum_devices"},409);
        const q=await db.from("push_test_devices").insert({id,owner_id:uid,endpoint:s.endpoint,p256dh:s.keys.p256dh,auth_key:s.keys.auth,label});
        if(q.error)throw Error("register");
      }
      return reply({id});
    }
    if(!/^[a-f0-9]{64}$/.test(b.id||""))return reply({error:"device"},400);
    const q=await db.from("push_test_devices").select("*").eq("id",b.id).eq("owner_id",uid).maybeSingle();
    if(q.error||!q.data)return reply({error:"device"},404);
    const device=q.data;
    if(b.action==="revoke"){
      const r=await db.from("push_test_devices").delete().eq("id",device.id).eq("owner_id",uid);
      if(r.error)throw Error("revoke");return reply({ok:true});
    }
    if(b.action==="test"){
      const c=await keys(),status=await send(device,"test","test-"+Math.floor(Date.now()/60000),c);
      return reply({status});
    }
    if(b.action==="automatic"){
      if(b.enabled===true&&(!device.last_test_at||b.confirmed!==true))return reply({error:"confirm_test"},400);
      const r=await db.from("push_test_devices").update({automatic_since:b.enabled===true?(device.automatic_since||new Date().toISOString()):null}).eq("id",device.id).eq("owner_id",uid);
      if(r.error)throw Error("automatic");return reply({ok:true});
    }
    return reply({error:"action"},400);
  }catch{return reply({error:"server"},500);}
});
