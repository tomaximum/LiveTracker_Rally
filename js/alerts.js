// ─── Alert Engine ─────────────────────────────────────────────────────────────
'use strict';

const AlertType = {
    OFF_ROUTE: 'off_route',
    IMMOBILE: 'immobile',
    OFFLINE: 'offline',
    RECONNECTED: 'reconnected',
    MOVING_AGAIN: 'moving_again',
    BACK_ON_ROUTE: 'back_on_route'
};

// Arrêt mesuré au dernier relevé, en ms. En dessous d'une minute, l'écart entre
// deux relevés ne suffit pas à distinguer un arrêt d'un déplacement lent.
const STOP_BEFORE_LOSS_MS = 60000;
function stoppedBeforeLoss(p) {
    const duration = p?.lastUpdate - p?.lastMoved;
    return duration >= STOP_BEFORE_LOSS_MS ? duration : 0;
}

const DEFAULT_OFF_ROUTE_COUNT = 3;

class AlertEngine {
    constructor(settings) {
        this.settings = settings; // { offRouteThresh (m), offRouteCount (relevés), immobileThresh (min) }
        this.activeAlerts = new Map(); // participantId → Set of AlertType
        this.offRoutePending = new Map(); // participantId → { count, ts, dist } avant confirmation
        this.onAlert = null;   // callback(alert)
        this.onResolve = null; // callback(alert)
    }

    updateSettings(settings) {
        this.settings = { ...this.settings, ...settings };
    }

    /**
     * Process a participant update. Returns any new alerts.
     * participant: { id, name, lat, lng, lastMoved, history: [{lat,lng,ts}] }
     * routePoints: [{lat,lng}]
     */
    check(participant, routePoints) {
        const alerts = [];
        const now = Date.now();
        const pid = participant.id;

        if (!this.activeAlerts.has(pid)) this.activeAlerts.set(pid, new Set());
        const active = this.activeAlerts.get(pid);

        // ── Off-route check ──────────────────────────────────────────────────
        // Sans parcours surveillé, un début d'écart n'a plus de sens. null = parcours non évalué ici.
        if (routePoints && routePoints.length < 2) this.offRoutePending.delete(pid);
        if (routePoints && routePoints.length > 1) {
            const dist = minDistanceToRoute({ lat: participant.lat, lng: participant.lng }, routePoints);
            const thresh = this.settings.offRouteThresh;

            // Compter les relevés distincts. Un relevé en retard ne change pas la dernière position.
            const required = this.settings.offRouteCount || DEFAULT_OFF_ROUTE_COUNT;
            const ts = participant.lastUpdate ?? now;
            let pending = this.offRoutePending.get(pid);
            if (dist <= thresh) this.offRoutePending.delete(pid);
            else if (!pending || ts > pending.ts) {
                pending = { count: (pending?.count || 0) + 1, ts, dist: Math.round(dist) };
                this.offRoutePending.set(pid, pending);
            }

            if (dist > thresh && pending.count >= required && !active.has(AlertType.OFF_ROUTE)) {
                active.add(AlertType.OFF_ROUTE);
                const alert = {
                    type: AlertType.OFF_ROUTE,
                    participantId: pid,
                    participantName: participant.name,
                    message: `⚠️ ${participant.name} s'écarte de ${Math.round(dist)} m de la trace`,
                    dist: Math.round(dist),
                    ts: now,
                    color: '#f59e0b'
                };
                alerts.push(alert);
                this.onAlert && this.onAlert(alert,participant);
            } else if (dist <= thresh && active.has(AlertType.OFF_ROUTE)) {
                active.delete(AlertType.OFF_ROUTE);
                const alert = {
                    type: AlertType.BACK_ON_ROUTE,
                    participantId: pid,
                    participantName: participant.name,
                    message: `✅ ${participant.name} est revenu sur la trace`,
                    ts: now,
                    color: '#10b981'
                };
                alerts.push(alert);
                this.onResolve && this.onResolve(alert);
            }
        }

        // ── Immobility check ─────────────────────────────────────────────────
        const immobileMs = this.settings.immobileThresh * 60 * 1000;
        const lastMoved = participant.lastMoved || participant.connectedAt || now;
        const stationaryDuration = now - lastMoved;

        if (stationaryDuration > immobileMs && !active.has(AlertType.IMMOBILE)) {
            active.add(AlertType.IMMOBILE);
            const mins = Math.round(stationaryDuration / 60000);
            const alert = {
                type: AlertType.IMMOBILE,
                participantId: pid,
                participantName: participant.name,
                message: `🔴 ${participant.name} n'a pas bougé depuis ${mins} min`,
                mins,
                ts: now,
                color: '#ef4444'
            };
            alerts.push(alert);
            this.onAlert && this.onAlert(alert,participant);
        } else if (stationaryDuration <= immobileMs && active.has(AlertType.IMMOBILE)) {
            active.delete(AlertType.IMMOBILE);
            const alert = {
                type: AlertType.MOVING_AGAIN,
                participantId: pid,
                participantName: participant.name,
                message: `✅ ${participant.name} a repris du mouvement`,
                ts: now,
                color: '#10b981'
            };
            alerts.push(alert);
            this.onResolve && this.onResolve(alert);
        }

        return alerts;
    }

