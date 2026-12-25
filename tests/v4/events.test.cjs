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
    await a.dbSaveGpx('r','A',demo._xml,'#ababab',true);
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
    assert.equal((await b.dbGetAllGpx()).length,1);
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
