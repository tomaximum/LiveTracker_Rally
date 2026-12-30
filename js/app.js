// ─── Main Application ─────────────────────────────────────────────────────────
'use strict';

/* ── State ─────────────────────────────────────────────────────────────────── */
const state = {
    map: null,
    routePoints: [],        // [{lat,lng}] merged from all loaded GPX
    waypoints: [],          // [{lat,lng,name,validationRadius,openingRadius}] merged
    routeLayer: null,       // kept for backward compat (demo GPX)
    loadedGpx: new Map(),   // gpxId -> { id, name, routePoints, waypoints, layers:[], wpLayer }
    participants: new Map(), // id → { ...data, marker, markerEl }
    focusedId: null,
    mapFocus: { type: null, id: null }, // 'pilot' | 'gpx' | null
    alertEngine: null,
    alertLog: [],           // [{...alert}]
    settings: {
        offRouteThresh: 200,
        offRouteCount: 3, // Relevés consécutifs avant l'alerte hors trace
        immobileThresh: 5,
        offlineThresh: 2, // Default 2 min
        movementThresh: 20, // Default 20m filter
        logInterval: 10,
        soundAlert: true,
        browserNotif: false,
        showRadii: true,
        showTraces: true,
        showPilotTraces: true,
        showWaypoints: true,
        showWpLabels: true,
        telegramToken: null,
        telegramChatId: "",
        alertChatId: null // Destination des alertes du bot de course
    },
    telegramClient: null,
    renderListTimeout: null,
    isSharing: false,
    watchId: null,
    myId: 'browser_' + Date.now(),
    wakeLock: null
};

const APP_VERSION = '4.3.7';

const OFFLINE_TIMEOUT = 5 * 60 * 1000;


// Automated test helper
if (new URLSearchParams(window.location.search).get('test') === 'true') {
    window.isAutomatedTest = true;
    console.log("Automated test mode ENABLED");
}

/* ── Settings persistence ──────────────────────────────────────────────────── */
function loadSettings() {
    try {
        const s = JSON.parse(localStorage.getItem((window.RallyEvents?.settingsKey || 'livetrack_settings')) || '{}');
        // Les préférences de partage V3 ne doivent pas être réactivées.
        for (const key of Object.keys(state.settings)) {
            if (Object.hasOwn(s,key)) state.settings[key]=s[key];
        }
    } catch { }
}
function saveSettings() {
    localStorage.setItem((window.RallyEvents?.settingsKey || 'livetrack_settings'), JSON.stringify(state.settings));
}

/* ── Init ───────────────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', async () => {
    if (window.RallyEvents?.missing) return;
    loadSettings();
    initMap();
    initAlertEngine();
    initUI();

    applySettings();

    await restoreGpxFromLocal();
    if (await restorePilotsFromLocal() === false) return;
    // Start Telegram Client if token exists
    if (state.settings.telegramToken) {
        initTelegramClient(state.settings.telegramToken);
    }
    


    // v1.3.6: Health check every 10s
    setInterval(checkPilotHealth, 10000);
});

/* ── Map Initialization ─────────────────────────────────────────────────────── */
function initMap() {
    state.map = L.map('leaflet-map', {
        center: [46.603354, 1.888334],
        zoom: 6,
        zoomControl: true,
        attributionControl: true
    });

    const osmLayer = L.tileLayer(
        'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        { className:'rc-streets', attribution: '© OpenStreetMap', maxZoom: 19 }
    );

    const satelliteLayer = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        { attribution: '© Esri World Imagery', maxZoom: 19 }
    );

    const topoLayer = L.tileLayer(
        'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
        { attribution: '© OpenTopoMap', maxZoom: 17 }
    );

    osmLayer.addTo(state.map);

    state.layers = { osm: osmLayer, satellite: satelliteLayer, topo: topoLayer };
    state.activeLayer = 'osm';

    // Layer switch buttons
    document.querySelectorAll('.map-ctrl-btn[data-layer]').forEach(btn => {
        btn.addEventListener('click', () => {
            const layerKey = btn.dataset.layer;
            if (layerKey === state.activeLayer) return;
            state.map.removeLayer(state.layers[state.activeLayer]);
            state.layers[layerKey].addTo(state.map);
            state.activeLayer = layerKey;
            document.querySelectorAll('.map-ctrl-btn[data-layer]').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
        });
    });
}

/* ── GPX Handling ───────────────────────────────────────────────────────────── */

function syncRouteLayers(gpx) {
    for (const layer of gpx.layers) {
        if (gpx.visible && state.settings.showTraces!==false) state.map.addLayer(layer);
        else state.map.removeLayer(layer);
    }
    if (gpx.visible && state.settings.showWaypoints!==false) state.map.addLayer(gpx.wpLayer);
    else state.map.removeLayer(gpx.wpLayer);
    gpx.wpLayer.eachLayer(layer=>layer.setStyle({stroke:state.settings.showRadii!==false}));
}

const layerOptions={
    'toggle-traces':'showTraces','toggle-waypoints':'showWaypoints',
    'toggle-radii':'showRadii','toggle-wp-labels':'showWpLabels'
};
function syncRouteOptions() {
    for (const [id,key] of Object.entries(layerOptions))
        document.getElementById(id).checked=state.settings[key]!==false;
    document.body.classList.toggle('hide-wp-labels',state.settings.showWpLabels===false);
    state.loadedGpx.forEach(syncRouteLayers);
}

function rebuildGlobalRoute() {
    state.routePoints = [];
    state.waypoints = [];
    let count=0;
    for (const gpx of state.loadedGpx.values()) {
        if (!gpx.monitored || !gpx.hasLine) continue;
        count++;
        for (const [i,point] of gpx.routePoints.entries()) {
            state.routePoints.push(i===0 ? {...point,segmentStart:true} : point);
        }
        state.waypoints.push(...gpx.waypoints);
    }
    updateRouteStats(state.routePoints);
    const status=document.getElementById('course-monitor');
    status.textContent=count ? 'Écarts · '+count+' parcours suivi'+(count>1?'s':'') : 'Écarts non surveillés';
    status.dataset.active=String(count>0);
}

function updateRouteStats(route) {
    let dist = 0, eleGain = 0;
    if (route && route.length > 1) {
        for (let i = 1; i < route.length; i++) {
            if (route[i].segmentStart) continue;
            if (typeof haversineDistance === 'function') {
                dist += haversineDistance(route[i-1], route[i]) / 1000;
            }
            if (route[i].ele !== null && route[i-1].ele !== null) {
                const diff = route[i].ele - route[i-1].ele;
                if (diff > 0) eleGain += diff;
            }
        }
    }
    const dEl = document.getElementById('stat-dist');
    const eEl = document.getElementById('stat-ele');
    if (dEl) dEl.textContent = dist < 2 ? (dist*1000).toFixed(0) + ' m' : dist.toFixed(1) + ' km';
    if (eEl) eEl.textContent = eleGain.toFixed(0) + ' m';
}

function loadGPX(xmlText, name, id, fromSave = false, color = '#3b82f6', visible = true, monitored = true) {
    try {
        if (!state.map) { console.error('Map is null'); return; }
        
        const parsed = parseGPX(xmlText);
        console.log(`[GPX] Loaded ${name} (${parsed.route.length} pts, ${parsed.waypoints.length} wps)`);

        const latlngs = parsed.segments.map(seg => seg.map(p => [p.lat, p.lng]));
        const routeLayer = L.polyline(latlngs, {
            color: color || '#3b82f6', weight: 4, opacity: 0.8
        });

        const wpLayer = L.layerGroup();
        parsed.waypoints.forEach((wp, idx) => {
            const radius = wp.validationRadius !== undefined ? wp.validationRadius : 20; // Default 20m
            const marker = L.circle([wp.lat, wp.lng], {
                radius: radius,
                color: '#10b981', fill: false, dashArray: '5,5',
                weight: 1,
                stroke: state.settings.showRadii !== false
            }).addTo(wpLayer);
            
            const tooltip = document.createElement('span');
            tooltip.style.whiteSpace = 'pre-line';
            tooltip.textContent = ['#' + (idx+1), wp.name, wp.type, wp.km].filter(Boolean).join('\n');
            marker.bindTooltip(tooltip, { 
                permanent: true, 
                direction: 'top', 
                className: 'wp-label' 
            });
        });

        const old=state.loadedGpx.get(id);
        if (old) for (const layer of [...old.layers,old.wpLayer]) state.map.removeLayer(layer);
        document.getElementById('course-tools').open = false;
        state.loadedGpx.set(id, {
            id, name, xml: xmlText,
            routePoints: parsed.route,
            waypoints: parsed.waypoints,
            layers: [routeLayer],
            wpLayer: wpLayer,
            color: color || '#3b82f6',
            visible:visible!==false, monitored:monitored!==false,
            hasLine:parsed.segments.some(segment=>segment.length>1)
        });

        syncRouteLayers(state.loadedGpx.get(id));
        rebuildGlobalRoute();

        if (visible!==false && routeLayer.getBounds().isValid()) {
            state.map.fitBounds(routeLayer.getBounds(), { padding: [40, 40] });
        } else if (visible!==false && parsed.waypoints.length) {
            state.map.fitBounds(parsed.waypoints.map(w => [w.lat,w.lng]), {maxZoom:16});
        
        }
        
        if (!fromSave) {
            saveGpxToLocal(xmlText, name, id, color, visible);
        }

        fetchGPXLibrary();
        if (!fromSave) showToast(`Trace "${name}" chargée`);
        return true;
    } catch (e) {
        console.error('[GPX] Error loading:', e);
        showToast('Erreur chargement GPX', 'error');
    }
}

