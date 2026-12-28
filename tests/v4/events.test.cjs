const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const {IDBFactory}=require('fake-indexeddb');
const read=f=>fs.readFileSync(path.join(__dirname,'../..',f),'utf8');

function page(t,source=null,id='') {
    const dom=new JSDOM(read('index.html'),{url:'https://example.org/?rally='+id,runScripts:'outside-only'});
    const w=dom.window;
    t.after(()=>w.close());
    w.indexedDB=source?.indexedDB || new IDBFactory();
    w.IDBKeyRange=require("fake-indexeddb").IDBKeyRange;
    if(source) for(const k of Object.keys(source.localStorage)) w.localStorage.setItem(k,source.localStorage.getItem(k));
    w.document.addEventListener=()=>{};
    const ctx=dom.getInternalVMContext();
    for(const f of ['events','storage','geo','parser','scoring','simulator','rallyranking_bridge'])
        new vm.Script(read('js/'+f+'.js'),{filename:f}).runInContext(ctx);
    w.run=code=>vm.runInContext(code,ctx);
    return w;
}
test('Base historique et événement neuf : séparation des pilotes, réglages et incidents',async t=>{
    const a=page(t);
    a.localStorage.setItem(a.RallyEvents.settingsKey,'{"telegramToken":"exemple"}');
    a.localStorage.setItem(a.RallyEvents.incidentKey,'[{"log":[],"step":1}]');
    await a.dbSavePilot('1',{name:'Ada',lat:49,lng:4,lastMoved:90,movementAnchor:{lat:49,lng:4}});
    const id=await a.RallyEvents.create('Épreuve B');
    const b=page(t,a,id);
    assert.equal(b.RallyEvents.current.name,'Épreuve B');
    assert.equal(b.localStorage.getItem(b.RallyEvents.settingsKey),null);
    assert.equal(b.localStorage.getItem(b.RallyEvents.incidentKey),null);
    assert.equal((await b.dbGetAllPilots()).length,0);
    assert.equal((await a.dbGetAllPilots())[0].lastMoved,90);
    assert.equal(a.RallyEvents.database,'LiveTrackRallyDB');
});
test('Copie intégrale : GPX, paramètres, incidents, ancre de déplacement, aucun jeton',async t=>{
    const a=page(t);
    const demo=a.RallySimulator.demo();
    a.localStorage.setItem(a.RallyEvents.settingsKey,'{"telegramToken":"ne-pas-copier"}');
    a.localStorage.setItem(a.RallyEvents.incidentKey,'[{"log":[],"step":2}]');
    a.rrState.roadbook=demo;
    a.rrState.pilots=a.RallySimulator.generate(demo,1).ranking.pilots.map(p=>({gpx:{name:p.name,_xml:p.xml}}));
    a.document.getElementById('rr-cfg-name').value='Test export';
    await a.dbSaveGpx('r','A',demo._xml,'#ababab',true,false);
    await a.dbSavePilot('p',{name:'Émile',lat:49,lng:4,movementAnchor:{lat:49,lng:4},history:[{lat:49,lng:4,ts:123}]});
    await a.RallyEvents.save();
    const backup=JSON.stringify(await a.RallyEvents.archive());
    assert.ok(!backup.includes('ne-pas-copier'));
    const id=await a.RallyEvents.create('Copie',JSON.parse(backup));
    const b=page(t,a,id);
    await b.RallyEvents.restore();
    assert.equal(b.document.getElementById('rr-cfg-name').value,'Test export');
    assert.equal(b.rrState.roadbook.waypoints.length,8);
    assert.equal(b.rrState.pilots.length,1);
    const routes=await b.dbGetAllGpx();
    assert.equal(routes.length,1);
    assert.equal(routes[0].visible,true);
    assert.equal(routes[0].monitored,false);
    assert.equal((await b.dbGetAllPilots())[0].movementAnchor.lng,4);
    assert.equal(JSON.parse(b.localStorage.getItem(b.RallyEvents.incidentKey))[0].step,2);
    await b.dbClearAll();
    assert.equal((await b.dbGetAllPilots()).length,0);
    assert.equal((await a.dbGetAllPilots()).length,1);
});
test('Archive invalide refusée avant enregistrement',async t=>{
    const a=page(t);
    await assert.rejects(a.RallyEvents.create('Erreur',{format:'incorrect'}));
    assert.equal(a.RallyEvents.entries().length,1);
});
test('Simulation sur 30 GPX : 5 abandons, 5 coupures, 20 classables',t=>{
    const a=page(t);
    const course=a.RallySimulator.demo();
    const archive=a.RallySimulator.generate(course);
    let review=0,gaps=0,stops=0,speed=0;
    const engine=a.run("new ScoringEngine(RallySimulator.demo(),{mode:'scratch',wptPenalties:{default:900},speedCoef:1})");
    for(const pilot of archive.ranking.pilots) {
        const {trackPoints}=a.GPXParser.parse(pilot.xml,{pilot:true});
        const r=engine.calculateCompetitor({tracks:trackPoints});
        if(r.review.length)review++;
        if(pilot.name.endsWith('Normal')) assert.equal(r.totalPenalties,0);
        if(trackPoints.some(p=>p.segmentStart))gaps++;
        if(trackPoints.some((p,i)=>i&&trackPoints[i-1].lon===p.lon))stops++;
        if(r.penaltiesBox.some(p=>p.type==='OVERSPEED'))speed++;
    }
    assert.equal(review,10);
    assert.equal(gaps,5);
    assert.equal(stops,5);
    assert.equal(speed,5);
});
test('Simulation isolée et rejet des tracés discontinus',async t=>{
    const a=page(t);
    const course=a.RallySimulator.demo();
    const id=await a.RallyEvents.create('Simulation',a.RallySimulator.generate(course,2));
    const b=page(t,a,id);
    assert.equal(b.RallyEvents.simulation,true);
    assert.equal(a.RallyEvents.simulation,false);
    await b.RallyEvents.restore();
    assert.equal(b.rrState.pilots.length,2);
    course.route[2].segmentStart=true;
    assert.throws(()=>a.RallySimulator.generate(course,1),/continu/);
});
test('Ordre des waypoints : prêt dans une simulation neuve, à choisir pour une ancienne archive',async t=>{
    const a=page(t);
    const data=a.RallySimulator.generate(a.RallySimulator.demo(),2);
    const order=async archive=>{
        const w=page(t,a,await a.RallyEvents.create('Ordre',archive));
        await w.RallyEvents.restore();
        return w.document.getElementById('rr-cfg-order').value;
    };
    assert.equal(await order(data),'normal');
    data.ranking.config['rr-cfg-order']='sequentiel';
    assert.equal(await order(data),'sequentiel');
    delete data.ranking.config['rr-cfg-order'];
    assert.equal(await order(data),'');
});
test('Journal sportif : deux fenêtres, notes conservées après copie et aucune écriture dans un autre rallye',async t=>{
    const a=page(t), b=page(t,a);
    const note=(w,author)=>({id:'sport-'+w.crypto.randomUUID(),date:new Date().toISOString(),
        author,pilot:'12',kind:'note',reason:'Contrôle du passage'});
    const n=note(a,'A');
    await Promise.all([a.RallyEvents.appendSport(n),b.RallyEvents.appendSport(note(b,'B'))]);
    await assert.rejects(a.RallyEvents.appendSport({...n,reason:'Modification'}));
    const backup=await a.RallyEvents.archive();
    assert.equal(backup.sportLog.length,2);
    const id=await a.RallyEvents.create('Copie',backup);
    const copy=page(t,a,id);
    assert.equal((await copy.RallyEvents.sportRecords()).length,2);
    await copy.RallyEvents.appendSport(note(copy,'C'));
    assert.equal((await a.RallyEvents.sportRecords()).length,2);
    assert.equal((await copy.RallyEvents.sportRecords()).length,3);
    await assert.rejects(a.RallyEvents.create('Invalide',{...backup,sportLog:[{...n,id:'session'}]}),/Journal/);
    delete backup.sportLog;
    const old=page(t,a,await a.RallyEvents.create('Archive ancienne',backup));
    assert.equal((await old.RallyEvents.sportRecords()).length,0);
});

