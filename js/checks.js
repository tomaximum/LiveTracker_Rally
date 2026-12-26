'use strict';

window.RallyChecks = (() => {
    const get = id=>document.getElementById(id);
    function inspect(pilots,seconds) {
        const groups = new Map(), issues = [];
        for (const {gpx} of pilots) {
            const {name,trackPoints:points} = gpx;
            if (!points?.length) continue;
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
        get('gpx-report').onclick=()=>{
            const a=document.createElement('a');
            a.download='controle-gpx.txt';
            a.href=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/plain;charset=utf-8'}));
            a.click();
            setTimeout(()=>URL.revokeObjectURL(a.href),30000);
        };
    }
    document.getElementById('rr-cfg-gap')?.addEventListener('change',refresh);
    return {refresh,inspect};
})();
