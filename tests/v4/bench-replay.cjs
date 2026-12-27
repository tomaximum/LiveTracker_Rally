// Exécution volontaire : node --max-old-space-size=2048 tests/v4/bench-replay.cjs
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const assert=require('node:assert/strict');
const env={window:{},document:{addEventListener(){}}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../js/race-control.js'),'utf8'),env);
const {sample}=env.window.RaceControl;
const count=Number(process.argv[2]||100),size=50000;
assert.ok([100,200].includes(count));
const pilots=Array.from({length:count},(_,n)=>Array.from({length:size},(_,i)=>({
    time:1700000000000+i*1728+n,lat:48+i*0.00001,lon:4+n/1000
})));
let reads=0;
const start=performance.now();
for(let tick=0;tick<1000;tick++){
    const i=tick*7919%size;
    for(const pilot of pilots) {
        const sampleAt=sample(pilot,1700000000000+i*1728+count);
        assert.equal(sampleAt.p,pilot[i]);
        reads++;
    }
}
console.log({positions:count*size,reads,ms:Math.round(performance.now()-start),
    heapMiB:Math.round(process.memoryUsage().heapUsed/1048576)});

// Mesure isolée du contrôle en mémoire, sans parser XML ni dessiner la carte.
env.document.getElementById=()=>null;
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../js/checks.js'),'utf8'),env);
const entries=pilots.map((trackPoints,n)=>({gpx:{name:String(n),trackPoints}}));
entries.push({gpx:{name:'copie',trackPoints:pilots[0].slice()}});
const checkStart=performance.now();
const problems=env.window.RallyChecks.inspect(entries,2);
assert.equal(problems.length,1);
assert.equal(problems[0].name,'copie');
console.log({checks:entries.length,duplicates:problems.length,ms:Math.round(performance.now()-checkStart)});
