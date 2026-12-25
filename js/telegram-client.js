/**
 * Telegram Client - Polling direct depuis le navigateur
 * Remplace la logique polling de server.py pour le mode autonome
 */
'use strict';

class TelegramClient {
    constructor(token, onPositionUpdate) {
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

    async start() {
        if (this.isRunning) return;
        this.isRunning = true;
        console.log("[Telegram] Démarrage du polling client...");
        
        // Nettoyage webhook par sécurité
        try {
            await fetch(`${this.api}/deleteWebhook`);
        } catch (e) {
            console.warn("[Telegram] Erreur deleteWebhook:", e);
        }

        this.poll();
    }

    stop() {
        this.isRunning = false;
        if (this.pollInterval) clearTimeout(this.pollInterval);
    }

    async poll() {
        if (!this.isRunning) return;

        try {
            const params = new URLSearchParams({
                offset: this.offset,
                timeout: 30
            });

            const response = await fetch(`${this.api}/getUpdates?${params.toString()}`);
            const data = await response.json();

            if (!this.isRunning) return;
            this.lastPollOk = !!(response.ok && data.ok);
            this.lastPollAt = Date.now();
            if (data.ok && data.result) {
                if (data.result.length > 0) {
                     console.log(`[Telegram] Polling OK, ${data.result.length} messages reçus. offset=${this.offset}`);
                }
                for (const update of data.result) {
                    this.offset = update.update_id + 1;
                    const msg = update.message || update.edited_message;
                    
                    if (msg?.location && msg.from?.id != null) {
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

                        console.log(`[Telegram] Position reçue: ${name}`, participant.lat, participant.lng);
                        if(typeof window.showToast === 'function' && !this.knownUsers.has(uid+"_notified")) {
                            window.showToast(`Nouvelle position reçue depuis Telegram : ${name}`, 'success');
                            this.knownUsers.set(uid+"_notified", true);
                        }
                        this.onPositionUpdate(participant);
                    }
                }
            }
        } catch (e) {
            this.lastPollOk = false;
            this.lastPollAt = Date.now();
            console.error("[Telegram] Erreur polling:", e);
        }

        // Prochain poll
        if (this.isRunning) {
            this.pollInterval = setTimeout(() => this.poll(), 1000);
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
