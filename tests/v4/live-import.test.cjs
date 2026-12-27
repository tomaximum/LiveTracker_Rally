const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=['geo','scoring','export','live-import'].map(name=>
    fs.readFileSync(path.join(__dirname,'../../js',name+'.js'),'utf8')).join('\n');
const env={window:{},document:{addEventListener(){}}};
vm.runInNewContext(source,env);
const {inspect,prepare}=env.window.LiveImport;
const item=(id,times)=>({id,name:'A & B',history:times.map(ts=>({ts,lat:48,lng:4}))});
test('Copie du direct : bornes UTC incluses et indépendance des points',()=>{
    const source=item('a',[0,2000,5000,9000]);
    const rows=inspect([source],[],2000,5000);
    assert.equal(rows[0].gap,3);
    const [copy]=prepare(rows,[],'2026-01-01');
    source.history[1].lat=0;
    assert.equal(copy.gpx.trackPoints.length,2);
    assert.equal(copy.gpx.trackPoints[0].lat,48);
    assert.equal(copy.gpx.trackPoints[1].time,5000);
    assert.match(copy.gpx._xml,/A &amp; B/);
    assert.throws(()=>inspect([],[],20,10),/fin/);
});
test('Copie du direct : refus des doublons et absence de modification de la liste source',()=>{
    const old={gpx:{liveId:'a',name:'Renommé'}};
    const existing=[old];
    const rows=inspect([item('a',[0,100,100])],existing,0,500);
    assert.throws(()=>prepare(rows,existing,'now'),/identiques/);
    assert.equal(existing[0],old);
    const ok=prepare(inspect([item('a',[0,500])],existing,0,500),existing,'now');
    assert.equal(ok.length,1);
    assert.equal(ok[0].gpx.name,'Renommé');
    assert.notEqual(ok[0],old);
});
test('Homonymes et import GPX préexistant : pas de remplacement implicite',()=>{
    const a=item('a',[0,100]),b=item('b',[0,100]);
    assert.ok(inspect([a,b],[],0,100).every(r=>r.error));
    b.bib='12';
    const rows=inspect([a,b],[{gpx:{name:'A & B'}}],0,100);
    assert.ok(rows[0].error);
    assert.equal(rows[1].error,'');
});
test('Manuels, relevé unique et coordonnées impossibles ne sont pas classables',()=>{
    const data=[item('manual_a',[0,100]),item('b',[0]),item('c',[0,100])];
    data[2].history[1].lat=91;
    const rows=inspect(data,[],0,100);
    assert.match(rows[0].error,/manuelle/);
    assert.match(rows[1].error,/deux/);
    assert.match(rows[2].error,/invalides/);
});
test('Accords conservés aux bornes, suspendus hors trace et récupérés au retour du direct',()=>{
    const passes=[50,100,200,250].map((time,i)=>({time,waypoint:i+1,author:'PC',reason:'radio'}));
    const existing=[{gpx:{liveId:'a',name:'Pilote',passes}}];
    const copy=(source,times)=>prepare(inspect([item('a',times)],source,0,500),source,'now');
    const trimmed=copy(existing,[100,200]);
    assert.equal(trimmed[0].gpx.passes.map(a=>a.time).join(','),'100,200');
    assert.equal(trimmed[0].gpx.suspendedPasses.length,2);
    assert.match(env.window.LiveImport.warning(trimmed),/Pilote/);
    const full=copy(trimmed,[0,500]);
    assert.equal(full[0].gpx.passes.length,4);
    assert.equal(existing[0].gpx.passes.length,4);
    assert.equal(env.window.LiveImport.warning(full),'');
});