/**
 * Entry point for new GPX file uploads (from file input or drop zone).
 * Generates a unique ID and calls loadGPX.
 */
function uploadGPX(name, content) {
    const id = 't_' + crypto.randomUUID();
    if(!loadGPX(content, name, id)) return;
    window.AdminRelay?.text('ROADBOOK_LIVE_'+name,content);
    window.AdminRelay?.message('📦 Roadbook chargé (Live) : '+name);
}

const unsavedRoutes=new Set();
window.liveBackupRoutes=()=>[...unsavedRoutes].flatMap(id=>{
    const route=state.loadedGpx.get(id);
    if (!route) return [];
    const {name,xml,color,visible,monitored}=route;
    return [{id,name,xml,color,visible,monitored,timestamp:Date.now()}];
});
function reportRouteStorage() {
    const status=document.getElementById('route-storage-error');
    status.hidden=!unsavedRoutes.size;
    status.textContent=unsavedRoutes.size+' parcours non sauvegardé(s). Exportez le rallye en JSON avant de quitter.';
}
async function saveGpxToLocal(xml, name, id, color, visible) {
    try {
        await dbSaveGpx(id, name, xml, color, visible,state.loadedGpx.get(id)?.monitored);
        unsavedRoutes.delete(id);
    } catch (e) {
        console.warn('[Storage] Error saving GPX to IndexedDB', e);
        unsavedRoutes.add(id);
        showToast('Erreur de stockage GPX · exportez le rallye en JSON', 'error');
    }
    reportRouteStorage();
}

async function restoreGpxFromLocal() {
    console.log('[Storage] Restauration des traces depuis IndexedDB...');
    try {
        const storedGpx = await dbGetAllGpx();
        console.log(`[Storage] ${storedGpx.length} trace(s) trouvée(s).`);
        storedGpx.forEach(g => {
            console.log(`[Storage] Restauration de : ${g.name} (Couleur: ${g.color})`);
            loadGPX(g.xml, g.name, g.id, true, g.color, g.visible, g.monitored);
        });
    } catch (e) { 
        console.error('[Storage] Erreur de restauration GPX :', e); 
    }
}

const unsavedPilots=new Set();
// A write may still be pending when the operator starts an export.
const writingPilots=new Map();
let liveRestoreFailed=false;
window.liveBackupPilots=()=>{
    return [...new Set([...unsavedPilots,...writingPilots.keys()])].flatMap(id=>{
        const data=state.participants.get(id)?.data;
        if(!data) return [];
        const record=pilotFields(id,data);
        delete record.historyLength;
        return [{...record,history:[...(data.history || [])]}];
    });
};
function reportLiveStorage() {
    const status=document.getElementById('live-storage-error');
    status.hidden=!unsavedPilots.size;
    status.textContent=unsavedPilots.size ?
        'Sauvegarde incomplète pour '+unsavedPilots.size+' pilote(s). Exportez le rallye en JSON avant de quitter.' : '';
}
async function savePilotToLocal(id, data) {
    writingPilots.set(id,(writingPilots.get(id)||0)+1);
    try {
        await dbSavePilot(id, data);
        if(unsavedPilots.delete(id)) reportLiveStorage();
        return true;
    } catch (e) {
        console.warn('[Storage] Error saving pilot to IndexedDB', e);
        unsavedPilots.add(id);
        reportLiveStorage();
        return false;
    } finally {
        const remaining=writingPilots.get(id)-1;
        if(remaining) writingPilots.set(id,remaining);
        else writingPilots.delete(id);
    }
}

async function restorePilotsFromLocal() {
    console.log('[Storage] Restauration des pilotes depuis IndexedDB...');
    try {
        const pilots = await dbGetAllPilots();
        // Sort to maintain same order if needed
        pilots.forEach(p => {
            // Rétablir les signaux sans réémettre les alertes ni inventer de position.
            state.alertEngine.restoreActive(p.id,window.RaceControl?.restoreSignals?.(p.id) || []);
            updateParticipant(p, true);
        });
        console.log(`[Storage] ${pilots.length} pilote(s) restauré(s).`);
    } catch (e) {
        liveRestoreFailed=true;
        console.error('[Storage] Erreur de restauration des pilotes :', e);
        const status=document.getElementById('live-storage-error');
        status.hidden=false;
        status.textContent='Restauration des pilotes impossible. Collecte suspendue pour préserver les traces.';
        return false;
    }
}

/**
 * v2.5.0: Export all live participant traces as GPX files
 */
function exportLiveTraces() {
    const participants = [...state.participants.values()];
    const withHistory = participants.filter(p => p.data.history && p.data.history.length > 0);
    
    if (withHistory.length === 0) {
        showToast("Aucune trace à exporter", "error");
        return;
    }
    
    showToast(`Exportation de ${withHistory.length} trace(s)...`, "success");
    
    withHistory.forEach(p => {
        ExportTools.generateGPXFromHistory(p.data.name || p.id, p.data.history);
    });
}

/**
 * v2.5.0: Clear all live trace histories
 */
async function clearLiveTraces() {
    if (!confirm("Voulez-vous vraiment effacer l'historique de TOUTES les traces live ? Les pilotes resteront sur la carte à leur dernière position.")) return;
    
    const writes=[...state.participants.values()].map(p => {
        p.data.history = [];
        if (p.trail) {
            p.trail.setLatLngs([]);
        }
        return savePilotToLocal(p.data.id, p.data);
    });
    
    if ((await Promise.all(writes)).every(Boolean)) showToast("Traces live réinitialisées", "success");
}

async function unloadGPX(id) {
    const gpx = state.loadedGpx.get(id);
    if (!gpx) return;

    try { await dbDeleteGpx(id); }
    catch { return showToast('Suppression impossible. Parcours conservé.', 'error'); }
    if (state.loadedGpx.get(id)!==gpx) return;
    // Remove from map
    gpx.layers.forEach(l => state.map.removeLayer(l));
    if (gpx.wpLayer) state.map.removeLayer(gpx.wpLayer);

    // Remove from state
    state.loadedGpx.delete(id);
    if (unsavedRoutes.delete(id)) reportRouteStorage();

    fetchGPXLibrary();
    rebuildGlobalRoute();
}

function collectionUncertain(data) {
    if (data.source!=='telegram') return false;
    const bot=state.telegramClient;
    return !bot?.isRunning || bot.offline || !bot.lastPollOk || bot.catchingUp ||
        Date.now()-bot.lastPollAt>60000;
}

function visibleStatus(data) {
    return data.status==='ok' && collectionUncertain(data) ? 'unverified' : data.status;
}

// Silence après un arrêt : à traiter avant un silence en mouvement.
function lostAfterStop(data) {
    return data.status==='offline' ? stoppedBeforeLoss(data) : 0;
}

function lossLabel(data) {
    const stopped=lostAfterStop(data);
    return (stopped?'Arrêté '+Math.floor(stopped/60000)+' min puis signal perdu':pilotStatus.offline)+
        (state.alertEngine?.offRouteAtLoss(data.id)?' · hors trace':'');
}

