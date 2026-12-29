'use strict';
// Le contexte est fixé au chargement : une autre fenêtre ne peut pas rediriger les écritures.
window.RallyEvents = (() => {
    const base = {id:'initial',name:'Session initiale'};
    const prefix = 'rc4-event-';
    const requested = new URL(location.href).searchParams.get('rally');
    const get = id => document.getElementById(id);
    function entries() {
        const list = [base];
        for (let i=0;i<localStorage.length;i++) {
            const key=localStorage.key(i);
            if (!key.startsWith(prefix)) continue;
            const id=key.slice(prefix.length);
            if (/^[a-f0-9-]{36}$/.test(id)) list.push({id,name:localStorage.getItem(key)});
        }
        return list;
    }
    const known=entries().find(item=>item.id===requested);
    const missing=!!requested && !known;
    const current=known || (missing ? {id:'unavailable',name:'Rallye introuvable'} : base);
    const scoped = (key,id=current.id) => id===base.id ? key : key+'_'+id;
    const settingsKey = scoped('livetrack_settings');
    const incidentKey = scoped('livetrack_incidents_v4');
    const simulation=localStorage.getItem(scoped('rc4-sim'))==='1';
    const database = scoped('LiveTrackRallyDB');
    const pending = new Set();
    function report(message) {
        const label=get('event-status');
        label.textContent=message;
        label.hidden=false;
    }
    function config() {
        return Object.fromEntries([...document.querySelectorAll('#rr-config-form [id^="rr-cfg-"]')]
            .filter(el=>el.matches('input,select')).map(el=>[el.id,el.value]));
    }
    function validateIdentities(rows) {
        const ids=rows.map(r=>r.pilotId).filter(id=>id!==undefined);
        if(!ids.length) return;
        if(ids.length!==rows.length || new Set(ids).size!==ids.length ||
            ids.some(id=>typeof id!=='string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)))
            throw Error('Identifiants de classement invalides ou en double');
    }
    function snapshot() {
        for(const {gpx} of rrState.pilots) gpx.pilotId ??= crypto.randomUUID();
        const pack = p=>p ? {name:p.name,xml:p._xml,liveId:p.liveId,capturedAt:p.capturedAt,fromLive:p.fromLive} : null;
        return {id:'session',roadbook:rrState.roadbook?{...pack(rrState.roadbook),
            hiddenWaypoints:rrState.roadbook.waypoints?.flatMap((w,i)=>w.hidden?[i+1]:[])}:null,pilots:rrState.pilots.map(({gpx})=>({...pack(gpx),pilotId:gpx.pilotId,passes:gpx.passes,suspendedPasses:gpx.suspendedPasses})),config:config()};
    }
    let queue=Promise.resolve(), revision=0;
    const runKey='scoring-run';
    function save() {return persist(null);}
    function startCalculation(settings,expectedToken) {
        const run={token:crypto.randomUUID(),date:new Date().toISOString(),settings};
        if(!expectedToken) return {token:run.token,ready:persist(run)};
        get('rr-recovery').hidden=true;
        // Réserver cette reprise sans réécrire les GPX ni les réglages depuis un ancien onglet.
        queue=queue.catch(()=>{}).then(async()=>{
            const conn=await initDB();
            return new Promise((resolve,reject)=>{
                const tx=conn.transaction('ranking','readwrite');
                const store=tx.objectStore('ranking');
                const req=store.get(runKey);
                let claimed=false;
                req.onsuccess=()=>{
                    if(req.result?.token!==expectedToken) return;
                    store.put({id:runKey,...run});
                    claimed=true;
                };
                tx.oncomplete=()=>resolve(claimed);
                tx.onabort=()=>reject(tx.error || Error('Reprise non enregistrée'));
            });
        });
        return {token:run.token,ready:queue,recovery:true};
    }
    async function withdraw(gpx,pass,author,reason) {
        if(!author.trim() || !reason.trim() || !rrState.pilots.some(p=>p.gpx===gpx))
            throw Error('Pilote, auteur et motif requis.');
        const key=gpx.passes?.includes(pass)?'passes':'suspendedPasses';
        const previous=gpx[key];
        if(!previous?.includes(pass)) throw Error('Accord introuvable.');
        const note={kind:'note',id:'sport-'+crypto.randomUUID(),date:new Date().toISOString(),
            pilot:gpx.name,author:author.trim(),reason:'Retrait WP '+pass.waypoint+' du '+new Date(pass.time).toISOString()+
                ' ('+pass.author+' · '+pass.reason+') · '+reason.trim()};
        validateSport([note]);
        gpx[key]=previous.filter(a=>a!==pass);
        try { await persist(null,note); }
        catch(error) { gpx[key]=previous; throw error; }
    }
    function persist(run,note) {
        get('rr-recovery').hidden=true;
        revision++;
        const value=snapshot();
        if(note) note.pilotId=rrState.pilots.find(p=>p.gpx.name===note.pilot)?.gpx.pilotId;
        queue=queue.catch(()=>{}).then(async()=>{
            const conn=await initDB();
            await write(conn,{ranking:[value,{id:runKey,...run},...(note?[note]:[])]});
        });
        queue.catch(()=>report("Échec de la sauvegarde locale. Exportez avant de quitter."));
        return queue;
    }
    function write(conn,stores) {
        return new Promise((resolve,reject)=>{
            const tx=conn.transaction(Object.keys(stores),'readwrite');
            tx.oncomplete=()=>resolve();
            tx.onabort=()=>reject(tx.error || Error('Transaction annulée'));
            try {
                for(const [name,items] of Object.entries(stores))
                    for(const item of items) tx.objectStore(name).put(item);
            } catch(e) { tx.abort(); reject(e); }
        });
    }
    function decode(data) {
        function parse(record,pilot) {
            if (!record || typeof record.name!=='string' || typeof record.xml!=='string')
                throw Error('GPX absent ou illisible');
            const parsed=GPXParser.parse(record.xml,{pilot});
            if(pilot) {
                try { ScoringEngine.validateTracks(parsed.trackPoints); }
                catch(error) { throw Error(record.name+' · '+error.message); }
            }
            return {...parsed,name:record.name,_xml:record.xml,
                liveId:pilot && typeof record.liveId==='string' ? record.liveId : undefined,
                capturedAt:record.capturedAt,fromLive:record.fromLive===true};
        }
        const roadbook=data.roadbook ? parse(data.roadbook,false) : null;
        if(data.roadbook?.hiddenWaypoints!==undefined) {
            const ids=data.roadbook.hiddenWaypoints;
            if(!Array.isArray(ids) || ids.some(n=>!Number.isInteger(n) || !roadbook.waypoints[n-1]))
                throw Error('Point masqué inconnu');
            for(const n of ids) roadbook.waypoints[n-1].hidden=true;
        }
        validateIdentities(data.pilots);
        const pilots=data.pilots.map(p=>{
            const gpx={...parse(p,true),pilotId:p.pilotId};
            for(const key of ['passes','suspendedPasses']) {
                if(p[key]===undefined) continue;
                if(!Array.isArray(p[key]) || p[key].some(a=>!a || !Number.isInteger(a.waypoint) ||
                    a.waypoint<1 || !(a.waypoint<=roadbook?.waypoints.length) ||
                    !Number.isSafeInteger(a.time) || (key==='passes')!==(a.time>=gpx.trackPoints[0].time && a.time<=gpx.trackPoints.at(-1).time) ||
                    ![a.author,a.reason].every(v=>typeof v==='string' && v.trim())))
                    throw Error('Accords invalides pour '+p.name);
                gpx[key]=p[key];
            }
            return {gpx};
        });
        if(new Set(pilots.map(p=>p.gpx.name)).size!==pilots.length) throw Error('Noms pilotes en double');
        const ids=pilots.map(p=>p.gpx.liveId).filter(Boolean);
        if(new Set(ids).size!==ids.length) throw Error('Pilote du direct en double');
        return {roadbook,pilots};
    }
    // Un ancien onglet ne doit pas effacer l’indicateur d’un calcul plus récent.
    function clearRun(store,token) {
        const req=store.get(runKey);
        req.onsuccess=()=>{if(req.result?.token===token) store.delete(runKey);};
    }
    function dismissRun(token) {
        get('rr-recovery').hidden=true;
        queue=queue.catch(()=>{}).then(async()=>{
            const conn=await initDB();
            await new Promise((resolve,reject)=>{
                const tx=conn.transaction('ranking','readwrite');
                tx.oncomplete=resolve;
                tx.onabort=()=>reject(tx.error || Error('Annulation non enregistrée'));
                clearRun(tx.objectStore('ranking'),token);
            });
        });
        queue.catch(()=>report('Impossible d’enregistrer l’annulation du calcul.'));
        return queue;
    }
    function offerRecovery(run) {
        const mode={time:'Scratch',precision:'Précision',regularity:'Régularité'}[run.settings.mode];
        if(!mode) return;
        get('rr-recovery-info').textContent=run.date.slice(0,19).replace('T',' ')+' UTC · '+
            mode+' · '+rrState.roadbook.name+' · '+rrState.pilots.length+' traces';
        get('rr-dismiss').onclick=()=>dismissRun(run.token);
        get('rr-resume').onclick=()=>{
            if(!validateRankingInputs(run.settings.mode)) return;
            rrState.mode=run.settings.mode;
            rrState.settings=run.settings;
            calculateRRScoring(run.token);
        };
        get('rr-recovery').hidden=false;
    }
    async function restore() {
        const conn=await initDB();
        const {data,run}=await new Promise((resolve,reject)=>{
            // Une migration atomique garde les mêmes identifiants si deux onglets s’ouvrent ensemble.
            const tx=conn.transaction('ranking','readwrite');
            const store=tx.objectStore('ranking');
            const req=store.get('session');
            const marker=store.get(runKey);
            tx.oncomplete=()=>resolve({data:req.result,run:marker.result});
            tx.onabort=()=>reject(tx.error || Error('Lecture de la session annulée'));
            req.onsuccess=()=>{
                const session=req.result;
                if(!session?.pilots?.length || !Array.isArray(session.pilots) ||
                    !session.pilots.every(p=>p && p.pilotId===undefined)) return;
                for(const p of session.pilots) p.pilotId=crypto.randomUUID();
                store.put(session);
            };
        });
        if (revision) return;
        if(!data) {
            if(current.id!==base.id) get('rr-cfg-name').value=current.name;
            return;
        }
        const {roadbook,pilots}=decode(data);
        rrState.roadbook=roadbook;
        rrState.pilots=pilots;
        if(roadbook && get('rr-cfg-order')) get('rr-cfg-order').value='';
        if(roadbook && get('rr-cfg-dz-start') && !data.config?.['rr-cfg-dz-start']) get('rr-cfg-dz-start').value='entree';
        if(roadbook && get('rr-cfg-window') && !data.config?.['rr-cfg-window']) get('rr-cfg-window').value='legacy';
        for(const [newKey,oldKey] of [['dt-grace','late-grace'],['dt-early','early-coef']]) {
            if(get('rr-cfg-'+newKey) && data.config?.['rr-cfg-'+oldKey]!=null)
                get('rr-cfg-'+newKey).value=data.config['rr-cfg-'+oldKey];
        }
        for(const [id,value] of Object.entries(data.config || {})) {
            const field=get(id);
            if(id.startsWith('rr-cfg-') && field?.matches('#rr-config-form input,#rr-config-form select')) field.value=value;
        }
        get('rr-cfg-mode').dispatchEvent(new Event('change'));
        if(roadbook) {
            get('status-roadbook').textContent=[roadbook.name, ...roadbook.diagnostics].join(' · ');
            rrState.map?.renderRoadbook(roadbook.waypoints,roadbook.route);
        }
        get('status-pilots').textContent=pilots.length+' trace(s) restaurée(s) · Recalculer pour classer'+(window.LiveImport?.warning(pilots)||'');
        if(roadbook && pilots.length && run?.token && run.settings) offerRecovery(run);
        window.RaceControl?.refresh();
    }
    function validateSport(records) {
        const invalid=()=>{throw Error('Journal sportif invalide');};
        if(!Array.isArray(records)) invalid();
        const ids=new Set();
        for(const e of records) {
            if(!e || typeof e.id!=='string' || !/^sport-[a-f0-9-]{36}$/.test(e.id) ||
                ids.has(e.id) || typeof e.date!=='string' || !Number.isFinite(Date.parse(e.date))) invalid();
            ids.add(e.id);
            if(e.kind==='note') {
                if(![e.author,e.reason,e.pilot].every(v=>typeof v==='string') ||
                    !e.author.trim() || !e.reason.trim()) invalid();
            } else if(e.kind==='calculation') {
                if(e.liveSources!==undefined && (!Array.isArray(e.liveSources) ||
                    e.liveSources.some(r=>!r || !Number.isFinite(new Date(r.start).getTime()) ||
                    !Number.isFinite(new Date(r.end).getTime())))) invalid();
                if(typeof e.settings?.mode!=='string' || !Array.isArray(e.rows) || !Array.isArray(e.review) ||
                    e.rows.some(r=>typeof r.name!=='string' || !Number.isFinite(r.score)) ||
                    e.review.some(r=>typeof r.name!=='string' || !Array.isArray(r.reasons))) invalid();
                validateIdentities([...e.rows,...e.review]);
            } else invalid();
        }
    }
    let journalQueue=Promise.resolve();
    function appendSport(entry,token) {
        validateSport([entry]);
        const saved=queue;
        journalQueue=journalQueue.catch(()=>{}).then(async()=>{
            if(token) await saved.catch(()=>{});
            const conn=await initDB();
            await new Promise((resolve,reject)=>{
                const tx=conn.transaction('ranking','readwrite');
                tx.oncomplete=resolve;
                tx.onabort=()=>reject(tx.error || Error('Écriture annulée'));
                const store=tx.objectStore('ranking');
                store.add(entry);
                if(token) clearRun(store,token);
            });
        });
        return journalQueue;
    }
    async function sportRecords() {
        await journalQueue.catch(()=>{});
        const conn=await initDB();
        return new Promise((resolve,reject)=>{
            const req=conn.transaction('ranking').objectStore('ranking').getAll(IDBKeyRange.bound('sport-','sport-~'));
            req.onsuccess=()=>resolve(req.result.sort((a,b)=>a.date.localeCompare(b.date)));
            req.onerror=()=>reject(req.error);
        });
    }
    async function archive() {
        await ready;
        const [storedRoutes,saved]=await Promise.all([dbGetAllGpx(),dbGetAllPilots()]);
        const routeMap=new Map(storedRoutes.map(r=>[r.id,r]));
        for(const route of window.liveBackupRoutes?.() || []) routeMap.set(route.id,route);
        const routes=[...routeMap.values()];
        const byId=new Map(saved.map(p=>[p.id,p]));
        for(const p of window.liveBackupPilots?.() || []) byId.set(p.id,p);
        const pilots=[...byId.values()];
        return {format:'rally-control/1',simulation,name:current.name,date:new Date().toISOString(),
            routes,pilots,sportLog:await sportRecords(),ranking:snapshot(),incidents:window.RaceControl?.snapshot?.() ?? JSON.parse(localStorage.getItem(incidentKey)||'[]')};
    }
    function check(data) {
        if(data.format!=='rally-control/1' || !Array.isArray(data.routes) ||
           !Array.isArray(data.pilots) || !Array.isArray(data.incidents)) throw Error('Archive non reconnue');
        decode(data.ranking);
        validateSport(data.sportLog ?? []);
        for(const item of data.routes) GPXParser.parse(item.xml);
        const coordinates=p=>p && Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
            Math.abs(p.lat)<=90 && Math.abs(p.lng)<=180;
        for(const pilot of data.pilots) {
            if(!coordinates(pilot) || !Array.isArray(pilot.history) || typeof pilot.name!=='string' ||
                !pilot.history.every((p,i)=>coordinates(p) && Number.isFinite(p.ts) &&
                    (!i || p.ts>=pilot.history[i-1].ts)))
                throw Error('Historique pilote invalide');
        }
        for(const group of [data.routes,data.pilots]) {
            if (group.some(p=>!['number','string'].includes(typeof p.id)) ||
                new Set(group.map(p=>String(p.id))).size!==group.length) throw Error('Identifiants invalides');
        }
        if(data.incidents.some(item=>!item || !Array.isArray(item.log) || ![0,1,2,3].includes(item.step) ||
            [item.position,item.reported].some(p=>p!=null && !(Number.isFinite(p.lat) && Math.abs(p.lat)<=90 &&
                Number.isFinite(p.lng) && Math.abs(p.lng)<=180)) ||
            item.log.some(l=>!l || typeof l.text!=='string' || !Number.isFinite(l.ts))))
            throw Error('Journal invalide');
    }
    async function create(name,data=null) {
        name=name.trim();
        if(!name) throw Error('Nom obligatoire');
        if(data) check(data);
        const id=crypto.randomUUID();
        if(data) {
            if(data.simulation===true) localStorage.setItem(scoped('rc4-sim',id),'1');
            const conn=await openRallyDB(scoped('LiveTrackRallyDB',id));
            try {
                await write(conn,{ranking:[{...data.ranking,id:'session'},...(data.sportLog ?? [])],gpx:data.routes,pilots:data.pilots});
                localStorage.setItem(scoped('livetrack_incidents_v4',id),JSON.stringify(data.incidents));
            } finally {conn.close();}
        }
        localStorage.setItem(prefix+id,name);
        return id;
    }
    async function settle() {
        if (pending.size) throw Error('Attendez la fin des imports avant de changer de rallye.');
        await ready;
        await queue;
        await journalQueue.catch(()=>{});
    }
    async function switchTo(id) {
        await settle();
        const url=new URL(location.href);
        if(id===base.id) url.searchParams.delete('rally');
        else url.searchParams.set('rally',id);
        // L'accueil ne doit pas recouvrir un rallye ouvert depuis cet onglet.
        try { sessionStorage.setItem('rally-opened',id); } catch {}
        location.assign(url.href);
    }
    let ready;
    function init() {
        ready=missing ? Promise.resolve() : restore().catch(error=>report('Restauration impossible : '+error.message));
        const select=get('event-choice');
        for(const item of entries()) select.add(new Option(item.name,item.id));
        select.value=current.id;
        if(missing) {
            const dialog=get('event-dialog');
            dialog.addEventListener('cancel',e=>e.preventDefault());
            dialog.querySelector('form[method=dialog]').hidden=true;
            get('event-header').textContent='Rallye absent de ce navigateur';
            dialog.querySelector('p').textContent='Ce lien ne contient pas les données du rallye. Restaurez son archive JSON ou ouvrez une session locale. Aucune collecte lancée.';
            get('event-backup').hidden=true;
            get('sim-course').querySelector('[value=own]').disabled=true;
            dialog.showModal();
        }
        get('event-open').textContent=current.name;
        get('wiz-events').onclick=get('event-open').onclick=()=>get('event-dialog').showModal();
        get('event-sim').hidden=!simulation;
        // Avec un bot configuré, l'assistant laisse déjà la place au suivi.
        let opened=false;
        try {
            opened=!missing && sessionStorage.getItem('rally-opened')===current.id &&
                !JSON.parse(localStorage.getItem(settingsKey) || '{}').telegramToken?.trim();
        } catch {}
        if(simulation || opened) ready.then(()=>{
            window.Wizard.hideOverlayOnly();
            window.Wizard.switchTab('tab-results');
        });
        function action(id,fn) {
            const button=get(id);
            button.onclick=async()=>{
                get('event-error').textContent='';
                button.disabled=true;
                try {await fn();}
                catch(e) {get('event-error').textContent=e.message;}
                finally {button.disabled=false;}
            };
        }
        action('sim-start',async()=>{
            await ready;
            const route=get('sim-course').value==='demo'?RallySimulator.demo():rrState.roadbook;
            if(!route) throw Error('Importez un roadbook dans Résultats.');
            const count=Number(get('sim-count').value);
            const kind=get('sim-kind').value;
            const progress=get('sim-progress');
            progress.textContent='Préparation de '+count+' traces…';
            let data;
            try {
                await new Promise(resolve=>setTimeout(resolve,30));
                data=RallySimulator.generate(route,count,kind);
            } finally { progress.textContent=''; }
            const id=await create('Simulation · '+new Date().toLocaleString('fr-FR'),data);
            await switchTo(id);
        });
        action('event-switch',()=>switchTo(select.value));
        action('event-new',async()=>switchTo(await create(get('event-name').value)));
        action('event-backup',async()=>{
            const data=await archive();
            const link=document.createElement('a');
            link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
            link.download=current.name+'-rally.json';
            link.click();
            setTimeout(()=>URL.revokeObjectURL(link.href),3000);
        });
        action('event-import',async()=>{
            const file=get('event-file').files[0];
            if(!file) throw Error('Choisissez une archive JSON.');
            const data=JSON.parse(await file.text());
            const id=await create((get('event-name').value.trim()||data.name)+' · copie',data);
            await switchTo(id);
        });
        get('rr-config-form').addEventListener('change',()=>{
            if(!window.ScoringRunner?.busy()) save();
        });
    }
    document.addEventListener('DOMContentLoaded',init);
    return {withdraw,missing,startCalculation,dismissRun,appendSport,sportRecords,current,simulation,entries,scoped,database,settingsKey,incidentKey,save,archive,create,check,restore,pending,settle,init};
})();
