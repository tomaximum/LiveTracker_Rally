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
function run(duration, earlyNeutralRate=5, config={}) {
    const waypoints=['dss','dn','fn','ass'].map((type,i)=>({
        ...point(i*100,0),type,clear:5,neutralization:10
    }));
    const tracks=[point(-10,0),point(0,1),point(100,11),point(190,10+duration),point(200,11+duration),point(300,21+duration)];
    return new ScoringEngine({waypoints},{mode:'scratch',earlyNeutralRate,lateNeutralGrace:60,...config}).calculateCompetitor({tracks});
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

const geometry=vm.runInNewContext(src[0]+';GeoTools',{window:{}});
const xy=(x,y,t=0)=>({...point(x,t),lat:y/111195});
test('Traversée perpendiculaire : seules les deux extrémités sont hors couloir',()=>{
    const outside=geometry.corridor([xy(-100,0),xy(100,0)],20);
    const ranges=outside(xy(0,-50,0),xy(0,50,10));
    assert.equal(JSON.stringify(ranges),'[[100000,103000],[107000,110000]]');
});
test('Deux tronçons disjoints : aucun raccourci entre les extrémités arrondies',()=>{
    const outside=geometry.corridor([point(0,0),point(20,0),{...point(80,0),segmentStart:true},point(100,0)],10);
    assert.equal(JSON.stringify(outside(point(0,0),point(100,10))),'[[103000,107000]]');
});
test('Couloirs superposés, arrêt et rayon nul',()=>{
    const outside=geometry.corridor([point(0,0),point(100,0),point(0,0)],0);
    assert.equal(outside(point(0,0),point(100,10)).length,0);
    assert.equal(outside(point(50,0),point(50,10)).length,0);
    assert.equal(outside(xy(50,1,0),xy(50,1,10)).length,1);
});
test('DSS et ASS dans un seul intervalle GPS : sortie limitée à la spéciale',()=>{
    const waypoints=[{...point(25,0),clear:5,type:'dss'},{...point(75,0),clear:5,type:'ass'}];
    const route=[xy(0,50),xy(100,50)];
    const tracks=[point(0,0),point(100,10)].map(Object.freeze);
    const config={mode:'precision',corridorTolerance:20,corridorCoef:2};
    const engine=new ScoringEngine({waypoints,route},config);
    const r=engine.calculateCompetitor({tracks});
    assert.equal(r.penaltiesBox[0].durationSeconds,5);
    assert.equal(r.totalPenalties,10);
    const [line]=geometry.penaltyLines(tracks,r.penaltiesBox,'OFFTRACK');
    assert.equal(Math.round(line[0][1]*111195),20);
    assert.equal(Math.round(line[1][1]*111195),70);
    assert.equal(engine.calculateCompetitor({tracks}).score,r.score);
});
test('La présence du hors-piste ne fractionne pas la survitesse ni son arrondi',()=>{
    const waypoints=[{...point(0,0),clear:5,type:'dss'},{...point(25,0),clear:5,type:'ass'}];
    const route=[xy(0,50),xy(100,50)];
    const tracks=[point(0,0),point(10,1),point(20,2)];
    const engine=new ScoringEngine({waypoints,route},{mode:'precision',speedLimit:32,speedCoef:0.1});
    const r=engine.calculateCompetitor({tracks});
    assert.equal(r.penaltiesBox.length,2);
    assert.equal(r.penaltiesBox[0].durationSeconds,2);
    assert.equal(r.totalPenalties,3);
});

test('200 traversées obliques déterministes comparées à une intégration indépendante',()=>{
    let seed=23;
    const random=()=>((seed=seed*16807%2147483647)/2147483647)*200-100;
    for(let i=0;i<200;i++) {
        const a=random(), b=random(), c=random(), d=random();
        const radius=5+i%30;
        const outside=geometry.corridor([xy(-40,0),xy(40,0)],radius);
        const ranges=outside(xy(a,b,0),xy(c,d,100));
        const measured=ranges.reduce((n,[x,y])=>n+y-x,0);
        let expected=0;
        for(let j=0;j<10000;j++) {
            const t=(j+0.5)/10000;
            const x=Math.max(0,Math.abs(a+(c-a)*t)-40);
            const y=b+(d-b)*t;
            if(x*x+y*y>radius*radius) expected+=10;
        }
        assert.ok(Math.abs(measured-expected)<=12,'cas '+i+' : '+measured+' / '+expected);
    }
});
test('Carte PDF : pas de liaison entre les segments et coordonnées nulles acceptées',()=>{
    const code=fs.readFileSync(path.join(__dirname,'../../js/mapCanvas.js'),'utf8');
    const renderer=vm.runInNewContext(code+';MapCanvas',{GeoTools:geometry});
    const calls=[];
    const ctx=new Proxy({}, {get:(obj,key)=>obj[key]??((...args)=>calls.push([key,...args]))});
    const canvas={width:1200,height:800,getContext:()=>ctx,toDataURL:()=>'image'};
    const route=[point(0,0),point(5,1),{...point(50,2),segmentStart:true},point(100,3)];
    assert.equal(renderer.renderToCanvas(canvas,{route,waypoints:[]},{tracks:route,penaltiesBox:[]}), 'image');
    const drawing=calls.filter(([op])=>op==='lineTo'||op==='moveTo').slice(0,4);
    assert.deepEqual(drawing.map(p=>p[0]),['moveTo','lineTo','moveTo','lineTo']);
    assert.ok(drawing.every(([,x,y])=>Number.isFinite(x)&&Number.isFinite(y)));
});
test('FN et DT sur un même contrôle ferment puis ouvrent la bonne zone',()=>{
    const waypoints=[['dss'],['dn'],['fn','dt'],['ft'],['ass']].map((roles,i)=>({
        ...point(i*100,0),name:String(i),type:roles[0],roles,clear:5,timecontrol:1
    }));
    const tracks=[point(-100,0),...waypoints.map((_,i)=>point(i*100,60*(i+1)))];
    const r=new ScoringEngine({waypoints},{mode:'scratch'}).calculateCompetitor({tracks});
    assert.equal(r.review.length,0);
    assert.ok(Math.abs(r.neutralizedTime-120)<0.01);
    assert.equal(r.stages.length,1);
});
test('ASS et DSS communs puis retour au même point après sortie du cercle',()=>{
    const waypoints=[['dss'],['ass','dss'],['ass']].map((roles,i)=>({
        ...point(i?100:0,0),name:String(i),type:roles[0],roles,clear:5
    }));
    const tracks=[-10,0,100,200,100].map((x,i)=>point(x,i*10));
    const r=new ScoringEngine({waypoints},{mode:'scratch'}).calculateCompetitor({tracks});
    assert.equal(r.review.length,0);
    assert.equal(r.stages.length,2);
    assert.ok(r.stages[1].gross>19);
});
test('Carte PDF : deux WP de même nom conservent leur propre numéro et leur statut',()=>{
    const source=fs.readFileSync(path.join(__dirname,'../../js/mapCanvas.js'),'utf8');
    const renderer=vm.runInNewContext(source+';MapCanvas',{GeoTools:geometry});
    const colors=[],labels=[];
    const ctx=new Proxy({fill(){colors.push(this.fillStyle)},fillText(name){labels.push(name)}},
        {get:(obj,key)=>obj[key]??(()=>{})});
    const canvas={width:1200,height:800,getContext:()=>ctx,toDataURL:()=>'image'};
    const waypoints=[0,100].map(x=>({...point(x,0),name:'Passage',type:'wpm'}));
    const wpLog=waypoints.map((waypoint,i)=>({waypoint,status:i?'MISSED':'VALID'}));
    renderer.renderToCanvas(canvas,{waypoints},{tracks:[],wpLog,penaltiesBox:[]});
    assert.deepEqual(labels.slice(0,2),['1','2']);
    assert.deepEqual(colors.slice(0,2),['#00B894','#D63031']);
});
test('Coupures multiples, seuil strict et nouvelle section GPX au même point',()=>{
    const r=simulate('dss ass',[[0,0],[10,10],[20,11,true],[30,22],[40,33,true],[100,39]],{maxGapSeconds:10});
    assert.equal(r.gaps.length,3);
    assert.deepEqual(Array.from(r.gaps,g=>[g.before,g.after,g.point,g.segment,g.timeout]),[
        [110000,111000,3,true,false],[111000,122000,4,false,true],[122000,133000,5,true,true]]);
    assert.equal(r.firstGap.before,110000);
    assert.equal(r.review.filter(s=>s.includes('Rupture')).length,3);
    assert.equal(r.stages.length,0);
});

for(const [duration,cost] of [[598.999,10],[599.999,5],[600,0],[659.999,0],[660,1],[660.999,1],[661,2]]) {
    test('Fenêtre stricte DN/FN · '+duration+' s',()=>{
        const r=run(duration,5,{timeWindow:'strict'});
        assert.equal(r.totalPenalties,cost);
        assert.equal(r.penaltiesBox.length,cost?1:0);
        assert.ok(Math.abs(r.netTime-20)<1e-8);
        assert.equal(r.review.length,0);
    });
}
test('Historique sans pénalité fantôme et tolérance stricte nulle',()=>{
    for(const duration of [599.999,660,660.001]) assert.equal(run(duration).penaltiesBox.length,0);
    for(const [duration,cost] of [[599.999,5],[600,0],[600.001,1],[601,1],[601.001,2]])
        assert.equal(run(duration,5,{timeWindow:'strict',lateNeutralGrace:0}).totalPenalties,cost);
    assert.equal(run(599.999,0,{timeWindow:'strict'}).totalPenalties,0);
});
test('Transfert DT/FT · durée allowed indépendante de la valeur de neutralisation',()=>{
    const waypoints=['dss','dt','ft','ass'].map((type,i)=>({
        ...point(i*100,0),type,clear:5,neutralization:10,timecontrol:1
    }));
    const tracks=[point(-10,0),point(0,1),point(100,11),point(190,130),point(200,131),point(300,141)];
    const r=new ScoringEngine({waypoints},{mode:'regularity',maxTimeSeconds:18,timeWindow:'strict'})
        .calculateCompetitor({tracks});
    assert.equal(r.netTime,20);
    assert.equal(r.score,3);
    assert.match(r.penaltiesBox[0].desc,/transfert/);
    assert.equal(r.penaltiesBox[0].type,'LATE_CH');
});
test('Une zone ouverte avant DSS ne peut rendre le temps net négatif',()=>{
    const r=simulate('dn dss fn ass',[[0,0],[100,100],[200,110],[300,120]]);
    assert.ok(r.review.some(s=>s.includes('avant le départ')));
    assert.equal(r.neutralizedTime,0);
    assert.equal(r.netTime,r.grossTime);
});

test('Deux répartitions du même temps donnent une égalité exacte au millième',()=>{
    const race=(first,second,config)=>simulate('dss ass dss ass',
        [0,first,40,40+second].flatMap((t,i)=>[[100*i-10,t],[100*i,t+1]]),config);
    const a=race(10.1,20.2);
    const b=race(10,20.3);
    assert.equal(a.grossTime,30.3);
    assert.equal(a.score,b.score);
    assert.equal(race(10.1,20.201).score,30.301);
    const regular={mode:'regularity',maxTimeSeconds:30.299};
    assert.equal(race(10.1,20.2,regular).timePenalty,0.001);
    assert.equal(race(10.1,20.2,regular).score,race(10,20.3,regular).score);
});
test('Le temps neutralisé est déduit sans résidu décimal',()=>{
    const r=run(605.123);
    assert.equal(r.stages[0].net,20);
    assert.equal(r.netTime,20);
    assert.equal(r.neutralizedTime,605.123);
});

test('Une seule pénalité et trois origines si la vitesse limite reste identique',()=>{
    const r=simulate('dss dz fz ass',[[-10,0],[310,16]],{speedLimit:30});
    assert.equal(r.penaltiesBox.length,1);
    const p=r.penaltiesBox[0];
    assert.equal(p.sources.map(s=>s.label).join('/'),'Générale/DZ · WP 2/Générale');
    assert.equal(p.sources[1].end-p.sources[1].start,5000);
    assert.equal(r.totalPenalties,672);
    assert.match(p.desc,/DZ · WP 2/);
});
test('Une DZ plus restrictive remplace la limite générale, puis la FZ la rétablit',()=>{
    const r=simulate('dss dz fz ass',[[-10,0],[310,16]],{speedLimit:60});
    assert.equal(r.penaltiesBox.map(p=>p.limit).join(','),'60,30,60');
    assert.equal(r.totalPenalties,342);
});
for (const types of ['dss ass dss ass','dss dn fn dn fn ass','dss dt ft dt ft ass']) {
    test('Paires disjointes après deux contrôles manqués · '+types,()=>{
        const waypoints=types.split(' ').map((type,i,all)=>({
            ...point(i*100,0),name:type,type,clear:5,timecontrol:1,
            lat:Math.abs(i-(all.length-1)/2)<1?1:0
        }));
        const tracks=[point(-10,0),point(510,52)];
        const r=new ScoringEngine({waypoints},{wptPenalties:{default:0}}).calculateCompetitor({tracks});
        assert.ok(r.review.length);
        if(waypoints.length===4) assert.equal(r.stages.length,0);
        assert.equal(r.neutralizedTime,0);
        assert.equal(r.penaltiesBox.filter(p=>p.type.endsWith('_CH')).length,0);
    });
}
test('Égalité au millième et rang partagé, indépendamment de l’ordre des pilotes',()=>{
    const results=[20,10,20,10,20.001].map(score=>({score}));
    for(const rows of [results,[...results].reverse()]) {
        ScoringEngine.rankResults(rows);
        assert.deepEqual(rows.map(r=>r.rank),[1,1,3,3,5]);
    }
});

// Exemple chiffré du manuel. Trajet rectiligne à 20 m/s.
// Le trou de 200 m dans le couloir perd 20 m de rayon à chaque extrémité.
for (const [mode,expected] of [['time',2400],['regularity',400],['precision',2416]]) {
    test('Rapprochement du manuel · deux spéciales, liaison et deux zones · '+mode,()=>{
        const waypoints=[
            ['dss',0],['dn',100],['fn',700],['wpm',800],['dz',1200],['fz',1205],
            ['ass',1800],['dss',1850],['dt',1900],['ft',2200],['ass',3050]
        ].map(([type,t])=>({
            ...point(t*20+5,0),name:type,type,clear:5,
            ...(type==='wpm'?{lat:1}:{}),
            ...(type==='dn'?{neutralization:10}:{}),
            ...(type==='dt'?{timecontrol:5}:{}),
            ...(type==='dz'?{speedLimit:30}:{})
        }));
        const tracks=[-1,300,900,1100,1500,1820,2400,3051].map(t=>point(t*20,t));
        const route=[-1,999,1009,3051].map(t=>({...point(t*20,t),segmentStart:t===1009}));
        const engine=new ScoringEngine({waypoints,route},{mode,timeWindow:'strict',
            maxTimeSeconds:2000,corridorTolerance:20,corridorCoef:2,wptPenalties:{default:90}});
        const r=engine.calculateCompetitor({tracks});
        assert.equal(r.review.length,0);
        assert.equal(r.grossTime,3000);
        assert.equal(r.neutralizedTime,900);
        assert.equal(r.netTime,2100);
        assert.equal(r.stages.length,2);
        assert.equal(r.penaltiesBox.find(p=>p.type==='OVERSPEED').durationSeconds,5);
        assert.equal(r.score,expected);
    });
}
test('Worker et calcul direct isolent sans trier un retour d’horloge entre segments',()=>{
    const tracks=[point(0,20),point(1,21),{...point(2,10),segmentStart:true},point(3,11)];
    const direct=score(tracks);
    const self={location:{search:''},postMessage(msg){this.reply=msg;}};
    vm.runInNewContext(src.join('\n')+'\n'+fs.readFileSync('js/scoring-worker.js','utf8'),{window:{},self,importScripts(){}});
    self.onmessage({data:{type:'init',roadbook:{waypoints:[]},config:{mode:'scratch'}}});
    self.onmessage({data:{type:'pilot',index:0,tracks}});
    assert.equal(JSON.stringify(self.reply.result),JSON.stringify(direct));
    assert.equal(direct.score,null);
    assert.equal(direct.firstGap.clockReset,true);
    assert.throws(()=>score(tracks.map(p=>({...p,segmentStart:false}))),/point 3/);
});
