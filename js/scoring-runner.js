'use strict';

// Un seul travail actif. Après remplacement, ignorer toute réponse tardive.
// Le marqueur de reprise précède le premier calcul et disparaît avec le journal.
window.ScoringRunner=(()=>{
    const script=new URL(document.currentScript?.src || document.baseURI);
    const source=new URL('scoring-worker.js'+script.search,script);
    let active=null;
    const get=id=>document.getElementById(id);
    function status(message='',running=false) {
        get('rr-job').hidden=!message;
        get('rr-job-status').textContent=message;
        get('rr-progress').hidden=get('rr-cancel').hidden=!running;
        get('ranking-table-wrapper').setAttribute('aria-busy',String(running));
    }
    function stop(job) {
        clearTimeout(job.timer);
        job.worker?.terminate();
        job.worker=null;
    }
    function cancel(message='') {
        if(active) stop(active);
        active=null;
        if(message) {
            const placeholder=document.querySelector('#ranking-tbody td[colspan]');
            if(placeholder) placeholder.textContent='Aucun résultat publié.';
        }
        status(message);
    }
    function run(engine,pilots,finish,checkpoint) {
        cancel();
        const job={worker:null,timer:null,local:false};
        active=job;
        const progress=get('rr-progress');
        const panel=get('rr-job');
        const results=[];
        progress.max=pilots.length;
        get('rr-cancel').onclick=()=>{
            if(active!==job) return;
            cancel('Calcul annulé. Relancez le calcul pour obtenir un classement.');
            if(checkpoint) window.RallyEvents.dismissRun(checkpoint.token);
        };
        function report() {
            const placeholder=document.querySelector('#ranking-tbody td[colspan]');
            if(placeholder) placeholder.textContent='Calcul en cours…';
            progress.value=results.length;
            status((job.worker?'Calcul en arrière-plan':'Calcul local')+' · '+results.length+' / '+pilots.length,true);
        }
        function publish() {
            if(job!==active) return;
            stop(job);
            active=null;
            status();
            finish(results);
        }
        function local(sync=false) {
            if(job!==active) return;
            do {
                const pilot=pilots[results.length];
                try { results.push(engine.calculateCompetitor({tracks:pilot.tracks,passes:pilot.passes})); }
                catch(error) {
                    cancel('Calcul impossible pour '+pilot.name+' · '+error.message);
                    return;
                }
                if(results.length===pilots.length) return publish();
            } while(sync);
            report();
            job.timer=setTimeout(local,0);
        }
        function fallback() {
            if(job!==active || job.local) return;
            job.local=true;
            stop(job);
            panel.dataset.method='local';
            report();
            job.timer=setTimeout(local,0);
        }
        function send(data,delay) {
            clearTimeout(job.timer);
            job.timer=setTimeout(fallback,delay);
            try { job.worker.postMessage(data); }
            catch { fallback(); }
        }
        // Sans Worker, conserver le comportement synchrone des environnements embarqués.
        if(typeof Worker==='undefined' && !checkpoint?.recovery) {
            panel.dataset.method='local';
            return local(true);
        }
        function launch() {
            if(job!==active) return;
            panel.dataset.method='worker';
            try { job.worker=new Worker(source); }
            catch { fallback();return; }
            report();
            job.worker.onerror=event=>{event.preventDefault();fallback();};
            job.worker.onmessageerror=fallback;
            job.worker.onmessage=({data})=>{
                if(job!==active || !job.worker) return;
                if(data.type==='result' && data.index===results.length) results.push(data.result);
                else if(data.type!=='ready' || results.length) return fallback();
                if(results.length===pilots.length) return publish();
                report();
                const index=results.length;
                send({type:'pilot',index,tracks:pilots[index].tracks,passes:pilots[index].passes},90000);
            };
            const {waypoints,route}=engine.roadbook;
            send({type:'init',roadbook:{waypoints,route:engine.config.mode==='precision'?route:[]},config:engine.config},15000);
        }
        if(checkpoint) {
            progress.value=0;
            status('Sauvegarde des traces…',true);
            checkpoint.ready.then(ready=>{
                if(job!==active) return;
                if(ready===false) return cancel('Cette session a changé. Rechargez la page pour retrouver le dernier calcul.');
                launch();
            },()=>{
                if(job!==active) return;
                if(checkpoint.recovery) return cancel('Reprise indisponible. Rechargez la page pour réessayer.');
                launch();
            });
        } else launch();
    }
    return {run,cancel,busy:()=>active!==null};
})();
