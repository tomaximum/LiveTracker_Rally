"""Parité du moteur, interruption et reprise locale dans Chromium."""
import os
from playwright.sync_api import sync_playwright
from browser import serve

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"))
    page=browser.new_page(service_workers='block')
    page.route('**/*',serve)
    errors=[]
    page.on('pageerror',lambda error: errors.append(str(error)))
    page.goto('https://rally.test/')
    page.evaluate("""()=>{
        window.demo=RallySimulator.demo();
        window.pilots=RallySimulator.generate(demo,12).ranking.pilots.map(p=>({
            name:p.name,tracks:GPXParser.parse(p.xml,{pilot:true}).trackPoints
        }));
        window.makeEngine=mode=>new ScoringEngine(demo,{mode,maxTimeSeconds:1200,
            speedLimit:80,speedCoef:1,maxGapSeconds:60,wptPenalties:{default:900}});
        window.runTest=mode=>new Promise(resolve=>{
            const engine=makeEngine(mode);
            ScoringRunner.run(engine,pilots,results=>{
                const expected=pilots.map(p=>engine.calculateCompetitor(p));
                resolve({
                    method:document.getElementById('rr-job').dataset.method,
                    same:JSON.stringify(results)===JSON.stringify(expected),
                    linked:results.every(r=>r.penaltiesBox.filter(p=>p.type==='WPT_MISSED')
                        .every(p=>r.wpLog.some(e=>e.waypoint===p.waypoint)))
                });
            });
        });
    }""")
    for mode in ('time','precision','regularity'):
        result=page.evaluate("mode=>runTest(mode)",mode)
        assert result==dict(method='worker',same=True,linked=True),result
        print(mode,'OK')
    # Contrôler que le fil principal continue à traiter des événements pendant le calcul.
    load=page.evaluate("""()=>new Promise(resolve=>{
        const route=demo.route;
        const batch=Array.from({length:100},(_,id)=>({
            name:'Sim '+id,
            tracks:Array.from({length:8640},(_,i)=>{
                const p=route[Math.floor(i*(route.length-1)/8639)];
                return {lat:p.lat,lon:p.lon,time:1700000000000+1000*id+i*10000};
            })
        }));
        let ticks=0;
        const start=performance.now();
        const timer=setInterval(()=>ticks++,16);
        ScoringRunner.run(makeEngine('time'),batch,results=>{
            clearInterval(timer);
            resolve({count:results.length,ticks,ms:Math.round(performance.now()-start),
                worker:document.getElementById('rr-job').dataset.method,
                finishes:results.filter(r=>r.stages.length===1 && !r.review.length).length});
        });
    })""")
    print('Charge',load)
    assert load['count']==load['finishes']==100 and load['ticks']>0 and load['worker']=='worker'
    # Simulation d’une panne après le premier résultat et d’une réponse retardée.
    page.evaluate("""()=>{
        window.NativeWorker=Worker;
        window.Worker=class {
            constructor(){window.fake=this;}
            terminate(){this.stopped=true;}
            postMessage(data){
                if(data.type==='init') this.onmessage({data:{type:'ready'}});
                else if(data.index===0) this.onmessage({data:{type:'result',index:0,
                    result:makeEngine('time').calculateCompetitor(data)}});
                else this.onerror({preventDefault(){}});
            }
        };
    }""")
    assert page.evaluate("runTest('time')")==dict(method='local',same=True,linked=True)
    assert page.evaluate("fake.stopped")
    page.evaluate("""()=>{
        window.Worker=class {
            constructor(){window.delayed=this;}
            postMessage(){}
            terminate(){this.stopped=true;}
        };
        window.commits=0;
        ScoringRunner.run(makeEngine('time'),pilots,()=>commits++);
        document.getElementById('rr-cancel').click();
        delayed.onmessage({data:{type:'ready'}});
    }""")
    assert page.evaluate("delayed.stopped && !commits && document.getElementById('rr-cancel').hidden")
    page.evaluate("""()=>{
        ScoringRunner.run(makeEngine('time'),pilots,()=>commits++);
        window.previousWorker=delayed;
        window.Worker=NativeWorker;
    }""")
    assert page.evaluate("runTest('time')")['same']
    assert page.evaluate("""()=>{
        previousWorker.onmessage({data:{type:'ready'}});
        return previousWorker.stopped && !commits;
    }""")
    assert not errors,errors
    print('Reprise locale, annulation et remplacement OK')
    browser.close()
