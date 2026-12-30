'use strict';
const SCOPE=self.registration.scope;
const PREFIX='rally-control:'+SCOPE+':';
const VERSION='4.3.8';
const CACHE_NAME=PREFIX+VERSION;
const ASSETS=[
  'index.html','manifest.json','css/style.css','css/race-control.css',
  'js/race-control.js','js/events.js','js/sport-log.js','js/simulator.js',
  'js/app.js','js/geo.js','js/gpx.js','js/alerts.js','js/wizard.js',
  'js/scoring.js','js/scoring-worker.js','js/scoring-runner.js','js/parser.js','js/map.js','js/mapCanvas.js',
  'js/rallyranking_bridge.js','js/export.js','js/admin-relay.js','js/storage.js',
  'js/telegram-desk.js','js/telegram-client.js','js/qrcode.min.js','js/offline.js','js/live-import.js','js/rules.js','js/checks.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'
].map(path=>new URL(path,SCOPE).href);
const ICONS=['favicon.png','icons/icon-192.png','icons/icon-512.png','icons/icon-maskable-512.png','icons/apple-touch-icon.png'].map(path=>new URL(path,SCOPE).href);
const allowed=new Set([...ASSETS,...ICONS]);
const entry=new URL('index.html',SCOPE).href;

const fresh=url=>new Request(url,{cache:'reload',credentials:'omit'});

// Une version incomplète ne doit jamais remplacer la dernière version utilisable.
self.addEventListener('install',event=>event.waitUntil((async()=>{
    const cache=await caches.open(CACHE_NAME);
    await cache.addAll(ASSETS.map(fresh));
    await Promise.allSettled(ICONS.map(url=>cache.add(fresh(url))));
    // Avant la 4.3.4, l'interface n'a pas de bouton de mise à jour. Les 4.2 et 4.3
    // partagent ce moteur de calcul : prendre le relais, visible au prochain chargement.
    const active=self.registration.active;
    const old=active && new URL(active.scriptURL).searchParams.get('v');
    if(/^4\.[23]\.\d+$/.test(old || '')) await self.skipWaiting();
})()));

self.addEventListener('activate',event=>event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE_NAME).map(k=>caches.delete(k)));
    await self.clients.claim();
})()));

self.addEventListener('fetch',event=>{
    const req=event.request;
    if(req.method!=='GET') return;
    const url=new URL(req.url);
    if(url.href.startsWith(SCOPE)) url.search='';
    const key=url.href===SCOPE ? entry : url.href;
    // Les requêtes Telegram, les tuiles et les données de connexion restent hors cache.
    if(!allowed.has(key)) return;
    event.respondWith((async()=>{
        const cache=await caches.open(CACHE_NAME);
        return (await cache.match(key)) || fetch(req);
    })());
});

// Activer la nouvelle version sur demande. Les autres onglets garderaient
// l'ancienne interface avec les nouveaux fichiers : il faut d'abord les fermer.
self.addEventListener('message',event=>{
    if(event.data!=='rally-update' || !event.ports[0]) return;
    event.waitUntil((async()=>{
        const pages=await self.clients.matchAll({type:'window',includeUncontrolled:true});
        const tabs=pages.filter(page=>page.url.startsWith(SCOPE)).length;
        event.ports[0].postMessage({tabs});
        if(tabs<=1) await self.skipWaiting();
    })());
});

self.addEventListener('message',event=>{
    const repair=event.data==='rally-cache-repair';
    if((!repair && event.data!=='rally-cache-status') || !event.ports[0]) return;
    event.waitUntil((async()=>{
        const reply=event.ports[0];
        try {
            const cache=await caches.open(CACHE_NAME);
            const present=new Set((await cache.keys()).map(r=>r.url));
            const missing=ASSETS.filter(url=>!present.has(url));
            if(repair && missing.length) {
                // Refuser de mélanger un ancien moteur et une nouvelle interface.
                const page=await fetch(fresh(entry));
                if(!page.ok || !(await page.text()).includes('js/app.js?v='+VERSION+'"'))
                    return reply.postMessage({version:VERSION,newVersion:true});
                await cache.addAll(missing.map(fresh));
            }
            reply.postMessage({version:VERSION,complete:repair || !missing.length});
        } catch {
            reply.postMessage({version:VERSION,complete:false});
        }
    })());
});
