const {readFileSync}=require('node:fs');const vm=require('node:vm');const assert=require('node:assert/strict');const {test}=require('node:test');
const html=readFileSync(__dirname+'/../index.html','utf8');const ctx=vm.createContext({Intl});
vm.runInContext(html.slice(html.indexOf('const bookingZone ='),html.indexOf('let bookingWeekStart=')),ctx);vm.runInContext(html.slice(html.indexOf('function mailFold('),html.indexOf('let mailDraft=null;')),ctx);
const parse=(text,vehicles=[{id:'clio',immat:'AA-123-BB',modele:'Clio Test'},{id:'fiat',immat:'CC-456-DD',modele:'Fiat Test'}],subject='')=>{ctx.text=text;ctx.vehicles=vehicles;ctx.subject=subject;return vm.runInContext('parseBookingEmail(text,vehicles,subject)',ctx)};
const ga=`Getaround — Réservation confirmée\nRéférence de réservation : GA-998\nImmatriculation : AA 123 BB\nDébut : 17/12/2026 à 09h30\nFin : 19/12/2026 à 17h45\nClient: DONNEES A IGNORER`;
const turo=`Turo booking confirmed\nTrip number: T-12345\nVehicle: Fiat Test\nTrip start: December 20, 2026 at 10:30 am\nTrip end: December 23, 2026 at 2:30 pm`;
test('courriel fictif Getaround FR et plaque normalisée',()=>{let p=parse(ga);assert.equal(p.platform,'getaround');assert.equal(p.status,'confirmed');assert.equal(p.vehicleId,'clio');assert.equal(p.start,'2026-12-17T09:30');assert.equal(p.end,'2026-12-19T17:45');assert.equal(p.reference,'GA-998');assert(!JSON.stringify(p).includes('DONNEES'));});
test('courriel fictif Turo EN et heure 12h',()=>{let p=parse(turo);assert.equal(p.platform,'turo');assert.equal(p.status,'confirmed');assert.equal(p.vehicleId,'fiat');assert.equal(p.start,'2026-12-20T10:30');assert.equal(p.end,'2026-12-23T14:30');});
test('ne jamais inventer dates, heures ou véhicule',()=>{let p=parse('Turo\nDate de réception : 17/12/2026 à 09h30\nDébut : 18 décembre 2026\nVéhicule : Inconnu');assert.equal(p.start,'');assert.equal(p.end,'');assert.equal(p.vehicleId,'');assert.equal(p.status,'');});
test('formats ambigus et fuseaux explicites refusés',()=>{let p=parse('Turo booking confirmed\nTrip start: 05/06/2026 10:00\nTrip end: 2026-06-07T10:00Z');assert.equal(p.start,'');assert.equal(p.end,'');});
test('plusieurs plateformes ou horaires contradictoires restent inconnus',()=>{let p=parse(ga+'\nTuro\nDébut : 18/12/2026 10:00');assert.equal(p.platform,'');assert.equal(p.start,'');});
test('véhicule ambigu non sélectionné',()=>{let p=parse(turo,[{id:'1',modele:'Fiat Test'},{id:'2',modele:'Fiat Test'}]);assert.equal(p.vehicleId,'');});
test('annulation associée seulement à référence exacte et plateforme',()=>{const p=parse('Turo booking cancelled\nTrip number: T-12345');assert.equal(p.status,'cancelled');ctx.p=p;ctx.rows=[{id:'1',platform:'turo',reference:'t-12345'},{id:'2',platform:'getaround',reference:'T-12345'}];assert.equal(vm.runInContext('mailFindExisting(p,rows).id',ctx),'1');ctx.rows=[];assert.equal(vm.runInContext('mailFindExisting(p,rows)',ctx),null);});
test('ne pas confondre liens et référence valide',()=>{const p=parse('Turo\nTrip number: https://example.invalid/x');assert.equal(p.reference,'');});
test('date DST invalide et date inexistante refusées',()=>{const p=parse('Getaround\nDébut : 29/03/2026 à 02h30\nFin : 31/02/2026 10:00');assert.equal(p.start,'');assert.equal(p.end,'');});

// Fixtures anonymisées reproduisant les formats observés; aucune donnée de locataire réel.
const turoActual=`Le voyage de Client fictif est réservé
C’est dans la poche ! Le voyage de Client fictif dans votre Clio Test est réservé du jeudi 24 décembre 2026 18:00 au samedi 2 janvier 2027 18:00.
Voyage réservé
[Clio Test 2020Clio Test](https://turo.com/us/en/car-rental/france/car/123456)
Début
24/12/202618:00
Fin du voyage
02/01/202718:00
[Voir les détails du voyage](https://turo.com/reservation/90000123)
Numéro de réservation90000123
À propos de l’invité
Client fictif`;
const gaActual=`| **Location confirmée**<br>Bonjour,<br>Félicitations, Client fictif a confirmé la location.<br> |
| [Clio Test](https://fr.getaround.com/dashboard/rentals/90000567?utm_medium=email) | [Clio Test AA123BB](https://fr.getaround.com/dashboard/rentals/90000567?utm_medium=email) |
| [start](https://example.invalid/start.png) | [ven 13 nov. à 10:00](https://fr.getaround.com/dashboard/rentals/90000567) |
| [start](https://example.invalid/end.png) | [dim 15 nov. à 10:00](https://fr.getaround.com/dashboard/rentals/90000567) |
L'équipe Getaround`;
test('gabarit Turo FR observé : dates concaténées et changement d’année',()=>{let p=parse(turoActual);assert.equal(p.status,'confirmed');assert.equal(p.platform,'turo');assert.equal(p.start,'2026-12-24T18:00');assert.equal(p.end,'2027-01-02T18:00');assert.equal(p.vehicleId,'clio');assert.equal(p.reference,'90000123');assert(!JSON.stringify(p).includes('Client fictif'));});
test('gabarit Getaround observé : référence URL, plaque, dates de l’objet et tableaux',()=>{let p=parse(gaActual,undefined,'Clio Test (AA123BB): location confirmée du ven 13 nov. 2026 à 10:00 au dim 15 nov. 2026 à 10:00');assert.equal(p.status,'confirmed');assert.equal(p.platform,'getaround');assert.equal(p.start,'2026-11-13T10:00');assert.equal(p.end,'2026-11-15T10:00');assert.equal(p.vehicleId,'clio');assert.equal(p.reference,'90000567');});
test('corps Getaround seul : année non inventée',()=>{let p=parse(gaActual);assert.equal(p.start,'');assert.equal(p.end,'');assert.equal(p.reference,'90000567');assert.equal(p.vehicleId,'clio');assert(p.warnings.some(w=>w.includes('année')));});
test('annulation Getaround par référence de lien et sans dates complètes',()=>{let p=parse(gaActual.replace('Location confirmée','Location annulée'));assert.equal(p.status,'cancelled');assert.equal(p.reference,'90000567');});
test('références URL contradictoires restent inconnues',()=>{let p=parse(gaActual+'\nhttps://fr.getaround.com/dashboard/rentals/90000568');assert.equal(p.reference,'');});
