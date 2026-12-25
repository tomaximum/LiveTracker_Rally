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
