/**
 * Relie les imports locaux au moteur et au tableau. Toute modification des
 * entrées invalide les résultats. Seul un lot terminé passe dans le journal.
 * Les identifiants des pilotes restent stables après renommage.
 */
window.rrState = {
    roadbook: null,
    pilots: [],
    mode: 'time', // 'regularity' or 'time'
    results: [],
    engine: null,
    map: null
};

document.addEventListener('DOMContentLoaded', () => {
    if (window.RallyEvents?.missing) return;
    initRRBridge();
});

function updateRankingDesk() {
    const {roadbook,pilots,engine,results,review=[]}=window.rrState;
    const get=id=>document.getElementById(id);
    get('rr-prepare').hidden=!!engine;
    const hint=document.querySelector('#ranking-tbody td[colspan]');
    if(!engine && hint && !window.ScoringRunner?.busy()) {
        hint.textContent=!roadbook?'Aucun résultat. Importez le roadbook GPX pour commencer.':
            !pilots.length?'Aucun résultat. Ajoutez les traces GPX des pilotes.':
            'Aucun résultat. Choisissez le barème et lancez le calcul.';
    }
    get('rr-stats').hidden=!engine;
    get('rr-filters').hidden=!results.length;
    get('rr-road').querySelector('small').textContent=roadbook ?
        roadbook.waypoints.length+' contrôles · Remplacer' : 'Importer un GPX';
    get('rr-traces').querySelector('small').textContent=pilots.length ? pilots.length+' traces · Ajouter' : 'Ajouter des GPX';
    get('rr-all').querySelector('strong').textContent=results.length;
    get('rr-penalized').querySelector('strong').textContent=results.filter(hasRankingPenalty).length;
    get('rr-excluded').querySelector('strong').textContent=review.length;
    get('rr-excluded').disabled=!review.length;
    get('rr-penalized').disabled=!results.some(hasRankingPenalty);
    get('rr-all').disabled=!results.length;
}

function hasRankingPenalty(result) {
    return result.totalPenalties>0 || result.timePenalty>0;
}

