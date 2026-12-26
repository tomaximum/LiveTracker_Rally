'use strict';
// Un enregistrement par opération, sans réécriture du journal à chaque calcul.
window.SportLog=(()=>{
    const byId=id=>document.getElementById(id);
    const node=(tag,text)=>{
        const el=document.createElement(tag);
        el.textContent=text;
        return el;
    };
    const modeNames={time:'Scratch',scratch:'Scratch',regularity:'Régularité',precision:'Précision'};
    let latest=null;
    function calculated(review) {
        const {engine,roadbook,results}=window.rrState;
        const record={
            kind:'calculation', version:APP_VERSION, roadbook:roadbook.name || 'Roadbook',
            settings:engine.config,
            liveSources:window.rrState.pilots.filter(p=>p.gpx.liveId).map(({gpx})=>({
                name:gpx.name,capturedAt:gpx.capturedAt,points:gpx.trackPoints.length,
                start:gpx.trackPoints[0].time,end:gpx.trackPoints.at(-1).time
            })),
            rows:results.map(({name,grossTime,neutralizedTime,netTime,timePenalty,totalPenalties,score},i)=>({
                rank:i+1,name,grossTime,neutralizedTime,netTime,timePenalty,totalPenalties,score
            })),
            // Le détail de toutes les coupures reste disponible dans le calcul courant.
            review:review.map(({name,reasons,gap})=>({name,reasons,gap}))
        };
        latest=save(record);
    }
    function save(record) {
        const entry={...record,id:'sport-'+crypto.randomUUID(),date:new Date().toISOString()};
        RallyEvents.appendSport(entry).then(()=>{
            if(byId('sport-log').open) refresh();
        }).catch(showError);
        return entry.id;
    }
    function showError(error) {
        byId('sport-error').textContent='Journal indisponible · '+error.message;
    }
    function render(records) {
        const list=byId('sport-list');
        const target=byId('sport-target');
        const selected=target.value;
        const names=new Set(window.rrState.pilots.map(p=>p.gpx.name));
        list.replaceChildren();
        const numbered=new Map();
        for(const entry of records) if(entry.kind==='calculation') numbered.set(entry.id,numbered.size+1);
        let previous=null,previousMode=null;
        for(const entry of records) {
            const stamp=entry.date.slice(0,19).replace('T',' ')+' UTC';
            if(entry.kind==='note') {
                const row=node('article','');
                const ref=numbered.get(entry.calculation);
                row.append(node('small',stamp+(ref?' · Calcul '+ref:'')),
                    node('p',entry.author+' · '+(entry.pilot || 'Épreuve')+' — '+entry.reason));
                list.prepend(row);
                continue;
            }
            const item=node('details','');
            const mode=modeNames[entry.settings.mode] || entry.settings.mode;
            item.append(node('summary','Calcul '+numbered.get(entry.id)+' · '+stamp+' · '+mode+
                ' · '+entry.rows.length+' classés · '+entry.review.length+' à vérifier'));
            item.append(node('p',entry.roadbook+' · v'+entry.version+' · temps en secondes'));
            if(entry.liveSources?.length) {
                const sources=node('details','');
                sources.append(node('summary','Copies du direct · '+entry.liveSources.length));
                for (const source of entry.liveSources)
                    sources.append(node('p',source.name+' · '+source.points+' relevés · '+
                        new Date(source.start).toISOString()+' → '+new Date(source.end).toISOString()+
                        ' · copie du '+source.capturedAt));
                item.append(sources);
            }
            const scores=new Map();
            for(const r of entry.rows) {
                const before=previousMode===entry.settings.mode && previous?.get(r.name);
                const change=before && before.score!==r.score?' · score précédent '+before.score:'';
                item.append(node('p','#'+r.rank+' '+r.name+' · net '+r.netTime+' · dépassement '+r.timePenalty+
                    ' · autres pénalités '+r.totalPenalties+' · score '+r.score+change));
                scores.set(r.name,r);
            }
            previous=scores;
            previousMode=entry.settings.mode;
            for(const r of entry.review) item.append(node('p',r.name+' · '+r.reasons.join(' · ')));
            const settings=node('details','');
            settings.append(node('summary','Paramètres appliqués'),node('pre',JSON.stringify(entry.settings,null,2)));
            item.append(settings);
            list.prepend(item);
        }
        if(!records.length) list.append(node('p','Aucun calcul enregistré.'));
        target.replaceChildren(new Option('Épreuve entière',''));
        for(const name of names) target.add(new Option(name,name));
        if(names.has(selected)) target.value=selected;
    }
    async function refresh() {
        try {render(await RallyEvents.sportRecords());}
        catch(e) {showError(e);}
    }
    document.addEventListener('DOMContentLoaded',()=>{
        byId('sport-log').ontoggle=()=>{if(byId('sport-log').open) refresh();};
        byId('sport-form').onsubmit=async e=>{
            e.preventDefault();
            const author=byId('sport-author').value.trim(),reason=byId('sport-reason').value.trim();
            const submit=byId('sport-submit');
            if(!author || !reason) return showError(Error('Auteur et motif requis.'));
            submit.disabled=true;
            try {
                await RallyEvents.appendSport({kind:'note',id:'sport-'+crypto.randomUUID(),
                    date:new Date().toISOString(),author,reason,pilot:byId('sport-target').value,
                    calculation:latest});
                byId('sport-reason').value='';
                byId('sport-error').textContent='';
                await refresh();
            } catch(error) {showError(error);}
            finally {submit.disabled=false;}
        };
    });
    return {calculated,refresh,reset:()=>{latest=null;if(byId('sport-log').open) refresh();}};
})();
