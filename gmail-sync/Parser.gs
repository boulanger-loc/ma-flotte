function bookingGainValid(c){return Number.isSafeInteger(c)&&c>=0&&c<=100000000;}
function bookingGainInput(value){
  const v=String(value??'').trim();
  if(!v)return null;
  if(!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.]\d{1,2})?$/.test(v))throw new Error('Gain invalide : indiquez uniquement un montant positif en euros (2 décimales maximum).');
  const [whole,dec='']=v.replace(/[ \u00a0\u202f]/g,'').split(/[,.]/);
  const c=Number(whole)*100+Number(dec.padEnd(2,'0'));
  if(!bookingGainValid(c))throw new Error('Gain hors limites.');
  return c;
}
function bookingUTC(value){
  if(!/^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(value))throw Error('date');
  const n=Date.parse(value+'Z');
  const matches=[1,2].map(h=>new Date(n-h*3600000)).filter(d=>Number.isFinite(d.getTime())&&Utilities.formatDate(d,'Europe/Paris',"yyyy-MM-dd'T'HH:mm")===value);
  if(matches.length!==1)throw Error('date');return matches[0].toISOString();
}
function mailFold(s){return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[’‘]/g,"'");}
function mailPlate(s){return String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');}
function mailUnique(values){const v=[...new Set(values.filter(Boolean))];return v.length===1?v[0]:'';}
function mailDate(value, frenchNumeric=false){
  let s=mailFold(value).replace(/[\u00a0\u202f]/g,' ').replace(/\s+/g,' ').trim();
  s=s.replace(/(\b\d{1,2}\/\d{1,2}\/20\d{2})(\d{1,2}:\d{2}\b)/g,'$1 $2');
  // Refuser tout fuseau explicite distinct : le formulaire utilise l'heure de Paris.
  if(/(?:\b(?:utc|gmt|cet|cest|est|pst|edt|pdt)\b|[+-]\d{2}:\d{2}|\dZ\b)/i.test(s))return '';
  let y,m,d,hh,mm,ampm,match;
  const clock='(?:t|[ ,]+(?:a |at )?)(\\d{1,2})(?::|h)(\\d{2})(?:\\s*(am|pm))?';
  match=s.match(new RegExp('(?:^|\\b)(20\\d{2})[-/](\\d{1,2})[-/](\\d{1,2})'+clock+'(?:\\b|$)','i'));
  if(match){[,y,m,d,hh,mm,ampm]=match;}
  else {
    match=s.match(new RegExp('(?:^|\\b)(\\d{1,2})[/.\\-](\\d{1,2})[/.\\-](20\\d{2})'+clock+'(?:\\b|$)','i'));
    if(match){[,d,m,y,hh,mm,ampm]=match;if(!frenchNumeric&&Number(d)<=12&&Number(m)<=12)return '';}
    else {
      const months={janvier:1,janv:1,january:1,jan:1,fevrier:2,fevr:2,fev:2,february:2,feb:2,mars:3,march:3,mar:3,avril:4,avr:4,april:4,apr:4,mai:5,may:5,juin:6,june:6,jun:6,juillet:7,juil:7,july:7,jul:7,aout:8,august:8,aug:8,septembre:9,sept:9,september:9,sep:9,octobre:10,october:10,oct:10,novembre:11,november:11,nov:11,decembre:12,dec:12,december:12};
      match=s.match(new RegExp('(?:^|\\b)(\\d{1,2})\\s+([a-z]+)\\.?\\s+(20\\d{2})'+clock+'(?:\\b|$)','i'));
      if(match){[,d,m,y,hh,mm,ampm]=match;m=months[m];}
      else {match=s.match(new RegExp('(?:^|\\b)([a-z]+)\\.?\\s+(\\d{1,2}),?\\s+(20\\d{2})'+clock+'(?:\\b|$)','i'));if(!match)return '';[,m,d,y,hh,mm,ampm]=match;m=months[m];}
    }
  }
  if(!m)return '';
  let H=Number(hh);if(ampm){if(H<1||H>12)return '';H=H%12+(ampm==='pm'?12:0);}
  if(H>23||Number(mm)>59)return '';
  const p=n=>String(n).padStart(2,'0');const local=`${y}-${p(m)}-${p(d)}T${p(H)}:${p(mm)}`;
  try{bookingUTC(local);return local;}catch{return '';}
}
function mailFields(lines,pattern){
  const matches=[];
  for(let i=0;i<lines.length;i++){
    const folded=mailFold(lines[i]);const m=folded.match(pattern);if(!m)continue;
    // Une ligne libellée peut contenir sa valeur ou l'avoir juste en dessous (pas plus loin).
    let value=m[1]?.trim()||'';if(value&&folded.length===lines[i].length)value=lines[i].slice(folded.length-m[1].length).trim();if(!value&&i+1<lines.length)value=lines[i+1].trim();
    if(value)matches.push(value);
  }
  return matches;
}
function mailVisibleText(raw){
  // Un copier-coller peut contenir des tableaux Markdown ou des sauts HTML : on n'exécute jamais ce contenu.
  return String(raw||'').replace(/<br\s*\/?\s*>/gi,'\n').replace(/!?\[([^\]\n]*)\]\(https?:\/\/[^)\n]*\)/gi,'$1').replace(/https?:\/\/[^\s)\]]+/gi,' ').replace(/\|/g,'\n').replace(/\*\*/g,'').replace(/&nbsp;|&#x20;|&#160;/gi,' ');
}
function parseBookingEmailGain(lines,platform,status){
  if(!platform||status!=='confirmed')return null;
  const values=[];
  // Only explicit host earnings, never price, deposit, or passenger payment.
  const label=/^(?:revenus(?: (?:prevus|estimes|hote))?|gains (?:prevus|estimes|hote)|vos gains|your (?:estimated )?earnings|earnings)\s*[:\-]?\s*(.*)$/i;
  const sentence=/(?:vous gagnerez|vous recevrez|you(?:'ll| will) earn)\s+(.+)$/i;
  const money=/^(?:€\s*|EUR\s*)?((?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[,.]\d{1,2})?)\s*(?:€|EUR)?\s*\.?$/i;
  const add=raw=>{const x=String(raw||'').trim();if(!/(?:€|\bEUR\b)/i.test(x))return;const m=x.match(money);if(!m)return;try{const c=bookingGainInput(m[1]);if(c!==null)values.push(c);}catch{}};
  for(let i=0;i<lines.length;i++){
    const l=mailFold(lines[i]).trim(),a=l.match(label),b=l.match(sentence);
    if(a)add(a[1]||lines[i+1]);
    if(b)add(b[1]);
  }
  return values.length&&new Set(values).size===1?values[0]:null;
}
function parseBookingEmail(raw,vehicles,subject=''){
  const original=String(subject||'').slice(0,500)+'\n'+String(raw||'').slice(0,60000),text=mailVisibleText(original),lines=text.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!/^[\s-]+$/.test(x)),folded=mailFold(text),allFolded=mailFold(original);
  const platforms=[];if(/\bgetaround\b/i.test(allFolded))platforms.push('getaround');if(/\bturo\b/i.test(allFolded))platforms.push('turo');
  const platform=mailUnique(platforms);
  const statuses=[];for(const line of lines.slice(0,18)){
    const l=mailFold(line);if(/(?:reservation|location|voyage|trajet|trip|booking)\s+(?:(?:a ete|est|has been|is)\s+)?(?:annul[eé]e?|cancell?ed)\b|\bannulation\s+(?:de (?:votre |la |une )?)?(?:reservation|location|voyage)\b|\b(?:trip|booking)\s+cancellation\b/.test(l)||platform==='turo'&&/^le voyage de .+ est annule\b/.test(l))statuses.push('cancelled');
    else if(/(?:reservation|location|voyage|trajet|trip|booking)\s+(?:(?:a ete|est|has been|is)\s+)?confirm(?:ee?|ed)\b|\bconfirmation\s+(?:de (?:votre |la |une )?)?(?:reservation|location|voyage)\b|\b(?:trip|booking)\s+confirmation\b/.test(l)||platform==='turo'&&(/^(?:le voyage de .+ est reserve|voyage reserve)\b/.test(l)))statuses.push('confirmed');
  }
  const status=mailUnique(statuses);
  const startValues=mailFields(lines,/^(?:date et heure de )?(?:debut(?: de (?:la )?(?:location|reservation|voyage)| du voyage)?|depart|prise en charge|pick[ -]?up(?: date(?: and time)?)?|start(?: date(?: and time)?)?|trip start)\s*(?::|\s+-|$)\s*(.*)$/);
  const endValues=mailFields(lines,/^(?:date et heure de )?(?:fin(?: de (?:la )?(?:location|reservation|voyage)| du voyage)?|retour|restitution|drop[ -]?off(?: date(?: and time)?)?|end(?: date(?: and time)?)?|trip end)\s*(?::|\s+-|$)\s*(.*)$/);
  const frenchNumeric=/\b(?:debut|depart|retour|restitution|immatriculation|reservation confirmee|location confirmee|voyage reserve)\b/.test(folded);
  const periodStarts=[],periodEnds=[],modelHints=[],plateHints=[];
  for(const line of lines){
    // Turo : phrase confirmant la période complète, avec année et nom du véhicule.
    if(platform==='turo'){
      const m=line.match(/\bdans votre (.{1,100}?) est réservé du (.+?) au (.+?)(?:\.$|$)/i);
      if(m){modelHints.push(m[1].trim());periodStarts.push(m[2]);periodEnds.push(m[3]);}
    }
    // Getaround : l'objet de la confirmation contient la période complète, y compris les années.
    if(platform==='getaround'){
      const m=line.match(/^(?:objet\s*:\s*)?(.{1,100}?)\s*\(([A-Z]{2}[- ]?\d{3}[- ]?[A-Z]{2})\)\s*:\s*location confirmée du (.+?) au (.+)$/i);
      if(m){modelHints.push(m[1].trim());plateHints.push(mailPlate(m[2]));periodStarts.push(m[3]);periodEnds.push(m[4]);}
    }
  }
  // Un corps Getaround seul contient souvent les jours/mois sans année avec deux labels « start ».
  // Les éléments incomplets ne doivent ni inventer ni contredire l'année fournie par l'objet.
  const resolveDate=(labels,periods)=>{
    const parsedLabels=labels.map(x=>mailDate(x,frenchNumeric)).filter(Boolean),parsedPeriods=periods.map(x=>mailDate(x,true)).filter(Boolean);
    if(periods.length&&parsedPeriods.length!==periods.length)return '';
    if(periods.length)return mailUnique([...parsedPeriods,...parsedLabels]);
    return labels.length&&parsedLabels.length===labels.length?mailUnique(parsedLabels):'';
  };
  const start=resolveDate(startValues,periodStarts),end=resolveDate(endValues,periodEnds);
  const refs=mailFields(lines,/^(?:(?:numero|n[°oº]|reference|ref\.?|identifiant)\s*(?:de (?:la )?(?:reservation|location|voyage))?|(?:reservation|booking|trip|rental)\s*(?:number|id|reference|n[°oº]|#))\s*[:#-]?\s*(.*)$/).map(x=>x.trim()).filter(x=>/^[a-z0-9][a-z0-9_-]{2,63}$/i.test(x));
  // Uniquement les chemins de référence des plateformes reconnues. Aucun lien n'est ouvert.
  const linkPattern=platform==='getaround'?/https:\/\/(?:fr\.|www\.)?getaround\.com\/dashboard\/rentals\/(\d+)(?=[/?#\s)\]]|$)/gi:platform==='turo'?/https:\/\/(?:www\.)?turo\.com\/reservation\/(\d+)(?=[/?#\s)\]]|$)/gi:null;
  if(linkPattern)for(const m of original.matchAll(linkPattern))refs.push(m[1]);
  const reference=refs.length&&new Set(refs.map(x=>x.toLowerCase())).size===1?refs[0]:'';
  const plates=mailFields(lines,/^(?:immatriculation|plaque(?: d'immatriculation)?|licen[cs]e plate|registration number)\s*[:#-]?\s*(.*)$/).map(mailPlate).filter(x=>/^[A-Z0-9]{5,10}$/.test(x));
  // Dans les e-mails Getaround la plaque figure aussi à côté du véhicule, sans libellé.
  if(platform==='getaround')for(const m of text.matchAll(/\b[A-Z]{2}[- ]?\d{3}[- ]?[A-Z]{2}\b/g))plateHints.push(mailPlate(m[0]));
  plates.push(...plateHints);const plate=mailUnique(plates);const matches=plate?vehicles.filter(v=>mailPlate(v.immat)===plate):[];
  const labeledModels=mailFields(lines,/^(?:vehicule|vehicle|voiture|car|modele|model)\s*[:#-]?\s*(.*)$/);
  const models=[...modelHints,...labeledModels].map(v=>mailFold(v).trim());const model=mailUnique(models);const modelMatches=!plates.length&&model?vehicles.filter(v=>mailFold(v.modele).trim()===model):[];
  const vehicleId=matches.length===1?matches[0].id:modelMatches.length===1?modelMatches[0].id:'';
  const vehicleHint=plate||mailUnique(modelHints)||mailUnique(labeledModels)||'';
  const noYearDates=platform==='getaround'?lines.filter(x=>/^(?:lun|mar|mer|jeu|ven|sam|dim)\.?\s+\d{1,2}\s+[a-zéû.]+\s+à\s+\d{1,2}:\d{2}$/i.test(x)):[];
  const warnings=[];
  if(!platform)warnings.push('Plateforme à confirmer');if(!status)warnings.push('Statut à confirmer');if(!vehicleId)warnings.push('Véhicule à sélectionner');if(!start)warnings.push('Début à compléter');if(!end)warnings.push('Fin à compléter');if(!reference)warnings.push('Référence non reconnue (recommandée pour éviter les doublons)');
  if(platform==='getaround'&&(!start||!end)&&noYearDates.length)warnings.push('Le corps Getaround ne donne pas l’année. Ajoute l’objet du message ou complète les dates manuellement.');
  if(start&&end&&start>=end)warnings.push('Les horaires semblent inversés : vérifier les deux dates');
  const gainCents=parseBookingEmailGain(lines,platform,status);
  if(status==='confirmed'&&gainCents===null)warnings.push('Gain annoncé absent ou ambigu — à compléter');
  return {platform,status,vehicleId,vehicleHint,start,end,reference,warnings,gainCents};
}
function exactSender(value){
  const s=String(value||'').trim().toLowerCase();
  const m=s.match(/^(?:[^<>\r\n]*<([^<>\r\n]+)>|([^<>\s]+))$/);
  const a=m&&(m[1]||m[2]);
  return a==='automated@mail-eu.getaround.com'?'getaround':a==='noreply@mail.turo.com'?'turo':'';
}
function parseEuro(s){
  const m=String(s).trim().match(/^([+-]?)\s*(\d+(?:[ \u00a0\u202f]\d{3})*)(?:[,.](\d{2}))\s*(?:€|EUR)\.?$/i);
  if(!m)return null;const n=Number(m[2].replace(/\s/g,''))*100+Number(m[3]);return Number.isSafeInteger(n)&&n<=100000000?(m[1]==='-'?-n:n):null;
}
function extractEvent(sender,subject,body,received){
  const platform=exactSender(sender);if(!platform)return null;
  const s=mailFold(subject), t=String(body||'').slice(0,60000), lines=t.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const raw=subject+'\n'+t, p=parseBookingEmail(platform+'\n'+t,[],subject);
  const ids=[];const path=platform==='getaround'?/https:\/\/(?:fr\.|www\.)?getaround\.com\/dashboard\/rentals\/(\d+)(?=[/?#\s)>]|$)/gi:/https:\/\/(?:www\.)?turo\.com\/reservation\/(\d+)(?=[/?#\s)>]|$)/gi;
  for(const match of raw.matchAll(path))ids.push(match[1]);
  if(p.reference&&/^\d{3,20}$/.test(p.reference))ids.push(p.reference);
  const sr=s.match(/\blocation\s+#?(\d{3,20})\b/);if(sr)ids.push(sr[1]);
  const ref=mailUnique(ids)||null;
  const plate=mailUnique((raw.match(/\b[A-Z]{2}[- ]?\d{3}[- ]?[A-Z]{2}\b/g)||[]).map(mailPlate))||null;
  const model=!plate&&p.vehicleHint&&/^[\p{L}\p{N} .()/_-]{1,100}$/u.test(p.vehicleHint)?p.vehicleHint:null;
  const event={platform,reference:ref,plate,model,start:p.start||null,end:p.end||null,amount:null,received};
  if(event.start&&event.end&&event.start>=event.end){event.start=null;event.end=null;}
  if(platform==='getaround'&&/^virement de .* effectue$/.test(s)){
    const m=subject.match(/^Virement de (.+) effectué$/i);event.kind='payout';event.reference=null;event.plate=null;event.model=null;event.start=null;event.end=null;event.amount=m?parseEuro(m[1]):null;return event;
  }
  if(platform==='getaround'&&/^prix de votre location ajuste/.test(s)){
    // Only a unique signed adjustment before the settlement summary, even when
    // the amount follows a description or percentage in the same table cell.
    // The refund/payment summary is not a second transaction.
    const amounts=[];
    for(const line of lines){
      if(/^(?:montant (?:rembourse|verse|facture|preleve)|total (?:rembourse|verse|facture|preleve)|remboursement (?:au|du)|vous (?:recevrez|serez rembourse))/i.test(mailFold(line)))break;
      const m=line.match(/(?:^|\s)([+-]\s*\d+(?:[ \u00a0\u202f]\d{3})*[,.]\d{2}\s*(?:€|EUR)\.?)$/i);
      if(m){const cents=parseEuro(m[1]);if(cents!==null)amounts.push(cents);}
    }
    event.kind='adjustment';event.amount=amounts.length===1?amounts[0]:null;return event;
  }
  if(platform==='getaround'&&(/^location\s+#?\d+\s+terminee\b/.test(s)||[s,...lines.slice(0,8).map(mailFold)].some(x=>/^la location de .+ est terminee[.!]?$/.test(x)))){event.kind='completed';return event;}
  if(/\b(?:prolongee?|prolongation|modifiee?|modification|updated|extended)\b/.test(s)&&/\b(?:location|voyage|reservation|trip|booking)\b/.test(s)){event.kind='changed';event.amount=p.gainCents;return event;}
  if(p.status&&p.platform===platform){event.kind=p.status;event.amount=p.gainCents;return event;}
  return null;
}