function initRRBridge() {
    const get=id=>document.getElementById(id);
    const jump=id=>{
        const el=get(id);
        el.scrollIntoView?.({block:'start'});
        el.focus({preventScroll:true});
    };
    for(const [id,target] of [['rr-road','input-roadbook'],['rr-traces','input-pilots'],
        ['rr-run','btn-calc-score'],['rr-recalculate','btn-calc-score'],['rr-show-all','rr-reset-filter']])
        get(id).onclick=()=>get(target).click();
    for(const id of ['dropzone-roadbook','dropzone-pilots']) get(id).onkeydown=e=>{
        if(e.key==='Enter'||e.key===' ') { e.preventDefault(); get(id).click(); }
    };
    for(const id of ['rr-all','rr-penalized']) get(id).onclick=()=>{
        get('rr-view').value='';
        get('rr-find').value='';
        get('rr-filter').value=id==='rr-all'?'all':'penalty';
        get('rr-wp-missing').checked=false;
        renderComparison();
        jump('rr-find');
    };
    get('rr-excluded').onclick=()=>{
        get('rr-review').open=true;
        const summary=get('rr-review').querySelector('summary');
        summary?.scrollIntoView?.({block:'start'});
        summary?.focus();
    };
    updateRankingDesk();
    // Instantiate map if the container exists
    setTimeout(() => {
        if(document.getElementById('main-map') && !window.rrState.map) {
            window.rrState.map = new RallyMap('main-map');
            const route=window.rrState.roadbook;
            if(route) window.rrState.map.renderRoadbook(route.waypoints,route.route);
            window.RaceControl?.refresh();
        }
    }, 1000); // Small delay to let Leaflet scripts load

    const dzRoadbook = document.getElementById('dropzone-roadbook');
    const inRoadbook = document.getElementById('input-roadbook');
    const dzPilots = document.getElementById('dropzone-pilots');
    const inPilots = document.getElementById('input-pilots');
    const dateInput = document.getElementById('rr-cfg-date');
    
    // Auto-fill configuration date and name to today
    if (dateInput && !dateInput.value) {
        const today = new Date();
        const dateStr = new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().split('T')[0];
        dateInput.value = dateStr;
        
        const nameInput = document.getElementById('rr-cfg-name');
        if (nameInput && !nameInput.value) {
            nameInput.value = 'Rallye';
        }
    }

    if (!dzRoadbook || !dzPilots) return;

    document.getElementById('rr-view').onchange=renderComparison;
    const wp=document.getElementById('rr-wp');
    wp.onchange=renderComparison;
    for(const [id,delta] of [['rr-wp-prev',-1],['rr-wp-next',1]])
        document.getElementById(id).onclick=()=>{
            wp.selectedIndex+=delta;
            renderComparison();
        };
    document.getElementById('rr-wp-missing').onchange=filterRanking;
    document.getElementById('rr-find').oninput=filterRanking;
    document.getElementById('rr-filter').onchange=filterRanking;
    document.getElementById('rr-reset-filter').onclick=()=>{
        document.getElementById('rr-find').value='';
        document.getElementById('rr-filter').value='all';
        document.getElementById('rr-wp-missing').checked=false;
        filterRanking();
    };

    // Roadbook
    dzRoadbook.onclick = () => inRoadbook.click();
    dzRoadbook.ondragover = e => { e.preventDefault(); dzRoadbook.style.background = 'rgba(255,255,255,0.1)'; };
    dzRoadbook.ondragleave = e => { e.preventDefault(); dzRoadbook.style.background = ''; };
    dzRoadbook.ondrop = e => {
        e.preventDefault(); dzRoadbook.style.background = '';
        if (e.dataTransfer.files.length > 0) handleRRRoadbook(e.dataTransfer.files[0]);
    };
    inRoadbook.onchange = e => {
        if (e.target.files.length > 0) handleRRRoadbook(e.target.files[0]);
        e.target.value='';
    };

    // Pilots
    dzPilots.onclick = () => inPilots.click();
    dzPilots.ondragover = e => { e.preventDefault(); dzPilots.style.background = 'rgba(255,255,255,0.1)'; };
    dzPilots.ondragleave = e => { e.preventDefault(); dzPilots.style.background = ''; };
    dzPilots.ondrop = e => {
        e.preventDefault(); dzPilots.style.background = '';
        handleRRPilots(e.dataTransfer.files);
    };
    inPilots.onchange = e => {
        handleRRPilots(e.target.files);
        e.target.value='';
    };



    document.getElementById('btn-calc-score').onclick = () => {
        const configModal = document.getElementById('rr-config-modal');
        document.body.classList.remove('sidebar-open');
        if(configModal) {
            renderPasses();
            configModal.classList.add('open');
            configModal.querySelector('.modal-box').scrollTop=0;
            get('close-rr-config').focus({preventScroll:true});
        }
    };

    document.getElementById('btn-export-pdf').onclick = () => {
        const {results,review,engine,settings}=window.rrState;
        if(!engine || (!results.length && !review?.length)) return alert('Calculez le classement d’abord.');
        ExportTools.generateRankingPDF(results,engine,settings.eventInfo,review);
    };
    document.getElementById('btn-export-fiches').onclick = async () => {
        if(window.rrState.results.length === 0) return alert('Calculez le classement d\'abord.');
        const canvas = document.getElementById('hidden-map-canvas');
        if(typeof showToast === 'function') showToast('Génération du PDF combiné des fiches en cours...', 'info');
        await ExportTools.generateAllFichesPDF(window.rrState.results, window.rrState.engine, window.rrState.roadbook, canvas, window.rrState.settings.eventInfo);
        if(typeof showToast === 'function') showToast('Export terminé !', 'success');
    };
    document.getElementById('btn-export-csv').onclick = () => {
        if(window.rrState.results.length === 0) return alert('Calculez le classement d\'abord.');
        ExportTools.generateCSV(window.rrState.results, window.rrState.engine);
    };

    document.getElementById('btn-export-stages').onclick=()=>{
        const {results,engine}=window.rrState;
        if(!results.some(r=>r.stages.length)) return alert('Aucune spéciale chronométrée dans le classement.');
        ExportTools.generateCSV(results,engine,true);
    };

    document.getElementById('btn-reset-rr').onclick = () => {
        if (window.RallyEvents?.pending.size) return alert('Import en cours, attendez la fin de la lecture.');
        if (confirm("⚠️ Voulez-vous vraiment TOUT EFFACER (Roadbook, Traces, Config) ?\nCette action est irréversible et effacera votre session actuelle.")) {
            window.ScoringRunner?.cancel();
            window.rrState.pilots=[];
            window.rrState.roadbook=null;
            document.getElementById('rr-config-form').reset();
            Promise.resolve(window.RallyEvents?.save()).then(()=>location.reload()).catch(()=>alert('Réinitialisation non enregistrée'));
        }
    };

    // Configuration Modal
    const configModal = document.getElementById('rr-config-modal');
    const configClose = document.getElementById('close-rr-config');
    const configCloseBtn = document.getElementById('btn-close-rr-config');
    const configSave = document.getElementById('btn-save-rr-config');

    function renderPasses() {
        const {pilots,roadbook}=window.rrState;
        const pilot=get('pass-pilot'), wp=get('pass-wp'), list=get('pass-list');
        pilot.replaceChildren();
        wp.replaceChildren();
        list.replaceChildren();
        pilots.forEach(({gpx},i)=>{
            pilot.add(new Option(gpx.name,i));
            for(const a of [...(gpx.passes || []),...(gpx.suspendedPasses || [])]) {
                const li=document.createElement('li');
                li.textContent=(gpx.suspendedPasses?.includes(a)?'Hors trace · suspendu · ':'')+gpx.name+' · WP '+a.waypoint+' · '+new Date(a.time).toISOString()+' · '+a.author+' · '+a.reason;
                const cancel=document.createElement('button');
                cancel.type='button';
                cancel.textContent='Retirer';
                cancel.onclick=async()=>{
                    const author=prompt('Nom du directeur de course')?.trim();
                    if(!author) return;
                    const reason=prompt('Motif du retrait de l’accord')?.trim();
                    if(!reason) return;
                    cancel.disabled=true;
                    try {
                        await window.RallyEvents.withdraw(gpx,a,author,reason);
                        window.ScoringRunner?.cancel();
                        clearRanking();
                        renderPasses();
                    } catch(error) { alert(error.message); cancel.disabled=false; }
                };
                li.append(cancel);
                list.append(li);
            }
        });
        const hidden=get('hidden-controls');
        hidden.replaceChildren();
        roadbook?.waypoints.forEach((w,i)=>{
            if((w.roles || [w.type]).some(r=>['dss','ass','dz','fz','dn','fn','dt','ft'].includes(r))) return;
            const label=document.createElement('label'), box=document.createElement('input');
            label.style.display='block';
            box.type='checkbox';
            box.checked=!!w.hidden || w.dans_roadbook===false;
            box.disabled=w.dans_roadbook===false;
            box.onchange=()=>{
                if(box.checked && pilots.some(({gpx})=>[...(gpx.passes||[]),...(gpx.suspendedPasses||[])].some(a=>a.waypoint===i+1))) {
                    box.checked=false;
                    return alert('Retirez d’abord les accords pour ce point.');
                }
                w.hidden=box.checked;
                invalidateResults();
                renderPasses();
            };
            label.append(box,' '+(i+1)+' · '+w.name);
            hidden.append(label);
            if(!box.checked) wp.add(new Option((i+1)+' · '+w.name,i+1));
        });
    }
    get('pass-add').onclick=()=>{
        const gpx=window.rrState.pilots[get('pass-pilot').value]?.gpx;
        const waypoint=Number(get('pass-wp').value), time=Date.parse(get('pass-time').value+'Z');
        const author=get('pass-author').value.trim(),reason=get('pass-reason').value.trim();
        if(get('rr-cfg-order').value!=='sequentiel') return alert('Choisissez le mode séquentiel.');
        if(!gpx || !waypoint || !author || !reason || !Number.isFinite(time) ||
            time<gpx.trackPoints[0].time || time>gpx.trackPoints.at(-1).time)
            return alert('Vérifiez le pilote, le waypoint, l’heure UTC dans la trace, votre nom et le motif.');
        if([...(gpx.passes || []),...(gpx.suspendedPasses || [])].some(p=>p.waypoint===waypoint)) return alert('Accord déjà enregistré pour ce point.');
        (gpx.passes ??= []).push({waypoint,time,author,reason});
        invalidateResults();
        renderPasses();
        get('pass-time').value=get('pass-reason').value='';
    };

    get('rr-copy-rds').onclick=()=>{
        if(!confirm('Remplacer les pénalités de contrôle et les coefficients par une copie modifiable du modèle RDS ?')) return;
        const model={'speed-mode':'temps_gagne','dz-start':'sortie',coef:10,'early-coef':1,'dt-early':1,'late-rate':0,'dt-late':0,
            'reg-early':0,'reg-late':0,'corridor-coef':0};
        for(const key of ['def','wpv','wpm','wpe','wps','wpc','cp']) model['wp-'+key]=900;
        model['wp-wpn']=3600;
        model['wp-wpp']=120;
        for(const key of ['dss','ass','dz','fz','dn','fn','dt','ft']) model['wp-'+key]=59940;
        for(const [key,value] of Object.entries(model)) get('rr-cfg-'+key).value=value;
        get('rr-cfg-speed-mode').dispatchEvent(new Event('input',{bubbles:true}));
    };

    function closeSettings() {
        configModal.classList.remove('open');
        const trigger=get(window.rrState.engine?'rr-recalculate':'rr-run');
        trigger.focus({preventScroll:true});
    }
    configClose.onclick=configCloseBtn.onclick=closeSettings;
    document.addEventListener('keydown',e=>{
        if(!configModal.classList.contains('open')) return;
        if(e.key==='Escape') {
            e.preventDefault();
            configClose.click();
        }
        if(e.key==='Tab') {
            const fields=[...configModal.querySelectorAll('button,input,select')]
                .filter(f=>!f.disabled && f.getClientRects().length);
            if(!configModal.contains(document.activeElement)) {
                e.preventDefault();
                fields[0]?.focus();
            } else if(e.shiftKey && document.activeElement===fields[0]) {
                e.preventDefault();
                fields.at(-1)?.focus();
            } else if(!e.shiftKey && document.activeElement===fields.at(-1)) {
                e.preventDefault();
                fields[0]?.focus();
            }
        }
    });
    const modeSelect=get('rr-cfg-mode');
    function updateMode() {
        get('rr-cfg-precision-box').style.display=modeSelect.value==='precision'?'block':'none';
        get('rr-reference').hidden=modeSelect.value!=='regularity';
        get('rr-cfg-maxtime').hidden=get('rr-cfg-source').value!=='manual';
    }
    modeSelect.onchange=get('rr-cfg-source').onchange=updateMode;
    updateMode();

    if (configSave) {
        configSave.onclick = () => {
            for (const field of document.querySelectorAll('#rr-config-form input[type=number]')) {
                if (!field.reportValidity()) return;
            }
            const mode = document.getElementById('rr-cfg-mode').value;
            if(!validateRankingInputs(mode)) return;
            const source = document.getElementById('rr-cfg-source').value;
            let reference = 0;
            if (mode === 'regularity') {
                if (source === 'manual') {
                    const value = document.getElementById('rr-cfg-maxtime').value.trim();
                    if (/^\d{1,3}:[0-5]\d:[0-5]\d$/.test(value))
                        reference = value.split(':').reduce((n,v)=>60*n+Number(v),0);
                } else if (source === 'track') {
                    const pts = window.rrState.roadbook?.trackPoints || [];
                    if (pts.length > 1 && pts.every((p,i)=>Number.isFinite(p.time) &&
                        (!i || (!p.segmentStart && p.time > pts[i-1].time))))
                        reference = (pts.at(-1).time - pts[0].time)/1000;
                }
                if (!(reference > 0)) return alert('Référence invalide. Saisissez une durée positive HH:MM:SS ou choisissez une trace continue horodatée.');
            }
            const getVal = (id, def) => {
                const raw=document.getElementById(id).value;
                return raw==='' ? def : Number(raw);
            };
            const wpDefault=getVal('rr-cfg-wp-def',900);
            const rawName = document.getElementById('rr-cfg-name').value || 'Rallye LiveTrack';
            const rawDate = document.getElementById('rr-cfg-date')?.value || '';
            const finalEventName = rawDate ? `${rawName.trim()} ${rawDate}` : rawName.trim();
            
            window.rrState.mode = document.getElementById('rr-cfg-mode').value;
            window.rrState.settings = {
                eventName: finalEventName,
                eventInfo: {name:rawName.trim(), date:rawDate.split('-').reverse().join('/') || 'Date non précisée'},
                mode: window.rrState.mode,
                maxTimeSeconds: reference,
                referenceSource: source,
                maxGapSeconds: getVal('rr-cfg-gap',0),
                speedLimit: getVal('rr-cfg-speed', 0),
                vitesse_categorie_kmh:getVal('rr-cfg-category',undefined),
                temps_max_ms:getVal('rr-cfg-stage-max',0)*1000 || undefined,
                penalite_max:getVal('rr-cfg-stage-cap',undefined),
                debut_limite_dz:get('rr-cfg-dz-start').value,
                regularite:mode==='regularity'?{reference_ms:Math.round(reference*1000),
                    avance_par_s:getVal('rr-cfg-reg-early',0),retard_par_s:getVal('rr-cfg-reg-late',1)}:undefined,
                survitesse:get('rr-cfg-speed-mode').value==='temps_gagne'?{type:'temps_gagne',
                    par_s:getVal('rr-cfg-coef',1),paliers:[10,20,40,80].map((multiplicateur,i)=>({au_dela_kmh:i*5,multiplicateur}))}:undefined,
                speedGracePeriod: 10,
                speedCoef: Number(document.getElementById('rr-cfg-coef').value || 1),
                timeWindow: document.getElementById('rr-cfg-window').value,
                zones_horaires:{
                    neutralisation:{tolerance_ms:getVal('rr-cfg-late-grace',60)*1000,
                        avance_par_s:getVal('rr-cfg-early-coef',5),retard_par_s:getVal('rr-cfg-late-rate',1),
                        maximum:getVal('rr-cfg-zone-max',undefined)},
                    transfert:{tolerance_ms:getVal('rr-cfg-dt-grace',60)*1000,
                        avance_par_s:getVal('rr-cfg-dt-early',5),retard_par_s:getVal('rr-cfg-dt-late',1),
                        maximum:getVal('rr-cfg-dt-max',undefined)}
                },
                earlyNeutralRate: getVal('rr-cfg-early-coef', 5),
                lateNeutralGrace: getVal('rr-cfg-late-grace', 60),
                corridorTolerance: getVal('rr-cfg-corridor-dist', 20),
                corridorCoef: Number(document.getElementById('rr-cfg-corridor-coef').value || 1),
                wptTolerance: 100,
                wptPenalties: {
                    default: wpDefault,
                    wpp: getVal('rr-cfg-wp-wpp', wpDefault),
                    dn: getVal('rr-cfg-wp-dn', wpDefault),
                    fn: getVal('rr-cfg-wp-fn', wpDefault),
                    dt: getVal('rr-cfg-wp-dt', wpDefault),
                    ft: getVal('rr-cfg-wp-ft', wpDefault),
                    wpm: getVal('rr-cfg-wp-wpm', 900),
                    wpe: getVal('rr-cfg-wp-wpe', 900),
                    wpv: getVal('rr-cfg-wp-wpv', 900),
                    wps: getVal('rr-cfg-wp-wps', 1200),
                    wpn: getVal('rr-cfg-wp-wpn', 3600),
                    wpc: getVal('rr-cfg-wp-wpc', 900),
                    dss: getVal('rr-cfg-wp-dss', getVal('rr-cfg-wp-ass',3600)),
                    ass: getVal('rr-cfg-wp-ass', 3600),
                    dz: getVal('rr-cfg-wp-dz', 900),
                    fz: getVal('rr-cfg-wp-fz', getVal('rr-cfg-wp-dz',900)),
                    cp: getVal('rr-cfg-wp-cp', 3600)
                }
            };
            closeSettings();
            calculateRRScoring();
        };
    }
}
function handleRRRoadbook(file) {
    if(!file.name.toLowerCase().endsWith('.gpx')) return;
    const reader = new FileReader();
    window.RallyEvents?.pending.add(reader);
    reader.addEventListener('loadend',()=>window.RallyEvents?.pending.delete(reader));
    reader.onload = e => {
        try {
            const xml = e.target.result;
            const parsed = GPXParser.parse(xml);
            parsed.name = file.name;
            parsed._xml = xml; // Original conservé pour la sauvegarde locale
            if(window.rrState.roadbook?._xml!==xml) {
                if(window.rrState.pilots.some(p=>p.gpx.passes?.length || p.gpx.suspendedPasses?.length) &&
                   !confirm('Changer de roadbook effacera les accords de la session. Continuer ?')) return;
                for(const {gpx} of window.rrState.pilots) { delete gpx.passes; delete gpx.suspendedPasses; }
            } else parsed.waypoints.forEach((w,i)=>w.hidden=!!window.rrState.roadbook.waypoints[i]?.hidden);
            window.rrState.roadbook = parsed;
            invalidateResults();
            
            document.getElementById('status-roadbook').textContent = `✅ ${file.name} (${parsed.waypoints.length} WP)` + (parsed.diagnostics.length ? " — À vérifier : " + parsed.diagnostics.join(" • ") : "");
            document.getElementById('status-roadbook').style.color = parsed.diagnostics.length ? 'var(--warning)' : 'var(--green)';
            
            if(window.rrState.map) {
                window.rrState.map.renderRoadbook(parsed.waypoints, parsed.route || []);
            }

            if(typeof showToast === 'function') showToast('Roadbook chargé !', 'success');
            window.AdminRelay?.message('🏆 Roadbook chargé (Classement) : '+file.name);
        } catch(err) {
            console.error('Erreur GPX:', err);
            alert("Erreur lors de l'analyse du Roadbook: " + err.message + "\nLigne (approx): " + (err.lineNumber || 'inconnue'));
        }
    };
    reader.readAsText(file);
}