function alertRank(data) {
    if(lostAfterStop(data)) return 0;
    const status=visibleStatus(data);
    return status==='immobile'?1:status==='ok'?3:2;
}

function statusLabel(data) {
    const status=visibleStatus(data);
    return (status==='offline'?lossLabel(data):pilotStatus[status])+(status!=='unverified' && collectionUncertain(data)?' · Dernier état connu':'');
}

function updateParticipant(data, restore = false) {
    let saved;
    const existingP = state.participants.get(data.id);
    const participantData = restore ? {...data} :
        mergeObservation(existingP?.data, data, state.settings.movementThresh ?? 20);
    if (participantData === existingP?.data) {
        if (unsavedPilots.has(data.id)) return savePilotToLocal(data.id,participantData);
        return;
    }
    const {id, name, lat, lng, color, avatar, history = [], hidden} = participantData;
    const trailPoints = !hidden && state.settings.showPilotTraces ? displayTrail(history, state.settings.logInterval || 10) : [];
    if (state.alertEngine && !restore) {
        const offline = Date.now() - participantData.lastUpdate > (state.settings.offlineThresh || 2)*60000;
        // Un lot de rattrapage peut inclure plusieurs anciennes positions avant la plus récente.
        if (!offline || participantData.source!=='telegram')
            state.alertEngine.setOffline(id, name, offline, participantData);
        if (!offline) state.alertEngine.check(participantData, state.routePoints);
    }

    const status = state.alertEngine ? state.alertEngine.getWorstStatus(id) : 'ok';
    participantData.status = status;

    if (existingP) {
        // Update existing marker
        existingP.data = participantData;
        
        if (hidden) {
            if (state.map.hasLayer(existingP.marker)) state.map.removeLayer(existingP.marker);
            if (existingP.trail && state.map.hasLayer(existingP.trail)) state.map.removeLayer(existingP.trail);
        } else {
            existingP.marker.setLatLng([lat, lng]);
            if (!state.map.hasLayer(existingP.marker)) existingP.marker.addTo(state.map);
            updateMarkerStyle(existingP, status);
            
            // Update trail visibility and thickness
            if (existingP.trail) {
                existingP.trail.setLatLngs(trailPoints);
                if (state.settings.showPilotTraces) {
                    if (!state.map.hasLayer(existingP.trail)) existingP.trail.addTo(state.map);
                } else {
                    state.map.removeLayer(existingP.trail);
                }
            }
        }
        
        // Save to IndexedDB
        saved=savePilotToLocal(id, participantData);
    } else {
        // Create new marker
        const { marker, el } = createParticipantMarker({ id, lat, lng, color, avatar, name });
        marker.bindPopup(() => buildPopup(state.participants.get(id)?.data || participantData), {
            closeButton: false, className: 'p-popup', autoPan: false
        });
        
        if (!hidden) marker.addTo(state.map);
        
        marker.on('click', () => focusParticipant(id));
        
        // Create trail
        const trail = L.polyline(trailPoints, {
            color: color || '#ff0000', weight: 3, dashArray: '5, 5', opacity: 0.8
        });
        if (state.settings.showPilotTraces && !hidden) trail.addTo(state.map);

        state.participants.set(id, {
            marker, el, trail,
            data: participantData
        });
        
        updateMarkerStyle(state.participants.get(id), status);
        if (!restore) saved=savePilotToLocal(id, participantData);
    }

    // Performance: Throttle re-rendering the list
    if (!state.renderListTimeout) {
        state.renderListTimeout = setTimeout(() => {
            renderParticipantList();
            updateStats();
            state.renderListTimeout = null;
        }, 1000); 
    }
    return saved;
}

function createParticipantMarker({ id, lat, lng, color, avatar, name }) {
    const el = document.createElement('div');
    el.className = 'p-marker-dot pulse';
    el.style.borderColor = color;
    el.style.setProperty('color', color);
    el.textContent = avatar || '•';

    const icon = L.divIcon({
        className: '',
        html: el.outerHTML,
        iconSize: [36, 36],
        iconAnchor: [18, 18]
    });
    const marker = L.marker([lat, lng], { icon, title: name });
    return { marker, el };
}

function updateMarkerStyle(participant, status) {
    const el = participant.marker.getElement();
    if (!el) return;
    const dot = el.querySelector('.p-marker-dot') || el;
    const data=participant.data;
    participant.lastMarkerStatus=visibleStatus(data);
    const label=data.bib || data.name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase();
    dot.textContent=label || '–';
    dot.style.removeProperty('border-color');
    dot.style.color='#fff';
    el.title=data.name;
    // Remove all status classes then add the current one
    dot.classList.remove('status-ok', 'status-immobile', 'status-off_route', 'status-offline', 'status-unverified');
    dot.classList.add(`status-${visibleStatus(data) || status || 'ok'}`);
    dot.classList.toggle('lost-after-stop',lostAfterStop(data)>0);
}

function textForMarkup(value) {
    const el=document.createElement('span');
    el.textContent=String(value ?? '');
    return el.innerHTML;
}

function buildPopup(data) {
    if (!data) return '';
    const { name, displaySpeed, lastMoved, lat, lng, status, avatar, color } = data;
    const lastUpdate = data.lastUpdate || lastMoved;
    const timeSince = formatTimeSince(lastUpdate);
    
    const statusInfo = collectionUncertain(data) ? {label:statusLabel(data),dot:'var(--warning)'}
        : status === 'offline'   ? { label: lossLabel(data), dot: lostAfterStop(data) ? 'var(--red)' : 'var(--text-muted)' }
        : status === 'immobile'               ? { label: 'Immobile',   dot: 'var(--red)' }
        : status === 'off_route'              ? { label: 'Hors trace', dot: 'var(--warning)' }
        : { label: 'OK', dot: 'var(--green)' };

    const accentBar = `border-left:3px solid ${statusInfo.dot};`;
    const sep = `border-bottom:1px solid var(--border);`;

    return `
        <div style="min-width:190px; font-family:'Inter',sans-serif; color:var(--text-primary); ${accentBar} border-radius:10px; overflow:hidden;">
            <div style="display:flex; align-items:center; gap:10px; padding:12px 14px; background:var(--bg-card); ${sep}">
                <span style="font-size:22px; line-height:1;">${textForMarkup(avatar || '🏍️')}</span>
                <div>
                    <div style="font-size:13px; font-weight:700; color:var(--text-primary);">${textForMarkup(name)}</div>
                    <div style="display:flex; align-items:center; gap:5px; margin-top:2px;">
                        <span style="width:7px;height:7px;border-radius:50%;background:${statusInfo.dot};display:inline-block;"></span>
                        <span style="font-size:10px; color:${statusInfo.dot}; font-weight:600; text-transform:uppercase; letter-spacing:.06em;">${statusInfo.label}</span>
                    </div>
                </div>
            </div>
            <div style="padding:10px 14px; display:flex; flex-direction:column; gap:6px;">
                <div style="display:flex; justify-content:space-between; align-items:center; ${sep} padding-bottom:6px;">
                    <span style="font-size:11px; color:var(--text-secondary);">Derni\u00e8re pos.</span>
                    <span style="font-size:12px; font-weight:600;">${timeSince}</span>
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <span style="font-size:11px; color:var(--text-secondary);">Vitesse</span>
                    <span style="font-size:14px; font-weight:700; color:var(--blue);">${collectionUncertain(data) || status==='offline' || !Number.isFinite(displaySpeed) ? '—' : displaySpeed+' km/h'}</span>
                </div>
            </div>
            <div style="padding:4px 14px 8px; font-size:9px; color:var(--text-muted); font-family:'JetBrains Mono',monospace; text-align:right;">
                ${lat.toFixed(5)}, ${lng.toFixed(5)}
            </div>
        </div>
    `;
}