test('Blocs GPS : écriture du seul bloc actif, insertion ancienne, vidage et suppression',async t=>{
    const a=page(t);
    const history=Array.from({length:193},(_,i)=>({ts:i*10,lat:49,lng:4}));
    const data={name:'A',lat:49,lng:4,history};
    await a.dbSavePilot('1',data);
    const conn=await a.initDB();
    const tx=conn.transaction.bind(conn);
    const sizes=[];
    conn.transaction=(...args)=>{
        const tr=tx(...args);
        if(tr.mode==='readwrite'){
            const store=tr.objectStore('liveTracks');
            const put=store.put.bind(store);
            store.put=(rows,k)=>{sizes.push(rows.length);return put(rows,k);};
        }
        return tr;
    };
    history.push({ts:1940,lat:49,lng:4});
    await a.dbSavePilot('1',data);
    assert.deepEqual(sizes,[2]);
    history.splice(1,0,{ts:5,lat:49,lng:4});
    await a.dbSavePilot('1',data);
    assert.deepEqual((await a.dbGetAllPilots())[0].history,history);
    await a.dbSavePilot('2',{...data,history:[]});
    await a.dbDeletePilot('1');
    assert.equal((await a.dbGetAllPilots()).length,1);
    const count=tx('liveTracks').objectStore('liveTracks').count();
    await new Promise(resolve=>count.onsuccess=resolve);
    assert.equal(count.result,0);
});
test('Interruption entre les blocs et la fiche : restauration atomique et reprise',async t=>{
    const a=page(t);
    const history=Array.from({length:64},(_,i)=>({ts:i,lat:49,lng:4}));
    const data={name:'A',lat:49,lng:4,history};
    await a.dbSavePilot('A',data);
    const conn=await a.initDB();
    const tx=conn.transaction.bind(conn);
    conn.transaction=(...args)=>{
        const tr=tx(...args);
        const store=tr.objectStore('pilots');
        store.put=()=>{throw Error('Écriture interrompue');};
        return tr;
    };
    history.push({ts:64,lat:50,lng:4});
    data.lat=50;
    await assert.rejects(a.dbSavePilot('A',data),/interrompue/);
    conn.transaction=tx;
    const [old]=await a.dbGetAllPilots();
    assert.equal(old.lat,49);
    assert.equal(old.history.length,64);
    await a.dbSavePilot('A',data);
    assert.deepEqual((await a.dbGetAllPilots())[0].history,history);
});
test('Migration IndexedDB v2 : pas de réécriture avant le premier ajout, puis lecture en blocs',async t=>{
    const a=page(t);
    const old=await new Promise((resolve,reject)=>{
        const req=a.indexedDB.open(a.RallyEvents.database,2);
        req.onupgradeneeded=()=>{
            for(const name of ['pilots','gpx','ranking']) req.result.createObjectStore(name,{keyPath:'id'});
        };
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);
    });
    const data={id:'1',name:'A',lat:49,lng:4,history:[{lat:49,lng:4,ts:123}]};
    const tx=old.transaction('pilots','readwrite');
    tx.objectStore('pilots').put(data);
    await new Promise(resolve=>tx.oncomplete=resolve);
    old.close();
    const [pilot]=await a.dbGetAllPilots();
    assert.deepEqual(pilot,data);
    pilot.history.push({lat:49,lng:4,ts:456});
    await a.dbSavePilot('1',pilot);
    const b=page(t,a);
    assert.deepEqual((await b.dbGetAllPilots())[0].history,pilot.history);
    await b.dbClearAll();
    assert.equal((await b.dbGetAllPilots()).length,0);
});
test('Copie du PC course : le lieu annoncé et la dernière position restent distincts',async t=>{
    const a=page(t);
    const archive=await a.RallyEvents.archive();
    archive.incidents=[{type:'manual',pid:'P1',step:1,channel:'Radio',message:'Panne',
        position:{lat:48,lng:4,ts:123},reported:{lat:48.2,lng:-1.4},
        log:[{ts:999,text:'Acquitter',operator:'PC'}]}];
    const id=await a.RallyEvents.create('Copie PC',archive);
    const b=page(t,a,id);
    const saved=JSON.parse(b.localStorage.getItem(b.RallyEvents.incidentKey));
    assert.deepEqual(saved,archive.incidents);
    archive.incidents[0].reported.lng=181;
    assert.throws(()=>a.RallyEvents.check(archive),/Journal invalide/);
    archive.incidents[0].reported.lng=0;
    archive.incidents[0].position.lat='48N';
    assert.throws(()=>a.RallyEvents.check(archive),/Journal invalide/);
});
test('Migration des anciennes traces et restauration des identifiants de classement',async t=>{
    const a=page(t);
    const old=a.RallySimulator.generate(a.RallySimulator.demo(),2);
    const id=await a.RallyEvents.create('Ancienne session',old);
    const b=page(t,a,id),parallel=page(t,a,id);
    await Promise.all([b.RallyEvents.restore(),parallel.RallyEvents.restore()]);
    const ids=b.rrState.pilots.map(p=>p.gpx.pilotId);
    assert.equal(parallel.rrState.pilots.map(p=>p.gpx.pilotId).join(),ids.join());
    assert.equal(new Set(ids).size,2);
    assert.ok(ids.every(Boolean));
    const c=page(t,b,id);
    await c.RallyEvents.restore();
    assert.deepEqual(c.rrState.pilots.map(p=>p.gpx.pilotId).join(),ids.join());
    const archive=await c.RallyEvents.archive();
    archive.ranking.pilots[1].pilotId=ids[0];
    assert.throws(()=>c.RallyEvents.check(archive),/en double/);
    delete archive.ranking.pilots[1].pilotId;
    assert.throws(()=>c.RallyEvents.check(archive),/invalides/);
});

