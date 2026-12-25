const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const js = name => fs.readFileSync(path.join(__dirname,'../../js',name+'.js'),'utf8');
const app = js('app');
function harness(fetch) {
    const env = {URLSearchParams, fetch, setTimeout:()=>{}, console:{log(){},error(){}},
        state:{participants:new Map(),routePoints:[],settings:{telegramToken:'mock',alertChatId:'mock'}},
        Date:{now:()=>1000000}};
    env.window=env;
    const source=[js('geo'),js('telegram-client'),js('alerts'),
        app.slice(app.indexOf('function updateParticipant('),app.indexOf('function createParticipantMarker(')),
        app.slice(app.indexOf('async function sendSafetyAlert(')),
        'state.alertEngine=new AlertEngine({immobileThresh:1,offRouteThresh:100});'].join('\n');
    vm.runInNewContext(source, env);
    return env;
}
const p=(time,x=0)=>({id:'1',name:'A',lat:0,lng:x/111195,lastUpdate:time,updateId:time});
test('Lot Telegram différé : heure source, ordre, réception, dédoublonnage',async()=>{
    const result=[3,1,2,2].map(n=>({update_id:n,edited_message:{date:50,edit_date:100+n*10,
        from:{id:123},location:{latitude:0,longitude:n}}}));
    const h=harness(async()=>({json:async()=>({ok:true,result})}));
    let current;
    const bot=new h.TelegramClient('mock',d=>{current=h.mergeObservation(current,d,20)});
    bot.isRunning=true;
    await bot.poll();
    assert.deepEqual(Array.from(current.history,h=>h.ts),[110000,120000,130000]);
    assert.equal(current.lng,3);
    assert.equal(current.lastUpdate,130000);
    assert.equal(current.receivedTime,1000000);
    assert.equal(h.displayTrail(current.history,30).length,2);
});
test('77 m à basse vitesse sans faux arrêt',()=>{
    const h=harness();
    let d;
    for(let i=0;i<8;i++) d=h.mergeObservation(d,p(930000+i*10000,i*11),20);
    h.state.alertEngine.check(d,[]);
    assert.equal(h.state.alertEngine.getWorstStatus('1'),'ok');
    assert.equal(d.lastMoved,990000);
});
test('Immobilité détectée sans roadbook',()=>{
    const h=harness();
    let d=h.mergeObservation(null,p(930000),20);
    d=h.mergeObservation(d,p(1000000,2),20);
    h.state.alertEngine.check(d,[]);
    assert.equal(h.state.alertEngine.getWorstStatus('1'),'immobile');
});
test('Restauration et visibilité sans nouveau point',()=>{
    const h=harness();
    const d=h.mergeObservation(null,p(930000),20);
    h.state.map={hasLayer:()=>false};
    h.savePilotToLocal=()=>{};
    h.state.participants.set('1',{data:d});
    h.updateParticipant({...d,hidden:true},true);
    assert.equal(d.history.length,1);
    assert.equal(h.state.participants.get('1').data.lastMoved,930000);
});
test('Le plafonnement de la carte ne tronque pas les données',()=>{
    const h=harness();
    const history=Array.from({length:5100},(_,i)=>({ts:i*10000,lat:0,lng:0}));
    const d=h.mergeObservation({history,lat:0,lng:0,lastUpdate:50990000},p(51000000),20);
    assert.equal(h.displayTrail(d.history,10).length,5000);
    assert.equal(d.history.length,5101);
});
for (const [http,api] of [[false,false],[true,false],[true,true]]) {
    test('Notification : HTTP '+http+' et réponse Telegram '+api,async()=>{
        const h=harness(async()=>({ok:http,json:async()=>({ok:api})}));
        assert.equal(await h.sendSafetyAlert('test'),http&&api);
    });
}
test('Les mises à jour Telegram préservent la fiche et le dossard',()=>{
    const h=harness();
    const d=h.mergeObservation(null,p(990000),20);
    Object.assign(d,{bib:'031',alias:'Alice',category:'SSV'});
    const next=h.mergeObservation(d,p(1000000,30),20);
    assert.equal(next.name,'Alice');
    assert.equal(next.category,'SSV');
    assert.equal(next.bib,'031');
});
