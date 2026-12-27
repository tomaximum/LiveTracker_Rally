'use strict';
// Les tableaux sont copiés à l'ouverture. La collecte peut continuer pendant la sélection.
window.LiveImport=(()=>{
    const get=id=>document.getElementById('li-'+id);
    const stamp=ts=>new Date(ts).toISOString().slice(0,19).replace('T',' ');
    function inspect(items,existing,from,to) {
        if(!(from<=to)) throw Error('La fin doit suivre le début de la plage UTC.');
        const rows=items.map(data=>{
            const id=String(data.id);
            const old=existing.find(p=>p.gpx.liveId===id);
            const label=[data.bib ? '#'+data.bib : '',data.name].filter(Boolean).join(' ');
            const name=old?.gpx.name || label.trim() || id;
            const source=data.history;
            const history=source.filter(p=>p.ts>=from && p.ts<=to);
            let error='',gap=0;
            if(data.source==='manual' || id.startsWith('manual_')) error='Position manuelle sans suivi GPS';
            else if(source.some(p=>!Number.isSafeInteger(p.ts)||Math.abs(p.ts)>8640000000000000)) error='Horodatage invalide';
            else if(history.length<2) error='Moins de deux relevés dans la plage';
            else {
                for(let i=0;i<history.length;i++){
                    const p=history[i];
                    if(!Number.isFinite(p.lat)||!Number.isFinite(p.lng)||Math.abs(p.lat)>90||Math.abs(p.lng)>180) {
                        error='Coordonnées invalides';
                        break;
                    }
                    if(!i) continue;
                    const delta=p.ts-history[i-1].ts;
                    if(delta<=0) {error='Heures identiques ou inversées';break;}
                    gap=Math.max(gap,delta/1000);
                }
            }
            return {id,name,old,history,gap,error};
        });
        for(const row of rows) {
            if(row.error) continue;
            if(rows.some(r=>r!==row && r.name===row.name) ||
               existing.some(p=>p!==row.old && p.gpx.name===row.name))
                row.error='Nom déjà utilisé · précisez le dossard dans le suivi';
        }
        return rows;
    }
    // La session porte les accords. Un extrait de trace ne les efface pas.
    function carryPasses(old,gpx) {
        const accords=[...(old.passes || []),...(old.suspendedPasses || [])];
        if(!accords.length) return;
        const points=gpx.trackPoints;
        gpx.passes=[];
        gpx.suspendedPasses=[];
        for(const a of accords) {
            const inside=a.time>=points[0].time && a.time<=points.at(-1).time;
            (inside?gpx.passes:gpx.suspendedPasses).push({...a});
        }
    }
    function warning(pilots) {
        const names=pilots.filter(p=>p.gpx.suspendedPasses?.length).map(p=>p.gpx.name);
        return names.length?' · Accords hors trace suspendus : '+names.join(', '):'';
    }
    function prepare(rows,existing,capturedAt) {
        const pilots=existing.slice();
        for(const row of rows) {
            if(row.error) throw Error(row.error);
            const {id,name,history,old}=row;
            const trackPoints=history.map((p,i)=>({id:i,lat:p.lat,lon:p.lng,time:p.ts,segmentStart:false}));
            ScoringEngine.validateTracks(trackPoints);
            const xml=ExportTools.historyXML(name,history);
            const item={gpx:{pilotId:old?.gpx.pilotId,name,trackPoints,_xml:xml,liveId:id,capturedAt}};
            if(old) {
                const index=pilots.indexOf(old);
                if(index<0) throw Error('Classement modifié. Rouvrez la sélection.');
                carryPasses(old.gpx,item.gpx);
                pilots[index]=item;
            } else pilots.push(item);
        }
        if(new Set(pilots.map(p=>p.gpx.name)).size!==pilots.length)
            throw Error('Nom déjà utilisé. Les traces précédentes sont conservées.');
        return pilots;
    }
    function open() {
        const rr=window.rrState;
        const capturedAt=new Date().toISOString();
        const items=Array.from(state.participants.values(),({data})=>({...data,history:(data.history||[]).slice()}));
        const routes=Array.from(state.loadedGpx.values());
        const selected=new Set(items.filter(d=>!rr.pilots.some(p=>p.gpx.liveId===String(d.id))).map(d=>String(d.id)));
        const picker=get('roadbook');
        picker.replaceChildren(new Option(rr.roadbook?'Conserver · '+rr.roadbook.name:'Choisir le roadbook plus tard',''));
        routes.forEach((g,i)=>picker.add(new Option(g.name,String(i))));
        get('stamp').textContent='Copie au '+stamp(capturedAt)+' UTC · la collecte continue.';
        get('from').value=get('to').value='';
        const limit=(id,fallback)=>{
            const field=get(id);
            if(!field.validity.valid) throw Error('Vérifiez les dates UTC.');
            return field.value ? Date.parse(field.value+'Z') : fallback;
        };
        let rows=[];
        function count() {
            const n=rows.filter(r=>!r.error && selected.has(r.id)).length;
            get('apply').disabled=!n && !picker.value;
            get('apply').textContent=n?'Copier '+n+' trace'+(n>1?'s':''):'Copier le roadbook';
        }
        function render() {
            get('error').textContent='';
            const list=get('rows');
            list.replaceChildren();
            try {
                rows=inspect(items,rr.pilots,limit('from',-Infinity),limit('to',Infinity));
            } catch(e) {
                get('error').textContent=e.message;
                rows=[];
                get('apply').disabled=true;
                return;
            }
            if(!rows.length) list.textContent='Aucun pilote dans le suivi direct.';
            for(const r of rows) {
                const label=document.createElement('label');
                const input=document.createElement('input');
                input.type='checkbox';
                input.disabled=!!r.error;
                input.checked=!r.error && selected.has(r.id);
                input.onchange=()=>{if(input.checked) selected.add(r.id);else selected.delete(r.id);count();};
                const text=document.createElement('span');
                text.textContent=r.name+(r.old?' · remplace la copie précédente':'');
                const info=document.createElement('small');
                info.textContent=r.error || (r.history.length+' points · intervalle maximal '+r.gap+' s');
                text.append(info);
                label.append(input,text);
                list.append(label);
            }
            count();
        }
        get('from').oninput=get('to').oninput=picker.onchange=render;
        get('none').onclick=()=>{selected.clear();render();};
        get('all').onclick=()=>{for(const r of rows) if(!r.error && !r.old) selected.add(r.id);render();};
        get('apply').onclick=()=>{
            try {
                if(window.RallyEvents?.pending.size) throw Error('Un fichier est en cours de lecture. Rouvrez la sélection après import.');
                const picked=rows.filter(r=>!r.error && selected.has(r.id));
                const route=picker.value ? routes[Number(picker.value)] : null;
                if(!picked.length && !route) return;
                const roadbook=route ? {...GPXParser.parse(route.xml),_xml:route.xml,name:route.name,fromLive:true} : rr.roadbook;
                const pilots=prepare(picked,rr.pilots,capturedAt);
                if(route && rr.roadbook && rr.roadbook._xml!==route.xml &&
                   !confirm('Remplacer le roadbook du classement par « '+route.name+' » ?')) return;
                if(route && rr.roadbook) {
                    if(rr.roadbook._xml===route.xml) {
                        roadbook.waypoints.forEach((w,i)=>w.hidden=!!rr.roadbook.waypoints[i]?.hidden);
                    } else {
                        if(pilots.some(p=>p.gpx.passes?.length || p.gpx.suspendedPasses?.length) &&
                           !confirm('Changer de roadbook effacera les accords de la session. Continuer ?')) return;
                        for(const {gpx} of pilots) { delete gpx.passes; delete gpx.suspendedPasses; }
                    }
                }
                rr.roadbook=roadbook;
                rr.pilots=pilots;
                invalidateResults();
                if(route) {
                    document.getElementById('status-roadbook').textContent=[roadbook.name,...roadbook.diagnostics].join(' · ');
                    rr.map?.renderRoadbook(roadbook.waypoints,roadbook.route);
                }
                document.getElementById('status-pilots').textContent=pilots.length+' traces · '+picked.length+' copiées du direct. Recalculer le classement.'+warning(pilots);
                get('dialog').close();
            } catch(e) {get('error').textContent=e.message;}
        };
        render();
        get('dialog').showModal();
    }
    document.addEventListener('DOMContentLoaded',()=>{
        get('open').onclick=open;
        get('dialog').addEventListener('close',()=>{
            for(const id of ['all','none','apply']) get(id).onclick=null;
            get('from').oninput=get('to').oninput=get('roadbook').onchange=null;
            get('rows').replaceChildren();
        });
    });
    return {inspect,prepare,open,carryPasses,warning};
})();
