const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const Engine=require('node:vm').runInNewContext(['geo','scoring'].map(p=>fs.readFileSync('js/'+p+'.js','utf8')).join('\n')+'\nScoringEngine',{window:{}});
const pt=([x,y],s=0)=>({lat:y/111195,lon:x/111195,time:100000+s*1000});
const wp=(xy,clear=20,type='wpm')=>({...pt(xy),clear,type});
function score(waypoints,tracks,order='sequentiel',passes=[]) {
    return new Engine({waypoints},{order,wptPenalties:{default:900}}).calculateCompetitor({tracks,passes});
}
const cases=[["A",[[0,0],[0,200],[500,400],[0,800],[0,1700]],null,"11111","11111"],["B",[[0,0],[0,1700]],null,"10000","10111"],["C",[[0,0],[0,1700],[500,1700],[500,300]],null,"11000","11111"],["D",[[0,0],[0,900],[500,900],[500,300],[0,600],[0,1700]],null,"11111","11111"],["E",[[0,0],[0,1700]],60,"10111",null],["F",[[0,0],[0,1700]],100,"10000",null],["G",[[0,0],[0,2000]],null,"1111","1111"],["H",[[0,0],[0,1700],[500,1700],[500,300]],60,"11111",null]];
for(const [id,path,pass,expected,normal] of cases) test('Navigation '+id,()=>{
    const w=id==='G'?[wp([0,200]),wp([0,1000]),wp([0,1100],200),wp([0,1800])]:
        [[0,200],[500,400],[0,800],[0,1200],[0,1600]].map(x=>wp(x));
    const tracks=[pt(path[0])];
    for(let i=1;i<path.length;i++){
        const [x,y]=path[i-1],dx=path[i][0]-x,dy=path[i][1]-y;
        const n=Math.ceil(Math.hypot(dx,dy)/10);
        for(let j=1;j<=n;j++) tracks.push(pt([x+j*dx/n,y+j*dy/n],tracks.length));
    }
    for(const [order,bits] of [['normal',normal],['sequentiel',expected]]) if(bits){
        const args=[w,tracks,order,pass?[{waypoint:2,time:100000+pass*1000}]:[]];
        const r=score(...args);
        assert.equal(r.wpLog.map(e=>Number(e.status==='VALID')).join(''),bits);
        assert.equal(r.totalPenalties,900*bits.split('0').slice(1).length);
        assert.deepEqual(score(...args),r);
        if(pass) assert.equal(r.wpLog[1].passedAt,100000+pass*1000);
    }
});
test('500 parcours déterministes comparés à une référence par intervalles en mètres',()=>{
    let seed=42;
    const random=n=>((seed=(1664525*seed+1013904223)>>>0)%n);
    for(let k=0;k<500;k++){
        const circles=Array.from({length:6},()=>[random(1100),1+random(150)]);
        for(const order of ['normal','sequentiel']){
            let cursor=0;
            const expected=circles.map(([x,r])=>{
                const start=Math.max(cursor,x-r);
                const ok=start<=Math.min(1000,x+r);
                if(order==='sequentiel') cursor=ok?start:Infinity;
                return ok?'1':'0';
            }).join('');
            const r=score(circles.map(([x,r])=>wp([x,0],r)),[pt([0,0]),pt([1000,0],100)],order);
            assert.equal(r.wpLog.map(e=>Number(e.status==='VALID')).join(''),expected);
        }
    }
});
test('Blocage indépendant des contrôles sportifs et point caché',()=>{
    const w=[wp([0,0],5,'dss'),{...wp([0,500]),hidden:true},wp([80,0]),wp([0,300]),wp([150,0]),wp([200,0],5,'ass')];
    const r=score(w,[pt([0,0]),pt([200,0],20)]);
    assert.equal(r.grossTime,19.5);
    assert.equal(r.wpLog.map(e=>e.status).join(','),'VALID,MISSED,VALID,MISSED,BLOCKED,VALID');
});
test('Accord simultané à la validation, accord trop tôt et reprise dans un cercle imbriqué',()=>{
    const tracks=[pt([0,0]),pt([100,0],10)];
    const r=score([wp([50,0]),wp([60,0])],tracks,'sequentiel',[{waypoint:1,time:103000},{waypoint:2,time:101000}]);
    assert.equal(r.ignoredPasses.length,2);
    const s=score([wp([0,300]),wp([50,0])],tracks,'sequentiel',[{waypoint:1,time:105000}]);
    assert.equal(s.wpLog[1].time,105000);
});
test('Même départ et arrivée, retour obligatoire',()=>{
    const w=[wp([0,0],5,'dss'),wp([0,0],5,'ass')];
    const r=score(w,[pt([0,0]),pt([100,0],10),pt([0,0],20)]);
    assert.equal(r.grossTime,19.5);
});
