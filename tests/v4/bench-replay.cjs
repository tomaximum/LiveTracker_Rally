// Exécution volontaire : node --max-old-space-size=2048 tests/v4/bench-replay.cjs
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const assert=require('node:assert/strict');
const env={window:{},document:{addEventListener(){}}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../js/race-control.js'),'utf8'),env);
const {sample}=env.window.RaceControl;
const count=100,size=50000;
const pilots=Array.from({length:count},(_,n)=>Array.from({length:size},(_,i)=>({
    time:1700000000000+i*1728+n,lat:48+i*0.00001,lon:4+n/1000
})));
let reads=0;
const start=performance.now();
for(let tick=0;tick<1000;tick++){
    const i=tick*7919%size;
    for(const pilot of pilots) {
        const sampleAt=sample(pilot,1700000000000+i*1728+100);
        assert.equal(sampleAt.p,pilot[i]);
        reads++;
    }
}
console.log({positions:count*size,reads,ms:Math.round(performance.now()-start),
    heapMiB:Math.round(process.memoryUsage().heapUsed/1048576)});
