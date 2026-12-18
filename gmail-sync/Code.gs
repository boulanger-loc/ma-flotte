// Private Google Apps Script: no mailbox modification, no body transmitted.
const FLOTTE_URL='https://tlbgmbuywnmiuoukgogp.supabase.co/functions/v1/gmail-ingest-test';
const FLOTTE_QUERY='{from:automated@mail-eu.getaround.com from:noreply@mail.turo.com} -in:spam -in:trash';
function setupFlotte(){
  const p=PropertiesService.getScriptProperties();
  if(!/^[a-f0-9]{64}$/.test(p.getProperty('FLOTTE_TOKEN')||''))throw Error('Configurer FLOTTE_TOKEN dans les propriétés du script.');
  postFlotte({kind:'ping'});
  if(!p.getProperty('FLOTTE_CURSOR'))p.setProperty('FLOTTE_CURSOR',String(Math.floor(Date.now()/1000)));
  const old=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='checkFlotte');
  if(!old.length)ScriptApp.newTrigger('checkFlotte').timeBased().everyMinutes(1).create();
  checkFlotte();
}
function stopFlotte(){for(const t of ScriptApp.getProjectTriggers())if(t.getHandlerFunction()==='checkFlotte')ScriptApp.deleteTrigger(t);}
function postFlotte(payload){
  const token=PropertiesService.getScriptProperties().getProperty('FLOTTE_TOKEN');
  if(!token)throw Error('Token absent.');
  const r=UrlFetchApp.fetch(FLOTTE_URL,{method:'post',contentType:'application/json',headers:{'X-Flotte-Token':token},payload:JSON.stringify(payload),muteHttpExceptions:true,followRedirects:false});
  if(r.getResponseCode()!==200)throw Error('Réception Supabase indisponible : HTTP '+r.getResponseCode());
}
function decodeFlotteBody(data){
  // The advanced Gmail service may provide bytes or a base64url string.
  if(Array.isArray(data)){
    if(!data.every(x=>Number.isInteger(x)&&x>=-128&&x<=255))throw Error('Corps Gmail : tableau non valide.');
    return Utilities.newBlob(data.map(x=>x>127?x-256:x)).getDataAsString('UTF-8');
  }
  if(typeof data!=='string')throw Error('Corps Gmail : type non pris en charge ('+typeof data+').');
  const s=data.replace(/\s/g,'').replace(/-/g,'+').replace(/_/g,'/').replace(/=+$/,'');
  if(!/^[A-Za-z0-9+/]*$/.test(s)||s.length%4===1)throw Error('Corps Gmail : encodage base64 invalide (longueur '+s.length+').');
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bytes=[];let acc=0,bits=0;
  for(const c of s){acc=(acc<<6)|alphabet.indexOf(c);bits+=6;if(bits>=8){bits-=8;const b=(acc>>bits)&255;bytes.push(b>127?b-256:b);}}
  return Utilities.newBlob(bytes).getDataAsString('UTF-8');
}
function mailText(payload){
  if(!payload)return '';
  if(payload.mimeType==='text/plain'&&payload.body&&payload.body.data){return decodeFlotteBody(payload.body.data);}
  for(const part of payload.parts||[]){const result=mailText(part);if(result)return result;}
  return '';
}
function header(payload,name){return(payload.headers||[]).find(h=>h.name.toLowerCase()===name.toLowerCase())?.value||'';}
function checkFlotte(){
  const lock=LockService.getScriptLock();if(!lock.tryLock(100))return;
  const p=PropertiesService.getScriptProperties();
  try{
    const now=Math.floor(Date.now()/1000), start=Number(p.getProperty('FLOTTE_CURSOR'));
    if(!Number.isSafeInteger(start)||start<1)throw Error('Exécuter setupFlotte.');
    // Retry an entire bounded interval after any error; duplicates are rejected by the server.
    const end=Math.min(now,start+3600);
    if(end<start)return;
    const after=Math.max(1,start-180);let page, n=0;const limit=Date.now()+240000;
    do{
      const data=Gmail.Users.Messages.list('me',{q:FLOTTE_QUERY+' after:'+after+' before:'+(end+1),maxResults:100,pageToken:page});
      for(const row of data.messages||[]){
        if(Date.now()>limit)throw Error('Fenêtre trop volumineuse ; reprise nécessaire.');
        const msg=Gmail.Users.Messages.get('me',row.id,{format:'full'}), body=mailText(msg.payload);
        const received=new Date(Number(msg.internalDate)).toISOString();
        const event=extractEvent(header(msg.payload,'From'),header(msg.payload,'Subject'),body,received);
        if(!event)continue;
        // Hash message ID locally; no original Gmail ID nor complete email retained.
        event.message_key=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(msg.id),Utilities.Charset.UTF_8).map(x=>('0'+((x+256)%256).toString(16)).slice(-2)).join('');
        postFlotte(event);n++;
      }
      page=data.nextPageToken;
    }while(page);
    postFlotte({kind:'ping'});
    p.setProperty('FLOTTE_CURSOR',String(end));p.setProperty('FLOTTE_LAST_OK',new Date().toISOString());p.deleteProperty('FLOTTE_LAST_ERROR');
    console.log('Synchronisation OK, événements analysés : '+n);
  }catch(e){p.setProperty('FLOTTE_LAST_ERROR',new Date().toISOString());throw Error('Synchronisation interrompue ; curseur conservé.');}
  finally{lock.releaseLock();}
}
