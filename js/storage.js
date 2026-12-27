/**
 * Storage Manager using IndexedDB to overcome localStorage 5MB limit.
 */
const DB_NAME = window.RallyEvents?.database || 'LiveTrackRallyDB';
const DB_VERSION = 3;
const STORE_TRACKS = 'liveTracks';
const TRACK_BLOCK = 64;
const committedTracks = new Map();
const STORE_GPX = 'gpx';
const STORE_PILOTS = 'pilots';

let db = null;

let opening;
async function initDB() {
    if(db) return db;
    if(!opening) opening=openRallyDB(DB_NAME).then(conn=>db=conn).finally(()=>{opening=null;});
    return opening;
}
function openRallyDB(name) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(name, DB_VERSION);

        request.onupgradeneeded = (event) => {
            const database = event.target.result;
            if (!database.objectStoreNames.contains(STORE_TRACKS))
                database.createObjectStore(STORE_TRACKS);
            if (!database.objectStoreNames.contains('ranking')) database.createObjectStore('ranking',{keyPath:'id'});
            if (!database.objectStoreNames.contains(STORE_GPX)) {
                database.createObjectStore(STORE_GPX, { keyPath: 'id' });
            }
            if (!database.objectStoreNames.contains(STORE_PILOTS)) {
                database.createObjectStore(STORE_PILOTS, { keyPath: 'id' });
            }
        };

        request.onblocked = () => {
            const status=document.getElementById('event-status');
            if (status) {
                status.hidden=false;
                status.textContent='Fermez les autres onglets du rallye pour terminer la mise à jour locale.';
                request.addEventListener('success',()=>{status.hidden=true;});
            }
        };
        request.onsuccess = (event) => {
            const conn=event.target.result;
            conn.onversionchange=()=>{conn.close();if(db===conn) db=null;};
            resolve(conn);
        };

        request.onerror = (event) => {
            console.error('[DB] Error opening database:', event.target.error);
            reject(event.target.error);
        };
    });
}

/**
 * Save a GPX file to IndexedDB with metadata (color, visibility)
 */
async function dbSaveGpx(id, name, xml, color, visible, monitored=true) {
    if (!db) await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_GPX], 'readwrite');
        const store = transaction.objectStore(STORE_GPX);
        const payload = { 
            id, name, xml, monitored,
            color: color || '#3b82f6', 
            visible: visible !== undefined ? visible : true,
            timestamp: Date.now() 
        };
        const request = store.put(payload);

        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
        request.onerror = () => reject(request.error);
    });
}

/**
 * Remove a GPX file from IndexedDB
 */
async function dbDeleteGpx(id) {
    if (!db) await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_GPX], 'readwrite');
        const store = transaction.objectStore(STORE_GPX);
        const request = store.delete(id);

        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
        request.onerror = () => reject(request.error);
    });
}

/**
 * Get all GPX files from IndexedDB
 */
async function dbGetAllGpx() {
    if (!db) await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_GPX], 'readonly');
        const store = transaction.objectStore(STORE_GPX);
        const request = store.getAll();

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/**
 * Save participant state (id, name, history, etc.)
 */
function pilotFields(id,data) {
    // Only save serializable data (no Leaflet objects)
    return {
        id: id,
        name: data.name,
        telegramUntil:data.telegramUntil, alias:data.alias, bib:data.bib, category:data.category,
        lat: data.lat,
        lng: data.lng,
        lastUpdate: data.lastUpdate,
        lastMoved: data.lastMoved, movementAnchor: data.movementAnchor,
        displaySpeed: data.displaySpeed, hidden: data.hidden, source:data.source,
        updateId: data.updateId, receivedTime:data.receivedTime, sourceTime:data.sourceTime,
        historyLength: data.history?.length || 0,
        color: data.color,
        avatar: data.avatar
    };

}
async function dbSavePilot(id,data) {
    if (!db) await initDB();
    const payload=pilotFields(id,data);
    const history=data.history || [];
    const length=history.length;
    const last=history.at(-1);
    // Les observations sont immuables et ordonnées. Une insertion ancienne
    // déplace le dernier objet déjà validé et impose une reconstruction.
    const prev=committedTracks.get(id);
    const append=prev && prev.history===history && prev.length<=length &&
        (!prev.length || history[prev.length-1]===prev.last);
    const first=append ? Math.floor(prev.length/TRACK_BLOCK) : 0;
    return new Promise((resolve,reject)=>{
        const tx=db.transaction([STORE_PILOTS,STORE_TRACKS],'readwrite');
        tx.oncomplete=()=>{
            committedTracks.set(id,{history,length,last});
            resolve();
        };
        tx.onabort=()=>reject(tx.error || Error('Sauvegarde pilote interrompue'));
        try {
            const chunks=tx.objectStore(STORE_TRACKS);
            if (!append) chunks.delete(trackRange(id));
            if (!append || prev.length!==length) {
                for (let k=first;k*TRACK_BLOCK<length;k++)
                    chunks.put(history.slice(k*TRACK_BLOCK,(k+1)*TRACK_BLOCK),[id,k]);
            }
            tx.objectStore(STORE_PILOTS).put(payload);
        } catch(error) {
            tx.abort();
            reject(error);
        }
    });
}

function trackRange(id) {
    return IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]);
}

async function dbDeletePilot(id) {
    if (!db) await initDB();
    committedTracks.delete(id);
    return new Promise((resolve,reject)=>{
        const tx=db.transaction([STORE_PILOTS,STORE_TRACKS],'readwrite');
        tx.oncomplete=()=>{committedTracks.delete(id);resolve();};
        tx.onabort=()=>reject(tx.error || Error('Suppression interrompue'));
        tx.objectStore(STORE_TRACKS).delete(trackRange(id));
        tx.objectStore(STORE_PILOTS).delete(id);
    });
}

async function dbGetAllPilots() {
    if (!db) await initDB();
    return new Promise((resolve,reject)=>{
        const tx=db.transaction([STORE_PILOTS,STORE_TRACKS],'readonly');
        const req=tx.objectStore(STORE_PILOTS).getAll();
        tx.onabort=()=>reject(tx.error || Error('Lecture interrompue'));
        tx.oncomplete=()=>resolve(req.result);
        req.onsuccess=()=>{
            for (const pilot of req.result) {
                // Une ancienne session ou une archive garde son historique intégré
                // jusqu’à la première écriture dans le nouveau format.
                if (Array.isArray(pilot.history)) continue;
                const read=tx.objectStore(STORE_TRACKS).getAll(trackRange(pilot.id));
                read.onsuccess=()=>{
                    pilot.history=read.result.flat();
                    if (pilot.history.length!==pilot.historyLength) {
                        reject(Error('Historique incomplet pour '+pilot.name));
                        tx.abort();
                        return;
                    }
                    delete pilot.historyLength;
                };
            }
        };
    });
}

/**
 * Clear everything
 */
async function dbClearAll() {
    if (!db) await initDB();
    return new Promise((resolve, reject) => {
        committedTracks.clear();
        const transaction = db.transaction([STORE_GPX, STORE_PILOTS,STORE_TRACKS,'ranking'], 'readwrite');
        transaction.objectStore(STORE_TRACKS).clear();
        transaction.objectStore('ranking').clear();
        transaction.objectStore(STORE_GPX).clear();
        transaction.objectStore(STORE_PILOTS).clear();
        transaction.oncomplete = () => {committedTracks.clear();resolve();};
        transaction.onabort = () => reject(transaction.error);
    });
}