let pilotQueue=Promise.resolve();
function handleRRPilots(files) {
    const batch=Array.from(files);
    if (!batch.length) return;
    const pending=window.RallyEvents?.pending;
    pending?.add(batch);
    pilotQueue=pilotQueue.then(()=>importPilotBatch(batch))
        .catch(err=>alert('Import interrompu · '+err.message))
        .finally(()=>pending?.delete(batch));
    return pilotQueue;
}

function chooseReplacements(conflicts) {
    const dialog=document.getElementById('gpx-conflicts');
    const rows=document.getElementById('gpx-choices');
    rows.replaceChildren();
    const describe=gpx=>gpx.trackPoints.length+' pts · '+new Date(gpx.trackPoints[0].time).toISOString();
    const choices=conflicts.map(({old,gpx})=>{
        const label=document.createElement('label');
        const input=document.createElement('input');
        input.type='checkbox';
        label.append(input,gpx.name+' · '+describe(old)+' → '+describe(gpx));
        rows.append(label);
        return {input,name:gpx.name};
    });
    return new Promise(resolve=>{
        dialog.returnValue='';
        dialog.addEventListener('close',()=>{
            const selected=choices.filter(c=>dialog.returnValue==='apply' && c.input.checked);
            rows.replaceChildren();
            resolve(new Set(selected.map(c=>c.name)));
        },{once:true});
        dialog.showModal();
    });
}

