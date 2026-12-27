const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM}=require('jsdom');
const win=new JSDOM('',{runScripts:'outside-only'}).window;
for(const module of ['geo','gpx','parser','alerts','scoring'])
    win.eval(fs.readFileSync(path.join(__dirname,'../../js',module+'.js'),'utf8')+
        (module==='geo'?'\nwindow.GeoTools=GeoTools;':module==='alerts'?'\nwindow.distanceToCourse=minDistanceToRoute;':''));
const xml=fs.readFileSync(path.join(__dirname,'reference.gpx'),'utf8');
const read=x=>win.GPXParser.parse(x);
test('Contrôle en minutes et neutralisation en secondes',()=>{
    const p=read(xml);
    assert.equal(p.waypoints[3].timecontrol,12);
    assert.equal(p.waypoints[1].neutralization,10);
    assert.equal(p.diagnostics.length,0);
});
test('Live et classement partagent les six rayons',()=>{
    const a=win.parseGPX(xml),b=read(xml);
    assert.equal(a.waypoints.length,6);
    a.waypoints.forEach((w,i)=>assert.equal(w.validationRadius,b.waypoints[i].clear));
    assert.equal(a.waypoints[1].type,'DZ / DN');
});
test('Distance au parcours sans liaison fictive',()=>{
    const p=read(xml);
    assert.equal(p.segments.length,2);
    assert.ok(win.distanceToCourse({lat:48,lng:4.025},p.route)>1000);
});
test('Pas de corridor inventé entre WP',()=>assert.equal(read(xml.split('<trk>')[0]+'</gpx>').route.length,0));
test('Alerte FZ manquante',()=>assert.ok(read(xml.replace('<o:fz clear="15"/>','')).diagnostics.some(x=>x.includes('fz'))));
test('Yards et miles par heure',()=>{
    const p=read(xml.replace('<trk>','<trk>').replace('</gpx>','<extensions><o:units>statute</o:units></extensions></gpx>'));
    assert.ok(Math.abs(p.waypoints[1].clear-13.716)<1e-6);
    assert.ok(Math.abs(p.waypoints[1].speedLimit-48.28032)<1e-6);
});
test('Préfixe GPX explicite',()=>{
    const p=read(xml.replace('xmlns=', 'xmlns:g=').replace(/<(\/?)(\w+)(?=[ >])/g,'<$1g:$2'));
    assert.equal(p.waypoints.length,6);
    assert.equal(p.segments.length,2);
});
test('Structure, vitesse et rayons de secours',()=>{
    for (const fragment of ['<o:fz clear="15"/>','<o:speed>30</o:speed>','<o:ass clear="30"/>'])
        assert.ok(read(xml.replace(fragment,'')).issues.some(i=>i.blocking));
    const fallback=read(xml.replace('clear="30"','open="300"'));
    assert.equal(fallback.issues.length,1);
    assert.equal(fallback.issues[0].blocking,false);
    assert.equal(fallback.waypoints[0].clear,90);
});
test('Refuser les valeurs XML tronquées ou négatives',()=>{
    for (const [from,to] of [['48','48abc'],['30','30m'],['600','-20'],['12','12min']])
        assert.throws(()=>read(xml.replace(from,to)),/invalide/);
});
test('Transfert et neutralisation imbriqués',()=>{
    const w=read(xml).waypoints;
    [w[2],w[3]]=[w[3],w[2]];
    assert.ok(win.GPXParser.audit(w).some(i=>i.blocking && i.message.includes('superposés')));
});
win.eval(fs.readFileSync(path.join(__dirname,'../../js/checks.js'),'utf8'));
test('Même créneau, copie exacte, changement de segment et seuil strict',()=>{
    const pilot=(name,lon=0,segmentStart=false)=>({gpx:{name,trackPoints:[
        {time:0,lat:0,lon:0},{time:10000,lat:0,lon,segmentStart}
    ]}});
    const pilots=[pilot('A'),pilot('B',1),pilot('C'),pilot('D',0,true)];
    const inspect=s=>win.RallyChecks.inspect(pilots,s);
    assert.equal(inspect(10).length,2);
    assert.match(inspect(0)[0].message,/C .*identique à A/);
    assert.match(inspect(0)[1].message,/D .*rupture/);
    assert.equal(inspect(9).length,5);
});
test('Une zone ouverte avant le DSS ne doit pas produire un temps net négatif',()=>{
    const w=read(xml).waypoints;
    [w[0],w[1]]=[w[1],w[0]];
    assert.ok(win.GPXParser.audit(w).some(i=>i.message.includes('avant le départ')));
});
test('Les préfixes mixtes ne suppriment aucun point et runtime ne vaut pas time',()=>{
    const p=win.GPXParser.parse('<gpx xmlns:g="http://www.topografix.com/GPX/1/1"><trk><trkseg>'+
        '<trkpt lat="0" lon="0"><runtime>2026-01-01T10:00:00Z</runtime></trkpt>'+
        '<g:trkpt lat="1" lon="0"><g:time>2026-01-01T10:01:00Z</g:time></g:trkpt>'+
        '</trkseg></trk></gpx>',{pilot:true});
    assert.equal(p.trackPoints.length,2);
    assert.equal(p.trackPoints[0].time,null);
    assert.ok(Number.isFinite(p.trackPoints[1].time));
});