test('Calcul interrompu : reprise unique, ancien onglet et journal atomique',async t=>{
    const a=page(t);
    const id=await a.RallyEvents.create('Reprise',a.RallySimulator.generate(a.RallySimulator.demo(),2));
    const b=page(t,a,id);
    await b.RallyEvents.restore();
    const settings={mode:'time',speedLimit:71};
    const run=b.RallyEvents.startCalculation(settings);
    await run.ready;
    const c=page(t,a,id),d=page(t,a,id);
    await Promise.all([c.RallyEvents.restore(),d.RallyEvents.restore()]);
    assert.equal(c.document.getElementById('rr-recovery').hidden,false);
    const claim=c.RallyEvents.startCalculation(settings,run.token);
    assert.equal(await claim.ready,true);
    assert.equal(await d.RallyEvents.startCalculation(settings,run.token).ready,false);
    await d.RallyEvents.dismissRun(run.token);
    const record={kind:'calculation',id:'sport-'+a.crypto.randomUUID(),date:new Date().toISOString(),
        settings,rows:[],review:[]};
    await b.RallyEvents.appendSport(record,run.token);
    await assert.rejects(c.RallyEvents.appendSport(record,claim.token));
    const e=page(t,a,id);
    await e.RallyEvents.restore();
    assert.equal(e.document.getElementById('rr-recovery').hidden,false);
    await c.RallyEvents.appendSport({...record,id:'sport-'+a.crypto.randomUUID()},claim.token);
    const f=page(t,a,id);
    await f.RallyEvents.restore();
    assert.equal(f.document.getElementById('rr-recovery').hidden,true);
    assert.equal((await f.RallyEvents.sportRecords()).length,2);
});

