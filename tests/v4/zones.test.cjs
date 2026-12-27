const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {ScoringEngine,GPXParser}=require('node:vm').runInNewContext(['geo','parser','scoring'].map(p=>fs.readFileSync('js/'+p+'.js','utf8')).join('\n')+'\n;({ScoringEngine,GPXParser})',{window:{}});
const rules={tolerance_ms:60000,avance_par_s:5,retard_par_s:1};
for(const end of ['fn','ft']) test(end+' : bornes à la milliseconde et plafond indépendant',()=>{
    const zone=end==='fn'?'neutralisation':'transfert';
    for(const maximum of [undefined,200,0]){
        const engine=new ScoringEngine({}, {reglement:{zones_horaires:{[zone]:{...rules,maximum}}}});
        for(const [t,value] of [[540000,300],[599000,5],[600000,0],[659999,0],[660000,1],[661000,2],[720000,61],[900000,241]]){
            const p=engine.timeControlPenalty({time:0,end,wp:{timecontrol:10}}, {},t);
            assert.equal(p?.cost??0,Math.min(value,maximum??Infinity));
        }
    }
});
test('Les trois zones exigent une vitesse',()=>{
    for(const role of ['dn','dt','dz']) assert.ok(GPXParser.audit([{roles:[role]}]).some(i=>i.message.includes('vitesse')));
});
test('FZ absent : continuer au-delà du point intérieur et fermer après la sortie prévue sauf en RDS',()=>{
    const wp=(x,type,y=0)=>({lat:y/111195,lon:x/111195,clear:1,type,speedLimit:10});
    const waypoints=[wp(10,'dz'),wp(30,'wpm'),wp(50,'fz',100),wp(80,'wpm')];
    for(const rds of [false,true]){
        const cfg={order:'normal',wptPenalties:{default:0},survitesse:rds?{type:'temps_gagne',par_s:1,paliers:[{au_dela_kmh:0,multiplicateur:10}]}:null};
        const r=new ScoringEngine({waypoints},cfg).calculateCompetitor({tracks:Array.from({length:11},(_,i)=>({lat:0,lon:i*10/111195,time:1000+i*1000,speedKmh:36}))});
        assert.equal(r.penaltiesBox.find(p=>p.type==='OVERSPEED').lastTime,rds?11000:8900);
    }
});
test('Les réglages des transferts ne modifient pas les neutralisations',()=>{
    const engine=new ScoringEngine({}, {zones_horaires:{neutralisation:rules,transfert:{...rules,retard_par_s:3,maximum:5}}});
    const cost=end=>engine.timeControlPenalty({time:0,end,wp:{timecontrol:10}}, {},661000).cost;
    assert.equal(cost('fn'),2);
    assert.equal(cost('ft'),5);
});
const point=(x,ms)=>({lat:0,lon:x/111195,time:1000+ms});
const engine=(config,w=[])=>new ScoringEngine({waypoints:w},{order:'normal',wptPenalties:{default:900},...config});
test('Plafond d’étape et total avant plafond',()=>{
    for(const n of [7199,7200,7201]) {
        const r=engine({penalite_max:7200,wptPenalties:{default:n}},[{...point(500,0),clear:5,type:'wpm'}])
            .calculateCompetitor({tracks:[point(0,0),point(1,1000)]});
        assert.equal(r.totalBeforeLimit,n);
        assert.equal(r.totalPenalties,Math.min(n,7200));
    }
});
test('Régularité des deux côtés de la référence et signalement sans sanction',()=>{
    for(const [seconds,expected] of [[3590,20],[3600,0],[3610,10]]){
        const r=engine({mode:'regularity',reglement:{temps_max_ms:3600000,regularite:{reference_ms:3600000,avance_par_s:2,retard_par_s:1}}})
            .calculateCompetitor({tracks:[point(0,0),point(50,seconds*1000)]});
        assert.equal(r.score,expected);
        assert.equal(r.review.length,Number(seconds>3600));
    }
});
test('La limite de catégorie ne remplace jamais celle de la zone. Freinage dans le DZ',()=>{
    const w=[{...point(300,0),clear:50,type:'dz',speedLimit:50},{...point(800,0),clear:10,type:'fz'}];
    for(const debut_limite_dz of ['sortie','entree']){
        const r=engine({debut_limite_dz,speedLimit:130,vitesse_categorie_kmh:110},w).calculateCompetitor({tracks:[point(0,0),point(1000,30000)]});
        assert.equal(r.penaltiesBox.map(p=>Math.round(p.maxOver)).join(','),'10,70,10');
        assert.equal(r.penaltiesBox[1].startTime,debut_limite_dz==='sortie'?11500:8500);
    }
});
test('Temps gagné : valeur de référence, seuils stricts et point isolé',()=>{
    const rule={type:'temps_gagne',par_s:10,paliers:[10,20,40,80].map((multiplicateur,i)=>({au_dela_kmh:5*i,multiplicateur}))};
    assert.equal(ScoringEngine.timeGained(135.37,48,40,rule),406);
    for(const [v,k] of [[45,10],[50,20],[55,40],[56,80]])
        assert.equal(ScoringEngine.timeGained(100,v,40,rule),Math.floor((9-360/v)*k*10));
    const r=engine({speedLimit:40,survitesse:rule}).calculateCompetitor({tracks:[point(0,0),point(50,1000),point(51,2000)]});
    assert.equal(r.totalPenalties,0);
});
test('Forfaits proposés à la direction, jamais appliqués au calcul',()=>{
    const rules={temps_max_ms:7200000,penalite_max:100,non_parti:{temps_ms:7200000,penalite:999},
        non_arrive:{temps_ms:5400000,penalite:42}};
    assert.equal(ScoringEngine.proposedTime(rules,'non_parti').penalite,999);
    const r=engine({reglement:rules},[{...point(0,0),type:'dss',clear:2}]).calculateCompetitor({tracks:[point(0,0),point(10,1000)]});
    assert.equal(r.proposal.temps_ms,5400000);
    assert.equal(r.totalPenalties,0);
    assert.equal(r.score,0);
});
for(const [start,end] of [['dz','fz'],['dn','fn'],['dt','ft']]) {
    for(const order of ['normal','sequentiel']) test(start+' : la sortie réelle prime sur un WP ultérieur franchi avant elle · '+order,()=>{
        const wp=(x,type)=>({lat:0,lon:x/111195,clear:5,type,speedLimit:10});
        const waypoints=[wp(100,start),wp(900,end),wp(500,'wpm')];
        const tracks=[{lat:0,lon:0,time:1000},{lat:0,lon:1000/111195,time:101000}];
        const r=new ScoringEngine({waypoints},{order,wptPenalties:{default:0}}).calculateCompetitor({tracks});
        const p=r.penaltiesBox.find(p=>p.type==='OVERSPEED');
        assert.equal(p.startTime,10500);
        assert.equal(p.lastTime,90500);
        assert.equal(Math.round(p.cost),2080);
    });
}
test('Aucun remplacement silencieux d’un barème inconnu ou non implémenté',()=>{
    for(const survitesse of [{type:'releves'},{type:'autre'},{type:'personnel',par_kmh:false,par_s:2},
        {type:'temps_gagne',par_s:0,paliers:[]}])
        assert.throws(()=>engine({reglement:{survitesse}}),/Barème/);
    const cfg={speedLimit:20,reglement:{survitesse:{type:'personnel',par_kmh:true,par_s:2}}};
    assert.equal(engine(cfg).calculateCompetitor({tracks:[point(0,0),point(10,1000)]}).totalPenalties,32);
});