function formatTimeSince(ts) {
    if (!ts) return '—';
    const diff = Date.now() - ts;
    const totalSec = Math.floor(diff / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return (m > 0) ? `${m}m ${s}s` : `${s}s`;
}

function checkPilotHealth() {
    const now = Date.now();
    let hasChanges = false;

    state.participants.forEach((p, id) => {
        const lastUpdate = p.data.lastUpdate || p.data.lastMoved;
        const diff = now - lastUpdate;

        // Offline detection (User adjustable in v1.3.3)
        const offlineMs = (state.settings.offlineThresh || 2) * 60 * 1000;
        const isOffline = diff > offlineMs;
        
        if (state.alertEngine && !collectionUncertain(p.data)) {
            const statusChanged = state.alertEngine.setOffline(id, p.data.name, isOffline, p.data);
            if (!isOffline) state.alertEngine.check(p.data, null);
            if (statusChanged || p.data.status !== state.alertEngine.getWorstStatus(id)) {
                p.data.status = state.alertEngine.getWorstStatus(id);
                hasChanges = true;
            }
        }
        
        const current=visibleStatus(p.data);
        if (current!==p.lastMarkerStatus) {
            updateMarkerStyle(p,current);
            p.lastMarkerStatus=current;
        }
        // Refresh popup if open
        if (p.marker.getPopup() && p.marker.isPopupOpen()) {
            p.marker.setPopupContent(buildPopup(p.data));
        }
    });

    updateSummary([...state.participants.values()]);
    if (hasChanges || state.participants.size) {
        renderParticipantList();
        updateStats();
    }
}



function focusParticipant(id) {
    const p = state.participants.get(id);
    if (p) {
        // Set unified focus to this pilot, clearing any GPX focus
        state.focusedId = id;
        state.mapFocus = { type: 'pilot', id };
        
        console.log(`[App] Focus pilote: ${p.data.name} (${id}) : ${p.data.lat}, ${p.data.lng}`);
        
        state.map.invalidateSize();
        state.map.setView([p.data.lat, p.data.lng], 15, { animate: true });
        
        if (p.data.hidden) window.toggleParticipantVisibility(id);
        if (p.marker) p.marker.openPopup();
        document.body.classList.remove('sidebar-open');
        
        renderParticipantList();
    }
}

/* ── Participant List UI ────────────────────────────────────────────────────── */
let deskStatus='all';
const pilotStatus={unverified:'À confirmer',offline:'Hors ligne',immobile:'Immobile',off_route:'Hors trace',ok:'Sans alerte'};
function updateSummary(parts) {
    for(const btn of document.querySelectorAll('#race-summary button[data-status]')) {
        const status=btn.dataset.status;
        const count=parts.filter(p=>status==='all'||visibleStatus(p.data)===status).length;
        btn.querySelector('b').textContent=count;
        if(status==='unverified') btn.hidden=!count && deskStatus!==status;
        btn.setAttribute('aria-pressed',String(status===deskStatus));
    }
    const feed=document.getElementById('feed-status');
    const bot=state.telegramClient;
    if(!feed) return;
    const now=Date.now();
    const failed=bot?.isRunning && (bot.offline || bot.lastPollOk===false ||
        now-(bot.lastPollAt ?? bot.requestStarted)>60000);
    const wait=Math.max(0,Math.ceil(((bot?.retryAt || 0)-now)/1000));
    const retry=document.getElementById('feed-retry');
    retry.hidden=!failed || bot.offline || !!bot.controller || bot.retryAfter>now;
    feed.classList.toggle('feed-error',!!failed || !!bot?.errorMessage);
    feed.textContent=window.RallyEvents?.simulation?'Simulation · collecte arrêtée':
        bot?.isRunning && bot.offline?'Hors réseau · reprise automatique':
        bot?.errorMessage ? bot.errorMessage+(wait?' · reprise dans '+wait+' s':bot.controller?' · reprise en cours':'') :
        !bot?.isRunning?'Suivi non connecté':failed?'Collecte interrompue':
        bot.catchingUp?'Telegram · rattrapage en cours':bot.lastPollOk?'Telegram · '+formatTimeSince(bot.lastPollAt):'Connexion Telegram…';
    feed.title=bot?.lastPollAt ? 'Dernier échange réussi · '+new Date(bot.lastPollAt).toLocaleString('fr-FR') : '';
    const panel=document.getElementById('pilot-profile');
    if(panel.open) fillTelemetry(state.participants.get(panel.dataset.pid)?.data);
}

function renderParticipantList() {
    const get=id=>document.getElementById(id);
    const container=get('participants-list');
    const normal=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const search=normal(get('pilot-search').value.trim());
    const only=get('pilot-alerts-only').checked;
    const order=get('pilot-order').value;
    const visible=[...state.participants.values()].map(p=>p.data).filter(d=>
        (deskStatus==='all'||deskStatus===visibleStatus(d)) && (!only||visibleStatus(d)!=='ok') &&
        normal([d.name,d.id,d.bib,d.category].join(' ')).includes(search));
    get('pilot-visible').textContent=visible.length+' / '+state.participants.size+' pilotes';
    get('pilot-clear').hidden=!(search || only || deskStatus!=='all');
    visible.sort((a,b)=>{
        if(order==='name') return a.name.localeCompare(b.name,'fr');
        if(order==='age') return a.lastUpdate-b.lastUpdate;
        if(order==='bib') return Number(a.bib||Infinity)-Number(b.bib||Infinity);
        return alertRank(a)-alertRank(b);
    });
    container.replaceChildren();
    if(!visible.length) container.textContent=state.participants.size?'Aucun pilote pour ce filtre.':'En attente de pilotes.';
    for(const d of visible) {
        const row=document.createElement('div');
        row.className='participant-card'+(state.focusedId===d.id?' focused':'');
        row.dataset.status=visibleStatus(d);
        row.classList.toggle('lost-after-stop',lostAfterStop(d)>0);
        row.innerHTML='<button class="pilot-summary"><b class="pilot-bib"></b><span class="p-info"><span class="p-name"></span><span class="p-meta"></span></span><span class="p-speed"></span></button><button class="pilot-more">•••</button>';
        row.querySelector('.pilot-bib').textContent=d.bib||'—';
        row.querySelector('.p-name').textContent=d.name;
        row.querySelector('.p-meta').textContent=[statusLabel(d),formatTimeSince(d.lastUpdate||d.lastMoved),d.hidden?'Masqué':''].filter(Boolean).join(' · ');
        row.querySelector('.p-speed').textContent=collectionUncertain(d)||d.status==='offline'||d.displaySpeed==null?'—':d.displaySpeed+' km/h';
        row.querySelector('.pilot-summary').onclick=()=>focusParticipant(d.id);
        const more=row.querySelector('.pilot-more');
        more.setAttribute('aria-label','Fiche de '+d.name);
        more.title='Fiche, dossard et actions';
        more.onclick=()=>openProfile(d.id);
        container.append(row);
    }
}

function fillTelemetry(data) {
    const out=document.getElementById('profile-telemetry');
    if(!data) {out.textContent='Pilote indisponible';return;}
    out.textContent=[statusLabel(data), 'Position : '+data.lat.toFixed(5)+', '+data.lng.toFixed(5),
        'Dernier signal : '+new Date(data.lastUpdate).toLocaleString('fr-FR'),
        'Dernier mouvement : '+(data.lastMoved?new Date(data.lastMoved).toLocaleTimeString('fr-FR'):'—'),
        (data.history?.length||0)+' relevés enregistrés'].join('\n');
}
function openProfile(id) {
    const get=id=>document.getElementById(id);
    const panel=get('pilot-profile');
    const {data}=state.participants.get(id);
    panel.dataset.pid=id;
    fillTelemetry(data);
    get('profile-error').textContent='';
    get('profile-name').value=data.name;
    get('profile-bib').value=data.bib||'';
    get('profile-class').value=data.category||'';
    get('profile-hide').textContent=data.hidden?'Afficher':'Masquer';
    get('profile-hide').onclick=()=>{window.toggleParticipantVisibility(id);panel.close();};
    get('profile-delete').onclick=()=>{panel.close();window.confirmDeletePilot(id,data.name);};
    get('profile-locate').onclick=()=>{panel.close();focusParticipant(id);};
    get('profile-form').onsubmit=event=>{
        event.preventDefault();
        const current=state.participants.get(id);
        if(!current) return panel.close();
        const bib=get('profile-bib').value.trim();
        const alias=get('profile-name').value.trim();
        if(!alias) {get('profile-error').textContent='Nom requis';return;}
        const association=TelegramDesk.load().rows.find(row=>row.uid===id);
        if(association && association.bib!==bib) {
            get('profile-error').textContent='Dissocier ce dossard dans Pilotes · Telegram avant de le modifier.';return;
        }
        if(TelegramDesk.reserved(bib,id)) {
            get('profile-error').textContent='Dossard réservé par une invitation';return;
        }
        if(bib && [...state.participants.values()].some(p=>p!==current&&p.data.bib&&Number(p.data.bib)===Number(bib))) {
            get('profile-error').textContent='Dossard déjà attribué';return;
        }
        Object.assign(current.data,{name:alias,alias,bib,category:get('profile-class').value.trim()});
        updateMarkerStyle(current,current.data.status);
        savePilotToLocal(id,current.data);
        renderParticipantList();
        panel.close();
    };
    panel.showModal();
}
function initPilotDesk() {
    const resume=()=>{
        state.telegramClient?.resume();
        updateSummary([...state.participants.values()]);
    };
    document.getElementById('feed-retry').onclick=resume;
    window.addEventListener('offline',()=>state.telegramClient?.disconnect());
    window.addEventListener('online',resume);
    const wake=()=>{
        if (document.hidden) return;
        checkPilotHealth();
        resume();
    };
    document.addEventListener('visibilitychange',wake);
    window.addEventListener('pageshow',e=>{if(e.persisted) wake();});
    for(const btn of document.querySelectorAll('#race-summary button[data-status]')) btn.onclick=()=>{
        deskStatus=btn.dataset.status;
        document.getElementById('pilot-alerts-only').checked=false;
        document.getElementById('pilot-search').value='';
        document.getElementById('course-tools').open=false;
        document.getElementById('sidebar').scrollTop=0;
        if(window.innerWidth<=768) document.body.classList.add('sidebar-open');
        updateSummary([...state.participants.values()]);
        renderParticipantList();
    };
    document.getElementById('pilot-clear').onclick=()=>{
        document.querySelector('#race-summary [data-status="all"]').click();
        document.getElementById('pilot-search').focus();
    };
    document.getElementById('pilot-order').onchange=renderParticipantList;
    document.getElementById('pilot-alerts-only').addEventListener('change',()=>{
        deskStatus='all';
        updateSummary([...state.participants.values()]);
    });
    updateSummary([...state.participants.values()]);
}

window.toggleParticipantVisibility = function(id) {
    const p = state.participants.get(id);
    if (p) {
        p.data.hidden = !p.data.hidden;
        updateParticipant(p.data, true);
    }
};

window.renameParticipant = function(id, name) {
    const newName = prompt('Nouveau nom pour le pilote :', name);
    if (newName && newName.trim() !== '') {
        const p = state.participants.get(id);
        if (p) {
            p.data.name = newName.trim();
            // Rebuild popup content
            if (p.marker) {
                p.marker.bindPopup(() => buildPopup(p.data), {
                    closeButton: false, className: 'p-popup', autoPan: false
                });
            }
            if (state.ws && state.ws.readyState === WebSocket.OPEN) {
                state.ws.send(JSON.stringify({ type: 'rename_participant', id: id, name: newName.trim() }));
            }
            renderParticipantList();
            showToast(`Pilote renommé en ${newName.trim()}`);
        }
    }
};

/* ── Stats ──────────────────────────────────────────────────────────────────── */
function updateStats() {
    const parts = [...state.participants.values()];
    updateSummary(parts);
    document.getElementById('stat-pilots').textContent = parts.length;

    // The badge should match the number of active alerts in the engine
    let activeAlertCount = 0;
    if (state.alertEngine) {
        state.participants.forEach((p, id) => {
            const alerts = state.alertEngine.getActiveAlertsForParticipant(id);
            if (alerts && alerts.size > 0) activeAlertCount++;
        });
    }

    document.getElementById('stat-alerts').textContent = activeAlertCount;

    // Alert badge
    const badge = document.getElementById('alert-badge');
    if (activeAlertCount > 0) { 
        badge.style.display = 'inline'; 
        badge.textContent = activeAlertCount; 
    }
    else badge.style.display = 'none';
}

/* ── Alert Engine ────────────────────────────────────────────────────────────── */
function initAlertEngine() {
    state.alertEngine = new AlertEngine({
        offRouteThresh: state.settings.offRouteThresh,
        offRouteCount: state.settings.offRouteCount,
        immobileThresh: state.settings.immobileThresh
    });

    state.alertEngine.onAlert = (alert,participant) => {
        const incident=window.RaceControl?.record(alert,false,participant);
        addAlertToLog(alert);
        showToast(alert.message, alert.type === AlertType.IMMOBILE || alert.stopped ? 'error' : 'warn');
        if (state.settings.soundAlert) playAlertSound();
        if (state.settings.browserNotif) sendBrowserNotif(alert.message);
        
        // v3.1.9: Safety Alerts now use Bot A if alertChatId is configured
        if (state.settings.telegramToken && state.settings.alertChatId) {
            alert.delivery = 'Envoi en cours';
            renderAlertList();
            sendSafetyAlert(alert.message).then(ok => {
                window.RaceControl?.delivery(incident,ok);
                alert.delivery = ok ? 'Accepté par Telegram' : 'Échec de transmission';
                renderAlertList();
                if (!ok) showToast("Échec de transmission Telegram", "error");
            });
        }
    };

    state.alertEngine.onResolve = (alert) => {
        window.RaceControl?.record(alert, true);
        addAlertToLog(alert);
    };
}

function addAlertToLog(alert) {
    state.alertLog.unshift(alert);
    if (state.alertLog.length > 50) state.alertLog.pop();
    renderAlertList();
}

function renderAlertList() {
    const list = document.getElementById('alerts-list');
    if (state.alertLog.length === 0) {
        list.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">🚨</div>
                <div class="empty-text">Aucune alerte active</div>
            </div>`;
        return;
    }
    list.replaceChildren();
    for (const alert of state.alertLog.slice(0,15)) {
        const item=document.createElement('div');
        item.className='alert-item type-'+alert.type+(alert.stopped?' lost-after-stop':'');
        const stamp=document.createElement('div');
        stamp.className='alert-ts';
        stamp.textContent=new Date(alert.ts).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
        const message=document.createElement('div');
        message.textContent=alert.message+(alert.delivery?' · '+alert.delivery:'');
        item.append(stamp,message);
        if (alert.participantId) {
            item.dataset.pid=alert.participantId;
            item.style.cursor='pointer';
            item.onclick=()=>focusParticipant(alert.participantId);
        }
        list.append(item);
    }
}




/* ── Screen Wake Lock (v1.2.0) ─────────────────────────────────────────────────── */
async function toggleWakeLock() {
    if (!('wakeLock' in navigator)) {
        showToast("Votre navigateur ne supporte pas le maintien de l'écran allumé.", 'warn');
        return;
    }

    try {
        if (state.wakeLock) {
            await state.wakeLock.release();
            state.wakeLock = null;
            updateWakeLockUI(false);
        } else {
            state.wakeLock = await navigator.wakeLock.request('screen');
            updateWakeLockUI(true);
            
            state.wakeLock.addEventListener('release', () => {
                if (state.wakeLock) updateWakeLockUI(false);
                state.wakeLock = null;
            });
        }
    } catch (err) {
        console.error(`${err.name}, ${err.message}`);
        showToast("Erreur lors de l'activation du maintien d'écran.", 'error');
    }
}

function updateWakeLockUI(active) {
    const btn = document.getElementById('btn-wakelock');
    if (!btn) return;
    
    if (active) {
        btn.classList.add('active');
        btn.style.background = 'var(--accent)';
        btn.style.color = 'var(--on-accent)';
        btn.title = "Désactiver le maintien de l'écran";
        showToast("Écran : Maintien activé 📱🔒");
    } else {
        btn.classList.remove('active');
        btn.style.background = '';
        btn.style.color = '';
        btn.title = "Garder l'écran allumé";
        showToast("Écran : Maintien désactivé");
    }
}

// Re-lock if page becomes visible again
document.addEventListener('visibilitychange', async () => {
    if (state.wakeLock !== null && document.visibilityState === 'visible') {
        try {
            state.wakeLock = await navigator.wakeLock.request('screen');
            updateWakeLockUI(true);
        } catch (err) {
            console.error('[WakeLock] Auto-relock failed:', err);
        }
    }
});
async function retryPilotWrites(ids) {
    for (const id of ids) {
        const data=state.participants.get(id)?.data;
        if (data && unsavedPilots.has(id)) await savePilotToLocal(id,data);
    }
    return ids.every(id=>!unsavedPilots.has(id));
}

function initTelegramClient(token) {
    if (liveRestoreFailed || window.RallyEvents?.simulation) return;
    if (state.telegramClient) state.telegramClient.stop();
    
    let uncertain=true;
    state.telegramClient = new TelegramClient(token,participant=>updateParticipant(participant),()=>{
        const next=collectionUncertain({source:'telegram'});
        if (next!==uncertain) checkPilotHealth();
        else updateSummary([...state.participants.values()]);
        uncertain=next;
    },retryPilotWrites);
    
    state.telegramClient.start();
    checkPilotHealth();
}


/* ── Toast ──────────────────────────────────────────────────────────────────── */
function showToast(msg, type = 'success', subMsg = '') {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type === 'error' ? 'error' : type === 'warn' ? 'warn' : ''}`;
    for (const [cls,text] of [['toast-msg',msg],['toast-sub',subMsg]]) {
        if (!text) continue;
        const line=document.createElement('div');
        line.className=cls;
        line.textContent=text;
        el.append(line);
    }
    container.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 300); }, 4000);
}

