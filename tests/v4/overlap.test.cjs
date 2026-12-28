// Cercles de contrôles sportifs qui se chevauchent.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const source=['geo','parser','scoring'].map(n=>fs.readFileSync(path.join(__dirname,'../../js',n+'.js'),'utf8')).join('\n');
const {ScoringEngine,GPXParser}=require('node:vm').runInNewContext(source+'\n;({ScoringEngine,GPXParser})',
    {window:{},DOMParser:new JSDOM('').window.DOMParser,console});
const M=6371000*Math.PI/180;
const wp=([type,x,clear,speedLimit])=>({type,roles:type.split('/'),name:type,lat:0,lon:x/M,clear,speedLimit});
// Un relevé par seconde, 10 m entre deux relevés, le long des positions données.
function run(waypoints,...stops) {
    const tracks=[];
    for(let i=1;i<stops.length;i++) {
        const step=Math.sign(stops[i]-stops[i-1])*10;
        for(let x=stops[i-1];x!==stops[i];x+=step) tracks.push(x);
    }
    tracks.push(stops.at(-1));
    return new ScoringEngine({waypoints:waypoints.map(wp)},{order:'normal',wptPenalties:{default:900}})
        .calculateCompetitor({tracks:tracks.map((x,i)=>({lat:0,lon:x/M,time:1000+i*1000}))});
}
const status=r=>r.wpLog.map(e=>e.status==='VALID'?1:0).join('');
test('Arrivée déjà atteinte à la fin de zone : validée à cet instant',()=>{
    const r=run([['dss',0,50],['dz',500,50,50],['fz',900,50],['ass',950,200]],-100,1700);
    assert.equal(r.review.length,0);
    assert.equal(status(r),'1111');
    assert.equal(r.wpLog[3].time,r.wpLog[2].time);
    assert.equal(r.grossTime,90);
});
test('Début de zone déjà atteint à la fin de la précédente',()=>{
    const r=run([['dss',0,50],['dz',500,50,50],['fz',900,50],['dz',930,150,40],['fz',1400,50],['ass',1700,50]],-100,2000);
    assert.equal(r.review.length,0);
    assert.equal(r.wpLog[3].time,r.wpLog[2].time);
});
test('Départ englobant l’arrivée précédente : attendre le retour, sinon retenir l’arrivée',()=>{
    const waypoints=[['dss',0,50],['ass',500,50],['dss',560,200],['ass',1500,50]];
    const direct=run(waypoints,-100,1800);
    assert.equal(direct.review.length,0);
    assert.equal(direct.wpLog[2].time,direct.wpLog[1].time);
    const liaison=run(waypoints,-100,900,600,1800);
    assert.equal(liaison.review.length,0);
    // Sortie à 760 m, demi-tour à 900 m, retour dans le cercle à 760 m.
    assert.equal(liaison.wpLog[2].time-liaison.wpLog[1].time,59000);
});
test('Spéciale en boucle, départ et arrivée voisins : pas d’arrivée immédiate',()=>{
    const waypoints=[['dss',0,50],['ass',20,50]];
    const loop=run(waypoints,-100,1000,0);
    assert.equal(loop.review.length,0);
    assert.equal(loop.grossTime,198);
    // Sans retour, ne pas inventer une spéciale de deux secondes.
    assert.equal(run(waypoints,-100,1000).stages.length,0);
});
test('Fin atteinte avant son propre début : rester à vérifier',()=>{
    const r=run([['dss',0,50],['dz',500,50,50],['fz',560,200],['ass',1500,50]],-100,1700);
    assert.equal(status(r),'1101');
    assert.ok(r.review.length);
});
test('Contrôle GPX : signaler une zone dont les cercles se touchent',()=>{
    const xml=distance=>`<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:o="http://www.openrally.org/xmlschemas/GpxExtensions/v1.0.3">`+
        [['dss',0],['dz',500],['fz',500+distance],['ass',2000]].map(([t,x])=>
            `<wpt lat="0" lon="${x/M}"><name>${t}</name><extensions><o:${t} clear="50"/><o:speed>50</o:speed></extensions></wpt>`).join('')+'</gpx>';
    const found=distance=>GPXParser.parse(xml(distance)).issues.filter(i=>i.message.includes('rayons à vérifier'));
    assert.equal(found(60).length,1);
    assert.equal(found(60)[0].blocking,false);
    assert.equal(found(300).length,0);
});
