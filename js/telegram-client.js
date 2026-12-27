/**
 * Telegram Client - Polling direct depuis le navigateur
 * Remplace la logique polling de server.py pour le mode autonome
 */
'use strict';

class TelegramClient {
    constructor(token, onPositionUpdate, onStatus=()=>{}, retryWrites=null) {
        this.retryWrites=retryWrites;
        this.pendingBatch=null;
        this.retryAfter=0;
        this.retryAt=0;
        this.offline=false;
        this.requestStarted=null;
        this.onStatus=onStatus;
        this.failures=0;
        this.generation=0;
        this.token = token;
        this.onPositionUpdate = onPositionUpdate;
        this.offset = 0;
        this.api = `https://api.telegram.org/bot${token}`;
        this.isRunning = false;
        this.knownUsers = new Map();
        this.pollInterval = null;
    }

    getAvatar(i) {
        return ["🏍️", "🏍️", "🚗", "🚙", "🚐"][i % 5];
    }

    getColor(i) {
        return ["#3b82f6", "#8b5cf6", "#f59e0b", "#10b981", "#ef4444"][i % 5];
    }

    start() {
        if(this.isRunning) return;
        this.isRunning=true;
        this.generation++;
        this.catchingUp=false;
        this.lastPollOk=null;
        this.errorMessage='';
        this.failures=0;
        this.offline=window.navigator?.onLine===false;
        return this.resume();
    }

    stop() {
        this.isRunning=false;
        this.generation++;
        clearTimeout(this.pollInterval);
        this.controller?.abort();
        this.controller=null;
        this.requestStarted=null;
        this.retryAt=0;
        this.errorMessage='';
    }

    schedule(delay) {
        clearTimeout(this.pollInterval);
        this.retryAt=Date.now()+delay;
        this.pollInterval=setTimeout(()=>this.poll(),delay);
    }

    disconnect() {
        if (!this.isRunning) return;
        this.offline=true;
        clearTimeout(this.pollInterval);
        // Une écriture locale en cours doit aller jusqu’au bout.
        if (this.requestStarted!==null) this.controller?.abort();
        this.onStatus();
    }

    resume() {
        if (!this.isRunning) return;
        this.offline=window.navigator?.onLine===false;
        if (this.offline) return this.disconnect();
        if (this.controller) {
            if (this.requestStarted!==null && Date.now()-this.requestStarted>=45000)
                this.controller.abort();
            return;
        }
        const wait=this.retryAfter-Date.now();
        if (wait>0) {
            this.schedule(wait);
            this.onStatus();
            return;
        }
        return this.poll();
    }

    async poll() {
        if(!this.isRunning || this.controller || this.offline) return;
        clearTimeout(this.pollInterval);
        this.retryAt=0;
        const generation=this.generation;
        const controller=new AbortController();
        this.controller=controller;
        let timeout;
        let delay=1000;
        try {
            if (this.pendingBatch && this.retryWrites) {
                const batch=this.pendingBatch;
                const saved=await this.retryWrites(batch.ids);
                if (generation!==this.generation) return;
                if (!saved) throw Error('Écriture en attente');
                this.offset=batch.nextOffset;
                this.pendingBatch=null;
                this.errorMessage='';
                this.onStatus();
                if (this.offline) return;
            }
            this.requestStarted=Date.now();
            timeout=setTimeout(()=>controller.abort(),45000);
            const params=new URLSearchParams({offset:this.offset,timeout:this.catchingUp?0:30,limit:100});
            const response=await fetch(this.api+'/getUpdates?'+params,{signal:controller.signal});
            const data=await response.json();
            if(generation!==this.generation) return;
            clearTimeout(timeout);
            this.requestStarted=null;
            if(controller.signal.aborted) throw Error('Requête interrompue');
            if(response.ok===false || !data.ok || !Array.isArray(data.result)) {
                const code=Number(data.error_code || response.status);
                if([401,403,404,409].includes(code)) {
                    this.isRunning=false;
                    this.errorMessage=code===409 ? 'Conflit · vérifier le webhook ou un autre PC connecté' :
                        'Accès refusé · vérifier le jeton du bot';
                } else if(code===429) {
                    const wait=Number(data.parameters?.retry_after);
                    delay=Number.isFinite(wait) && wait>0 ? Math.ceil(wait*1000) : 30000;
                    this.retryAfter=Date.now()+delay;
                }
                throw Error('Réponse Telegram indisponible');
            }
            this.catchingUp=data.result.length>=100;
            let nextOffset=this.offset;
            const processed=new Set();
            const failed=new Set();
            for(const update of data.result) {
                if(!Number.isSafeInteger(update.update_id)) continue;
                if(update.update_id<this.offset || processed.has(update.update_id)) continue;
                processed.add(update.update_id);
                const msg = update.message || update.edited_message;
                if(update.message?.text) window.TelegramDesk?.claim(msg);
                
                if (msg?.location && msg.from?.id != null &&
                    Number.isFinite(msg.location.latitude) && Math.abs(msg.location.latitude)<=90 &&
                    Number.isFinite(msg.location.longitude) && Math.abs(msg.location.longitude)<=180) {
                    const receivedTime = Date.now();
                    const sourceTime = (msg.edit_date ?? msg.date) * 1000;
                    const user = msg.from || {};
                    const uid = user.id.toString();
                    const first = user.first_name || "Pilote";
                    const last = user.last_name || "";
                    const name = `${first} ${last}`.trim();

                    if (!this.knownUsers.has(uid)) {
                        this.knownUsers.set(uid, this.knownUsers.size);
                    }
                    const idx = this.knownUsers.get(uid);

                    const participant = {
                        id: `tg_${uid}`,
                        name: name,
                        lat: msg.location.latitude,
                        lng: msg.location.longitude,
                        color: this.getColor(idx),
                        avatar: this.getAvatar(idx),
                        source: "telegram",
                        telegramUntil:msg.location.live_period && Number.isFinite(msg.date)
                            ? (msg.date+msg.location.live_period)*1000 : null,
                        updateId: update.update_id,
                        receivedTime,
                        sourceTime: Number.isFinite(sourceTime) ? sourceTime : null,
                        lastUpdate: Number.isFinite(sourceTime) ? sourceTime : receivedTime
                    };

                    if(window.TelegramDesk && !window.TelegramDesk.identify(participant,msg)) {
                        nextOffset=Math.max(nextOffset,update.update_id+1);
                        continue;
                    }
                    const saved=await this.onPositionUpdate(participant);
                    if (saved===false) failed.add(participant.id);
                    else if (saved===true) failed.delete(participant.id);
                    if(generation!==this.generation) return;
                }
                nextOffset=Math.max(nextOffset,update.update_id+1);
            }
            if (failed.size) {
                this.pendingBatch={ids:[...failed],nextOffset};
                throw Error('Écriture en attente');
            }
            this.pendingBatch=null;
            this.offset=nextOffset;
            // Short pause only after a fully persisted full batch. Errors keep normal backoff.
            if(this.catchingUp) delay=250;
            this.retryAfter=0;
            this.lastPollOk=true;
            this.lastPollAt=Date.now();
            this.errorMessage='';
            this.failures=0;
        } catch {
            if(generation!==this.generation) return;
            this.lastPollOk=false;
            if(this.isRunning) {
                this.failures++;
                delay=Math.max(delay,Math.min(30000,1000*2**Math.min(5,this.failures-1)));
                this.errorMessage=this.pendingBatch ? 'Sauvegarde en attente' :
                    this.retryAfter>Date.now() ? 'Limite Telegram' : 'Collecte interrompue';
            }
        } finally {
            clearTimeout(timeout);
            if(generation===this.generation) {
                this.controller=null;
                this.requestStarted=null;
                if(this.isRunning && !this.offline) this.schedule(delay);
                this.onStatus();
            }
        }
    }

}