async function importPilotBatch(files) {
    const panel=document.getElementById('gpx-batch');
    const title=document.getElementById('gpx-progress');
    const list=document.getElementById('gpx-rejected');
    list.replaceChildren();
    panel.hidden=false;
    panel.open=false;
    panel.dataset.errors='false';
    const ready=new Map();
    const skip=(file,reason)=>{
        const row=document.createElement('p');
        row.textContent=file.name+' · '+reason;
        list.append(row);
    };
    for (const [i,file] of files.entries()) {
        title.textContent='Lecture GPX · '+(i+1)+' / '+files.length;
        try {
            if (!/\.gpx$/i.test(file.name)) throw Error('Extension GPX attendue');
            const name=file.name.slice(0,-4).trim();
            if (!name) throw Error('Nom manquant');
            if (ready.has(name)) throw Error('Nom déjà retenu dans ce lot');
            const xml=await file.text();
            const gpx=GPXParser.parse(xml,{pilot:true});
            ScoringEngine.validateTracks(gpx.trackPoints);
            ready.set(name,{raw:file,gpx:{...gpx,name,_xml:xml}});
        } catch(err) {skip(file,err.message);}
    }
    const pilots=window.rrState.pilots.slice();
    const existing=new Map(pilots.map((p,i)=>[p.gpx.name,i]));
    const conflicts=[];
    for (const [name,{raw,gpx}] of ready) {
        if (!existing.has(name)) continue;
        const old=pilots[existing.get(name)].gpx;
        if (old.liveId || old._xml===gpx._xml) {
            skip(raw,old.liveId?'Copie du direct protégée · renommez le fichier':'Déjà chargé');
            ready.delete(name);
        } else conflicts.push({old,gpx});
    }
    const replace=conflicts.length ? await chooseReplacements(conflicts) : new Set();
    let added=0;
    for (const [name,pilot] of ready) {
        if (!existing.has(name)) { pilots.push(pilot); added++; }
        else if (replace.has(name)) {
            const index=existing.get(name);
            pilot.gpx.pilotId=pilots[index].gpx.pilotId;
            window.LiveImport.carryPasses(pilots[index].gpx,pilot.gpx);
            pilots[index]=pilot;
        }
        else skip(pilot.raw,'Trace précédente conservée');
    }
    const ignored=list.childElementCount;
    title.textContent=added+' ajout(s) · '+replace.size+' remplacement(s) · '+ignored+' ignoré(s)';
    panel.open=ignored>0;
    panel.dataset.errors=String(panel.open);
    if (!added && !replace.size) return;
    window.rrState.pilots=pilots;
    invalidateResults();
    document.getElementById('status-pilots').textContent=pilots.length+' traces · Recalculer le classement'+window.LiveImport.warning(pilots);
    window.AdminRelay?.message('🏆 Import GPX · '+title.textContent);
}

function invalidateResults() {
    window.ScoringRunner?.cancel();
    window.RallyEvents?.save();
    clearRanking();
}

function clearRanking() {
    window.rrState.engine = null;
    window.rrState.results = [];
    renderReview([]);
    window.SportLog?.reset();
    document.getElementById("current-mode-label").textContent="";
    window.rrState.selectedCompetitors = [];
    window.rrState.map?.clearAllCompetitors();
    renderRRTable();
    renderPenaltyDetailsUI();
    window.RaceControl?.refresh();
}

function validateRankingInputs(mode) {
    const reject=message=>{alert(message);return false;};
    const {roadbook,pilots}=window.rrState;
    if (window.RallyEvents?.pending.size) return reject('Import en cours, attendez la fin de la lecture.');
    const problem=roadbook?.issues?.find(issue=>issue.blocking);
    if (problem) return reject('Roadbook à corriger · '+problem.message+' · Voir Contrôle GPX.');
    const speedMode=document.getElementById('rr-cfg-speed-mode').value;
    if(!['personnel','temps_gagne'].includes(speedMode)) return reject('Barème de survitesse inconnu.');
    if(speedMode==='temps_gagne' && !(Number(document.getElementById('rr-cfg-coef').value)>0))
        return reject('Le coefficient du temps gagné doit être positif.');
    if (!document.getElementById('rr-cfg-order').value) return reject('Choisissez l’ordre de validation des waypoints avant de recalculer.');
    if (!roadbook) return reject("Chargez d'abord le roadbook de référence.");
    if (!pilots.length) return reject('Chargez au moins une trace pilote.');
    if (!['time','regularity','precision'].includes(mode)) return reject('Mode de classement inconnu.');
    if (mode==='precision' && !roadbook.route?.some((p,i)=>i>0 && !p.segmentStart))
        return reject('Mode précision : chargez une trace de référence réelle.');
    return true;
}

