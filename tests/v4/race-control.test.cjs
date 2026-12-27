const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const read=f=>fs.readFileSync(path.join(__dirname,'../..',f),'utf8');

function fixture(t) {
    const {window:w}=new JSDOM(read('index.html'),{url:'https://example.org/', runScripts:'outside-only'});
    t.after(()=>w.close());
    const $=id=>w.document.getElementById('rc-'+id);
    w.document.addEventListener=()=>{};
    w.state={participants:new Map()};
    w.rrState={pilots:[],results:[]};
    w.eval(read('js/race-control.js'));
    w.RaceControl.init();
    $('dialog').showModal=()=>{$('dialog').open=true};
    return {w,$,rc:w.RaceControl};
}
const points=[{time:1000,lat:0,lon:1},{time:3000,lat:0,lon:2},{time:9000,lat:1,lon:2,segmentStart:true}];
test('Recherche chronologique et rupture de segment',t=>{
    const {rc}=fixture(t);
    assert.equal(rc.sample(points,999),null);
    assert.equal(rc.sample(points,2000).p.lon,1);
    assert.equal(rc.sample(points,3000).gap,false);
    assert.equal(rc.sample(points,4000).gap,true);
    assert.equal(rc.sample(points,9000).finished,true);
});
test('Replay de deux pilotes, DSS commun, saut WP et sélection',t=>{
    const {w,$,rc}=fixture(t);
    for(const [name,delay] of [['A',0],['B',60000]]) {
        w.rrState.pilots.push({gpx:{name,trackPoints:points.map(p=>({...p,time:p.time+delay}))}});
        w.rrState.results.push({name,stages:[{start:1000+delay}],wpLog:[{status:'VALID',time:3000+delay,waypoint:{name:'WPM'}}]});
    }
    rc.refresh();
    assert.equal($('time').max,'68000');
    assert.match($('readings').textContent,/Avant départ/);
    $('sync').checked=true;
    $('sync').onchange();
    assert.equal($('time').max,'8000');
    assert.doesNotMatch($('readings').textContent,/Avant départ/);
    $('jump').selectedIndex=1;
    $('jump').dispatchEvent(new w.Event('change'));
    assert.equal($('time').value,'2000');
    $('pilot').value='B';
    $('pilot').onchange();
    assert.equal($('readings').children.length,1);
    $('play').click();
    assert.equal($('play').textContent,'Pause');
    $('home').click();
    assert.equal($('play').textContent,'Lecture');
});
test('Replay : retrait du marqueur pendant un trou GPS',t=>{
    const {w,$,rc}=fixture(t);
    let count=0;
    w.L={latLngBounds:()=>({extend(){}}),layerGroup:()=>({addTo(){return this},removeLayer(){count--}}),
        circleMarker:()=>({addTo(){count++;return this},bindTooltip(){},setStyle(){},setLatLng(){}})};
    w.rrState.map={map:{fitBounds(){},getZoom:()=>6,getCenter:()=>[46,2]},getColor:()=>'blue'};
    w.rrState.pilots=[{gpx:{name:'A',trackPoints:points}}];
    rc.refresh();
    assert.equal(count,1);
    $('time').value=4000;
    $('time').oninput();
    assert.equal(count,0);
    $('time').value=8000;
    $('time').oninput();
    assert.equal(count,1);
});
const alert={participantId:'42',type:'immobile',ts:5000,message:'Pilote arrêté'};
test('Incident unique, acquittement, retour normal et résolution motivée',t=>{
    const {w,$,rc}=fixture(t);
    rc.record(alert);rc.record(alert);
    $('open').click();
    const action=name=>Array.from($('cases').querySelectorAll('button')).find(b=>b.textContent===name).click();
    assert.equal($('cases').children.length,1);
    action('Acquitter');
    rc.record({...alert,type:'moving_again',ts:6000},true);
    assert.match($('cases').textContent,/Acquitté/);
    action('Résoudre');
    assert.equal($('cases').children.length,1);
    $('cases').querySelector('input').value='Pilote contacté';
    action('Résoudre');
    assert.equal($('cases').querySelectorAll('article').length,0);
    $('closed').checked=true;
    $('closed').onchange();
    assert.match($('cases').textContent,/Pilote contacté/);
    assert.equal(JSON.parse(w.localStorage.livetrack_incidents_v4)[0].step,3);
});
test('Nouvelle immobilisation après une reprise : deux dossiers distincts',t=>{
    const {rc,$}=fixture(t);
    rc.record(alert);
    rc.record({...alert,type:'moving_again',ts:6000},true);
    rc.record({...alert,ts:7000});
    assert.equal($('open').textContent,'Incidents · 2');
});
test('Nouveau calcul requis après changement de fichier',t=>{
    const {w}=fixture(t);
    w.eval(read('js/rallyranking_bridge.js')+'\nwindow.invalidate=invalidateResults;');
    w.rrState.results=[{name:'Déjà classé'}];
    w.invalidate();
    assert.equal(w.rrState.results.length,0);
    assert.match(w.document.getElementById('ranking-tbody').textContent,/Aucun résultat/);
});
test('Réouverture du journal après rechargement du module',t=>{
    const {w,rc,$}=fixture(t);
    rc.record(alert);
    w.eval(read('js/race-control.js'));
    w.RaceControl.init();
    $('open').click();
    assert.equal($('cases').querySelectorAll('article').length,1);
    assert.match($('cases').textContent,/Pilote arrêté/);
});
test('Stockage invalide : signaler et préserver les données existantes',t=>{
    const {w,$}=fixture(t);
    w.localStorage.livetrack_incidents_v4='incomplet';
    w.eval(read('js/race-control.js'));
    w.RaceControl.init();
    w.RaceControl.record(alert);
    assert.equal($('warning').hidden,false);
    assert.equal(w.localStorage.livetrack_incidents_v4,'incomplet');
});

