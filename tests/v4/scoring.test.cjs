const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const src = ['geo','parser','scoring'].map(file =>
    fs.readFileSync(path.join(__dirname, '../../js', file + '.js'), 'utf8'));
const { ScoringEngine, GPXParser } = vm.runInNewContext(
    src.join('\n') + '\n;({ScoringEngine, GPXParser})', {window:{}});
const point = (x, seconds) => ({lat:0,lon:x/111195,time:100000+seconds*1000});
const score = tracks => new ScoringEngine({waypoints:[]},{mode:'scratch'}).calculateCompetitor({tracks});
const first = point(0,0), last = point(10,1);
for (const [label,tracks] of Object.entries({
    vide:[], unique:[first], inverse:[last,first], doublon:[first,first],
    absent:[first,{...last,time:null}], date:[first,{...last,time:NaN}],
    latitude:[first,{...last,lat:91}], longitude:[first,{...last,lon:-181}],
    infini:[first,{...last,lon:Infinity}]
})) test('Rejet : '+label,()=>assert.throws(()=>score(tracks), /positions GPS|Heure|Coordonnées/));
test('Coordonnées nulles et ordre valide',()=>assert.equal(score([first,last]).score,1));
test('Conserver les trous de temps pour le diagnostic pilote',()=>{
    const nodes = [1,2,3].map(i=>({getAttribute:()=> '0',
        getElementsByTagName:()=> i===2 ? [] : [{textContent:'2025-01-01T00:00:0'+i+'Z'}],
        getElementsByTagNameNS:()=>[]}));
    const xml={getElementsByTagName:()=>nodes};
    assert.equal(GPXParser.extractTrackPoints(xml).length,2);
    assert.throws(()=>score(GPXParser.extractTrackPoints(xml,true)),/point 2/);
});
function run(duration, earlyNeutralRate=5) {
    const waypoints=['dss','dn','fn','ass'].map((type,i)=>({
        ...point(i*100,0),type,clear:5,neutralization:10
    }));
    const tracks=[point(-10,0),point(0,1),point(100,11),point(190,10+duration),point(200,11+duration),point(300,21+duration)];
    return new ScoringEngine({waypoints},{mode:'scratch',earlyNeutralRate,lateNeutralGrace:60}).calculateCompetitor({tracks});
}
for(const [duration,rate,cost] of [[599,5,5],[599,0,0],[600,5,0],[659,5,0],[661,5,1],[661,0,1]]) {
    test('DN/FN '+duration+' s, avance x'+rate,()=>{
        const r=run(duration,rate);
        assert.equal(r.netTime,20);
        assert.equal(r.totalPenalties,cost);
        assert.equal(r.score,20+cost);
    });
}
test('Barème par défaut nul',()=>assert.equal(new ScoringEngine({}, {wptPenalties:{default:0}}).getMissedWptPenalty('wpp'),0));