/* ── Sound & Browser Notifications ─────────────────────────────────────────── */
function playAlertSound() {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.setValueAtTime(660, ctx.currentTime + 0.15);
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
        osc.start(); osc.stop(ctx.currentTime + 0.4);
    } catch { }
}

function sendBrowserNotif(msg) {
    if (Notification.permission === 'granted') {
        new Notification('🚨 Rally Live Tracker', { body: msg, icon: '' });
    }
}

/* ── Settings ───────────────────────────────────────────────────────────────── */
function applySettings() {
    // Sliders
    const orSlider = document.getElementById('s-offroute');
    const immSlider = document.getElementById('s-immobile');
    const logSlider = document.getElementById('s-log-interval');
    
    if (orSlider) {
        orSlider.value = state.settings.offRouteThresh || 200;
        const val = document.getElementById('s-offroute-val');
        if (val) val.textContent = orSlider.value + ' m';
        orSlider.oninput = () => { if (val) val.textContent = orSlider.value + ' m'; };
    }
    
    const orCount = document.getElementById('s-offroute-count');
    if (orCount) {
        orCount.value = state.settings.offRouteCount || 3;
        const val = document.getElementById('s-offroute-count-val');
        const show = () => { if (val) val.textContent = orCount.value + (orCount.value === '1' ? ' relevé' : ' relevés'); };
        show();
        orCount.oninput = show;
    }

    if (immSlider) {
        immSlider.value = state.settings.immobileThresh || 5;
        const val = document.getElementById('s-immobile-val');
        if (val) val.textContent = immSlider.value + ' min';
        immSlider.oninput = () => { if (val) val.textContent = immSlider.value + ' min'; };
    }

    if (logSlider) {
        logSlider.value = state.settings.logInterval || 10;
        const val = document.getElementById('s-log-interval-val');
        if (val) val.textContent = logSlider.value + ' s';
        logSlider.oninput = () => { if (val) val.textContent = logSlider.value + ' s'; };
    }

    const sSound = document.getElementById('s-sound');
    if (sSound) sSound.checked = state.settings.soundAlert;

    const sNotif = document.getElementById('s-notif');
    if (sNotif) sNotif.checked = state.settings.browserNotif;


    const sRadii = document.getElementById('s-show-radii');
    if (sRadii) sRadii.checked = state.settings.showRadii !== false;

    const offSlider = document.getElementById('s-offline-thresh');
    if (offSlider) {
        offSlider.value = state.settings.offlineThresh || 2;
        const val = document.getElementById('s-offline-val');
        if (val) val.textContent = offSlider.value + ' min';
        offSlider.oninput = () => { if (val) val.textContent = offSlider.value + ' min'; };
    }

    const movSlider = document.getElementById('s-move-thresh');
    if (movSlider) {
        movSlider.value = state.settings.movementThresh || 20;
        const val = document.getElementById('s-move-val');
        if (val) val.textContent = movSlider.value + ' m';
        movSlider.oninput = () => { if (val) val.textContent = movSlider.value + ' m'; };
    }

    const sToken = document.getElementById('s-token');
    if (sToken) sToken.value = state.settings.telegramToken || '';

    const sAlertChat = document.getElementById('s-alert-chat-id');
    if (sAlertChat) sAlertChat.value = state.settings.alertChatId || '';
    window.TelegramDesk?.askMode();


}

