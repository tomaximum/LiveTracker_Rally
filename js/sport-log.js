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
    function calculated(review,token) {
        const {engine,roadbook,results}=window.rrState;
        const record={
            kind:'calculation', version:APP_VERSION, roadbook:roadbook.name || 'Roadbook',
            settings:{...engine.config,accords:window.rrState.pilots.flatMap(({gpx})=>
                (gpx.passes || []).map(p=>({...p,pilotId:gpx.pilotId,pilot:gpx.name}))) },
            liveSources:window.rrState.pilots.filter(p=>p.gpx.liveId).map(({gpx})=>({
                pilotId:gpx.pilotId,name:gpx.name,capturedAt:gpx.capturedAt,points:gpx.trackPoints.length,
                start:gpx.trackPoints[0].time,end:gpx.trackPoints.at(-1).time
            })),
            rows:results.map(({rank,pilotId,name,grossTime,neutralizedTime,netTime,timePenalty,totalPenalties,score},i)=>({
                rank:rank ?? i+1,pilotId,name,grossTime,neutralizedTime,netTime,timePenalty,totalPenalties,score
            })),
            // Le détail de toutes les coupures reste disponible dans le calcul courant.
            review:review.map(({pilotId,name,reasons,gap})=>({pilotId,name,reasons,gap}))
        };
        latest=save(record,token);
    }
    function save(record,token) {
        const entry={...record,id:'sport-'+crypto.randomUUID(),date:new Date().toISOString()};
        RallyEvents.appendSport(entry,token).then(()=>{
            if(byId('sport-log').open) refresh();
        }).catch(showError);
        return entry.id;
    }
    function showError(error) {
        byId('sport-error').textContent='Journal indisponible · '+error.message;
    }
    const fields=[
        ['netTime','Net'],['timePenalty','Dépassement'],['totalPenalties','Pénalités'],['score','Score'],
        ['grossTime','Brut'],['neutralizedTime','Neutralisé']
    ];
    const format=value=>Number.isFinite(value)?value.toLocaleString('fr-FR',{maximumFractionDigits:3}):'—';
    const modeOf=entry=>modeNames[entry.settings.mode] || entry.settings.mode;
    const status=r=>!r?'Absent':r.reasons?'Hors classement':'Classé #'+r.rank;
    function settingsDiff(a,b) {
        const labels={maxTimeSeconds:'Référence (s)',referenceSource:'Source de la référence',
            maxGapSeconds:'Seuil de coupure (s)',speedLimit:'Limite (km/h)',speedCoef:'Coefficient de vitesse',
            earlyNeutralRate:'Coefficient d’avance',lateNeutralGrace:'Tolérance de retard (s)',
            corridorTolerance:'Couloir (m)',corridorCoef:'Coefficient hors couloir'};
        const changes=[];
        function add(label,x,y) {
            if(x!==y) changes.push(label+' · '+(x??'—')+' → '+(y??'—'));
        }
        add('Mode',modeOf(a),modeOf(b));
        const windowName=e=>e.settings.timeWindow==='strict'?'Stricte':'Historique';
        add('Ordre des waypoints',a.settings.order,b.settings.order);
        add('Fenêtre de sortie',windowName(a),windowName(b));
        add('Roadbook',a.roadbook,b.roadbook);
        add('Version',a.version,b.version);
        for(const [key,label] of Object.entries(labels)) add(label,a.settings[key],b.settings[key]);
        const x=a.settings.wptPenalties || {}, y=b.settings.wptPenalties || {};
        for(const key of new Set([...Object.keys(x),...Object.keys(y)]))
            add('Pénalité '+(key==='default'?'par défaut':key.toUpperCase())+' (s)',x[key],y[key]);
        return changes;
    }
    const hasIdentity=e=>e.rows.every(r=>r.pilotId) && e.review.every(r=>r.pilotId);
    function compare(a,b) {
        const legacy=!hasIdentity(a) || !hasIdentity(b);
        const index=e=>new Map([...e.rows,...e.review].map(r=>[legacy?r.name:r.pilotId,r]));
        const before=index(a),after=index(b);
        if(before.size!==a.rows.length+a.review.length || after.size!==b.rows.length+b.review.length)
            throw Error('Plusieurs pilotes ont le même nom dans un calcul.');
        const compatible=modeOf(a)===modeOf(b) && a.roadbook===b.roadbook;
        const rows=[];
        for(const id of new Set([...after.keys(),...before.keys()])) {
            const x=before.get(id),y=after.get(id);
            const renamed=!!x && !!y && x.name!==y.name;
            const name=renamed?x.name+' → '+y.name:(y??x).name;
            const changes=fields.filter(([k])=>x?.[k]!==y?.[k]);
            const changed=renamed || status(x)!==status(y) || changes.length>0 ||
                JSON.stringify(x?.reasons)!==JSON.stringify(y?.reasons);
            const delta=compatible && Number.isFinite(x?.score) && Number.isFinite(y?.score)?
                Math.round((y.score-x.score)*1000)/1000:null;
            rows.push({name,x,y,changed,changes,delta});
        }
        return {rows,compatible,legacy};
    }
    function download(a,b,rows) {
        const labels=['Identifiant pilote','Nom','Calcul','Date UTC','Mode','Roadbook','Statut','Rang',...fields.map(f=>f[1]+' (s)'),'Motifs'];
        const columns=(e,r)=>[r?.pilotId,r?.name,e.number,e.date,modeOf(e),e.roadbook,!r?'Absent':r.reasons?'Hors classement':'Classé',
            r?.rank,...fields.map(([key])=>r?.[key]),r?.reasons?.join(' / ')];
        const csv=[['Concurrent',...labels.map(l=>l+' A'),...labels.map(l=>l+' B'),'Écart score B − A (s)'],
            ...rows.map(({name,x,y,delta})=>[name,...columns(a,x),...columns(b,y),delta])];
        const cell=v=>Number.isFinite(v)?String(Math.round(v*1000)/1000).replace('.',','):ExportTools.csvText(v);
        const data='\ufeff'+csv.map(row=>row.map(cell).join(';')).join('\r\n')+'\r\n';
        const link=node('a','');
        link.download='Comparaison_'+a.number+'_'+b.number+'.csv';
        link.href=URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'}));
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    }
    function comparison(records) {
        const panel=byId('sport-compare'),from=byId('sport-from'),to=byId('sport-to');
        const entries=records.filter(e=>e.kind==='calculation').map((e,i)=>({...e,number:i+1}));
        panel.hidden=entries.length<2;
        if(panel.hidden) return;
        const follow=!to.value || (to.value===to.lastElementChild?.value && from.selectedIndex===to.selectedIndex-1);
        for(const selector of [from,to]) {
            const old=selector.value;
            selector.replaceChildren();
            for(const e of entries) selector.add(new Option('#'+e.number+' · '+modeOf(e)+' · '+
                e.date.slice(0,19).replace('T',' ')+' UTC',e.id));
            selector.value=old;
            if(follow || selector.selectedIndex<0) selector.selectedIndex=entries.length-(selector===to?1:2);
        }
        const filter=byId('sport-changes'),exporter=byId('sport-csv');
        function update() {
            const a=entries[from.selectedIndex],b=entries[to.selectedIndex];
            const summary=byId('sport-count'),list=byId('sport-diff'),settings=byId('sport-settings');
            list.replaceChildren();
            settings.replaceChildren();
            exporter.disabled=true;
            exporter.onclick=null;
            if(a===b) {
                summary.textContent='Choisissez deux calculs différents.';
                return;
            }
            let diff;
            try { diff=compare(a,b); }
            catch(err) {summary.textContent=err.message;return;}
            const {rows,compatible,legacy}=diff;
            settings.append(node('p',legacy?
                'Ancien calcul · Rapprochement par nom exact. Vérifiez les renommages et les noms réutilisés.':
                'Rapprochement par identifiant pilote · Les renommages sont suivis.'));
            if(!compatible) settings.append(node('p','Mode ou roadbook différent. Les scores sont présentés sans calcul d’écart.'));
            for(const change of settingsDiff(a,b)) settings.append(node('p',change));
            const total=rows.filter(r=>r.changed).length;
            summary.textContent=total+' / '+rows.length+' pilotes avec changement';
            exporter.disabled=!rows.length;
            exporter.onclick=()=>download(a,b,rows);
            for(const {name,x,y,changes,changed,delta} of rows) {
                if(filter.checked && !changed) continue;
                const line=node('article','');
                line.append(node('b',name+' · '+status(x)+' → '+status(y)));
                if(delta!==null && x.score!==y.score)
                    line.append(node('strong',delta===0?'Écart inférieur à 0,001 s':'Écart de score '+(delta>0?'+':'')+format(delta)+' s'));
                const values=node('div','');
                for(const [k,label] of filter.checked?changes:fields) {
                    if(x?.[k]==null && y?.[k]==null) continue;
                    values.append(node('span',label+' (s) '+format(x?.[k])+' → '+format(y?.[k])));
                }
                line.append(values);
                for(const [entry,r] of [[a,x],[b,y]]) if(r?.reasons)
                    line.append(node('p','#'+entry.number+' · '+r.reasons.join(' · ')));
                list.append(line);
            }
        }
        from.onchange=to.onchange=filter.onchange=update;
        panel.ontoggle=()=>{if(panel.open) update();};
        if(panel.open) update();
    }
    function render(records) {
        comparison(records);
        const list=byId('sport-list');
        const target=byId('sport-target');
        const selected=target.value;
        const selectedId=target.selectedOptions[0]?.dataset.pilotId;
        const pilots=window.rrState.pilots.map(p=>p.gpx);
        const currentNames=new Map(pilots.map(p=>[p.pilotId,p.name]));
        list.replaceChildren();
        const numbered=new Map();
        for(const entry of records) if(entry.kind==='calculation') numbered.set(entry.id,numbered.size+1);
        let previous=null;
        for(const entry of records) {
            const stamp=entry.date.slice(0,19).replace('T',' ')+' UTC';
            if(entry.kind==='note') {
                const row=node('article','');
                const ref=numbered.get(entry.calculation);
                const current=entry.pilotId && currentNames.get(entry.pilotId);
                const alias=current && current!==entry.pilot?' · Maintenant '+current:'';
                row.append(node('small',stamp+(ref?' · Calcul '+ref:'')+alias),
                    node('p',entry.author+' · '+(entry.pilot || 'Épreuve')+' — '+entry.reason));
                list.prepend(row);
                continue;
            }
            const item=node('details','');
            const mode=modeNames[entry.settings.mode] || entry.settings.mode;
            item.append(node('summary','Calcul '+numbered.get(entry.id)+' · '+stamp+' · '+mode+
                ' · '+entry.rows.length+' classés · '+entry.review.length+' à vérifier'));
            const prior=previous && previous.roadbook===entry.roadbook && modeOf(previous)===mode ? previous : null;
            previous=entry;
            // Construire les lignes d’un calcul seulement à sa première ouverture.
            item.ontoggle=()=>{
                if(!item.open) return;
                item.ontoggle=null;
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
                const key=prior && hasIdentity(prior) && hasIdentity(entry)?'pilotId':'name';
                const scores=new Map(prior?.rows.map(r=>[r[key],r]) || []);
                for(const r of entry.rows) {
                    const before=scores.get(r[key]);
                    const change=before && before.score!==r.score?' · score précédent '+format(before.score):'';
                    item.append(node('p','#'+r.rank+' '+r.name+' · net '+format(r.netTime)+' · dépassement '+format(r.timePenalty)+
                        ' · autres pénalités '+format(r.totalPenalties)+' · score '+format(r.score)+change));
                }
                for(const r of entry.review) item.append(node('p',r.name+' · '+r.reasons.join(' · ')));
                const settings=node('details','');
                settings.append(node('summary','Paramètres appliqués'),node('pre',JSON.stringify(entry.settings,null,2)));
                item.append(settings);
            };
            list.prepend(item);
        }
        if(!records.length) list.append(node('p','Aucun calcul enregistré.'));
        target.replaceChildren(new Option('Épreuve entière',''));
        for(const {name,pilotId} of pilots) {
            const option=new Option(name,name);
            if(pilotId) option.dataset.pilotId=pilotId;
            target.add(option);
            if(selectedId?pilotId===selectedId:name===selected) option.selected=true;
        }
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
                    pilotId:byId('sport-target').selectedOptions[0]?.dataset.pilotId,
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
