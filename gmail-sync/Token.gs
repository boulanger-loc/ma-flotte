// Initialisation dans Apps Script ; le secret brut reste dans les propriétés privées.
function prepareFlotteToken(){
 const p=PropertiesService.getScriptProperties();
 let token=p.getProperty('FLOTTE_TOKEN');
 if(!token){token=(Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'').toLowerCase();p.setProperty('FLOTTE_TOKEN',token);}
 const digest=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,token,Utilities.Charset.UTF_8).map(x=>('0'+((x+256)%256).toString(16)).slice(-2)).join('');
 console.log('FLOTTE_HASH='+digest);
}