    /**
     * Manages offline/online status as an alert.
     */
    setOffline(pid, name, isOffline, participant=null) {
        if (!this.activeAlerts.has(pid)) this.activeAlerts.set(pid, new Set());
        const active = this.activeAlerts.get(pid);
        const now = Date.now();

        if (isOffline && !active.has(AlertType.OFFLINE)) {
            active.add(AlertType.OFFLINE);
            const stopped = stoppedBeforeLoss(participant);
            const offRoute = this.offRouteAtLoss(pid);
            const alert = {
                type: AlertType.OFFLINE,
                participantId: pid,
                participantName: name,
                message: (stopped
                    ? `🔴 ${name} · signal perdu après un arrêt d'au moins ${Math.floor(stopped / 60000)} min`
                    : `⚪ ${name} est Hors Ligne (Signal perdu)`) +
                    (offRoute ? ` · dernier relevé à ${offRoute} m de la trace` : ''),
                stopped: stopped > 0,
                ts: now,
                color: stopped ? '#ef4444' : '#94a3b8'
            };
            this.onAlert && this.onAlert(alert,participant);
            return alert;
        } else if (!isOffline && active.has(AlertType.OFFLINE)) {
            active.delete(AlertType.OFFLINE);
            const alert = {
                type: AlertType.RECONNECTED,
                participantId: pid,
                participantName: name,
                message: `✅ ${name} est de nouveau en ligne`,
                ts: now,
                color: '#10b981'
            };
            this.onResolve && this.onResolve(alert);
            return alert;
        }
        return null;
    }

    /** Distance du dernier relevé hors trace, même si l'écart n'était pas encore confirmé. */
    offRouteAtLoss(pid) {
        return this.offRoutePending.get(pid)?.dist || 0;
    }

    getActiveAlertsForParticipant(pid) {
        return this.activeAlerts.get(pid) || new Set();
    }

    getWorstStatus(pid) {
        const active = this.activeAlerts.get(pid);
        if (!active || active.size === 0) return 'ok';
        if (active.has(AlertType.OFFLINE)) return 'offline';
        if (active.has(AlertType.IMMOBILE)) return 'immobile';
        if (active.has(AlertType.OFF_ROUTE)) return 'off_route';
        return 'ok';
    }

    restoreActive(pid,types) {
        const allowed=[AlertType.OFFLINE,AlertType.IMMOBILE,AlertType.OFF_ROUTE];
        const signals=new Set(types.filter(type=>allowed.includes(type)));
        if (signals.size) this.activeAlerts.set(pid,signals);
    }

    clearParticipant(pid) {
        this.activeAlerts.delete(pid);
        this.offRoutePending.delete(pid);
    }

    clearAll() {
        this.activeAlerts.clear();
        this.offRoutePending.clear();
    }
}

function minDistanceToRoute(p, routePoints) {
    if (!routePoints || routePoints.length === 0) return Infinity;
    if (routePoints.length === 1) {
        if (typeof haversineDistance === 'function') return haversineDistance(p, routePoints[0]);
        if (typeof GeoTools !== 'undefined') return GeoTools.distance(p.lat, p.lng, routePoints[0].lat, routePoints[0].lng);
        return 0; // Fallback
    }

    let minDist = Infinity;
    for (let i = 0; i < routePoints.length - 1; i++) {
        if (routePoints[i+1].segmentStart) continue;
        let d = Infinity;
        if (typeof GeoTools !== 'undefined' && typeof GeoTools.pointToSegmentDistance === 'function') {
            d = GeoTools.pointToSegmentDistance(p, routePoints[i], routePoints[i+1]);
        } else if (typeof haversineDistance === 'function') {
            d = Math.min(
                haversineDistance(p, routePoints[i]),
                haversineDistance(p, routePoints[i+1])
            );
        }
        if (d < minDist) minDist = d;
    }
    return minDist;
}
