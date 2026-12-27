const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const js = name => fs.readFileSync(path.join(__dirname,'../../js',name+'.js'),'utf8');
const app = js('app');
function harness(fetch) {
    const env = {URLSearchParams, AbortController, fetch, setTimeout:()=>{},clearTimeout:()=>{}, console:{log(){},error(){}},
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

const telegramResponse=(result=[],code=200,parameters={})=>({
    ok:code===200,status:code,json:async()=>({ok:code===200,error_code:code,result,parameters})
});
const observation=id=>({update_id:id,message:{date:123,from:{id:99},location:{latitude:49,longitude:4}}});
test('Un conflit ou un refus arrête la collecte sans supprimer le webhook',async()=>{
    for(const code of [401,403,404,409]) {
        const urls=[];
        const h=harness(async url=>{urls.push(url);return telegramResponse([],code);});
        const client=new h.TelegramClient('mock',()=>assert.fail());
        await client.start();
        assert.equal(client.isRunning,false);
        assert.equal(urls.length,1);
        assert.match(urls[0],/getUpdates/);
        assert.match(client.errorMessage,code===409 ? /Conflit/ : /refusé/);
    }
});
test('Temporisation réseau progressive, délai serveur puis retour à la normale',async()=>{
    const responses=[null,null,telegramResponse([],429,{retry_after:42}),telegramResponse()];
    const h=harness(async()=>{const r=responses.shift();if(!r)throw Error('offline');return r;});
    const timers=[];
    h.setTimeout=(fn,delay)=>timers.push(delay);
    const client=new h.TelegramClient('mock',()=>assert.fail());
    await client.start();
    assert.equal(timers.at(-1),1000);
    for(const delay of [2000,42000,1000]) {
        await client.poll();
        assert.equal(timers.at(-1),delay);
    }
    assert.equal(client.failures,0);
    assert.equal(client.errorMessage,'');
    assert.equal(client.lastPollOk,true);
});
test('Arrêt puis reprise : une ancienne réponse ne déplace plus le pilote',async()=>{
    const pending=[],ids=[];
    const h=harness((url,{signal})=>new Promise(resolve=>pending.push({resolve,signal})));
    const client=new h.TelegramClient('mock',p=>ids.push(p.updateId));
    const first=client.start();
    client.stop();
    assert.equal(pending[0].signal.aborted,true);
    const second=client.start();
    pending[1].resolve(telegramResponse([observation(2)]));
    await second;
    pending[0].resolve(telegramResponse([observation(1)]));
    await first;
    assert.deepEqual(ids,[2]);
    assert.equal(client.offset,3);
});
test('Traitement du lot avant avancement, doublons et coordonnées impossibles ignorés',async()=>{
    const bad=observation(1);
    bad.message.location.latitude=91;
    const ids=[];
    const h=harness(async()=>telegramResponse([bad,observation(4),observation(2),observation(2)]));
    const client=new h.TelegramClient('mock',async p=>{
        assert.equal(client.offset,0);
        ids.push(p.updateId);
    });
    await client.start();
    assert.deepEqual(ids,[4,2]);
    assert.equal(client.offset,5);
    await client.poll();
    assert.equal(ids.length,2);
});
test('Un lot interrompu reste récupérable',async()=>{
    const h=harness(async()=>telegramResponse([observation(10),observation(11)]));
    let fail=true;
    const client=new h.TelegramClient('mock',async p=>{if(p.updateId===11 && fail)throw Error('interruption');});
    await client.start();
    assert.equal(client.offset,0);
    fail=false;
    await client.poll();
    assert.equal(client.offset,12);
});
test('Une requête bloquée est annulée et une seule reprise est planifiée',async()=>{
    const timers=[];
    const h=harness((url,{signal})=>new Promise((resolve,reject)=>{
        signal.addEventListener('abort',()=>reject(Error('timeout')));
    }));
    h.setTimeout=(fn,delay)=>{timers.push({fn,delay});return timers.length;};
    const client=new h.TelegramClient('mock',()=>assert.fail());
    const pending=client.start();
    await client.poll();
    assert.equal(timers.length,1);
    assert.equal(timers[0].delay,45000);
    timers[0].fn();
    await pending;
    assert.equal(timers.length,2);
    assert.equal(client.lastPollOk,false);
    assert.equal(client.controller,null);
});
test('Quota dépassé : conserver tout le lot, réessayer localement avant la prochaine requête',async()=>{
    const urls=[],seen=[];
    const last=observation(8);
    last.message.from.id=88;
    const h=harness(async url=>{
        urls.push(url);
        return telegramResponse(urls.length===1?[observation(6),observation(7),last]:[]);
    });
    let writable=false;
    const client=new h.TelegramClient('mock',p=>{
        seen.push(p.updateId);
        return p.id!=='tg_99';
    },()=>{},async ids=>{
        assert.deepEqual([...ids],['tg_99']);
        return writable;
    });
    await client.start();
    assert.deepEqual(seen,[6,7,8]);
    assert.equal(client.offset,0);
    assert.match(client.errorMessage,/Sauvegarde/);
    await client.resume();
    assert.equal(urls.length,1);
    writable=true;
    await client.resume();
    assert.match(urls[1],/offset=9&/);
    assert.deepEqual(seen,[6,7,8]);
    assert.equal(client.pendingBatch,null);
    assert.equal(client.lastPollOk,true);
});
test('Mise en veille, réveils simultanés et retour du réseau sans double lecture',async()=>{
    let calls=0,now=100000;
    const h=harness((url,{signal})=>{
        calls++;
        if(calls>1) return Promise.resolve(telegramResponse());
        return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error())));
    });
    h.Date.now=()=>now;
    h.navigator={onLine:false};
    const client=new h.TelegramClient('mock',()=>assert.fail());
    await client.start();
    assert.equal(calls,0);
    h.navigator.onLine=true;
    const active=client.resume();
    client.resume();
    assert.equal(calls,1);
    now+=46000;
    client.resume();
    await active;
    assert.equal(client.controller,null);
    client.disconnect();
    await client.poll();
    assert.equal(calls,1);
    await Promise.all([client.resume(),client.resume()]);
    assert.equal(calls,2);
    assert.equal(client.lastPollOk,true);
    client.stop();
    client.resume();
    assert.equal(calls,2);
});
test('Un réveil ou un retour réseau respecte le délai de Telegram',async()=>{
    let n=0,now=100000;
    const h=harness(async()=>++n===1?telegramResponse([],429,{retry_after:42}):telegramResponse());
    h.Date.now=()=>now;
    const client=new h.TelegramClient('mock',()=>assert.fail());
    await client.start();
    client.disconnect();
    now+=41000;
    await client.resume();
    assert.equal(n,1);
    assert.equal(client.retryAt-now,1000);
    now+=1000;
    await client.resume();
    assert.equal(n,2);
    assert.equal(client.errorMessage,'');
});
test('La perte réseau pendant une écriture ne coupe pas le traitement local',async()=>{
    let release;
    const h=harness(async()=>telegramResponse([observation(42)]));
    const client=new h.TelegramClient('mock',()=>new Promise(r=>{release=r;}));
    const task=client.start();
    await new Promise(resolve=>setImmediate(resolve));
    client.disconnect();
    release(true);
    await task;
    assert.equal(client.offset,43);
    assert.equal(client.retryAt,0);
    assert.equal(client.offline,true);
});
test('Un lot plein garde la collecte en rattrapage jusqu’à la fin des messages en attente',async()=>{
    const full=Array.from({length:100},(_,i)=>observation(i));
    const replies=[telegramResponse(full),telegramResponse([observation(100)])];
    const h=harness(async()=>replies.shift());
    const client=new h.TelegramClient('mock',()=>true);
    await client.start();
    assert.equal(client.catchingUp,true);
    await client.poll();
    assert.equal(client.catchingUp,false);
    assert.equal(client.offset,101);
});

