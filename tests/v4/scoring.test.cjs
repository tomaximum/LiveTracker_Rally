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
    const tracks=[point(-10,0),point(0,1),point(100,11),point(200,11+duration),point(300,21+duration)];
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
