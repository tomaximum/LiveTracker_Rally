'use strict';

window.RallyChecks = (() => {
    const get = id=>document.getElementById(id);
    function inspect(pilots,seconds) {
        const groups = new Map(), issues = [];
        for (const {gpx} of pilots) {
            const {name,trackPoints:points} = gpx;
            if (!points?.length) continue;
            const local=points.find(p=>p.localTime);
            if(local) issues.push({name,point:local,message:name+' · Heure sans fuseau au point '+(local.id+1)+
                ' · heure locale du navigateur appliquée, vérifier le décalage UTC.'});
            const key = [points.length,points[0].time,points.at(-1).time].join('/');
            const peers = groups.get(key) || [];
            const same = peers.find(peer=>points.every((p,i)=>{
                const q = peer.trackPoints[i];
                return p.time===q.time && p.lat===q.lat && p.lon===q.lon &&
                    !!p.segmentStart===!!q.segmentStart;
            }));
            if (same) issues.push({name,point:points[0],message:name+' · trace identique à '+same.name});
            else {
                peers.push(gpx);
                groups.set(key,peers);
            }
            let count=0, longest=0, point;
            for (let i=1;i<points.length;i++) {
                const delay=points[i].time-points[i-1].time;
                if (!points[i].segmentStart && !(seconds>0 && delay>seconds*1000)) continue;
                count++;
                if (delay>longest) { longest=delay; point=points[i-1]; }
            }
            if (count) issues.push({name,point,message:name+' · hors classement prévu · '+count+
                ' rupture(s) GPS · maximum '+longest/1000+' s'});
        }
        return issues;
    }
    function refresh() {
        window.updateRankingDesk?.();
        const panel=get('gpx-checks');
        if (!panel) return;
        const {roadbook,pilots}=window.rrState;
        panel.hidden=!roadbook && !pilots.length;
        const seconds=Number(get('rr-cfg-gap').value);
        const issues=[...(roadbook?.issues || []),...inspect(pilots,seconds)];
        const blocks=issues.filter(i=>i.blocking).length;
        const title='Contrôle GPX · '+(blocks ? blocks+' blocage(s) · ' : '')+
            (issues.length ? issues.length+' point(s) à vérifier' : 'aucune anomalie détectée');
        get('gpx-title').textContent=title;
        panel.dataset.level=blocks?'error':issues.length?'warning':'ok';
        if (blocks) panel.open=true;
        const list=get('gpx-list');
        list.replaceChildren();
        const lines=[title,roadbook?.name || 'Roadbook absent',pilots.length+' trace(s)',
            'Seuil GPS : '+(seconds>0 ? seconds+' s' : 'désactivé')+' · ruptures de segment toujours contrôlées'];
        get('gpx-info').textContent=lines.slice(1).join(' · ');
        for (const {message,blocking,name,point} of issues) {
            const row=document.createElement('p');
            row.textContent=(blocking?'Bloquant · ':'')+message;
            lines.push(row.textContent+(point?' · '+new Date(point.time).toISOString():''));
            if (point) {
                const button=document.createElement('button');
                button.type='button';
                button.textContent='Revoir';
                button.onclick=()=>{
                    document.body.classList.remove('sidebar-open');
                    window.RaceControl.inspect(name,point.time,message,button);
                    window.rrState.map?.map.setView([point.lat,point.lon],15,{animate:false});
                };
                row.append(' ',button);
            }
            list.append(row);
        }
        get('gpx-report').onclick=()=>download('controle-gpx.txt',lines.join('\n'),'text/plain;charset=utf-8');
        get('traces-open').hidden=!pilots.length;
    }
    function download(filename,data,type) {
        const a=document.createElement('a');
        a.download=filename;
        a.href=URL.createObjectURL(new Blob([data],{type}));
        a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }

    function inventory() {
        const dialog=get('traces-dialog');
        const search=get('traces-query');
        const filter=get('traces-filter');
        const list=get('traces-list');
        const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
        const stamp=t=>new Date(t).toISOString().slice(0,19).replace('T',' ');
        const action=(label,fn)=>{
            const button=document.createElement('button');
            button.type='button';
            button.textContent=label;
            button.onclick=fn;
            return button;
        };
        let previous, flagged;
        function render() {
            const rr=window.rrState;
            const query=normalize(search.value);
            const ranked=new Map(rr.results.map(r=>[r.name,r.rank]));
            if (previous!==rr.pilots) {
                previous=rr.pilots;
                flagged=new Map();
                for (const issue of inspect(rr.pilots,Number(get('rr-cfg-gap').value))) {
                    if (!flagged.has(issue.name)) flagged.set(issue.name,[]);
                    flagged.get(issue.name).push(issue);
                }
            }
            list.replaceChildren();
            for (const pilot of rr.pilots) {
                const {name,trackPoints:points,liveId,_xml}=pilot.gpx;
                const outside=!!rr.engine && !ranked.has(name);
                if (!normalize(name).includes(query) ||
                    (filter.value==='flag' && !flagged.has(name)) ||
                    (filter.value==='out' && !outside) ||
                    (filter.value==='live' && !liveId)) continue;
                const row=document.createElement('article');
                const heading=document.createElement('strong');
                heading.textContent=name;
                const status=document.createElement('div');
                status.textContent=(liveId?'Copie du direct':'Fichier GPX')+' · '+points.length+' pts · '+
                    (outside?'Hors classement':rr.engine?'Rang '+ranked.get(name):'À calculer');
                const interval=document.createElement('div');
                interval.textContent=stamp(points[0].time)+' → '+stamp(points.at(-1).time)+' UTC';
                row.append(heading,status,interval);
                for (const issue of flagged.get(name) || []) {
                    const warning=document.createElement('small');
                    warning.textContent=issue.message;
                    row.append(warning);
                }
                const controls=document.createElement('div');
                controls.className='rc-row';
                const replay=action('Revoir',()=>{
                    dialog.close();
                    document.body.classList.remove('sidebar-open');
                    const point=flagged.get(name)?.find(i=>i.point!==points[0])?.point || points[0];
                    window.RaceControl.inspect(name,point.time,'Trace pilote',get('traces-open'));
                    rr.map?.map.setView([point.lat,point.lon],15,{animate:false});
                });
                const save=action('Exporter GPX',()=>download(name.replace(/[\\/:*?"<>|]/g,'_')+'.gpx',_xml,'application/gpx+xml'));
                save.disabled=!_xml;
                const remove=action('Retirer',()=>{
                    if (window.RallyEvents?.pending.size) return alert('Attendez la fin de l’import.');
                    if (!rr.pilots.includes(pilot)) return render();
                    if (!confirm('Retirer « '+name+' » du classement et effacer les résultats affichés ? Le journal et le suivi direct seront conservés.')) return;
                    rr.pilots=rr.pilots.filter(p=>p!==pilot);
                    invalidateResults();
                    get('status-pilots').textContent=rr.pilots.length+' trace(s) · Recalculer le classement';
                    get('gpx-batch').hidden=true;
                    render();
                    if (!rr.pilots.length) dialog.close();
                    else search.focus();
                });
                controls.append(replay,save,remove);
                row.append(controls);
                list.append(row);
            }
            get('traces-count').textContent=list.childElementCount+' / '+rr.pilots.length+' traces';
        }
        search.value='';
        filter.value='all';
        search.oninput=filter.onchange=render;
        dialog.onclose=()=>{dialog.onclose=null; list.replaceChildren(); search.oninput=filter.onchange=null;};
        render();
        dialog.showModal();
        search.focus();
    }
    get('traces-open')?.addEventListener('click',inventory);
    document.getElementById('rr-cfg-gap')?.addEventListener('change',refresh);
    return {refresh,inspect};
})();