function calculateRRScoring(recoveryToken=null) {
    if(!validateRankingInputs(window.rrState.mode)) return;

    // User defined config fallback
    let baseConfig = window.rrState.settings || {
        wptTolerance: 100, 
        wptPenalties: { default: 900, dss: 0, wss: 0, fss: 0, dz: 60, fz: 0 },
        speedLimit: 130, 
        speedGracePeriod: 10
    };

    const config = {
        ...baseConfig,
        order:document.getElementById('rr-cfg-order').value,
        hiddenWaypoints:window.rrState.roadbook.waypoints.flatMap((w,i)=>w.hidden?[i+1]:[]),
        mode: window.rrState.mode, 
        maxTimeSeconds: baseConfig.maxTimeSeconds ?? 0
    };

    let engine;
    try { engine=new ScoringEngine(window.rrState.roadbook,config); }
    catch(error) { alert(error.message); return; }
    // Une reprise automatique ne renvoie pas les fichiers.
    if(!recoveryToken && window.AdminRelay?.active()) {
        const {roadbook,pilots}=window.rrState;
        if(!roadbook.fromLive && roadbook._xml) window.AdminRelay.text('ROADBOOK_REF_'+roadbook.name,roadbook._xml,config.eventName);
        for(const {gpx} of pilots)
            if(!gpx.liveId && gpx._xml) window.AdminRelay.text('PILOTE_'+gpx.name+'.gpx',gpx._xml,config.eventName);
    }
    const run=window.RallyEvents?.startCalculation(config,recoveryToken);
    const pilots=window.rrState.pilots.map(({gpx})=>({
        gpx,name:gpx.name,passes:config.order==='sequentiel'?gpx.passes:[],tracks:gpx.trackPoints?.length?gpx.trackPoints:(gpx.route || gpx.routePoints || [])
    }));
    const finish=results=>publishRanking(engine,pilots,results,run?.token);
    if(!window.ScoringRunner) return finish(pilots.map(p=>engine.calculateCompetitor({tracks:p.tracks,passes:p.passes})));
    clearRanking();
    window.ScoringRunner.run(engine,pilots,finish,run);
}

function publishRanking(engine,pilots,results,token) {
    const config=engine.config;
    window.rrState.engine=engine;
    window.rrState.results=[];
    window.rrState.map?.clearAllCompetitors();
    const review=[];
    pilots.forEach((p,index)=>{
        const ptTracks=p.tracks;
        const res=results[index];
        if (res.review.length) {
            const last=res.wpLog.findLastIndex(e=>e.status==='VALID');
            const observed=last<0?null:{number:last+1,name:res.wpLog[last].waypoint.name,time:res.wpLog[last].time};
            review.push({pilotId:p.gpx.pilotId,name:p.gpx.name,reasons:res.review,gap:res.firstGap,gaps:res.gaps,observed,
                end:ptTracks.at(-1).time});
            return;
        }
        res.pilotId = p.gpx.pilotId;
        res.name = p.gpx.name;
        // Inject tracks into result for PDF export & mapping
        res.tracks = ptTracks;
        window.rrState.results.push(res);

        // Map rendering
        if(window.rrState.map) {
            window.rrState.map.renderCompetitor(res.name, res.tracks, res.wpLog, res.penaltiesBox);
        }
    });

    // Update Title Mode Label
    const modeLabel = document.getElementById('current-mode-label');
    if (modeLabel) {
        let label = 'Temps Scratch';
        if (window.rrState.mode === 'regularity') label = 'Régularité · '+ExportTools.rankingDuration(config.maxTimeSeconds,window.rrState.engine,false)+(config.referenceSource==='track'?' (roadbook)':' (saisie)');
        if (window.rrState.mode === 'precision') label = 'Précision Rally';
        modeLabel.textContent = `(Mode: ${label})`;
    }

    // Reset selection logic
    window.rrState.selectedCompetitors = [];
    renderPenaltyDetailsUI();

    ScoringEngine.rankResults(window.rrState.results);
    renderRRTable();
    window.RaceControl?.refresh();
    renderReview(review);
    window.SportLog?.calculated(review,token);
    if (review.length) return;
    if(typeof showToast === 'function') showToast('Classement généré avec succès !', 'success');
}

function refreshDetailExports() {
    const section=document.getElementById('rr-audit');
    if (!section) return;
    const rr=window.rrState;
    section.hidden=!rr.engine;
    if(section.hidden) return;
    let passages=0,penalties=0,splits=0;
    for(const result of rr.results) {
        splits+=result.stages.length;
        passages+=result.wpLog.length;
        penalties+=result.penaltiesBox.length+Number(result.timePenalty>0);
    }
    for(const [kind,label,count] of [['scores','Scores et écarts',rr.results.length],['splits','Écarts par spéciale',splits],['passages','Passages aux WP',passages],['penalties','Pénalités',penalties],
        ['review','Hors classement',rr.review.length],['gaps','Coupures GPS',rr.review.reduce((n,r)=>n+r.gaps.length,0)]]) {
        const button=document.getElementById('btn-export-'+kind);
        button.textContent=label+' · '+count;
        button.disabled=!count;
        button.onclick=()=>ExportTools.downloadDetails(kind,rr);
    }
}