test('Le replay respecte le seuil de coupure, sauf aux instants mesurés',t=>{
    const {rc}=fixture(t);
    assert.equal(rc.sample(points,2000,1).gap,true);
    assert.equal(rc.sample(points,2000,2).gap,false);
    assert.equal(rc.sample(points,1000,1).gap,false);
    assert.equal(rc.sample(points,3000,1).gap,false);
});

test('Les colonnes CSV distinguent les temps, la référence et les pénalités',()=>{
    const ExportTools=require('node:vm').runInNewContext(read('js/export.js')+';ExportTools');
    const config={mode:'regularity',maxTimeSeconds:70};
    const row={name:'A, "B"',grossTime:100,neutralizedTime:10,netTime:90,timePenalty:20,totalPenalties:4,score:24};
    const csv=()=>ExportTools.rankingCSV([row],{config,formatTime:String}).split('\n')[1];
    assert.equal(csv(),'1,"A, ""B""",100,10,90,70,20,4,24');
    config.mode='time';
    row.score=94;
    assert.equal(csv(),'1,"A, ""B""",100,10,90,,,4,94');
});

test('Les fiches emploient le même horaire UTC que le replay',()=>{
    const exporter=require('node:vm').runInNewContext(read('js/export.js')+';ExportTools');
    assert.equal(exporter.formatTimestamp(0),'00:00:00');
    assert.equal(exporter.formatTimestamp(null),'--:--:--');
    assert.equal(exporter.formatTimestamp(Date.parse('2026-03-01T11:00:00+02:00')),'09:00:00');
});
test('CSV des spéciales : date UTC à minuit, durée nette et nom composé',()=>{
    const exporter=require('node:vm').runInNewContext(read('js/export.js')+';ExportTools');
    const start=Date.UTC(2026,1,1,23,59,59);
    const stage={start,end:start+10500,gross:10.5,neutral:2,net:8.5};
    const csv=exporter.stageCSV([{name:'A, B',stages:[stage,stage]}]);
    assert.match(csv,/1,"A, B",2,2026-02-01T23:59:59.000Z,2026-02-02T00:00:09.500Z,10.5,2,8.5/);
});
test('Inspection UTC puis retour au DSS synchronisé sans perdre l’instant',t=>{
    const {w,$,rc}=fixture(t);
    for(const [name,delay] of [['A',0],['B',60000]]) {
        w.rrState.pilots.push({gpx:{name,trackPoints:points.map(p=>({...p,time:p.time+delay}))}});
        w.rrState.results.push({name,stages:[{start:1000+delay}],wpLog:[]});
    }
    rc.refresh();
    $('sync').checked=true;
    $('sync').onchange();
    $('time').value=1500;
    rc.inspect('B',63000,'Contrôle');
    assert.equal($('pilot').value,'B');
    assert.equal($('sync').checked,false);
    assert.equal($('time').value,'2000');
    rc.inspect('A',1000,'Seconde inspection');
    $('return').click();
    assert.equal($('pilot').value,'');
    assert.equal($('time').value,'1500');
    assert.equal($('sync').checked,true);
    assert.equal($('inspection').hidden,true);
});
test('Une panne de stockage conserve les décisions en mémoire et permet de réessayer',t=>{
    const {w,$,rc}=fixture(t);
    const proto=w.Storage.prototype,write=proto.setItem;
    proto.setItem=()=>{throw Error('Quota')};
    const c=rc.record(alert);
    rc.delivery(c,false);
    assert.equal($('warning').hidden,false);
    assert.equal($('retry').hidden,false);
    assert.equal(rc.snapshot()[0].log.length,2);
    assert.equal(w.localStorage.livetrack_incidents_v4,undefined);
    proto.setItem=write;
    $('retry').click();
    assert.equal($('warning').hidden,true);
    assert.match(w.localStorage.livetrack_incidents_v4,/Échec de transmission/);
});
test('Une copie modifiée dans un autre onglet ne doit pas être écrasée',t=>{
    const {w,$,rc}=fixture(t);
    rc.record(alert);
    const other=JSON.parse(w.localStorage.livetrack_incidents_v4);
    other[0].step=2;
    w.localStorage.livetrack_incidents_v4=JSON.stringify(other);
    rc.record({...alert,participantId:'43'});
    assert.equal(rc.snapshot().length,2);
    assert.equal(JSON.parse(w.localStorage.livetrack_incidents_v4)[0].step,2);
    assert.match($('warning').textContent,/autre session/);
});
test('La résolution humaine ne vaut pas retour du signal',t=>{
    const {w,rc,$}=fixture(t);
    rc.record(alert);
    $('open').click();
    $('cases').querySelector('input').value='Contact radio';
    Array.from($('cases').querySelectorAll('button')).find(b=>b.textContent==='Résoudre').click();
    w.eval(read('js/race-control.js'));
    w.RaceControl.init();
    assert.deepEqual([...w.RaceControl.restoreSignals('42')],['immobile']);
    w.RaceControl.record({...alert,type:'moving_again',ts:6500},true);
    assert.equal(w.RaceControl.restoreSignals('42').length,0);
    assert.equal(w.RaceControl.snapshot()[0].step,3);
    w.RaceControl.record({...alert,ts:7000});
    assert.equal(w.RaceControl.snapshot().length,2);
});
test('Dossard, position et auteur figés, filtres sans accents et clôture',t=>{
    const {w,rc,$}=fixture(t);
    const data={name:'Élodie',bib:'012',lat:0,lng:0,lastUpdate:4000};
    rc.record(alert,false,data);
    data.lat=12;data.bib='033';
    $('open').click();
    assert.match($('cases').textContent,/012/);
    assert.match($('cases').textContent,/0.00000, 0.00000/);
    const search=q=>{$('search').value=q;$('search').oninput();};
    search('elodie');
    assert.equal($('cases').querySelectorAll('article').length,1);
    search('033');
    assert.equal($('cases').querySelectorAll('article').length,0);
    search('012');
    $('operator').value='CP Éric';
    $('cases').querySelector('input').value='Au bivouac';
    Array.from($('cases').querySelectorAll('button')).find(b=>b.textContent==='Résoudre').click();
    $('stage').value='3'; $('stage').onchange();
    search('eric');
    assert.equal($('cases').querySelectorAll('article').length,1);
    assert.equal(rc.snapshot()[0].log.at(-1).operator,'CP Éric');
    assert.equal(rc.snapshot()[0].position.lat,0);
    $('kind').value='offline';$('kind').onchange();
    assert.equal($('cases').querySelectorAll('article').length,0);
    $('clear').click();
    assert.equal($('operator').value,'CP Éric');
    assert.equal($('closed').checked,false);
});
test('Une alerte arrivant pendant la saisie garde le brouillon privé et le curseur',t=>{
    const {w,rc,$}=fixture(t);
    rc.record(alert);
    $('open').click();
    const note=$('cases').querySelector('input');
    note.focus();
    note.value='Brouillon privé';
    note.oninput();
    note.setSelectionRange(1,4);
    rc.record({...alert,participantId:'43'});
    assert.equal(w.document.activeElement.value,'Brouillon privé');
    assert.equal(w.document.activeElement.selectionStart,1);
    assert.equal(w.document.activeElement.selectionEnd,4);
    assert.doesNotMatch(w.localStorage.livetrack_incidents_v4,/Brouillon/);
    assert.doesNotMatch(JSON.stringify(rc.snapshot()),/Brouillon/);
});
test('Les filtres signalent les dossiers à traiter masqués sans perdre les notes',t=>{
    const {w,rc,$}=fixture(t);
    rc.record(alert);
    $('open').click();
    $('kind').value='immobile';
    $('kind').onchange();
    const note=$('cases').querySelector('input');
    note.value='Essai radio';
    note.oninput();
    rc.record({...alert,participantId:'55',type:'offline',message:'Sans signal'});
    assert.equal($('urgent').hidden,false);
    assert.match($('urgent').textContent,/1 à traiter/);
    $('urgent').click();
    assert.equal($('urgent').hidden,true);
    assert.equal($('cases').querySelectorAll('article').length,2);
    assert.equal($('cases').querySelectorAll('input')[1].value,'Essai radio');
    assert.match($('cases').firstChild.textContent,/INC-2/);
    assert.equal($('stage').value,'0');
});
test('Chronologie du PC, accents, coordonnées et tri des actions entre dossiers',()=>{
    const exporter=require('node:vm').runInNewContext(read('js/export.js')+';ExportTools');
    const entries=[
        {step:0,name:'B',pid:'2',message:'Arrêt',type:'immobile',log:[{ts:2000,text:'Détection'}]},
        {step:3,name:'A; "C"',pid:'1',bib:'012',type:'offline',position:{lat:0,lng:-1.22,ts:0},
        log:[{ts:1000,text:'Détection'},{ts:3000,text:'Résoudre — joint',operator:'Éric'}]}
    ];
    const csv=exporter.incidentCSV(entries,'Test');
    assert.ok(csv.startsWith('\ufeffRallye;'));
    const lines=csv.split('\r\n');
    assert.equal(lines.length,5);
    assert.match(lines[1],/INC-1.*"012";"A; ""C""".*1970-01-01T00:00:00.000Z";0;-1,22;/);
    assert.match(lines[2],/INC-2.*Immobile/);
    assert.match(lines[3],/INC-1.*Éric.*joint/);
    assert.equal(entries[0].pid,'2');
    for(const prefix of ['=','+','@','-','\t=']) assert.ok(exporter.csvText(prefix+'test').startsWith('"\''));
});
test('Signalement radio autonome, sans fausse alerte GPS ni position fictive',t=>{
    const {w,rc,$}=fixture(t);
    const pilot={id:'a',name:'Émilie',bib:'044',lat:49,lng:4,source:'manual',lastUpdate:3000};
    w.state.participants.set('a',{data:pilot});
    $('manual').showModal=()=>{$('manual').open=true};
    $('manual').close=()=>{$('manual').open=false};
    $('open').click();
    const submit=()=>$('manual-form').onsubmit({preventDefault(){}});
    $('create').click();
    $('target').value='0';
    $('message').value='   ';
    submit();
    assert.equal(rc.snapshot().length,0);
    $('message').value='Appel du contrôle 2';
    $('author').value='PC nord';
    submit();
    const first=rc.snapshot()[0];
    assert.equal(first.pid,'a');
    assert.equal(first.position,undefined);
    assert.equal(first.log[0].operator,'PC nord');
    assert.equal(first.channel,'Radio');
    assert.equal(rc.restoreSignals('a').length,0);
    $('create').click();
    $('message').value='Accès fermé';
    submit();
    assert.equal(rc.snapshot()[0].pid,null);
    assert.equal(rc.snapshot().length,2);
    assert.equal($('cases').firstChild.textContent.includes('Dernière position'),false);
});
test('Un pilote supprimé pendant la saisie ne reçoit pas de signalement',t=>{
    const {w,rc,$}=fixture(t);
    w.state.participants.set('a',{data:{id:'a',name:'A'}});
    $('manual').showModal=()=>{$('manual').open=true};
    $('create').click();
    $('target').value='0';
    $('message').value='Vérifier';
    w.state.participants.delete('a');
    $('manual-form').onsubmit({preventDefault(){}});
    assert.match($('manual-error').textContent,/indisponible/);
    assert.equal(rc.snapshot().length,0);
});
test('Lieu annoncé facultatif, bornes et notation décimale française',t=>{
    const {w,rc,$}=fixture(t);
    $('manual').showModal=()=>{$('manual').open=true};
    $('manual').close=()=>{$('manual').open=false};
    $('open').click();
    $('create').click();
    $('message').value='Sortie assistance';
    for (const [lat,lng] of [['1',''],['','2'],['91','1'],['-90','181'],['0xA','3'],['48,2 N','2']]) {
        $('lat').value=lat;
        $('lng').value=lng;
        $('manual-form').onsubmit({preventDefault(){}});
        assert.equal(rc.snapshot().length,0);
    }
    $('lat').value='0';
    $('lng').value='-1,23456';
    $('manual-form').onsubmit({preventDefault(){}});
    assert.equal(rc.snapshot()[0].reported.lng,-1.23456);
    assert.equal(rc.snapshot()[0].reported.lat,0);
    assert.equal(rc.snapshot()[0].position,undefined);
    $('create').click();
    assert.equal($('lng').value,'');
});
test('Passages homonymes, coûts individuels arrondis et dépassement non arrondi',()=>{
    const tools=require('node:vm').runInNewContext(read('js/export.js')+';ExportTools');
    const [a,b]=[0,1].map(()=>({name:'Pont',roles:['dz','dn'],clear:12}));
    const result={rank:1,name:'=A;B',timePenalty:2.25,
        wpLog:[{waypoint:a,status:'MISSED'},{waypoint:b,status:'VALID',time:0,dist:1.75}],
        penaltiesBox:[{waypoint:a,type:'WPT_MISSED',desc:'Contrôle ignoré',cost:5.7},
            {type:'OVERSPEED',desc:'Excès',startTime:0,lastTime:1250,durationSeconds:1.25,limit:30,maxSpeed:35,cost:3.3}]};
    const rr={engine:{config:{mode:'regularity',maxTimeSeconds:120}},results:[result]};
    const csv=kind=>tools.detailCSV(kind,rr).split('\r\n');
    const wp=csv('passages');
    assert.match(wp[1],/"'=A;B";1;"Pont";"DZ \/ DN";12;"Non validé";"";"";6$/);
    assert.match(wp[2],/1970-01-01T00:00:00.000Z";1,75;0$/);
    const pen=csv('penalties');
    assert.match(pen[1],/2,25;2,25$/);
    assert.match(pen[2],/1;"Pont".*5,7;6$/);
    assert.match(pen[3],/00:00:01.250Z";1,25;30;35;3,3;3$/);
    assert.throws(()=>tools.detailCSV('review',{results:[]}),/indisponible/);
});
test('Les motifs hors classement conservent les deux bornes de la première coupure',()=>{
    const tools=require('node:vm').runInNewContext(read('js/export.js')+';ExportTools');
    const data={engine:{config:{mode:'time'}},review:[{name:'B',gap:{before:0,after:30250},reasons:['Coupure','ASS absente']}]};
    const rows=tools.detailCSV('review',data).split('\r\n');
    assert.match(rows[1],/Coupure.*00:00:00.000Z.*00:00:30.250Z";30,25$/);
    assert.match(rows[2],/ASS absente";"";"";""$/);
});
test('Écarts au premier et au précédent, égalité et passage de minute',()=>{
    const tools=require('node:vm').runInNewContext(read('js/export.js')+';ExportTools');
    const results=[59.999,60.001,60.001,61.25].map((score,i)=>({score,rank:i+1,name:'P'+i}));
    const rows=tools.detailCSV('scores',{results,engine:{config:{mode:'time'}}}).split('\r\n');
    assert.match(rows[1],/;59,999;0;""$/);
    assert.match(rows[2],/;60,001;0,002;0,002$/);
    assert.match(rows[3],/;60,001;0,002;0$/);
    assert.match(rows[4],/;61,25;1,251;1,249$/);
});
test('Comparaison par ES indépendante du général, neutralisation, égalités et export',()=>{
    const tools=require('node:vm').runInNewContext(read('js/export.js')+';ExportTools');
    const stage=(gross,neutral=0)=>({gross,neutral,net:gross-neutral,start:0,end:gross*1000});
    const results=[{rank:1,name:'A',stages:[stage(60.002),stage(30)]},
        {rank:2,name:'B',stages:[stage(75,15),stage(31)]},
        {rank:3,name:'C',stages:[stage(60),stage(32)]}];
    const rows=tools.stageComparison(results,0);
    assert.equal(rows.map(e=>e.result.name).join(''),'BCA');
    assert.equal(rows[1].gap,0);
    assert.equal(Math.round(rows[2].gap*1000),2);
    assert.equal(tools.stageComparison(results,1)[0].result.name,'A');
    const csv=tools.detailCSV('splits',{results,engine:{config:{mode:'regularity'}}}).trim().split('\r\n');
    assert.equal(csv.length,7);
    assert.match(csv[1],/;2;"B";1;.*;75;15;60;0$/);
    assert.match(csv[3],/;1;"A";1;.*;60,002;0,002$/);
    assert.match(csv[6],/;3;"C";2;.*;32;2$/);
    assert.equal(results.map(r=>r.name).join(''),'ABC');
});

test('Le replay ne redessine pas une position inchangée',t=>{
    const {w,$,rc}=fixture(t);
    let moves=0,styles=0;
    w.L={latLngBounds:()=>({extend(){}}),layerGroup:()=>({addTo(){return this}}),
        circleMarker:()=>({addTo(){return this},bindTooltip(){},setStyle(){styles++},setLatLng(){moves++}})};
    w.rrState.map={map:{fitBounds(){},getZoom:()=>6,getCenter:()=>[46,2]},getColor:()=>'blue'};
    w.rrState.pilots=[{gpx:{name:'A',trackPoints:points}}];
    rc.refresh();
    for(let i=0;i<2000;i+=100){$('time').value=i;$('time').oninput();}
    assert.equal(moves,0);
    assert.equal(styles,1);
    $('time').value=2000;
    $('time').oninput();
    assert.equal(moves,1);
});