// Les relevés juste avant FN garantissent la même vitesse aux deux entrées de cercle.
function simulate(types, samples, config={}) {
    const waypoints=types.split(' ').map((type,i)=>Object.freeze({
        ...point(i*100,0),name:type,type,clear:5,speedLimit:30
    }));
    return new ScoringEngine({waypoints},{mode:'scratch',wptPenalties:{default:900},speedCoef:1,...config})
        .calculateCompetitor({tracks:samples.map(([x,t,segmentStart])=>({...point(x,t),segmentStart}))});
}
test('DSS présent au premier relevé, ASS interpolée',()=>{
    const r=simulate('dss ass',[[0,0],[50,5],[100,10]]);
    assert.equal(r.wpLog[0].time,100000);
    assert.equal(r.grossTime,9.5);
});
test('Deux spéciales, liaison exclue',()=>{
    const r=simulate('dss ass dss ass',[[-5,0],[95,10],[195,30],[295,50],[305,52]]);
    assert.equal(r.stages.length,2);
    assert.equal(r.grossTime,30);
});
test('Quatre contrôles, un seul segment, V moyenne 72 km/h',()=>{
    const r=simulate('dss dz fz ass',[[-10,0],[310,16]]);
    assert.equal(r.wpLog.filter(e=>e.status==='VALID').length,4);
    assert.equal(r.penaltiesBox.length,1);
    assert.equal(r.penaltiesBox[0].durationSeconds,5);
    assert.equal(r.totalPenalties,210);
});
test('Rupture explicite : aucun franchissement inventé',()=>{
    const r=simulate('dss ass',[[-10,0],[110,12,true]]);
    assert.equal(r.stages.length,0);
    assert.ok(r.review.length);
    assert.equal(r.distanceTraveled,0);
});
test('Coupure au seuil configuré : contrôle manuel',()=>{
    const r=simulate('dss dn fn ass',[[-10,0],[0,1],[100,11],[200,610],[300,620]],{maxGapSeconds:30});
    assert.ok(r.review.some(x=>x.includes('Rupture')));
    assert.equal(r.neutralizedTime,0);
});
test('ASS manquante exclue du classement automatique',()=>{
    assert.ok(simulate('dss ass',[[-10,0],[40,5]]).review.length);
});

function ordered(xs, samples) {
    const waypoints=xs.map((x,i)=>({...point(x,0),name:'WP'+i,clear:5,
        type:i===0?'dss':i===xs.length-1?'ass':'wpm'}));
    return new ScoringEngine({waypoints},{mode:'scratch',wptPenalties:{default:60}})
        .calculateCompetitor({tracks:samples.map((x,i)=>point(x,i*10))});
}
test('Six contrôles évités, arrivée chronométrée sur le même segment',()=>{
    const r=ordered([0,500,600,700,800,900,1000,100], [0,100]);
    assert.equal(r.grossTime,9.5);
    assert.equal(r.totalPenalties,360);
    assert.equal(r.wpLog.filter(e=>e.status==='MISSED').length,6);
    assert.equal(r.review.length,0);
});
test('Boucle : premier passage devant ASS ignoré avant le contrôle attendu',()=>{
    const r=ordered([0,200,100],[0,100,200,100]);
    assert.equal(r.grossTime,29.5);
    assert.equal(r.totalPenalties,0);
});
test('Arrivée à la frontière de deux blocs',()=>{
    const r=ordered([0,645,650],Array.from({length:67},(_,i)=>10*i));
    assert.equal(r.wpLog[2].segment,65);
    assert.equal(r.wpLog[1].time,740000);
});
test('Une coupure ne permet pas de rattraper une arrivée',()=>{
    const r=simulate('dss wpm wpm wpm wpm ass',[[0,0],[600,60,true],[650,65]]);
    assert.equal(r.stages.length,0);
    assert.ok(r.review.length);
});
test('DSS et ASS confondus : sortie puis retour obligatoire',()=>{
    assert.equal(ordered([0,0],[0,0,100,0]).grossTime,29.5);
    assert.equal(ordered([0,0],[0,0,0]).stages.length,0);
});
test('Même lieu, rayon ASS inférieur au DSS : ignorer la première approche',()=>{
    const waypoints=[{...point(0,0),type:'dss',clear:20},{...point(0,0),type:'ass',clear:5}];
    const engine=new ScoringEngine({waypoints},{mode:'scratch',wptPenalties:{default:0}});
    const r=engine.calculateCompetitor({tracks:[point(-100,0),point(0,10),point(100,20),point(0,30)]});
    assert.equal(r.grossTime,21.5);
});
test('Approche du départ découpée entre deux relevés, ASS plus petite',()=>{
    const waypoints=[{...point(0,0),type:'dss',clear:20},{...point(0,0),type:'ass',clear:5}];
    const engine=new ScoringEngine({waypoints},{mode:'scratch',wptPenalties:{default:0}});
    const r=engine.calculateCompetitor({tracks:[point(-100,0),point(-10,9),point(0,10),point(100,20),point(0,30)]});
    assert.equal(r.grossTime,21.5);
});
