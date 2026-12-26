// Un pilote, 24 h à 10 s. Mesure la préparation des coordonnées, hors Leaflet.
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../js/telegram-client.js'),'utf8');
const incremental=vm.runInNewContext(source+';displayTrail',{window:{}});

// Référence indépendante : recalculer la trace entière à chaque ajout.
function reference(history,interval) {
    const points=[];
    let last=-Infinity;
    history.forEach((point,i)=>{
        if(point.ts-last>=interval*1000 || i===history.length-1) {
            points.push([point.lat,point.lng]);
            last=point.ts;
        }
    });
    return points.slice(-5000);
}
function measure(fn) {
    const history=[];
    let checksum=0;
    const start=performance.now();
    for(let i=0;i<8640;i++) {
        history.push({lat:48,lng:4+i/100000,ts:i*10000});
        const result=fn(history,10);
        assert.equal(result.length,Math.min(i+1,5000));
        checksum+=result[0][1]+result.at(-1)[1];
    }
    return {ms:Math.round(performance.now()-start),checksum};
}
const baseline=measure(vm.runInNewContext('('+reference.toString()+')'));
const current=measure(incremental);
assert.equal(current.checksum,baseline.checksum);
console.log({updates:8640,fullMs:baseline.ms,incrementalMs:current.ms});