test('Une archive désordonnée ou sans heure est rejetée avant création',async t=>{
    const w=page(t);
    const data=await w.RallyEvents.archive();
    const point={lat:48,lng:4,ts:5};
    data.pilots=[{...point,name:'A',id:'a',history:[point,{...point,ts:4}]}];
    await assert.rejects(w.RallyEvents.create('Copie',data),/Historique pilote/);
    delete data.pilots[0].history[1].ts;
    assert.throws(()=>w.RallyEvents.check(data),/Historique pilote/);
    assert.equal(w.RallyEvents.entries().length,1);
});
test('Archive : identifier le pilote dont le temps recule',async t=>{
    const a=page(t), archive=a.RallySimulator.generate(a.RallySimulator.demo());
    const p=archive.ranking.pilots[0];
    p.name='Pilote test 42';
    let index=0;
    p.xml=p.xml.replace(/<time>[^<]+<\/time>/g,x=>++index===2?'<time>2001-01-01T00:00:00Z</time>':x);
    await assert.rejects(a.RallyEvents.create('Erreur',archive),/Pilote test 42.*Heure/);
    assert.equal(a.RallyEvents.entries().length,1);
});
test('Archives : points cachés, accord suspendu et retrait motivé atomique',async t=>{
    const a=page(t), archive=a.RallySimulator.generate(a.RallySimulator.demo(),2);
    const pilot=archive.ranking.pilots[0];
    const time=a.GPXParser.parse(pilot.xml,{pilot:true}).trackPoints[0].time;
    const pass={waypoint:2,time,author:'Directeur',reason:'Radio'};
    pilot.passes=[pass];
    pilot.suspendedPasses=[{...pass,waypoint:3,time:time-1000}];
    archive.ranking.roadbook.hiddenWaypoints=[4];
    const id=await a.RallyEvents.create('Accords',archive);
    const b=page(t,a,id);
    await b.RallyEvents.restore();
    const gpx=b.rrState.pilots[0].gpx;
    assert.equal(b.rrState.roadbook.waypoints[3].hidden,true);
    assert.equal(gpx.suspendedPasses.length,1);
    await assert.rejects(b.RallyEvents.withdraw(gpx,gpx.passes[0],'','erreur'));
    assert.equal(gpx.passes.length,1);
    await b.RallyEvents.withdraw(gpx,gpx.passes[0],'PC','Erreur de numéro');
    const saved=await b.RallyEvents.archive();
    assert.equal(saved.ranking.pilots[0].passes.length,0);
    assert.equal(saved.ranking.roadbook.hiddenWaypoints[0],4);
    assert.match(saved.sportLog.at(-1).reason,/Retrait WP 2.*Erreur de numéro/);
});
test('Trace de secours : préserver les deux segments, refuser le classement automatique',async t=>{
    const a=page(t), archive=a.RallySimulator.generate(a.RallySimulator.demo(),1);
    const p=archive.ranking.pilots[0];
    const seg=times=>'<trkseg>'+times.map(s=>'<trkpt lat="48" lon="4"><time>2026-01-01T10:00:'+s+'Z</time></trkpt>').join('')+'</trkseg>';
    p.xml='<gpx><trk>'+seg(['20','21'])+seg(['10','11'])+'</trk></gpx>';
    const id=await a.RallyEvents.create('Recul',archive);
    const b=page(t,a,id);
    await b.RallyEvents.restore();
    const tracks=b.rrState.pilots[0].gpx.trackPoints;
    assert.equal(tracks[2].time-tracks[1].time,-11000);
    const result=b.run('new ScoringEngine({waypoints:[]},{}).calculateCompetitor({tracks:rrState.pilots[0].gpx.trackPoints})');
    assert.equal(result.score,null);
    assert.equal(result.netTime,null);
    assert.equal(result.firstGap.point,3);
    assert.match(result.review[0],/point 3/);
    assert.equal((await b.RallyEvents.archive()).ranking.pilots[0].xml,p.xml);
});