function renderReview(items) {
    window.rrState.review=items;
    updateRankingDesk();
    refreshDetailExports();
    const panel = document.getElementById('rr-review');
    if (!panel) return;
    panel.hidden = !items.length;
    panel.open = items.length > 0 && items.length <= 3;
    panel.replaceChildren();
    if (!items.length) return;
    const title = document.createElement('summary');
    title.textContent = 'Hors classement · ' + items.length + ' à vérifier';
    panel.append(title);
    const info=document.createElement('p');
    info.textContent='Repères de trace en UTC · Les passages observés ne donnent ni rang ni score.';
    panel.append(info);
    for (const {name,reasons,gaps,observed,end} of items) {
        const row=document.createElement('article');
        const controls=document.createElement('div');
        controls.className='rc-row';
        const button=document.createElement('button');
        button.type='button';
        button.className='btn';
        button.textContent='Revoir · '+name;
        const target=document.createElement('select');
        target.setAttribute('aria-label','Repère de trace de '+name);
        const point=document.createElement('input');
        point.type='number';
        point.min='1';
        point.max=String(gaps.length);
        point.value='1';
        point.required=true;
        point.setAttribute('aria-label','Numéro de coupure de '+name);
        const picker=document.createElement('label');
        if(gaps.length) {
            target.add(new Option('Avant la coupure','before'));
            target.add(new Option('Après la coupure','after'));
            picker.append('Coupure ',point,' / '+gaps.length);
        }
        target.add(new Option('Dernier relevé GPS','end'));
        if(observed) target.add(new Option('Dernier WP observé','wp'));
        const summary=document.createElement('p');
        summary.className='rr-review-time';
        summary.setAttribute('aria-live','polite');
        function update() {
            const side=target.value;
            const onGap=side==='before'||side==='after';
            picker.hidden=!onGap || gaps.length<2;
            const ambiguous=gaps.some(g=>g.clockReset);
            let instant=end,description='Dernier relevé GPS';
            if(onGap) {
                if(!point.validity.valid) {
                    summary.textContent='Choisir une coupure de 1 à '+gaps.length+'.';
                    button.disabled=true;
                    return;
                }
                const gap=gaps[point.valueAsNumber-1];
                instant=gap[side];
                description=(side==='before'?'Avant':'Après')+' la coupure '+point.value+' / '+gaps.length+
                    ' · '+(gap.clockReset?'':((gap.after-gap.before)/1000).toLocaleString('fr-FR')+' s · ')+ExportTools.gapCause(gap);
            } else if(side==='wp') {
                instant=observed.time;
                description='WP '+observed.number+' · '+observed.name+' · Passage observé';
            }
            button.disabled=false;
            if(ambiguous) button.textContent='Localiser · '+name;
            const message=description+' · '+ExportTools.pdfStamp(instant)+' UTC';
            summary.textContent=message;
            button.onclick=()=>{
                if(!ambiguous) window.RaceControl.inspect(name,instant,message,button);
                const trace=window.rrState.pilots.find(p=>p.gpx.name===name)?.gpx.trackPoints;
                const pos=ambiguous ? (onGap?trace?.[gaps[point.valueAsNumber-1].point-(side==='before'?2:1)]:trace?.at(-1)):
                    side==='wp'?window.rrState.roadbook.waypoints[observed.number-1]:
                    trace?.find(p=>p.time===instant);
                if(pos) window.rrState.map?.map.setView([pos.lat,pos.lon ?? pos.lng],15,{animate:false});
            };
        }
        target.onchange=point.oninput=update;
        update();
        controls.append(button,target,picker);
        const motifs=document.createElement('p');
        motifs.textContent=reasons.slice(0,4).join(' · ');
        row.append(controls,summary,motifs);
        if (reasons.length>4) {
            const details=document.createElement('details');
            const summary=document.createElement('summary');
            summary.textContent='Afficher les '+(reasons.length-4)+' autres observations';
            details.append(summary,reasons.slice(4).join(' · '));
            row.append(details);
        }
        panel.append(row);
    }
}

function filterRanking() {
    const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
    const search=normalize(document.getElementById('rr-find').value);
    const kind=document.getElementById('rr-filter').value;
    const results=window.rrState.results;
    const rows=document.getElementById('ranking-tbody').rows;
    const check=document.getElementById('rr-view').value==='wp';
    const missing=check && document.getElementById('rr-wp-missing').checked;
    const index=document.getElementById('rr-wp').selectedIndex;
    let visible=0;
    for(const [i,result] of results.entries()) {
        const matches=kind==='all' ||
            (kind==='penalty' && hasRankingPenalty(result)) ||
            (kind==='time' && result.timePenalty>0) ||
            result.penaltiesBox.some(p=>kind==='neutral' ? ['EARLY_CH','LATE_CH'].includes(p.type) : p.type===kind);
        rows[i].hidden=!matches || !normalize(result.name).includes(search) ||
            (missing && result.wpLog[index].status==='VALID');
        if(!rows[i].hidden) visible++;
    }
    for(const entry of document.getElementById('rr-es-list').children)
        entry.hidden=rows[entry.dataset.row].hidden;
    document.getElementById('rr-no-match').hidden=!results.length || visible>0;
    document.getElementById('rr-count').textContent=results.length ?
        visible+' / '+results.length+' · exports complets' : '';
}

function comparisonRow(result,row) {
    const item=document.createElement('article');
    item.dataset.row=row;
    const field=(title,value)=>{
        const cell=document.createElement('div');
        const caption=document.createElement('span');
        caption.textContent=title;
        cell.append(caption,document.createTextNode(value));
        item.append(cell);
    };
    field('Général #'+result.rank,result.name);
    return {item,field};
}

function showWaypoint(list) {
    const rr=window.rrState;
    const selector=document.getElementById('rr-wp');
    const index=selector.selectedIndex;
    const label=selector.selectedOptions[0].textContent;
    document.getElementById('rr-wp-prev').disabled=index===0;
    document.getElementById('rr-wp-next').disabled=index===selector.length-1;
    const entries=rr.results.map((result,row)=>({result,row,entry:result.wpLog[index]}));
    const valid=entries.filter(e=>e.entry.status==='VALID').length;
    const w=entries[0].entry.waypoint;
    const radius=Number.isFinite(w.clear)?' · Rayon '+w.clear+' m':'';
    document.getElementById('rr-es-title').textContent=valid+' / '+entries.length+' validés'+radius;
    entries.sort((a,b)=>(a.entry.time ?? -1)-(b.entry.time ?? -1));
    for(const {result,row,entry} of entries) {
        const {item,field}=comparisonRow(result,row);
        const ok=entry.status==='VALID';
        const penalty=ok?null:result.penaltiesBox.find(p=>p.type==='WPT_MISSED' && p.waypoint===entry.waypoint);
        item.classList.toggle('rr-missed',!ok);
        field('Passage UTC',ok?ExportTools.pdfStamp(entry.time):'—');
        field('Min. segment',Number.isFinite(entry.dist)?entry.dist.toLocaleString('fr-FR',{maximumFractionDigits:2})+' m':'—');
        field('Contrôle',ok?'Validé':({MISSED:'Manqué',PASSED:'Passé par le pilote',BLOCKED:'Bloqué'})[entry.status] || 'Non atteint');
        field('Pénalité WP',penalty?'+'+Math.round(penalty.cost)+' s':'—');
        const actions=document.createElement('div');
        const button=document.createElement('button');
        button.type='button';
        button.textContent=ok?'Replay':'Localiser';
        button.setAttribute('aria-label',button.textContent+' · '+result.name+' · '+label);
        button.onclick=()=>{
            const previous=ok?index:result.wpLog.slice(0,index).findLastIndex(e=>e.status==='VALID');
            const instant=result.wpLog[previous]?.time;
            const reason=ok?ExportTools.pdfStamp(instant)+' UTC':
                'Non validé · Replay depuis '+(previous<0?'le début de trace':'le WP '+(previous+1));
            window.RaceControl?.inspect(result.name,instant,label+' · '+reason,button);
            rr.map?.highlightCompetitor(result.name,false,index);
        };
        actions.append(button);
        item.append(actions);
        list.append(item);
    }
}