function collectSettings() {
    const token = document.getElementById('s-token').value.trim();
    const orSlider = document.getElementById('s-offroute');
    if (orSlider) state.settings.offRouteThresh = parseInt(orSlider.value);
    const orCount = document.getElementById('s-offroute-count');
    if (orCount) state.settings.offRouteCount = parseInt(orCount.value);

    const immSlider = document.getElementById('s-immobile');
    if (immSlider) state.settings.immobileThresh = parseInt(immSlider.value);

    const logSlider = document.getElementById('s-log-interval');
    if (logSlider) state.settings.logInterval = parseInt(logSlider.value);

    const offSlider = document.getElementById('s-offline-thresh');
    if (offSlider) state.settings.offlineThresh = parseInt(offSlider.value);

    const movSlider = document.getElementById('s-move-thresh');
    if (movSlider) state.settings.movementThresh = parseInt(movSlider.value);

    const sSound = document.getElementById('s-sound');
    if (sSound) state.settings.soundAlert = sSound.checked;

    const sNotif = document.getElementById('s-notif');
    if (sNotif) state.settings.browserNotif = sNotif.checked;


    const sRadii = document.getElementById('s-show-radii');
    if (sRadii) state.settings.showRadii = sRadii.checked;
    syncRouteOptions();

    const sToken = document.getElementById('s-token');
    const oldBot=state.settings.telegramToken?.split(':')[0];
    if (sToken) state.settings.telegramToken = sToken.value.trim();

    const sAlertChat = document.getElementById('s-alert-chat-id');
    if (sAlertChat) state.settings.alertChatId = sAlertChat.value.trim();
    if(oldBot && oldBot!==state.settings.telegramToken?.split(':')[0]) {
        state.settings.alertChatId=null;
        if(!state.settings.telegramToken) TelegramDesk.clear();
    }



    // Chat ID will be set by the first incoming message or manual config
    if (state.settings.telegramToken) {
        initTelegramClient(state.settings.telegramToken);
    } else if (state.telegramClient) {
        state.telegramClient.stop();
        state.telegramClient = null;
    }

    if (state.alertEngine) {
        state.alertEngine.updateSettings({
            offRouteThresh: state.settings.offRouteThresh,
            offRouteCount: state.settings.offRouteCount,
            immobileThresh: state.settings.immobileThresh
        });
    }
    

    if (state.settings.browserNotif && Notification.permission === 'default') {
        Notification.requestPermission();
    }
    saveSettings();
    window.TelegramDesk?.askMode();
    showToast('Paramètres enregistrés', 'success');
    closeSettingsModal();
}

