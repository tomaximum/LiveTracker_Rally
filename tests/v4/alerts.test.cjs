const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const js=name=>fs.readFileSync(path.join(__dirname,'../../js',name+'.js'),'utf8');
const route=[{lat:0,lng:0},{lat:0,lng:0.1}];
function setup(settings={}) {
    const env={Date:{now:()=>env.now},now:1000000};
    vm.runInNewContext([js('geo'),js('alerts'),'globalThis.Engine=AlertEngine;'].join('\n'),env);
    const engine=new env.Engine({offRouteThresh:200,immobileThresh:5,...settings});
    const alerts=[],returns=[];
    engine.onAlert=a=>alerts.push(a);
    engine.onResolve=a=>returns.push(a);
    // Écart en mètres au nord du parcours, un relevé par appel.
    let ts=900000;
    const fix=(metres,at=ts+=10000)=>engine.check({id:'1',name:'A',lat:metres/111195,lng:0.05,lastUpdate:at,lastMoved:env.now},route);
    return {env,engine,alerts,returns,fix};
}
test('Hors trace : un point aberrant isolé ou répété ne déclenche rien',()=>{
    const {alerts,fix}=setup();
    for(const m of [0,900,0,900,900,0,900]) fix(m);
    assert.equal(alerts.length,0);
});
test('Hors trace : un écart confirmé alerte une seule fois, le retour est signalé',()=>{
    const {alerts,returns,fix}=setup();
    fix(900);fix(900);
    assert.equal(alerts.length,0);
    fix(650);fix(700);
    assert.equal(alerts.length,1);
    assert.match(alerts[0].message,/s'écarte de 650 m/);
    fix(0);
    assert.equal(returns.length,1);
    fix(900);
    assert.equal(alerts.length,1);
});
test('Hors trace : réglage à un relevé, même relevé et relevé ancien non recomptés',()=>{
    const quick=setup({offRouteCount:1});
    quick.fix(900);
    assert.equal(quick.alerts.length,1);
    const {alerts,fix}=setup({offRouteCount:2});
    fix(900,950000);fix(900,950000);fix(900,940000);
    assert.equal(alerts.length,0);
    fix(900,960000);
    assert.equal(alerts.length,1);
});
test('Hors trace : la surveillance périodique conserve le décompte, le retrait du parcours l’efface',()=>{
    const {engine,alerts,fix,env}=setup();
    const same={id:'1',name:'A',lat:1,lng:1,lastUpdate:910000,lastMoved:env.now};
    fix(900);fix(900);
    engine.check(same,null);
    fix(900);
    assert.equal(alerts.length,1);
    const other=setup();
    other.fix(900);other.fix(900);
    other.engine.check(same,[]);
    assert.equal(other.engine.offRouteAtLoss('1'),0);
    other.fix(900);
    assert.equal(other.alerts.length,0);
});
test('Perte de signal : arrêt préalable distinct d’un silence en mouvement',()=>{
    const lost=stopped=>{
        const {engine,alerts}=setup();
        engine.setOffline('1','A',true,{id:'1',lastUpdate:800000,lastMoved:800000-stopped});
        return alerts[0];
    };
    const moving=lost(59999);
    assert.equal(moving.stopped,false);
    assert.match(moving.message,/Hors Ligne/);
    assert.doesNotMatch(moving.message,/arrêt/);
    const stopped=lost(4*60000);
    assert.equal(stopped.type,'offline');
    assert.equal(stopped.stopped,true);
    assert.match(stopped.message,/arrêt d'au moins 4 min/);
    // Donnée ancienne ou incomplète : ne pas inventer un arrêt.
    const {engine,alerts}=setup();
    engine.setOffline('1','A',true,{id:'1',lastUpdate:800000});
    engine.setOffline('2','B',true);
    assert.deepEqual(alerts.map(a=>a.stopped),[false,false]);
});
test('Perte de signal avant confirmation : l’écart est transmis quand même',()=>{
    const {engine,alerts,fix}=setup();
    fix(900);
    engine.setOffline('1','A',true,{id:'1',lastUpdate:910000,lastMoved:910000});
    assert.equal(alerts.length,1);
    assert.match(alerts[0].message,/dernier relevé à 900 m de la trace/);
    const back=setup();
    back.fix(900);back.fix(0);
    back.engine.setOffline('1','A',true,{id:'1',lastUpdate:920000,lastMoved:920000});
    assert.doesNotMatch(back.alerts[0].message,/trace/);
});
