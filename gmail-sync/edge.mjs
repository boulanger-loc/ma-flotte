// Configuration supplied at deployment: token hash and test owner only.
import {OWNER,TOKEN_HASH} from './config.ts';
const PLATFORMS=new Set(['getaround','turo']);
const KINDS=new Set(['confirmed','cancelled','changed','completed','adjustment','payout']);
const dateLocal=x=>x===null||typeof x==='string'&&/^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(x)&&Number.isFinite(Date.parse(x+'Z'))&&new Date(x+'Z').toISOString().slice(0,16)===x;
function validate(x){
  if(!x||typeof x!=='object'||Array.isArray(x))return false;
  const keys=['platform','kind','reference','plate','model','start','end','amount','received','message_key'];
  return Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))&&
    PLATFORMS.has(x.platform)&&KINDS.has(x.kind)&&
    (x.reference===null||typeof x.reference==='string'&&/^\d{3,20}$/.test(x.reference))&&
    (x.plate===null||typeof x.plate==='string'&&/^[A-Z]{2}\d{3}[A-Z]{2}$/.test(x.plate))&&
    (x.model===null||typeof x.model==='string'&&/^[\p{L}\p{N} .()/_-]{1,100}$/u.test(x.model))&&
    dateLocal(x.start)&&dateLocal(x.end)&&(!x.start||!x.end||x.start<x.end)&&
    (x.amount===null||Number.isSafeInteger(x.amount)&&Math.abs(x.amount)<=100000000)&&
    (!['confirmed','cancelled','changed','payout'].includes(x.kind)||x.amount===null||x.amount>=0)&&
    typeof x.received==='string'&&/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x.received)&&Number.isFinite(Date.parse(x.received))&&
    typeof x.message_key==='string'&&/^[a-f0-9]{64}$/.test(x.message_key);
}
async function auth(req){
  const token=req.headers.get('x-flotte-token')||'';
  if(!/^[a-f0-9]{64}$/.test(token))return false;
  const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),x=>x.toString(16).padStart(2,'0')).join('');
  let diff=0;for(let i=0;i<64;i++)diff|=actual.charCodeAt(i)^TOKEN_HASH.charCodeAt(i);return diff===0;
}
const response=(status)=>new Response(JSON.stringify({ok:status===200}),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
async function rest(path,method,body,prefer){
  const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const url=Deno.env.get('SUPABASE_URL');
  if(!key||!url)throw Error('missing environment');
  const r=await fetch(url+'/rest/v1/'+path,{method,headers:{apikey:key,authorization:'Bearer '+key,'content-type':'application/json',...(prefer?{prefer}:{})},...(body?{body:JSON.stringify(body)}:{})});
  if(!r.ok)throw Error('DB error');return r;
}
Deno.serve(async req=>{
  if(req.method!=='POST')return response(405);
  if(!await auth(req))return response(401);
  try{
    const reader=req.body?.getReader();if(!reader)return response(400);
    let bytes=0, chunks=[];while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>4096){await reader.cancel();return response(413);}chunks.push(value);}
    const full=new Uint8Array(bytes);let offset=0;for(const c of chunks){full.set(c,offset);offset+=c.length;}
    let x;try{x=JSON.parse(new TextDecoder().decode(full));}catch{return response(400);}
    const ping=x&&Object.keys(x).length===1&&x.kind==='ping';
    if(!ping&&!validate(x))return response(400);
    const active=await rest('profiles?select=id&id=eq.'+OWNER+'&is_active=eq.true','GET');
    if((await active.json()).length!==1)return response(403);
    if(ping){await rest('mail_sync_health?on_conflict=owner_id','POST',{owner_id:OWNER,last_success_at:new Date().toISOString()},'resolution=merge-duplicates,return=minimal');return response(200);}
    const row={owner_id:OWNER,message_key:x.message_key,platform:x.platform,kind:x.kind,reference:x.reference,plate:x.plate,model:x.model,start_local:x.start,end_local:x.end,amount_cents:x.amount,received_at:x.received};
    await rest('mail_sync_events?on_conflict=owner_id,message_key','POST',row,'resolution=ignore-duplicates,return=minimal');
    if(x.reference&&['confirmed','cancelled'].includes(x.kind)){
      await rest('booking_inbox?on_conflict=owner_id,platform,external_reference,event_status,start_local,end_local,gain_cents','POST',{owner_id:OWNER,platform:x.platform,external_reference:x.reference,event_status:x.kind,vehicle_plate:x.plate,vehicle_model:x.model,start_local:x.start,end_local:x.end,gain_cents:x.kind==='confirmed'?x.amount:null,received_at:x.received},'resolution=ignore-duplicates,return=minimal');
    }
    return response(200);
  }catch{return response(503);}
});