test('Une heure d’extension ne remplace jamais le temps GPS, même avec le même préfixe',()=>{
    const p=read('<gpx xmlns:x="urn:tiers"><trk><trkseg>'+
        '<trkpt lat="0" lon="0"><extensions><time>2026-02-01T10:00:00Z</time></extensions></trkpt>'+
        '<trkpt lat="1" lon="0"><x:time>2020-01-01T00:00:00Z</x:time><time>2026-02-01T11:00:00+01:00</time></trkpt>'+
        '</trkseg></trk><extensions><x:trkpt lat="18" lon="18"/><wpt lat="30" lon="30"/></extensions></gpx>');
    assert.equal(p.trackPoints.length,2);
    assert.equal(p.allWaypoints.length,0);
    assert.equal(p.trackPoints[0].time,null);
    assert.equal(p.route[0].time,null);
    assert.equal(p.trackPoints[1].time,Date.UTC(2026,1,1,10));
    assert.ok(p.diagnostics.some(s=>s.includes('au point 1')));
});
test('Référence incomplète conservée pour la carte sans recoller les relevés horodatés',()=>{
    const p=read('<gpx><trk><trkseg>'+['2026-02-01T10:00:00Z',null,'2026-02-01T11:00:00Z']
        .map(t=>'<trkpt lat="1" lon="2">'+(t?'<time>'+t+'</time>':'')+'</trkpt>').join('')+'</trkseg></trk></gpx>');
    assert.equal(p.route.length,3);
    assert.equal(p.trackPoints[1].time,null);
    assert.ok(p.issues.some(i=>!i.blocking && i.message.includes('au point 2')));
});
test('Dates impossibles, doublons, fuseaux et millisecondes',()=>{
    const date=raw=>read('<gpx><trk><trkseg><trkpt lat="0" lon="0"><time>'+raw+
        '</time></trkpt></trkseg></trk></gpx>').trackPoints[0];
    for(const raw of ['2025-02-29T10:00:00Z','2026-04-31T12:00:00Z','2026-01-01','2026-01-01T00:00:00+14:30',
        '2026-01-01T10:00:00Z</time><time>2026-01-01T11:00:00Z'])
        assert.ok(Number.isNaN(date(raw).time));
    assert.equal(date('2024-02-29T11:00:00.123+01:00').time,Date.UTC(2024,1,29,10,0,0,123));
    assert.ok(date('2024-02-29T11:00:00').localTime);
});
test('Pas de conversion impériale par une extension tierce et pas de coordonnées hexadécimales',()=>{
    const mixed=xml.replace('</gpx>','<extensions><x:units xmlns:x="urn:tiers">statute</x:units></extensions></gpx>');
    assert.equal(read(mixed).waypoints[1].speedLimit,30);
    assert.throws(()=>read('<gpx><trk><trkseg><trkpt lat="0x20" lon="0"/></trkseg></trk></gpx>'),/Point GPS invalide/);
    assert.throws(()=>read('<gpx xmlns="urn:inconnu"/>'),/noms GPX/);
});
test('Relecture des traces exportées près du méridien de Greenwich',()=>{
    const p=read('<gpx><trk><trkseg><trkpt lat="51" lon="-1e-7"/></trkseg></trk></gpx>');
    assert.equal(p.trackPoints[0].lon,-1e-7);
    assert.equal(p.route[0].lng,-1e-7);
});

test('Les champs tiers ne modifient ni contrôle, ni vitesse, ni durée OpenRally',()=>{
    const source=xml.replace('xmlns:o=', 'xmlns:x="urn:tiers" xmlns:o=')
        .replace('<o:dz ', '<x:timecontrol allowed="2"/><x:neutralization>3</x:neutralization><o:dz ')
        .replace('</o:neutralization>', '</o:neutralization><x:ass clear="500"/><x:speed>120</x:speed>');
    const p=read(source);
    assert.deepEqual(p.waypoints[1],read(xml).waypoints[1]);
    assert.equal(p.diagnostics.length,0);
});
test('Une vitesse tierce seule ne suffit pas à autoriser une zone DZ',()=>{
    const p=read(xml.replace('<o:speed>30</o:speed>','<speed xmlns="urn:tiers">125</speed>'));
    assert.ok(p.issues.some(i=>i.blocking && i.message.includes('vitesse absente')));
});
test('Une extension imbriquée ne change pas les unités du roadbook entier',()=>{
    const p=read(xml.replace('<o:dss ', '<o:units>statute</o:units><o:dss '));
    assert.equal(p.waypoints[1].speedLimit,30);
});
test('Vitesses de trace : unité et espace de noms, sans confusion avec une extension tierce',()=>{
    const speed=ext=>win.GPXParser.extractTrackPoints(new win.DOMParser().parseFromString(
        '<gpx xmlns:t="https://terrapirata.com"><trk><trkseg><trkpt lat="0" lon="0"><time>2026-01-01T00:00:00Z</time>'+ext+'</trkpt></trkseg></trk></gpx>','application/xml'))[0].speedKmh;
    assert.equal(speed('<extensions><t:speed>36</t:speed></extensions>'),36);
    assert.equal(speed('<speed>10</speed>'),36);
    assert.equal(speed('<speed>10</speed><extensions><t:speed>0</t:speed></extensions>'),0);
    assert.equal(speed('<extensions><speed xmlns="urn:tiers">200</speed></extensions>'),undefined);
    assert.throws(()=>speed('<extensions><t:speed>-10</t:speed></extensions>'),/invalide/);
});