/* ── UI Event Setup ─────────────────────────────────────────────────────────── */
function initUI() {
    initPilotDesk();
    document.getElementById('pilot-search').addEventListener('input', renderParticipantList);
    document.getElementById('pilot-alerts-only').addEventListener('change', renderParticipantList);
    // GPX drop zone
    const dropZone = document.getElementById('gpx-drop');
    const fileInput = document.getElementById('gpx-file-input');
    
    // v2.5.1 Mobile Drawer Logic
    const mobileBtn = document.getElementById('mobile-menu-btn');
    const sidebarOverlay = document.getElementById('sidebar-overlay');
    if (mobileBtn && sidebarOverlay) {
        const syncDrawer=()=>{
            const open=document.body.classList.contains('sidebar-open');
            mobileBtn.setAttribute('aria-expanded',String(open));
            mobileBtn.setAttribute('aria-label',open?'Fermer le menu':'Ouvrir le menu');
        };
        syncDrawer();
        new MutationObserver(syncDrawer).observe(document.body,{attributes:true,attributeFilter:['class']});
        document.addEventListener('keydown',e=>{
            if(e.key==='Escape' && document.body.classList.contains('sidebar-open') &&
                !document.querySelector('dialog[open],.modal-overlay-generic.open,.modal-overlay.open')) {
                document.body.classList.remove('sidebar-open');
                mobileBtn.focus();
            }
        });
        mobileBtn.addEventListener('click', () => {
            document.body.classList.toggle('sidebar-open');
            setTimeout(() => { if (state.map) state.map.invalidateSize(); }, 300);
        });
        sidebarOverlay.addEventListener('click', () => {
            document.body.classList.remove('sidebar-open');
            setTimeout(() => { if (state.map) state.map.invalidateSize(); }, 300);
        });
    }

    syncRouteOptions();
    for (const [id,key] of Object.entries(layerOptions)) {
        document.getElementById(id).onchange=e=>{
            state.settings[key]=e.target.checked;
            syncRouteOptions();
            saveSettings();
        };
    }
    const togglePilotTraces = document.getElementById('toggle-pilot-traces');
    if (togglePilotTraces) {
        togglePilotTraces.checked = state.settings.showPilotTraces;
        togglePilotTraces.onchange = (e) => {
            state.settings.showPilotTraces = e.target.checked;
            updatePilotTraces();
            saveSettings();
        };
    }

    // v2.5.0: Live Traces Controls
    const btnExportLive = document.getElementById('btn-export-live-gpx');
    if (btnExportLive) {
        btnExportLive.onclick = () => exportLiveTraces();
    }
    const btnClearLive = document.getElementById('btn-clear-live-traces');
    if (btnClearLive) {
        btnClearLive.onclick = () => clearLiveTraces();
    }

    const handleFile = (file) => {
        if (!file || !file.name.toLowerCase().endsWith('.gpx')) {
            showToast('Veuillez sélectionner un fichier .gpx', 'error');
            return;
        }
        
        console.log('[GPX] Tentative de lecture du fichier :', file.name, 'Size:', file.size);
        const reader = new FileReader();
        window.RallyEvents?.pending.add(reader);
        reader.addEventListener('loadend',()=>window.RallyEvents?.pending.delete(reader));
        reader.onload = (ev) => {
            const content = ev.target.result;
            if (!content || content.length < 50) {
                showToast('Le fichier GPX semble vide ou corrompu', 'error');
                return;
            }
            uploadGPX(file.name, content);
        };
        
        reader.onerror = (err) => {
            console.error('[GPX] Erreur FileReader:', err);
            showToast('Erreur de lecture du fichier', 'error');
        };

        // Utilisation de readAsText avec encodage explicite UTF-8
        reader.readAsText(file, 'UTF-8');
    };

    dropZone.addEventListener('click', () => fileInput.click());
    
    fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files.length > 0) {
            handleFile(e.target.files[0]);
            // Reset input so the same file can be re-uploaded if needed
            e.target.value = '';
        }
    });

    dropZone.addEventListener('dragover', (e) => { 
        e.preventDefault(); 
        e.stopPropagation();
        dropZone.classList.add('drag-over'); 
    });
    
    dropZone.addEventListener('dragleave', (e) => { 
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.remove('drag-over'); 
    });
    
    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.remove('drag-over');
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleFile(e.dataTransfer.files[0]);
        }
    });

    fetchGPXLibrary();

    // Settings modal
    document.getElementById('btn-settings').addEventListener('click', openSettingsModal);
    document.getElementById('modal-overlay').addEventListener('click', (e) => {
        if (e.target === document.getElementById('modal-overlay')) closeSettingsModal();
    });
    document.getElementById('btn-modal-save').addEventListener('click', collectSettings);
    document.getElementById('btn-modal-cancel').addEventListener('click', closeSettingsModal);
    document.getElementById('btn-settings-test').addEventListener('click', () => {
        console.log('[UI] btn-settings-test clicked');
        if (window.Wizard) {
            window.Wizard.testSettingsModal();
        } else {
            console.error('[UI] window.Wizard is NOT defined!');
        }
    });
    const clearBtn = document.getElementById('btn-clear-db');
    if (clearBtn) clearBtn.addEventListener('click', clearDatabase);

    // v3.1.9: Test button for Alert Chat ID
    const testAlertChatBtn = document.getElementById('btn-test-alert-chat');
    if (testAlertChatBtn) {
        testAlertChatBtn.addEventListener('click', async () => {
            const tokenEl = document.getElementById('s-token');
            const chatIdEl = document.getElementById('s-alert-chat-id');
            const statusEl = document.getElementById('alert-chat-test-status');

            const token = tokenEl ? tokenEl.value.trim() : state.settings.telegramToken;
            const chatId = chatIdEl ? chatIdEl.value.trim() : '';

            statusEl.style.display = 'block';

            if (!token) {
                statusEl.textContent = '⚠️ Renseignez d\'abord le Token Telegram.';
                statusEl.style.color = 'var(--warning)';
                return;
            }
            if (!chatId) {
                statusEl.textContent = '⚠️ Entrez un ID de chat à tester.';
                statusEl.style.color = 'var(--warning)';
                return;
            }

            statusEl.textContent = '⏳ Envoi en cours...';
            statusEl.style.color = 'var(--text-muted)';

            try {
                const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ chat_id: chatId, text: '✅ Test Rally Live Tracker : les alertes de suivi sont opérationnelles !', parse_mode: 'HTML' })
                });
                const res = await resp.json();
                if (res.ok) {
                    statusEl.textContent = '✅ Message envoyé !';
                    statusEl.style.color = '#10b981';
                } else {
                    statusEl.textContent = `❌ Erreur : ${res.description || 'Chat ID introuvable'}`;
                    statusEl.style.color = '#ef4444';
                }
            } catch (e) {
                statusEl.textContent = '❌ Erreur réseau.';
                statusEl.style.color = '#ef4444';
            }
        });
    }

    const clearTokenBtn = document.getElementById('btn-clear-token');
    if (clearTokenBtn) clearTokenBtn.addEventListener('click', clearTelegramToken);

    const clearAlertChatBtn = document.getElementById('btn-clear-alert-chat');
    if (clearAlertChatBtn) clearAlertChatBtn.addEventListener('click', () => {
        const el = document.getElementById('s-alert-chat-id');
        if (el) el.value = '';
        state.settings.alertChatId = null;
        saveSettings();
        showToast('ID Chat Alertes supprimé', 'info');
    });

    const wlBtn = document.getElementById('btn-wakelock');
    if (wlBtn) wlBtn.addEventListener('click', toggleWakeLock);

    // Participants modal
    const btnAddPilot = document.getElementById('btn-add-pilot');
    if (btnAddPilot) btnAddPilot.addEventListener('click', openPilotsModal);
    
    const modalPilotsOverlay = document.getElementById('modal-pilots-overlay');
    if (modalPilotsOverlay) {
        modalPilotsOverlay.addEventListener('click', (e) => {
            if (e.target === modalPilotsOverlay) closePilotsModal();
        });
    }
    const btnPilotsClose = document.getElementById('btn-pilots-close');
    if (btnPilotsClose) btnPilotsClose.addEventListener('click', closePilotsModal);

    // Add manual pilot
    const btnSavePilot = document.getElementById('btn-save-pilot');
    if (btnSavePilot) {
        btnSavePilot.addEventListener('click', () => {
            const nameEl = document.getElementById('new-pilot-name');
            const iconEl = document.getElementById('new-pilot-icon');
            if (!nameEl) return;
            const name = nameEl.value.trim();
            const avatar = iconEl ? iconEl.value : '🏍️';
            if (!name) return;

        // Pick random color
        const colors = ["#3b82f6", "#8b5cf6", "#f59e0b", "#10b981", "#ef4444", "#ec4899", "#14b8a6"];
        const color = colors[Math.floor(Math.random() * colors.length)];

        const id = 'manual_' + Date.now();
        // Assuming initial location near trace or center
        let lat = state.map.getCenter().lat;
        let lng = state.map.getCenter().lng;
        if (state.routePoints.length > 0) {
            lat = state.routePoints[0].lat;
            lng = state.routePoints[0].lng;
        }

        const p = { id, name, lat, lng, avatar, color, source: 'manual', lastUpdate: Date.now() };
        updateParticipant(p);

        // Broadcast to server if connected
        if (state.ws && state.ws.readyState === WebSocket.OPEN) {
            state.ws.send(JSON.stringify({ type: 'add_participant', participant: p }));
        }

        document.getElementById('new-pilot-name').value = '';
        showToast(`Pilote ${name} ajouté`);
        });
    }



    // Refresh participant list periodically (time since last update)
    setInterval(renderParticipantList, 30000);
    setInterval(()=>updateSummary([...state.participants.values()]),5000);
    renderAlertList();


}

