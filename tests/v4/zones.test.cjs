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
        const cfg={order:'normal',wptPenalties:{default:0},survitesse:rds?{type:'temps_gagne'}:null};
        const r=new ScoringEngine({waypoints},cfg).calculateCompetitor({tracks:[{lat:0,lon:0,time:1000},{lat:0,lon:100/111195,time:11000}]});
        assert.equal(r.penaltiesBox.find(p=>p.type==='OVERSPEED').lastTime,rds?11000:8900);
    }
});
test('Les réglages des transferts ne modifient pas les neutralisations',()=>{
    const engine=new ScoringEngine({}, {zones_horaires:{neutralisation:rules,transfert:{...rules,retard_par_s:3,maximum:5}}});
    const cost=end=>engine.timeControlPenalty({time:0,end,wp:{timecontrol:10}}, {},661000).cost;
    assert.equal(cost('fn'),2);
    assert.equal(cost('ft'),5);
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
