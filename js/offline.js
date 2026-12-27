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
    retry.onclick=()=>verify(true);
    network();
    window.addEventListener('offline',network);
    window.addEventListener('online',()=>{network();verify();});
    if(!sw) return display('Stockage hors connexion indisponible sur ce navigateur.');
    sw.addEventListener('controllerchange',verify);
    document.getElementById('event-open').addEventListener('click',verify);
    document.getElementById('wiz-events').addEventListener('click',verify);
    verify();
    window.addEventListener('load',async()=>{
        try {
            const registration=await sw.register('./sw.js?v='+APP_VERSION,{updateViaCache:'none'});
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
