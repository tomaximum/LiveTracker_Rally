'use strict';
(()=>{
    const status=document.getElementById('offline-status');
    const banner=document.getElementById('offline-banner');
    const sw=navigator.serviceWorker;
    const retry=document.getElementById('offline-repair');
    let check=0;
    function display(text,ready=false) {
        status.textContent=text;
        status.dataset.ready=String(ready);
    }
    const disconnected=banner.textContent;
    let probe=0, retryProbe;
    function network(retrying=false) {
        const id=++probe;
        clearTimeout(retryProbe);
        const offline=navigator.onLine===false;
        const wasOffline=document.body.classList.contains('no-network');
        document.body.classList.toggle('no-network',offline);
        if(retrying!==true || offline) {
            banner.textContent=disconnected;
            banner.hidden=!offline;
        }
        if(offline) return;
        if(wasOffline) {
            for(const map of [window.rrState?.map?.map,typeof state==='object'?state.map:null])
                map?.eachLayer(layer=>{if(layer instanceof L.TileLayer) layer.redraw();});
        }
        // Après rechargement depuis le cache, Chromium peut annoncer un réseau
        // actif sans accès au site. HEAD passe hors du cache GET du service worker.
        if(!sw?.controller) return;
        const controller=new AbortController();
        const timer=setTimeout(()=>controller.abort(),3500);
        fetch('./manifest.json',{method:'HEAD',cache:'no-store',credentials:'omit',
            referrerPolicy:'no-referrer',signal:controller.signal})
            .then(response=>{
                if(!response.ok && ![405,501].includes(response.status)) throw Error('Site indisponible');
                if(id===probe) banner.hidden=true;
            }).catch(()=>{
                if(id!==probe) return;
                banner.textContent='Site inaccessible · version en cache · vérifier la connexion et le suivi';
                banner.hidden=false;
                retryProbe=setTimeout(()=>network(true),retrying===true?15000:3000);
            }).finally(()=>clearTimeout(timer));
    }
    function verify(action) {
        const repair=action===true;
        if(!sw?.controller) return;
        if(repair) {
            retry.hidden=true;
            display('Récupération des fichiers manquants…');
        }
        const id=++check;
        const channel=new MessageChannel();
        const timeout=setTimeout(()=>{
            channel.port1.close();
            if(id===check) display('Cache non vérifié. Restez connecté avant de fermer cette page.');
            if(id===check) retry.hidden=false;
        },repair?30000:5000);
        channel.port1.onmessage=({data})=>{
            clearTimeout(timeout);
            channel.port1.close();
            if(id!==check) return;
            retry.hidden=true;
            if(data?.complete && data.version===APP_VERSION) display('Prêt hors connexion · '+APP_VERSION,true);
            else if(data?.newVersion || data?.version!==APP_VERSION)
                display('Version différente. Fermez les onglets du rallye et rouvrez en ligne.');
            else {
                display('Cache incomplet. Rétablissez le réseau puis relancez la préparation.');
                retry.hidden=false;
            }
        };
        sw.controller.postMessage(repair?'rally-cache-repair':'rally-cache-status',[channel.port2]);
    }
    // Mises à jour : recherche régulière, installation seulement sur demande.
    const update=document.getElementById('app-update');
    const updateText=document.getElementById('app-update-text');
    const search=document.getElementById('update-check');
    const checked=document.getElementById('update-status');
    let registration=null, found='', later='', applying=false, lastCheck=0;
    const ask=(worker,message)=>new Promise(resolve=>{
        const channel=new MessageChannel();
        const timer=setTimeout(()=>resolve(null),5000);
        channel.port1.onmessage=({data})=>{ clearTimeout(timer); channel.port1.close(); resolve(data); };
        worker.postMessage(message,[channel.port2]);
    });
    async function announce() {
        const worker=registration?.waiting;
        if(!worker || !sw.controller || applying) return;
        const version=(await ask(worker,'rally-cache-status'))?.version;
        if(!version || worker!==registration.waiting) return;
        // Même version : seul le réglage du site a changé, rien à annoncer.
        if(version===APP_VERSION) return void ask(worker,'rally-update');
        found=version;
        checked.textContent='Version '+version+' disponible';
        updateText.textContent='Version '+version+' disponible.';
        update.hidden=later===version;
    }
    async function lookup(manual=false) {
        if(!registration || (!manual && Date.now()-lastCheck<60000)) return;
        lastCheck=Date.now();
        if(manual) { later=''; checked.textContent='Recherche…'; }
        try {
            await registration.update();
            const worker=registration.installing;
            if(worker) await new Promise(resolve=>{
                const end=()=>{ if(worker.state!=='installing') resolve(); };
                worker.addEventListener('statechange',end);
                end();
            });
            if(worker?.state==='redundant') throw Error('Téléchargement incomplet');
            if(registration.waiting) await announce();
            if(!found) checked.textContent='À jour · vérifié à '+
                new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
        } catch {
            if(!found) checked.textContent='Vérification impossible. Contrôler la connexion.';
        }
    }
    document.getElementById('app-update-later').onclick=()=>{ later=found; update.hidden=true; };
    document.getElementById('app-update-now').onclick=async()=>{
        if(applying) return;
        const worker=registration?.waiting;
        if(!worker) return location.reload();
        if(window.ScoringRunner?.busy()) return void(updateText.textContent='Calcul en cours. Réessayer ensuite.');
        applying=true;
        updateText.textContent='Mise à jour…';
        try {
            await window.RallyEvents?.settle();
            // Revenir dans le rallye ouvert, pas sur l'accueil.
            if(!document.getElementById('wizard-overlay').classList.contains('active') && window.RallyEvents)
                try { sessionStorage.setItem('rally-opened',RallyEvents.current.id); } catch {}
            const answer=await ask(worker,'rally-update');
            if(answer?.tabs>1) throw Error('Fermer les autres onglets de l’application ('+(answer.tabs-1)+'), puis réessayer.');
            if(!answer) throw Error('Mise à jour impossible. Fermer tous les onglets, puis rouvrir.');
        } catch(error) {
            applying=false;
            updateText.textContent=error.message;
        }
    };
    retry.onclick=()=>verify(true);
    network();
    window.addEventListener('offline',network);
    window.addEventListener('online',()=>{network();verify();});
    if(!sw) search.hidden=true;
    if(!sw) return display('Stockage hors connexion indisponible sur ce navigateur.');
    sw.addEventListener('controllerchange',()=>applying ? location.reload() : verify());
    document.getElementById('event-open').addEventListener('click',verify);
    document.getElementById('wiz-events').addEventListener('click',verify);
    verify();
    window.addEventListener('load',async()=>{
        try {
            // Adresse fixe : une version déjà active ne doit pas être réinstallée.
            registration=await sw.register('./sw.js',{updateViaCache:'none'});
            registration.addEventListener('updatefound',()=>{
                const worker=registration.installing;
                worker?.addEventListener('statechange',()=>{ if(worker.state==='installed') announce(); });
            });
            search.onclick=()=>lookup(true);
            setInterval(()=>lookup(),600000);
            document.addEventListener('visibilitychange',()=>{ if(!document.hidden) lookup(); });
            window.addEventListener('online',()=>lookup());
            announce();
            lookup();
            const installing=registration.installing;
            installing?.addEventListener('statechange',()=>{
                if(installing.state==='redundant' && !sw.controller)
                    display('Installation incomplète. Rechargez la page avec une connexion stable.');
            });
            sw.ready.then(verify);
        } catch {
            if(!sw.controller) display('Installation impossible. Vérifiez la connexion et rechargez la page.');
        }
    });
})();
