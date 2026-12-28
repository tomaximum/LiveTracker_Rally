'use strict';

window.RaceControl = (() => {
    const byId = id => document.getElementById(id);
    const time = ms => new Date(ms).toISOString().slice(11,19);
    const duration = ms => {
        const s = Math.floor(ms/1000);
        return [Math.floor(s/3600), Math.floor(s/60)%60, s%60].map(v=>String(v).padStart(2,'0')).join(':');
    };
    function element(tag, text, cls) {
        const node = document.createElement(tag);
        node.textContent = text;
        if (cls) node.className = cls;
        return node;
    }

    // Dernière observation réelle à cet instant. Ne pas tracer de ligne à travers un trou.
    function sample(points, at, maxGapSeconds=0) {
        let lo=0, hi=points.length;
        while (lo<hi) {
            const mid=Math.floor((lo+hi)/2);
            if (points[mid].time <= at) lo=mid+1;
            else hi=mid;
        }
        if (!lo) return null;
        const p=points[lo-1];
        const next=points[lo];
        const gap=at>p.time && (!!next?.segmentStart ||
            (maxGapSeconds>0 && next?.time-p.time>maxGapSeconds*1000));
        return {p,age:at-p.time, gap,
            finished:lo===points.length};
    }

    let timer=null, layer=null, rows=[], begin=0, end=0;
    function pause() {
        clearInterval(timer);
        timer=null;
        byId('rc-play').textContent='Lecture';
    }
    function draw() {
        if (!rows.length) return;
        const at=begin+Number(byId('rc-time').value);
        byId('rc-clock').textContent=byId('rc-sync').checked ? 'DSS + '+duration(at) :
            new Date(at).toISOString().slice(0,10)+' · '+time(at)+' UTC';
        const map=window.rrState.map?.map;
        if (!layer && map) layer=L.layerGroup().addTo(map);
        const maxGap=window.rrState.engine?.config.maxGapSeconds ?? Number(byId('rr-cfg-gap')?.value || 0);
        for (const row of rows) {
            const hit=sample(row.points,at+row.offset,maxGap);
            const missing=!hit || hit.gap;
            const reading=!hit?'Avant départ':hit.gap?'Rupture GPS':hit.finished?'Fin de trace':
                'Relevé de '+time(hit.p.time)+' UTC · âge '+Math.floor(hit.age/1000)+' s';
            if (row.reading!==reading) {
                row.status.textContent=reading;
                row.reading=reading;
            }
            if (!layer) continue;
            if (missing) {
                if (row.marker) layer.removeLayer(row.marker);
                row.marker=null;
                row.lastPoint=null;
                continue;
            }
            // Several playback ticks can refer to the same recorded GPS fix.
            if (row.lastPoint===hit.p && row.finished===hit.finished) continue;
            const pos=[hit.p.lat,hit.p.lon ?? hit.p.lng];
            if (!row.marker) {
                row.marker=L.circleMarker(pos,{radius:7,weight:2,color:'#fff',fillOpacity:1,
                    fillColor:window.rrState.map.getColor(row.name)}).addTo(layer);
                // Avoid covering the map with overlapping names in large fields.
                row.marker.bindTooltip(element('span',row.name),{permanent:rows.length<=30,direction:'top'});
            } else row.marker.setLatLng(pos);
            if (!row.lastPoint || row.finished!==hit.finished) row.marker.setStyle({opacity:hit.finished ? 0.5 : 1,fillOpacity:hit.finished ? 0.35 : 1});
            row.lastPoint=hit.p;
            row.finished=hit.finished;
        }
    }
    // Refit only an automatic overview. Manual pans, zooms and inspections take priority.
    let overview=null;
    function fitOverview(map,bounds) {
        map.fitBounds(bounds,{padding:[30,30],maxZoom:16,animate:false});
        overview={bounds,zoom:map.getZoom(),center:map.getCenter()};
    }
    function rebuild(fit=false) {
        overview=null;
        pause();
        layer?.remove();
        layer=null;
        const rr=window.rrState;
        const sync=byId('rc-sync').checked;
        const selected=byId('rc-pilot').value;
        const box=byId('rc-readings');
        const jumps=byId('rc-jump');
        jumps.replaceChildren(new Option('Aller à un contrôle…',''));
        box.replaceChildren();
        rows=[];
        const results=new Map(rr.results.map(r=>[r.name,r]));
        for (const {gpx} of rr.pilots) {
            if (selected && gpx.name!==selected) continue;
            const result=results.get(gpx.name);
            const points=gpx.trackPoints;
            if (!points?.length) continue;
            // Une recherche temporelle par dichotomie serait ambiguë après le recul.
            if(points.some((p,i)=>i && p.segmentStart && p.time<=points[i-1].time)) {
                box.append(element('p',gpx.name+' · Horloge à vérifier, replay indisponible'));
                continue;
            }
            const offset=sync?result?.stages?.[0]?.start:0;
            if (offset==null) continue;
            const item=element('button','');
            const status=element('span','');
            item.append(element('b',gpx.name),status);
            const row={points,name:gpx.name,offset,status};
            item.onclick=()=>{
                if(!row.marker) return;
                rr.map.map.panTo(row.marker.getLatLng());
                row.marker.openTooltip();
            };
            box.append(item);
            rows.push(row);
            for (const [index,entry] of (result?.wpLog || []).entries()) {
                if (entry.status==='VALID' && entry.time>=offset)
                    jumps.add(new Option(gpx.name+' · WP '+(index+1)+' · '+entry.waypoint.name+' · '+time(entry.time),entry.time-offset));
            }
        }
        const enabled=rows.length>0;
        for (const id of ['rc-time','rc-play','rc-home']) byId(id).disabled=!enabled;
        jumps.disabled=jumps.length===1;
        if (!enabled) {
            byId('rc-clock').textContent=sync?'Calculer un classement avec DSS valide':'Importer des traces pilotes';
            byId('rc-time').value=0;
            return;
        }
        begin=sync?0:Math.min(...rows.map(r=>r.points[0].time));
        end=Math.max(...rows.map(r=>r.points.at(-1).time-r.offset));
        const slider=byId('rc-time');
        slider.max=end-begin;
        slider.value=0;
        if (fit && rr.map?.map) {
            const bounds=L.latLngBounds([]);
            for(const r of rows) for(const p of r.points) bounds.extend([p.lat,p.lon ?? p.lng]);
            fitOverview(rr.map.map,bounds);
        }
        draw();
    }
    let previousView=null;
    function inspect(name,instant,reason,origin) {
        const rr=window.rrState;
        const map=rr.map?.map;
        const pilot=byId('rc-pilot'), sync=byId('rc-sync');
        if(!rr.pilots.some(p=>p.gpx.name===name)) return;
        previousView ??= {
            name:pilot.value,sync:sync.checked,elapsed:byId('rc-time').value,
            center:map?.getCenter(),zoom:map?.getZoom(),focus:rr.map?.highlightedName,origin
        };
        pilot.value=name;
        sync.checked=false;
        rebuild(false);
        if(Number.isFinite(instant)) {
            byId('rc-time').value=Math.max(0,Math.min(end-begin,instant-begin));
            draw();
        }
        byId('rc-inspection').hidden=false;
        byId('rc-reason').textContent=name+' · '+reason;
        byId('rc-return').focus({preventScroll:true});
        byId('rc-inspection').scrollIntoView?.({block:'start'});
    }
    function restoreView() {
        if(!previousView) return;
        const old=previousView;
        previousView=null;
        byId('rc-inspection').hidden=true;
        byId('rc-pilot').value=old.name;
        byId('rc-sync').checked=old.sync;
        rebuild(false);
        byId('rc-time').value=old.elapsed;
        draw();
        const rrMap=window.rrState.map;
        if(old.focus) rrMap?.highlightCompetitor(old.focus,false);
        else rrMap?.clearHighlight();
        if(old.center) rrMap.map.setView(old.center,old.zoom,{animate:false});
        old.origin?.focus();
    }
    function refresh() {
        window.RallyChecks?.refresh();
        previousView=null;
        byId('rc-inspection').hidden=true;

        const pilots=byId('rc-pilot'), previous=pilots.value;
        pilots.replaceChildren(new Option('Tous les pilotes',''));
        for (const {gpx} of window.rrState.pilots) pilots.add(new Option(gpx.name,gpx.name));
        pilots.value=previous;
        if (pilots.selectedIndex<0) pilots.selectedIndex=0;
        if (!window.rrState.results.length) byId('rc-sync').checked=false;
        rebuild(true);
    }

    const key=(window.RallyEvents?.incidentKey || 'livetrack_incidents_v4');
    const returns={moving_again:'immobile',back_on_route:'off_route',reconnected:'offline'};
    const steps=['À traiter','Acquitté','En intervention','Résolu'];
    let cases=[],storageError='',stored=null;
    const drafts=new WeakMap();
    const activeSignal=c=>c.type!=='manual' && c.returned==null && (c.step<3 || c.signalActive===true);
    function snapshot() {
        return JSON.parse(JSON.stringify(cases));
    }
    function save() {
        if (storageError!=='invalid') {
            try {
                const value=JSON.stringify(cases);
                if (localStorage.getItem(key)!==stored) storageError='conflict';
                else {
                    localStorage.setItem(key,value);
                    stored=value;
                    storageError='';
                }
            } catch { storageError='write'; }
        }
        render();
    }
    function restoreSignals(pid) {
        return cases.filter(c=>c.pid===pid && activeSignal(c)).map(c=>c.type);
    }
    function record(alert, resolved=false, pilot=null) {
        const type=resolved?returns[alert.type]:alert.type;
        const active=cases.find(c=>c.pid===alert.participantId && c.type===type && activeSignal(c));
        if (resolved) {
            if (!active) return;
            active.returned=alert.ts;
            active.signalActive=false;
            active.log.push({ts:alert.ts,text:'Retour au normal signalé'});
            save();
            return;
        }
        if(active) return;
        const c={pid:alert.participantId,type,step:0,message:alert.message,signalActive:true,
            log:[{ts:alert.ts,text:'Détection'}]};
        if(alert.stopped) c.stopped=true;
        if (pilot) {
            c.bib=pilot.bib;
            c.name=pilot.name;
            if(hasPosition(pilot)) c.position={lat:pilot.lat,lng:pilot.lng,ts:pilot.lastUpdate};
        }
        cases.unshift(c);
        save();
        return c;
    }
    function delivery(c,ok) {
        if (!c || !cases.includes(c)) return;
        c.log.push({ts:Date.now(),text:ok?'Alerte acceptée par Telegram':'Échec de transmission Telegram'});
        save();
    }
    function render() {
        const count=cases.filter(c=>c.step<3).length;
        const badge=byId('rc-open');
        badge.textContent='Incidents · '+count;
        badge.classList.toggle('urgent',count>0);
        badge.classList.toggle('unsaved',!!storageError);
        badge.title=storageError?'Journal non sauvegardé · exporter avant de quitter':'Journal des incidents';
        byId('rc-warning').hidden=!storageError;
        byId('rc-retry').hidden=storageError!=='write';
        byId('rc-warning').textContent=({
            invalid:'Journal local illisible. Données existantes préservées.',
            conflict:'Une autre session a modifié le journal. Cette fenêtre ne remplace pas ses données.',
            write:'Échec de sauvegarde. Les dernières actions restent en mémoire.'
        }[storageError] || '')+' Exportez le journal JSON avant de quitter.';
        if(byId('rc-dialog').open) renderCases();
    }
    const categories={manual:'Signalement',offline:'Hors ligne',immobile:'Immobile',off_route:'Hors trace'};
    const normalize=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
    const hasPosition=p=>p && Number.isFinite(p.lat) && Math.abs(p.lat)<=90 &&
        Number.isFinite(p.lng) && Math.abs(p.lng)<=180;
    function describePosition(point) {
        const date=new Date(point.ts);
        const stamp=Number.isFinite(point.ts) && Number.isFinite(date.getTime()) ?
            date.toLocaleString('fr-FR') : 'heure inconnue';
        return 'Relevé du '+stamp+' · '+point.lat.toFixed(5)+', '+point.lng.toFixed(5);
    }
    const coordinates=p=>p.lat.toFixed(5)+', '+p.lng.toFixed(5);
    function showDetection(c,reported=false) {
        byId('rc-dialog').close();
        document.body.classList.remove('sidebar-open');
        window.Wizard.switchTab('tab-live');
        const source=reported?c.reported:c.position;
        const point=[source.lat,source.lng];
        const map=state.map;
        map.invalidateSize();
        map.setView(point,15,{animate:false});
        const text=element('div','','rc-location');
        text.append(element('strong',reported?'Lieu signalé · '+c.channel:c.type==='manual'?'Dernier GPS à la saisie':'Position connue à la détection'),element('p',c.message),
            element('p',reported?coordinates(source):describePosition(source)));
        const back=element('button','Revenir au dossier');
        back.onclick=()=>{
            map.closePopup();
            byId('rc-open').click();
            const item=Array.from(byId('rc-cases').children).find(row=>row.incident===c);
            item?.scrollIntoView?.({block:'center'});
        };
        text.append(back);
        L.popup({maxWidth:245}).setLatLng(point).setContent(text).openOn(map);
    }
    function renderCases() {
        const box=byId('rc-cases');
        const query=normalize(byId('rc-search').value);
        const stage=byId('rc-stage').value;
        const kind=byId('rc-kind').value;
        const field=document.activeElement;
        const editing=box.contains(field) && field.tagName==='INPUT' ? field.closest('article').incident : null;
        const start=field?.selectionStart,end=field?.selectionEnd;
        const top=editing?field.getBoundingClientRect().top:0;
        const fragment=document.createDocumentFragment();
        let replacement,shown=0,hiddenUrgent=0;
        const numbered=cases.map((c,index)=>({c,number:cases.length-index}));
        // À étape égale, un silence après un arrêt passe devant.
        numbered.sort((a,b)=>a.c.step-b.c.step || Number(b.c.stopped===true)-Number(a.c.stopped===true));
        for (const {c,number} of numbered) {
            if(c.step===0) hiddenUrgent++;
            if (c.step===3 && !byId('rc-closed').checked) continue;
            if (stage && String(c.step)!==stage) continue;
            if (kind && c.type!==kind) continue;
            const live=state.participants.get(c.pid)?.data;
            if (query && !normalize([c.pid,c.bib,c.name,c.message,live?.bib,live?.name,
                ...c.log.map(l=>[l.operator,l.text].join(' '))].join(' ')).includes(query)) continue;
            if(c.step===0) hiddenUrgent--;
            const item=element('article','');
            item.incident=c;
            item.dataset.step=c.step;
            const bib=c.bib || live?.bib;
            const heading=['INC-'+number,bib?'N° '+bib:'',c.channel || (c.stopped===true?'Arrêté puis hors ligne':categories[c.type]),steps[c.step]].filter(Boolean).join(' · ');
            item.append(element('small',heading));
            if(c.type==='manual') {
                item.append(element('h3',c.name || 'Rallye'),element('p',c.message,'rc-description'));
            } else item.append(element('h3',c.message || 'Incident'));
            if(c.returned!=null) item.append(element('div','Retour à la normale enregistré','rc-normal'));
            else if(c.signalActive && c.step===3) item.append(element('div','Retour à la normale non confirmé','rc-pending'));
            const actions=element('div','','rc-actions');
            const links=element('div','','rc-map-actions');
            if(hasPosition(c.reported)) {
                item.append(element('p','Lieu signalé · '+coordinates(c.reported),'rc-point'));
                const reported=element('button','Lieu signalé');
                reported.onclick=()=>showDetection(c,true);
                links.append(reported);
            }
            if(hasPosition(c.position)) {
                item.append(element('p',describePosition(c.position),'rc-point'));
                const initial=element('button',c.type==='manual'?'GPS à la saisie':'Position à la détection');
                initial.onclick=()=>showDetection(c);
                links.append(initial);
            }
            const locate=element('button','Dernière position');
            locate.disabled=!state.participants.has(c.pid);
            locate.onclick=()=>{
                byId('rc-dialog').close();
                window.Wizard.switchTab('tab-live');
                setTimeout(()=>focusParticipant(c.pid),100);
            };
            if(c.pid!=null && live?.source!=='manual') links.append(locate);
            const list=element('ol','');
            for(const l of c.log) list.append(element('li',[new Date(l.ts).toLocaleString('fr-FR'),l.operator,l.text].filter(Boolean).join(' — ')));
            if (c.step<3) {
                const note=element('input','');
                note.placeholder='Note requise pour résoudre';
                note.setAttribute('aria-label','Note · '+(c.name || c.message));
                note.maxLength=500;
                note.value=drafts.get(c)||'';
                note.oninput=()=>drafts.set(c,note.value);
                if(c===editing) replacement=note;
                actions.append(note);
                for(const [title,step] of [['Ajouter une note',c.step],['Acquitter',1],['Intervenir',2],['Résoudre',3]]) {
                    if (step<=c.step && title!=='Ajouter une note') continue;
                    const btn=element('button',title);
                    btn.onclick=()=>{
                        const value=note.value.trim();
                        if (!value && (step===c.step || step===3)) {
                            note.placeholder='Note requise pour cette action';
                            note.focus();
                            return;
                        }
                        c.step=step;
                        const operator=byId('rc-operator').value.trim() || undefined;
                        c.log.push({ts:Date.now(),operator,text:title+(value?' — '+value:'')});
                        drafts.delete(c);
                        save();
                    };
                    if (step===c.step+1) btn.className='rc-next';
                    actions.append(btn);
                }
            }
            if (actions.childElementCount) item.append(actions);
            if(links.childElementCount) item.append(links);
            item.append(list);
            fragment.append(item);
            shown++;
        }
        byId('rc-total').textContent=shown+' / '+cases.length+' dossiers';
        const urgent=byId('rc-urgent');
        urgent.hidden=!hiddenUrgent;
        urgent.textContent=hiddenUrgent+' à traiter hors filtre';
        if(!shown) fragment.append(element('p',cases.length?'Aucun dossier pour ces filtres.':'Aucun incident enregistré.'));
        box.replaceChildren(fragment);
        if (replacement) {
            replacement.focus({preventScroll:true});
            replacement.setSelectionRange(start,end);
            byId('rc-dialog').scrollTop+=replacement.getBoundingClientRect().top-top;
        }
    }
    function setupManualReport() {
        const dialog=byId('rc-manual'),target=byId('rc-target');
        const message=byId('rc-message'),error=byId('rc-manual-error');
        const operator=byId('rc-operator'),author=byId('rc-author');
        let choices=[];
        function currentPilot() {
            if (!target.value) return null;
            const choice=choices[Number(target.value)];
            return choice && state.participants.get(choice.id)===choice.entry ? choice.entry.data : null;
        }
        target.onchange=()=>{
            const pilot=currentPilot();
            byId('rc-manual-info').textContent=!pilot?'':pilot.source==='manual' || !hasPosition(pilot) ?
                'Aucune position GPS ne sera jointe.' :
                'Le dernier relevé disponible à la validation sera joint. Le lieu signalé peut être différent.';
        };
        byId('rc-create').onclick=()=>{
            choices=Array.from(state.participants,([id,entry])=>({id,entry}));
            const label=({entry:{data}})=>[data.bib?'N° '+data.bib:'',data.name].filter(Boolean).join(' · ');
            choices.sort((a,b)=>label(a).localeCompare(label(b),'fr',{numeric:true}));
            target.replaceChildren(new Option('Rallye · sans pilote',''));
            choices.forEach((choice,i)=>target.add(new Option(label(choice),String(i))));
            author.value=operator.value;
            message.value='';
            byId('rc-coordinates').open=false;
            byId('rc-lat').value=byId('rc-lng').value='';
            error.textContent='';
            target.onchange();
            dialog.showModal();
            target.focus();
        };
        byId('rc-manual-form').onsubmit=event=>{
            event.preventDefault();
            const text=message.value.trim();
            if (!text) {
                error.textContent='Précisez les faits signalés.';
                return message.focus();
            }
            const pilot=currentPilot();
            if (target.value && !pilot) {
                error.textContent='Pilote indisponible. Vérifiez le choix avant de valider.';
                return target.focus();
            }
            const lat=byId('rc-lat').value.trim(),lng=byId('rc-lng').value.trim();
            const decimal=s=>/^[+-]?\d+(?:[.,]\d+)?$/.test(s)?Number(s.replace(',','.')):NaN;
            const reported=lat || lng ? {lat:decimal(lat),lng:decimal(lng)} : null;
            if(reported && !hasPosition(reported)) {
                error.textContent='Saisir les deux coordonnées en degrés décimaux ou laisser les deux champs vides. Latitude de −90 à 90, longitude de −180 à 180.';
                byId('rc-coordinates').open=true;
                return byId(Math.abs(reported.lat)<=90?'rc-lng':'rc-lat').focus();
            }
            const channel=byId('rc-channel').value;
            const ts=Date.now();
            const c={type:'manual',pid:pilot?.id ?? null,name:pilot?.name,bib:pilot?.bib,
                channel,step:0,message:text,
                log:[{ts,operator:author.value.trim() || undefined,text:'Signalement · '+channel}]};
            if (reported) c.reported=reported;
            if (pilot?.source!=='manual' && hasPosition(pilot) && Number.isFinite(pilot.lastUpdate))
                c.position={lat:pilot.lat,lng:pilot.lng,ts:pilot.lastUpdate};
            operator.value=author.value.trim();
            cases.unshift(c);
            dialog.close();
            choices=[];
            byId('rc-clear').click();
            save();
            byId('rc-cases').firstElementChild?.scrollIntoView?.({block:'nearest'});
        };
    }
    function initReplayLayout() {
        const panel=byId('rc-replay'), screen=byId('rc-screen');
        const expand=byId('rc-expand'), main=byId('main-view');
        if (!panel || !main) return;

        // The dashboard scrolls. Its visible height excludes the toolbar and safe areas.
        const resize=()=>{
            if (main.clientHeight)
                panel.style.setProperty('--replay-height',(main.clientHeight-12)+'px');
            const map=window.rrState?.map?.map;
            const frame=byId('main-map');
            if (!map || !frame.clientWidth || !frame.clientHeight) return;
            frame.style.setProperty('--layers-height',(frame.clientHeight-48)+'px');
            frame.style.setProperty('--layers-width',(frame.clientWidth-24)+'px');
            const refit=overview && map.getZoom()===overview.zoom &&
                map.project(map.getCenter()).distanceTo(map.project(overview.center))<2;
            map.invalidateSize({animate:false,debounceMoveend:true});
            if (refit) fitOverview(map,overview.bounds);
            else overview=null;
        };
        if (window.ResizeObserver) {
            const observer=new ResizeObserver(resize);
            observer.observe(main);
            observer.observe(byId('main-map'));
        } else window.addEventListener('resize',resize);
        resize();

        // Move the existing map and controls together to keep playback and zoom intact.
        expand.onclick=()=>{
            if (screen.open) return screen.close();
            screen.append(panel);
            expand.textContent='Réduire';
            screen.showModal();
            expand.focus({preventScroll:true});
        };
        screen.addEventListener('close',()=>{
            screen.after(panel);
            expand.textContent='Agrandir';
            panel.scrollIntoView({block:'nearest'});
            expand.focus({preventScroll:true});
        });
    }
    function init() {
        if (window.RallyEvents?.missing) return;
        initReplayLayout();
        try {
            stored=localStorage.getItem(key);
            const saved=JSON.parse(stored ?? '[]');
            if(!Array.isArray(saved)||saved.some(c=>!c || !Array.isArray(c.log) ||
                !steps[c.step] || c.log.some(l=>!l || typeof l.text!=='string' || !Number.isFinite(l.ts)))) throw Error();
            for(const c of saved) delete c.draft;
            cases=saved;
        } catch { storageError='invalid'; }
        setupManualReport();
        byId('rc-retry').onclick=save;
        byId('rc-open').onclick=()=>{byId('rc-dialog').showModal(); render()};
        byId('rc-search').oninput=renderCases;
        byId('rc-kind').onchange=renderCases;
        byId('rc-stage').onchange=()=>{
            if(byId('rc-stage').value==='3') byId('rc-closed').checked=true;
            renderCases();
        };
        byId('rc-closed').onchange=()=>{
            if(!byId('rc-closed').checked && byId('rc-stage').value==='3') byId('rc-stage').value='';
            renderCases();
        };
        byId('rc-clear').onclick=()=>{
            for(const id of ['rc-search','rc-kind','rc-stage']) byId(id).value='';
            byId('rc-closed').checked=false;
            renderCases();
        };
        byId('rc-urgent').onclick=()=>{
            byId('rc-clear').click();
            byId('rc-stage').value='0';
            renderCases();
        };
        function download(content,mime,extension) {
            const a=element('a','');
            a.href=URL.createObjectURL(new Blob([content],{type:mime}));
            a.download='incidents-'+new Date().toISOString().slice(0,10)+'.'+extension;
            a.click();
            setTimeout(()=>URL.revokeObjectURL(a.href),30000);
        }
        byId('rc-export').onclick=()=>download(JSON.stringify(cases,null,2),'application/json','json');
        byId('rc-csv').onclick=()=>download(ExportTools.incidentCSV(cases,window.RallyEvents?.current?.name),
            'text/csv;charset=utf-8','csv');
        render();
        const slider=byId('rc-time');
        byId('rc-return').onclick=restoreView;
        byId('rc-play').onclick=()=>{
            if(timer!==null) return pause();
            if (+slider.value>=end-begin) slider.value=0;
            let tick=performance.now();
            byId('rc-play').textContent='Pause';
            timer=setInterval(()=>{
                const now=performance.now();
                slider.value=+slider.value+(now-tick)*Number(byId('rc-speed').value);
                tick=now;
                draw();
                if (+slider.value>=end-begin) pause();
            },200);
        };
        slider.oninput=()=>{pause();draw()};
        byId('rc-home').onclick=()=>{pause();slider.value=0;draw()};
        byId('rc-jump').onchange=e=>{
            if(e.target.value==='') return;
            pause();slider.value=Number(e.target.value)-begin;draw();
            e.target.selectedIndex=0;
        };
        byId('rc-sync').onchange=()=>rebuild();
        byId('rc-pilot').onchange=()=>rebuild(true);
        refresh();
    }
    document.addEventListener('DOMContentLoaded',init);
    return {sample,record,refresh,pause,init,inspect,snapshot,restoreSignals,delivery};
})();