test('Trace affichée : échéances, insertion tardive, changement de pas et limite de 5 000',()=>{
    const h=harness();
    let data;
    function check(interval) {
        const expected=[];
        let last=-Infinity;
        data.history.forEach((point,i)=>{
            if(point.ts-last>=interval*1000 || i===data.history.length-1) {
                expected.push([point.lat,point.lng]);
                last=point.ts;
            }
        });
        assert.deepEqual(Array.from(h.displayTrail(data.history,interval),v=>[...v]),expected.slice(-5000));
    }
    for(const t of [0,4,8,11,15,20,23,2,10,19,33]) {
        data=h.mergeObservation(data,p(t*1000,t),20);
        check(10);
    }
    check(5);
    for(let i=34;i<27002;i++) data=h.mergeObservation(data,p(i*1000,i),20);
    check(5);
    check(1);
    check(10);
    data.history.length=3;
    check(10);
    data.history.length=0;
    check(10);
});

test('40 min de coupure du PC, 200 pilotes et 48 000 observations disponibles au retour',async()=>{
    let now=1700000000000,backlog=0,calls=0;
    const h=harness(async url=>{
        const offset=Number(new URL(url).searchParams.get('offset'));
        calls++;
        return telegramResponse(Array.from({length:Math.min(100,backlog-offset)},(_,i)=>{
            const id=offset+i;
            const update=observation(id);
            update.message.from.id=1+id%200;
            update.message.date=1700000000+10*Math.floor(id/200);
            return update;
        }));
    });
    h.Date.now=()=>now;
    const data=new Map();
    const client=new h.TelegramClient('mock',point=>{
        data.set(point.id,h.mergeObservation(data.get(point.id),point,20));
        return true;
    });
    await client.start();
    client.disconnect();
    now+=40*60000;
    backlog=48000;
    await client.resume();
    assert.equal(client.retryAt-now,250);
    for(let i=0;i<480 && client.catchingUp;i++) await client.poll();
    assert.equal(client.catchingUp,false);
    assert.equal(client.retryAt-now,1000);
    assert.equal(calls,482);
    assert.equal(client.offset,48000);
    assert.equal(data.size,200);
    for(const pilot of data.values()){
        assert.equal(pilot.history.length,240);
        assert.equal(pilot.history[239].ts,now-10000);
    }
});