function renderComparison() {
    const view=document.getElementById('rr-view');
    const list=document.getElementById('rr-es-list');
    const active=view.value!=='';
    const wp=view.value==='wp';
    document.getElementById('rr-wp-tools').hidden=!wp;
    document.getElementById('rr-wp-note').hidden=!wp;
    document.getElementById('rr-es-note').hidden=wp;
    list.classList.toggle('rr-wp-list',wp);
    document.getElementById('ranking-table-wrapper').hidden=active;
    document.getElementById('rr-comparison').hidden=!active;
    list.replaceChildren();
    if(!active) return filterRanking();
    if(wp) {
        showWaypoint(list);
        return filterRanking();
    }
    const rr=window.rrState;
    const index=Number(view.value);
    const entries=ExportTools.stageComparison(rr.results,index);
    const fmt=t=>ExportTools.rankingDuration(t,rr.engine,false);
    const label='ES '+(index+1);
    document.getElementById('rr-es-title').textContent=label+' · Meilleur net '+fmt(entries[0].stage.net);
    for(const {result,stage,gap,row} of entries) {
        const {item,field}=comparisonRow(result,row);
        field('Brut',fmt(stage.gross));
        field('Neutralisé',fmt(stage.neutral));
        field('Net',fmt(stage.net));
        field('Écart',gap===0?'Meilleur':gap<0.0005?'< 0,001 s':'+'+fmt(gap));
        const actions=document.createElement('div');
        for(const [title,instant] of [['DSS',stage.start],['ASS',stage.end]]) {
            const button=document.createElement('button');
            button.type='button';
            button.textContent=title;
            const reason=label+' · '+title+' · '+ExportTools.pdfStamp(instant)+' UTC';
            button.title='Replay · '+reason;
            button.setAttribute('aria-label','Replay '+result.name+' · '+reason);
            button.onclick=()=>window.RaceControl?.inspect(result.name,instant,reason,button);
            actions.append(button);
        }
        item.append(actions);
        list.append(item);
    }
    filterRanking();
}