window.TelegramClient = TelegramClient;

// Les données brutes restent exportables. Seule la ligne Leaflet est échantillonnée.
const observationIndexes=new WeakMap();
function mergeObservation(previous, data, threshold) {
    const history = previous?.history || [];
    const ts = data.lastUpdate;
    const updateId = data.updateId;
    let indexInfo=observationIndexes.get(history);
    if (!indexInfo || indexInfo.length!==history.length) {
        indexInfo={ids:new Set(history.map(p=>p.updateId)),length:history.length};
        observationIndexes.set(history,indexInfo);
    }
    if (updateId != null && indexInfo.ids.has(updateId)) return previous;
    const point = {lat:data.lat, lng:data.lng, ts, updateId, receivedTime:data.receivedTime ?? ts};
    let index = history.length;
    while (index && (history[index-1].ts > ts ||
        (history[index-1].ts === ts && history[index-1].updateId > updateId))) index--;
    if(index<history.length) trailCache.delete(history);
    history.splice(index, 0, point);
    indexInfo.length=history.length;
    if (updateId!=null) indexInfo.ids.add(updateId);
    if (previous && (ts < previous.lastUpdate || index < history.length - 1)) {
        return {...previous, history, receivedTime:point.receivedTime};
    }
    const anchor = previous?.movementAnchor || previous;
    const moved = !anchor || haversineDistance(point, anchor) >= threshold;
    const last = history[index-1];
    const displaySpeed = last && ts > last.ts
        ? Math.round(haversineDistance(last,point)*3600/(ts-last.ts)) : 0;
    return {...data, history, displaySpeed,
        name:previous?.alias || data.name, alias:previous?.alias ?? data.alias,
        bib:previous?.bib || data.bib, category:previous?.category, hidden:previous?.hidden ?? data.hidden ?? false,
        movementAnchor:moved ? {lat:point.lat,lng:point.lng} : {lat:anchor.lat,lng:anchor.lng},
        lastMoved:moved ? ts : previous.lastMoved ?? ts};
}

// La trace affichée est échantillonnée. L’historique brut reste intact.
// Le dernier relevé est affiché même avant l’échéance, sans décaler le prochain seuil.
const trailCache=new WeakMap();
function displayTrail(history, interval) {
    const limit=5000;
    let cache=trailCache.get(history);
    if(!cache || cache.interval!==interval || cache.length>history.length ||
        (cache.length && history[cache.length-1]!==cache.tail)) {
        cache={interval,length:0,last:-Infinity,points:[]};
        trailCache.set(history,cache);
    }
    const points=cache.points;
    for(let i=cache.length;i<history.length;i++) {
        const p=history[i];
        if(p.ts-cache.last>=interval*1000) {
            points.push([p.lat,p.lng]);
            cache.last=p.ts;
            cache.lastIndex=i;
            if(points.length>=limit+256) points.splice(0,points.length-limit);
        }
    }
    cache.length=history.length;
    cache.tail=history.at(-1);
    const extra=cache.tail && cache.lastIndex!==history.length-1;
    const visible=points.slice(extra?1-limit:-limit);
    if(extra) visible.push([cache.tail.lat,cache.tail.lng]);
    return visible;
}
