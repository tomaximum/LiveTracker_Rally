/**
 * Telegram Client - Polling direct depuis le navigateur
 * Remplace la logique polling de server.py pour le mode autonome
 */
'use strict';

class TelegramClient {
    constructor(token, onPositionUpdate, onStatus=()=>{}) {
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
        this.lastPollOk=null;
        this.errorMessage='';
        this.failures=0;
        return this.poll();
    }

    stop() {
        this.isRunning=false;
        this.generation++;
        clearTimeout(this.pollInterval);
        this.controller?.abort();
        this.controller=null;
        this.errorMessage='';
    }

    async poll() {
        if(!this.isRunning || this.controller) return;
        const generation=this.generation;
        const controller=new AbortController();
        this.controller=controller;
        const timeout=setTimeout(()=>controller.abort(),45000);
        let delay=1000;
        try {
            const params=new URLSearchParams({offset:this.offset,timeout:30});
            const response=await fetch(this.api+'/getUpdates?'+params,{signal:controller.signal});
            const data=await response.json();
            if(generation!==this.generation) return;
            if(response.ok===false || !data.ok || !Array.isArray(data.result)) {
                const code=Number(data.error_code || response.status);
                if([401,403,404,409].includes(code)) {
                    this.isRunning=false;
                    this.errorMessage=code===409 ? 'Conflit · vérifier le webhook ou un autre PC connecté' :
                        'Accès refusé · vérifier le jeton du bot';
                } else if(code===429) {
                    const wait=Number(data.parameters?.retry_after);
                    delay=Number.isFinite(wait) && wait>0 ? Math.ceil(wait*1000) : 30000;
                }
                throw Error('Réponse Telegram indisponible');
            }
            let nextOffset=this.offset;
            const processed=new Set();
            for(const update of data.result) {
                if(!Number.isSafeInteger(update.update_id)) continue;
                if(update.update_id<this.offset || processed.has(update.update_id)) continue;
                processed.add(update.update_id);
                const msg = update.message || update.edited_message;
                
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
                        updateId: update.update_id,
                        receivedTime,
                        sourceTime: Number.isFinite(sourceTime) ? sourceTime : null,
                        lastUpdate: Number.isFinite(sourceTime) ? sourceTime : receivedTime
                    };

                    await this.onPositionUpdate(participant);
                    if(generation!==this.generation) return;
                }
                nextOffset=Math.max(nextOffset,update.update_id+1);
            }
            this.offset=nextOffset;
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
                this.errorMessage='Collecte interrompue · nouvel essai dans '+Math.ceil(delay/1000)+' s';
            }
        } finally {
            clearTimeout(timeout);
            if(generation===this.generation) {
                this.controller=null;
                if(this.isRunning) this.pollInterval=setTimeout(()=>this.poll(),delay);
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
        name:previous?.alias || data.name, alias:previous?.alias,
        bib:previous?.bib, category:previous?.category, hidden:previous?.hidden ?? data.hidden ?? false,
        movementAnchor:moved ? {lat:point.lat,lng:point.lng} : {lat:anchor.lat,lng:anchor.lng},
        lastMoved:moved ? ts : previous.lastMoved ?? ts};
}

function displayTrail(history, interval) {
    const points = [];
    let last = -Infinity;
    history.forEach((point,i) => {
        if (point.ts - last >= interval*1000 || i === history.length-1) {
            points.push([point.lat,point.lng]);
            last = point.ts;
        }
    });
    return points.slice(-5000);
}