function openSettingsModal() {
    applySettings();
    document.getElementById('modal-overlay').classList.add('open');
}
function closeSettingsModal() {
    document.getElementById('modal-overlay').classList.remove('open');
}

/* ── Telegram Client (Autonomous) ─────────────────────────────────────────── */
function openPilotsModal() { return TelegramDesk.open(); }
function closePilotsModal() { TelegramDesk.close(); }

/* ── GPX Library API ────────────────────────────────────────────────────────── */
async function fetchGPXLibrary() {
    const container = document.getElementById('gpx-library-list');
    if (!container) return;
    
    container.innerHTML = '';
    
    // Safety check fallback parent container
    const parent = document.getElementById('gpx-library-container');
    if (parent) {
        parent.style.display = 'block';
        parent.style.minHeight = '30px'; 
    }

    if (state.loadedGpx.size === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">📍</div>
                <div class="empty-text">Aucune trace chargée.<br>Importez un fichier GPX ci-dessus.</div>
            </div>`;
        return;
    }

    state.loadedGpx.forEach((g, id) => {
        const row=document.createElement('div');
        row.className='gpx-item';
        row.style.borderLeftColor=g.color;
        const center=document.createElement('button');
        center.type='button';
        center.className='gpx-name-span';
        center.title='Centrer sur '+g.name;
        center.textContent=g.name;
        center.onclick=()=>window.centerOnGPX(id);
        const color=document.createElement('input');
        color.type='color';
        color.value=g.color;
        color.setAttribute('aria-label','Couleur de '+g.name);
        color.onchange=()=>window.changeGPXColor(id,color.value);
        const remove=document.createElement('button');
        remove.type='button';
        remove.className='btn-del-trace';
        remove.textContent='🗑';
        remove.setAttribute('aria-label','Retirer '+g.name);
        remove.onclick=async()=>{
            if (!confirm('Retirer « '+g.name+' » de la carte et du contrôle des écarts ?')) return;
            remove.disabled=true;
            await unloadGPX(id);
            remove.disabled=false;
        };
        row.append(center,color,remove);
        const choice=(caption,checked,change)=>{
            const label=document.createElement('label');
            const input=document.createElement('input');
            input.type='checkbox';
            input.checked=checked;
            input.setAttribute('aria-label',caption+' · '+g.name);
            input.onchange=()=>change(input.checked);
            label.append(input,caption);
            row.append(label);
            return input;
        };
        choice('Afficher',g.visible,value=>window.toggleLibraryGPX(id,value));
        const monitor=choice('Écarts',g.hasLine && g.monitored,async value=>{
            const controls=row.querySelectorAll('input,button');
            controls.forEach(el=>el.disabled=true);
            try {
                await dbSaveGpx(id,g.name,g.xml,g.color,g.visible,value);
                if (unsavedRoutes.delete(id)) reportRouteStorage();
                g.monitored=value;
                rebuildGlobalRoute();
            } catch {
                monitor.checked=g.monitored;
                showToast('Réglage des écarts inchangé. Sauvegarde impossible.','error');
            } finally {controls.forEach(el=>el.disabled=false);}
        });
        monitor.disabled=!g.hasLine;
        if (!g.hasLine) monitor.parentNode.append(' · sans tracé');
        container.append(row);
    });
}

window.centerOnGPX = function(id) {
    const gpx = state.loadedGpx.get(id) || state.loadedGpx.get(Number(id));
    if (gpx) {
        // Set unified focus to this GPX, clearing any pilot focus
        state.mapFocus = { type: 'gpx', id };
        state.focusedId = null; // deselect any focused pilot
        
        const bounds = L.latLngBounds([]);
        gpx.layers.forEach(l => {
            if (l.getBounds) bounds.extend(l.getBounds());
            else if (l.getLatLng) bounds.extend(l.getLatLng());
        });
        if (bounds.isValid()) {
            state.map.fitBounds(bounds, { padding: [40, 40] });
        }
        renderParticipantList(); // refresh to remove 'focused' highlight on pilot cards
    } else {
        showToast('Chargez d\'abord la trace pour centrer', 'info');
    }
}

window.toggleLibraryGPX = function(id, checked) {
    const gpx = state.loadedGpx.get(id) || state.loadedGpx.get(parseInt(id));
    if (gpx) {
        gpx.visible = checked;
        syncRouteLayers(gpx);
        // Save new visibility state
        saveGpxToLocal(gpx.xml, gpx.name, gpx.id, gpx.color, gpx.visible);
    }
}

window.changeGPXColor = function(id, color) {
    const gpx = state.loadedGpx.get(id) || (parseInt(id) && state.loadedGpx.get(parseInt(id)));
    if (gpx) {
        gpx.color = color;
        if (gpx.layers) {
            gpx.layers.forEach(l => {
                if (l.setStyle) l.setStyle({ color: color });
            });
        }
        fetchGPXLibrary(); // Update list indicators

        // Save new color to storage
        saveGpxToLocal(gpx.xml, gpx.name, gpx.id, gpx.color, gpx.visible);
    }
}

window.confirmDeletePilot = async function(id, name) {
    if (confirm(`Supprimer le pilote "${name}" de cette session ?`)) {
        const p = state.participants.get(id);
        if (p) {
            if (p.marker) state.map.removeLayer(p.marker);
            if (p.trail) state.map.removeLayer(p.trail);
            state.participants.delete(id);
            try {
                await dbDeletePilot(id);
                if (unsavedPilots.delete(id)) reportLiveStorage();
            } catch(error) {
                if (!state.participants.has(id)) updateParticipant(p.data,true);
                showToast('Suppression impossible. Pilote conservé.', 'error');
                return;
            }
            renderParticipantList();
            showToast(`Pilote ${name} supprimé`);
        }
    }
}

function updatePilotTraces() {
    const show = state.settings.showPilotTraces;
    state.participants.forEach(p => {
        if (p.trail) {
            if (show && !p.data.hidden) {
                p.trail.setLatLngs(displayTrail(p.data.history || [],state.settings.logInterval || 10));
                p.trail.addTo(state.map);
            }
            else state.map.removeLayer(p.trail);
        }
    });
}

function clearTelegramToken() {
    if (!confirm("Voulez-vous vraiment supprimer le Token Telegram ? Cela arrêtera le suivi en direct.")) return;
    TelegramDesk.clear();
    state.settings.alertChatId=null;
    state.settings.telegramToken = '';
    state.settings.telegramChatId = '';
    saveSettings();
    if (state.telegramClient) {
        state.telegramClient.stop();
        state.telegramClient = null;
    }
    const sTokenInput = document.getElementById('s-token');
    if (sTokenInput) sTokenInput.value = '';
    const sChatIdInput = document.getElementById('s-alert-chat-id');
    if (sChatIdInput) sChatIdInput.value = '';
    showToast("Configuration Telegram supprimée", "success");
}

async function clearDatabase() {
    if (!confirm("Voulez-vous vraiment vider toutes les données (traces, pilotes, classements, journal sportif et incidents) ET réinitialiser la configuration Telegram pour l'assistant ?")) return;

    state.telegramClient?.stop();
    TelegramDesk.clear();
    await dbClearAll();
    for (const key of ['livetrack_gpx','livetrack_settings','livetrack_results','livetrack_incidents_v4'])
        localStorage.removeItem(window.RallyEvents?.scoped(key) || key);
    // Force reload to restart from scratch (shows wizard)
    location.reload();
}

/**
 * v3.1.9: sendSafetyAlert (Safety Bot A)
 * Transmet par le bot de course les alertes automatiques. Aucun SOS pilote n'existe.
 * Only if the "ID Chat Alertes Tracking" is configured in settings.
 */
async function sendSafetyAlert(message) {
    if (window.RallyEvents?.simulation) return false;
    const token = state.settings.telegramToken;
    const chatId = state.settings.alertChatId;

    if (!token || !chatId) return false;

    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    try {
        const resp = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: chatId,
                text: `🚨 ALERTE LIVE\n${message}`
            })
        });
        return resp.ok && (await resp.json()).ok === true;
    } catch (e) {
        console.error("Safety Alert: Failed to send", e);
        return false;
    }
}