function renderRRTable() {
    const tbody = document.getElementById('ranking-tbody');
    if (!tbody) return;
    const view=document.getElementById('rr-view');
    const previous=view.value;
    const count=window.rrState.results[0]?.stages.length ?? 0;
    view.replaceChildren(new Option('Classement général',''));
    for(let i=0;i<count;i++) view.add(new Option('Temps ES '+(i+1),String(i)));
    const wp=document.getElementById('rr-wp');
    const selected=wp.selectedIndex;
    wp.replaceChildren();
    for(const [i,{waypoint:w}] of (window.rrState.results[0]?.wpLog || []).entries()) {
        const roles=(w.roles || [w.type]).join('/').toUpperCase();
        wp.add(new Option('WP '+(i+1)+' · '+w.name+' · '+roles,String(i)));
    }
    if(wp.length) view.add(new Option('Passages aux WP','wp'));
    if(selected>=0 && selected<wp.length) wp.selectedIndex=selected;
    if(!wp.length) document.getElementById('rr-wp-missing').checked=false;
    view.hidden=!count && !wp.length;
    if(previous==='wp' && wp.length || previous!=='' && Number(previous)<count) view.value=previous;
    if (!window.rrState.results.length) {
        renderComparison();
        const cell = document.createElement('td');
        cell.colSpan = 9;
        cell.textContent = 'Aucun résultat classé. Vérifiez les traces et relancez le calcul.';
        cell.style.padding = '18px';
        tbody.replaceChildren(document.createElement('tr'));
        tbody.firstChild.append(cell);
        updateRankingDesk();
        return;
    }
    tbody.innerHTML = '';

    const formatT = (s) => ExportTools.rankingDuration(s,window.rrState.engine,false);
    const isRegul = window.rrState.mode === 'regularity';
    const duration=s=>ExportTools.rankingDuration(s,window.rrState.engine,isRegul);
    const leader=window.rrState.results[0].score;

    window.rrState.results.forEach((r, i) => {
        const gap=ExportTools.rankingGap(r.score,leader,i===0,window.rrState.engine);
        const tr = document.createElement('tr');
        tr.style.borderBottom = '1px solid var(--border)';
        tr.style.cursor = 'pointer';

        let color = window.rrState.map ? window.rrState.map.getColor(r.name) : '#3498db';

        tr.innerHTML = `
            <td style="padding:12px;"><strong>${r.rank}</strong></td>
            <td style="padding:12px;" class="td-name">
                <input type="color" class="comp-color-picker" value="${color}" style="vertical-align:middle; cursor:pointer;">
                <strong class="comp-name" style="margin-left:5px;"></strong>
            </td>
            <td style="padding:12px;">${formatT(r.grossTime)}</td>
            <td style="padding:12px; color:var(--text-secondary)">
                ${formatT(r.neutralizedTime)}
            </td>
            <td>${formatT(r.netTime)}</td>
            <td>${isRegul ? duration(r.timePenalty) : '—'}</td>
            <td style="padding:12px; color: ${r.totalPenalties > 0 ? 'var(--red)' : 'var(--text-secondary)'}">
                ${isRegul ? Math.round(r.totalPenalties || 0) + 's' : '+' + formatT(r.totalPenalties || 0)}
            </td>
            <td style="padding:12px; font-weight:bold; color:var(--text-bright);">
                <span class="rr-score">${duration(r.score)}</span>
                <small class="rr-gap" title="Écart au premier du classement général"></small>
            </td>
            <td style="padding:12px; display:flex; gap:5px;" class="td-actions">
            </td>
        `;
        tr.querySelector('.comp-name').textContent = r.name;
        tr.dataset.leader=String(r.rank===1);
        tr.querySelector('.rr-gap').textContent = gap;

        // Interaction Map highlight & Penalty Selection Toggle
        tr.addEventListener('click', () => {
            if (!window.rrState.selectedCompetitors) window.rrState.selectedCompetitors = [];
            
            const idx = window.rrState.selectedCompetitors.indexOf(r.name);
            if (idx > -1) {
                window.rrState.selectedCompetitors.splice(idx, 1);
                tr.style.background = '';
                if (window.rrState.map && window.rrState.map.highlightedName === r.name) {
                    window.rrState.map.clearHighlight();
                }
            } else {
                window.rrState.selectedCompetitors.push(r.name);
                tr.style.background = 'rgba(255,255,255,0.05)';
                if (window.rrState.map) {
                    window.rrState.map.highlightCompetitor(r.name);
                    document.getElementById('main-map').scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
            }
            renderPenaltyDetailsUI();
        });

        // Color Picker
        const colorPicker = tr.querySelector('.comp-color-picker');
        colorPicker.setAttribute('aria-label','Couleur de '+r.name);
        colorPicker.addEventListener('input', (e) => {
            e.stopPropagation();
            const newColor = e.target.value;
            if (window.rrState.map) window.rrState.map.changeCompetitorColor(r.name, newColor);
        });
        colorPicker.addEventListener('click', e => e.stopPropagation());

        const actions = tr.querySelector('.td-actions');

        // PDF Button
        const btnPdf = document.createElement('button');
        btnPdf.className = 'btn btn-secondary';
        btnPdf.style.padding = '4px 8px';
        btnPdf.title = 'Générer la Fiche PDF';
        btnPdf.innerHTML = '📄 PDF';
        btnPdf.onclick = (e) => {
            e.stopPropagation();
            const canvas = document.getElementById('hidden-map-canvas');
            ExportTools.generatePDF(r, window.rrState.engine, window.rrState.roadbook, canvas, window.rrState.settings.eventInfo, leader);
        };

        // Rename Button
        const btnRename = document.createElement('button');
        btnRename.className = 'btn btn-secondary';
        btnRename.style.padding = '4px 8px';
        btnRename.title = 'Renommer le concurrent';
        btnRename.innerHTML = '✏️';
        btnRename.onclick = (e) => {
            e.stopPropagation();
            const oldName = r.name;
            const nameSpan = tr.querySelector('.comp-name');
            const input = document.createElement('input');
            input.type = 'text';
            input.value = oldName;
            input.style = 'background:var(--bg); color:var(--text-primary); border:1px solid var(--border); padding:2px; margin-left:5px;';
            nameSpan.replaceWith(input);
            input.focus();
            input.select();

            let finished=false;
            const commit = () => {
                if(finished) return;
                finished=true;
                if (window.RallyEvents?.pending.size) return renderRRTable();
                const newName = input.value.trim() || oldName;
                if(newName!==oldName && window.rrState.pilots.some(p=>p.gpx.name===newName)) {
                    renderRRTable();
                    return alert('Ce nom est déjà utilisé.');
                }
                if (newName !== oldName) {
                    const comp = window.rrState.pilots.find(c => c.gpx.name === oldName);
                    if (comp) {
                        comp.gpx.name = newName;
                        calculateRRScoring(); // re-evaluates all to update sorting and map names
                    }
                } else {
                    renderRRTable(); // revert UI if same
                }
            };
            input.addEventListener('blur', commit);
            input.addEventListener('keydown', ev => {
                if (ev.key === 'Enter') commit();
                if (ev.key === 'Escape') { input.value = oldName; commit(); }
            });
            input.addEventListener('click', ev => ev.stopPropagation());
        };

        // Delete Button
        const btnDel = document.createElement('button');
        btnDel.className = 'btn btn-danger';
        btnDel.style.padding = '4px 8px';
        btnDel.title = 'Supprimer ce concurrent';
        btnDel.innerHTML = '🗑';
        btnDel.onclick = (e) => {
            e.stopPropagation();
            if (window.RallyEvents?.pending.size) return alert('Import en cours, attendez la fin de la lecture.');
            if (!confirm(`Supprimer "${r.name}" de la liste ?`)) return;
            // Remove from array
            window.rrState.pilots = window.rrState.pilots.filter(c => c.gpx.name !== r.name);
            document.getElementById('status-pilots').textContent = `${window.rrState.pilots.length} trace(s) analysée(s)`;
            
            if(window.rrState.pilots.length > 0) calculateRRScoring();
            else invalidateResults();
        };

        const details=document.createElement('button');
        details.type='button';
        details.className='btn rr-details';
        details.textContent='Détails';
        details.setAttribute('aria-label','Détails de '+r.name);
        details.addEventListener('click',event=>{
            event.stopPropagation();
            if(!window.rrState.selectedCompetitors.includes(r.name)) {
                window.rrState.selectedCompetitors.push(r.name);
                tr.style.background='rgba(255,255,255,0.05)';
            }
            window.rrState.map?.highlightCompetitor(r.name);
            renderPenaltyDetailsUI();
            const sections=document.getElementById('penalty-details-content').children;
            sections[window.rrState.selectedCompetitors.indexOf(r.name)]?.scrollIntoView?.({block:'start'});
        });
        for(const [button,label] of [[btnPdf,'Fiche PDF'],[btnRename,'Renommer'],[btnDel,'Retirer']])
            button.setAttribute('aria-label',label+' · '+r.name);
        actions.appendChild(details);
        actions.appendChild(btnPdf);
        actions.appendChild(btnRename);
        actions.appendChild(btnDel);
        tbody.appendChild(tr);
    });
    renderComparison();

}

function renderPenaltyDetailsUI() {
    const container = document.getElementById('penalty-details-container');
    const content = document.getElementById('penalty-details-content');
    if (!container || !content) return;

    if (!window.rrState.selectedCompetitors || window.rrState.selectedCompetitors.length === 0) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'block';
    content.innerHTML = '';

    window.rrState.selectedCompetitors.forEach(name => {
        const r = window.rrState.results.find(res => res.name === name);
        if (!r) return;

        const box = document.createElement('div');
        box.style = 'background:rgba(255,255,255,0.02); padding:10px; border-radius:4px; border:1px solid rgba(255,255,255,0.05);';
        
        // Match color if map is available
        const color = window.rrState.map ? window.rrState.map.getColor(r.name) : '#ef4444';

        const title=document.createElement('h4');
        title.style.borderLeft='4px solid '+color;
        title.style.paddingLeft='8px';
        title.textContent=r.name+' · Pénalités de parcours '+Math.round(r.totalPenalties)+' s'+
            (r.totalBeforeLimit>r.totalPenalties?' · avant plafond '+r.totalBeforeLimit+' s':'');
        box.append(title);
        const fmt=t=>ExportTools.rankingDuration(t,window.rrState.engine,false);
        const clock=t=>Number.isFinite(t)?new Date(t).toISOString().slice(11,23):'--';
        const interval=(start,end)=>{
            if(!Number.isFinite(end)) return clock(start);
            const dated=Math.floor(start/86400000)!==Math.floor(end/86400000);
            const stamp=dated?ExportTools.pdfStamp:clock;
            return stamp(start)+' → '+stamp(end);
        };
        for (const [index,stage] of r.stages.entries()) {
            const row=document.createElement('p');
            row.className='rr-stage';
            row.textContent='ES '+(index+1)+' · '+interval(stage.start,stage.end)+
                ' UTC · Brut '+fmt(stage.gross)+' · Neutralisé '+fmt(stage.neutral)+' · Net '+fmt(stage.net);
            box.append(row);
        }
        if(window.rrState.mode==='regularity') {
            const ref=document.createElement('p');
            ref.textContent='Référence '+fmt(window.rrState.engine.config.maxTimeSeconds)+
                ' · Pénalité de régularité '+ExportTools.rankingDuration(r.timePenalty,window.rrState.engine,true);
            box.append(ref);
        }
        for(const pen of r.penaltiesBox) {
            const action=document.createElement('button');
            action.type='button';
            action.className='rr-penalty';
            const desc=document.createElement('span');
            desc.textContent=pen.desc;
            const timing=document.createElement('small');
            if(Number.isFinite(pen.startTime))
                timing.textContent=interval(pen.startTime,pen.lastTime)+' UTC';
            else if(Number.isFinite(pen.time)) timing.textContent=clock(pen.time)+' UTC';
            else timing.textContent='Localiser le contrôle sur la carte';
            const cost=document.createElement('b');
            cost.textContent='+'+Math.round(pen.cost)+' s';
            action.append(desc,timing,cost);
            action.onclick=()=>{
                const instant=pen.startTime ?? pen.time;
                window.RaceControl?.inspect(r.name,instant,pen.desc+
                    (Number.isFinite(instant)?' · '+clock(instant)+' UTC':' · heure inconnue'),action);
                window.rrState.map?.focusOnPenalty(r.name,pen,r.tracks);
            };
            box.append(action);
        }
        content.appendChild(box);
    });
}
