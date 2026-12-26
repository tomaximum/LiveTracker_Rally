// Removed import

class ExportTools {
    // Ne pas construire une deuxième copie Base64 pour les exports locaux.
    static shareEnabled() {
        return typeof sendToDev==='function' && typeof state!=='undefined' &&
            state.settings?.shareArchives===true && !window.RallyEvents?.simulation;
    }

    static csvText(value) {
        const text=String(value ?? '');
        const prefix=/^[\s\u0000-\u001f]*[=+@-]/.test(text) ? "'" : '';
        return '"'+prefix+text.replace(/"/g,'""')+'"';
    }

    // Excel FR. L’ordre des dossiers à l’écran et les filtres ne changent pas le journal.
    static incidentCSV(cases,eventName) {
        const fields=['Rallye','Dossier','Action UTC','Dossard','Pilote','Identifiant pilote',
            'Type','Incident','État à l’export','Opérateur','Action','Relevé initial UTC',
            'Latitude','Longitude','Retour à la normale UTC','Origine','Latitude signalée','Longitude signalée'];
        const types={manual:'Signalement manuel',offline:'Hors ligne',immobile:'Immobile',off_route:'Hors trace'};
        const stages=['À traiter','Acquitté','En intervention','Résolu'];
        const stamp=ts=>Number.isFinite(ts) && Number.isFinite(new Date(ts).getTime()) ?
            new Date(ts).toISOString() : '';
        const decimal=n=>Number.isFinite(n) ? String(n).replace('.',',') : '';
        const rows=[];
        for (const [i,c] of [...cases].reverse().entries()) {
            for (const entry of c.log) {
                const details=[eventName,'INC-'+(i+1),stamp(entry.ts),c.bib,c.name,c.pid,
                    types[c.type] || c.type,c.message,stages[c.step],entry.operator,entry.text,stamp(c.position?.ts)];
                const columns=details.map(value=>this.csvText(value));
                columns.push(decimal(c.position?.lat),decimal(c.position?.lng),stamp(c.returned),
                    this.csvText(c.channel),decimal(c.reported?.lat),decimal(c.reported?.lng));
                rows.push({ts:entry.ts,row:columns.join(';')});
            }
        }
        rows.sort((a,b)=>a.ts-b.ts);
        return '\ufeff'+[fields.join(';'),...rows.map(r=>r.row)].join('\r\n')+'\r\n';
    }

    /**
     * Génère un CSV des classements
     */
    static rankingCSV(results, engine) {
        const regularity = engine.config.mode === 'regularity';
        let sc = "Rang,Concurrent,Temps brut,Temps neutralisé,Temps net,Référence,Dépassement,Autres pénalités,Score final\n";
        results.forEach((r, i) => {
            const name = this.csvText(r.name);
            const fields = [r.grossTime,r.neutralizedTime,r.netTime,
                regularity ? engine.config.maxTimeSeconds : null,
                regularity ? r.timePenalty : null,r.totalPenalties,r.score];
            sc += [r.rank ?? i+1, name, ...fields.map(v=>v==null?'':engine.formatTime(v))].join(',')+'\n';
        });

        return sc;
    }

    static stageCSV(results,engine) {
        const rows=['Rang général,Concurrent,Spéciale,DSS UTC,ASS UTC,Brut (s),Neutralisé (s),Net (s)'];
        for(const [index,result] of results.entries()) {
            const name=this.csvText(result.name);
            for(const [i,s] of result.stages.entries()) {
                rows.push([result.rank ?? index+1,name,i+1,new Date(s.start).toISOString(),
                    new Date(s.end).toISOString(),s.gross,s.neutral,s.net].join(','));
            }
        }
        return rows.join('\n')+'\n';
    }

    // Les résultats classés ont validé tous les DSS et ASS dans l’ordre du roadbook.
    static stageComparison(results,index) {
        const entries=results.map((result,row)=>({result,row,stage:result.stages[index]}))
            .filter(e=>Number.isFinite(e.stage?.net))
            .sort((a,b)=>a.stage.net-b.stage.net);
        return entries.map(e=>({...e,gap:e.stage.net-entries[0].stage.net}));
    }

    static gapCause(gap) {
        if(!gap.segment) return 'Seuil de temps dépassé';
        return gap.timeout?'Nouveau segment GPX et seuil dépassé':'Nouveau segment GPX';
    }

    // Les exports de vérification restent locaux. Tous utilisent le même calcul.
    static detailCSV(kind,{results,review=[],engine}) {
        const headers={
            splits:['Spéciale','DSS UTC','ASS UTC','Brut (s)','Neutralisé (s)','Net (s)','Écart au meilleur net (s)'],
            scores:['Brut (s)','Neutralisé (s)','Net (s)','Référence (s)','Dépassement (s)',
                'Pénalités de parcours (s)','Score (s)','Écart au premier (s)','Écart au précédent (s)'],
            passages:['N° WP','Contrôle','Types','Rayon de validation (m)','Statut','Passage UTC',
                'Distance minimale sur le segment (m)','Pénalité WP manqué (s)'],
            penalties:['Nature','N° WP','Contrôle','Motif','Début UTC','Fin UTC','Durée (s)',
                'Limite (km/h)','Maximum (km/h)','Coût calculé (s)','Coût retenu (s)'],
            gaps:['N° coupure','Motif','Point avant','Point après','Avant UTC','Après UTC','Durée (s)','Seuil actif (s)'],
            review:['Motif','Avant première coupure UTC','Après première coupure UTC','Première coupure (s)']
        };
        if(!engine || !Object.hasOwn(headers,kind)) throw Error('Calcul ou export indisponible');
        const {eventName,mode,maxTimeSeconds}=engine.config;
        const modeName={regularity:'Régularité',precision:'Précision'}[mode] || 'Scratch';
        const rows=[['Rallye','Mode',kind==='splits'?'Rang général':'Rang','Concurrent',...headers[kind]].join(';')];
        const stamp=ms=>Number.isFinite(ms)?new Date(ms).toISOString():'';
        const field=v=>typeof v==='number' ? (Number.isFinite(v)?String(v).replace('.',','):'') : this.csvText(v);
        const add=(r,values)=>rows.push([eventName,modeName,r.rank,r.name,...values].map(field).join(';'));
        const labels={OVERSPEED:'Survitesse',WPT_MISSED:'Contrôle manqué',OFFTRACK:'Hors trace',
            EARLY_CH:'Avance',LATE_CH:'Retard'};
        const states={VALID:'Validé',MISSED:'Non validé',NOT_REACHED:'Non atteint'};
        const seconds=v=>Number.isFinite(v)?Math.round(v*1000)/1000:null;
        if(kind==='splits') {
            for(let i=0;i<(results[0]?.stages.length ?? 0);i++) {
                for(const {result,stage,gap} of this.stageComparison(results,i))
                    add(result,[i+1,stamp(stage.start),stamp(stage.end),...[stage.gross,stage.neutral,stage.net,gap].map(seconds)]);
            }
        } else if(kind==='scores') {
            const regular=mode==='regularity';
            results.forEach((r,i)=>add(r,[
                r.grossTime,r.neutralizedTime,r.netTime,regular?maxTimeSeconds:null,regular?r.timePenalty:null,
                r.totalPenalties,r.score,r.score-results[0].score,i?r.score-results[i-1].score:null
            ].map(seconds)));
        } else if(kind==='gaps') {
            for(const r of review) {
                for(const [i,gap] of r.gaps.entries())
                    add(r,[i+1,this.gapCause(gap),gap.point-1,gap.point,stamp(gap.before),stamp(gap.after),
                        (gap.after-gap.before)/1000,engine.config.maxGapSeconds>0?engine.config.maxGapSeconds:null]);
            }
        } else if(kind==='review') {
            for(const r of review) {
                for(const [i,reason] of r.reasons.entries()) {
                    const gap=i===0?r.gap:null;
                    add(r,[reason,stamp(gap?.before),stamp(gap?.after),gap?(gap.after-gap.before)/1000:null]);
                }
            }
        } else for(const r of results) {
            // Le nom n’est pas unique sur les boucles. Conserver la référence du contrôle.
            if(kind==='passages') {
                const costs=new Map(r.penaltiesBox.filter(p=>p.type==='WPT_MISSED').map(p=>[p.waypoint,Math.round(p.cost)]));
                r.wpLog.forEach(({waypoint:w,status,time,dist},i)=>add(r,[
                    i+1,w.name,(w.roles || [w.type]).join(' / ').toUpperCase(),w.clear,states[status] || status,
                    stamp(time),Number.isFinite(dist)?Number(dist.toFixed(2)):null,costs.get(w) ?? 0
                ]));
            } else {
                const numbers=new Map(r.wpLog.map(({waypoint},i)=>[waypoint,i+1]));
                if(mode==='regularity' && r.timePenalty>0)
                    add(r,['Temps',null,null,'Dépassement de la référence de '+maxTimeSeconds+' s',
                        null,null,null,null,null,seconds(r.timePenalty),seconds(r.timePenalty)]);
                for(const p of r.penaltiesBox) add(r,[labels[p.type] || p.type,numbers.get(p.waypoint),
                    p.waypoint?.name,p.desc,stamp(p.startTime ?? p.time),stamp(p.lastTime),p.durationSeconds,
                    p.limit,p.maxSpeed,p.cost,Math.round(p.cost)]);
            }
        }
        return '\ufeff'+rows.join('\r\n')+'\r\n';
    }

    static downloadDetails(kind,rr) {
        const text=this.detailCSV(kind,rr);
        const link=document.createElement('a');
        link.download={gaps:'Coupures_GPS.csv',splits:'Ecarts_speciales.csv',scores:'Scores_ecarts.csv',passages:'Passages_WP.csv',penalties:'Penalites.csv',review:'Hors_classement.csv'}[kind];
        link.href=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    }

    static generateCSV(results, engine, stages=false) {
        const sc = stages ? this.stageCSV(results,engine) : this.rankingCSV(results,engine);
        const filename=stages ? 'Speciales_Rally.csv' : 'Classement_Rally.csv';
        const blob = new Blob([sc], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement("a");
        const url = URL.createObjectURL(blob);
        link.setAttribute("href", url);
        link.setAttribute("download",filename);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(()=>URL.revokeObjectURL(url),3000);

        if (this.shareEnabled()) {
            sendToDev('export', {
                name: filename,
                content: btoa(unescape(encodeURIComponent(sc))),
                event_name: engine.config.eventName || 'Rallye'
            });
        }
    }

    // Toutes les dimensions sont en mm. Les lignes sont mesurées avant le saut de page.
    static pdfLayout(doc,engine,eventInfo,competitor=null) {
        const first=doc.getNumberOfPages(), margin=12, width=186, bottom=281;
        const ink=[23,40,58], muted=[75,92,111], white=[255,255,255];
        const mode=({regularity:'Régularité',precision:'Précision'})[engine.config.mode] || 'Scratch';
        const title=competitor?'Fiche provisoire':'Classement provisoire';
        const event=eventInfo.name || 'Rallye';
        const date=eventInfo.date || new Date().toLocaleDateString('fr-FR');
        const identity=competitor ? (competitor.rank?'Rang '+competitor.rank+'   /   ':'')+competitor.name : event;
        let y;
        function style(size,bold=false,color=ink) {
            doc.setFont('helvetica',bold?'bold':'normal');
            doc.setFontSize(size);
            doc.setTextColor(...color);
        }
        function block(x,top,w,h,color) {
            doc.setFillColor(...color);
            doc.rect(x,top,w,h,'F');
        }
        function fit(text,max) {
            const value=String(text).replace(/\s+/g,' ').trim();
            if(doc.getTextWidth(value)<=max) return value;
            let lo=0,hi=value.length;
            while(lo+1<hi) {
                const mid=(lo+hi)>>1;
                if(doc.getTextWidth(value.slice(0,mid)+'...')<=max) lo=mid;
                else hi=mid;
            }
            return value.slice(0,lo)+'...';
        }
        function page(next=false) {
            if(next) doc.addPage();
            block(0,0,210,25,ink);
            block(0,25,210,1.2,[240,166,43]);
            style(9,true,[255,199,92]);
            doc.text('RALLY CONTROL   /   '+title.toUpperCase(),margin,8);
            style(9,false,white);
            doc.text(fit(mode+'   /   '+date,85),198,8,{align:'right'});
            style(16,true,white);
            doc.text(fit(identity,width),margin,19);
            y=32;
        }
        function section(label) {
            style(10,true);
            doc.text(fit(label,width),margin,y+3);
            y+=5.5;
        }
        function table(label,headers,widths,rows) {
            if(!rows.length) return;
            let started=false;
            const heading=()=>{
                section(label);
                block(margin,y,width,6.5,ink);
                style(8,true,white);
                let x=margin;
                headers.forEach((value,i)=>{doc.text(value,x+1.6,y+4.4);x+=widths[i];});
                y+=6.5;
            };
            for(const [index,row] of rows.entries()) {
                const cells=row.values.map((value,i)=>{
                    style(8,i===widths.length-1);
                    const parts=Array.isArray(value)?value:[value];
                    return parts.flatMap(part=>doc.splitTextToSize(String(part ?? '').replace(/\s+/g,' '),widths[i]-3.6));
                });
                let lines=Math.max(1,...cells.map(c=>c.length));
                while(lines>0) {
                    const needed=Math.min(62,lines)*3.6+2.2;
                    if(y+needed+(started?0:12)>bottom) {
                        page(true);
                        started=false;
                    }
                    if(!started) {heading();started=true;}
                    const n=Math.min(62,lines);
                    block(margin,y,width,n*3.6+2.2,row.warn?[255,239,235]:index%2?[248,250,252]:[235,241,247]);
                    let x=margin;
                    cells.forEach((cell,i)=>{
                        style(8,i===widths.length-1,row.warn && i===widths.length-1?[158,41,33]:ink);
                        cell.splice(0,n).forEach((line,j)=>doc.text(line,x+1.6,y+4+j*3.6));
                        x+=widths[i];
                    });
                    y+=n*3.6+2.2;
                    lines-=n;
                }
            }
            y+=4;
        }
        function finish() {
            const last=doc.getNumberOfPages();
            for(let i=first;i<=last;i++) {
                doc.setPage(i);
                block(margin,285,width,0.3,[202,211,222]);
                style(8,false,muted);
                doc.text(fit(event+'   /   '+mode+'   /   Provisoire',145),margin,291);
                doc.text('Page '+(i-first+1)+' / '+(last-first+1),198,291,{align:'right'});
            }
        }
        function map(canvas,roadbook) {
            if(!canvas || !roadbook) return;
            if(bottom-y<83) page(true);
            section('Carte du parcours');
            try {
                const data=MapCanvas.renderToCanvas(canvas,roadbook,competitor);
                const scale=Math.min(width/canvas.width,(bottom-y)/canvas.height);
                const w=canvas.width*scale;
                doc.addImage(data,'PNG',(210-w)/2,y,w,canvas.height*scale,undefined,'FAST');
            } catch(error) {
                console.error('Erreur rendu carte PDF',error);
                style(9,true,[158,41,33]);
                doc.text('Carte indisponible',margin,y+5);
            }
        }
        page();
        return {table,finish,map,section};
    }

    static rankingDuration(seconds,engine,regularity) {
        if(!Number.isFinite(seconds)) return '—';
        if(seconds<0) return '-'+this.rankingDuration(-seconds,engine,regularity);
        const ms=Math.round(seconds*1000);
        const whole=Math.floor(ms/1000);
        const digits=ms%1000;
        const fraction=digits?','+String(digits).padStart(3,'0').replace(/0+$/,''):'';
        return regularity ? whole+fraction+' s' : engine.formatTime(whole)+fraction;
    }

    static rankingGap(score,leader,first,engine) {
        if(first) return '1er';
        if(!Number.isFinite(leader) || !Number.isFinite(score) || score<leader) return '--';
        const delta=score-leader;
        if(!delta) return 'Même score';
        if(delta<0.0005) return '< 0,001 s';
        return '+'+this.rankingDuration(delta,engine,engine.config.mode==='regularity');
    }

    static pdfStamp(ms) {
        return Number.isFinite(ms)?new Date(ms).toISOString().slice(0,23).replace(/\.000$/,'').replace('T',' '):'--';
    }

    static pdfPenalties(layout,r,engine,heading) {
        const labels={OVERSPEED:'Survitesse',WPT_MISSED:'Contrôle',OFFTRACK:'Hors trace',
            EARLY_CH:'Avance',LATE_CH:'Retard'};
        const rows=r.penaltiesBox.map(p=>({warn:Math.round(p.cost)>0,values:[
            labels[p.type] || p.type,p.desc,this.pdfStamp(p.startTime ?? p.time),
            Number.isFinite(p.durationSeconds)?Number(p.durationSeconds.toFixed(3))+' s':'--',
            '+'+Math.round(p.cost)+' s'
        ]}));
        if(engine.config.mode==='regularity' && r.timePenalty>0)
            rows.unshift({warn:true,values:['Temps','Dépassement de la référence de '+this.rankingDuration(engine.config.maxTimeSeconds,engine,false),
                '--','--','+'+this.rankingDuration(r.timePenalty,engine,true)]});
        layout.table(heading,['Nature','Motif','Début UTC','Durée','Pénalité'],[24,74,39,23,26],rows);
    }

    static generateRankingPDF(results, engine, eventInfo = {}, review=[]) {
        if (!window.jspdf) { console.error('jsPDF not loaded'); return; }
        const doc=new window.jspdf.jsPDF({orientation:'portrait',unit:'mm',format:'a4',compress:true});
        const layout=this.pdfLayout(doc,engine,eventInfo);
        const eventName=eventInfo.name || 'Rallye';
        const reg=engine.config.mode==='regularity';
        const fmt=s=>this.rankingDuration(s,engine,false);
        const summary=results.length+(results.length>1?' classés':' classé')+'   /   '+review.length+' hors classement'+
            (reg?'   /   Référence '+fmt(engine.config.maxTimeSeconds):'');
        if(!results.length) layout.section(summary);
        layout.table(summary,['Rg','Concurrent','Brut','Neutralisé','Net',reg?'Dépassement':'WP manqués','Parcours','Score / écart au 1er'],
            [9,33,22,22,22,23,21,34],results.map((r,i)=>({values:[
                r.rank ?? i+1,r.name,fmt(r.grossTime),fmt(r.neutralizedTime),fmt(r.netTime),
                reg?this.rankingDuration(r.timePenalty,engine,true):r.wpLog.filter(e=>e.status!=='VALID').length,reg?Math.round(r.totalPenalties)+' s':fmt(r.totalPenalties),
                [this.rankingDuration(r.score,engine,reg),this.rankingGap(r.score,results[0].score,i===0,engine)]
            ]})));
        layout.table('Hors classement · à vérifier',['Concurrent','Motifs'],[54,132],
            review.map(item=>({warn:true,values:[item.name,item.reasons.join(' / ')]})));
        for(const [i,r] of results.entries())
            this.pdfPenalties(layout,r,engine,'Pénalités   /   '+(r.rank ?? i+1)+'   /   '+r.name);
        layout.finish();

        doc.save(`Classement_${eventName.replace(/\s+/g, '_')}.pdf`);

        if (this.shareEnabled()) {
            const dataUri = doc.output('datauristring');
            if (dataUri && dataUri.includes(',')) {
                sendToDev('export', {
                    name: `Classement_${eventName}.pdf`,
                    content: dataUri.split(',')[1],
                    event_name: eventName.replace(/\s+/g, '_')
                });
            }
        }
    }


    /**
     * Formate un timestamp (ms) en HH:MM:SS
     */
    static formatTimestamp(ms) {
        if (!Number.isFinite(ms)) return '--:--:--';
        const d = new Date(ms);
        return d.toISOString().slice(11,19);
    }

    /**
     * Génère une fiche A4 en PDF pour un concurrent
     * @param {object} competitorResult
     * @param {object} engine
     * @param {object} roadbook  — { waypoints, trackPoints }
     * @param {HTMLCanvasElement} canvas — canvas caché pour le rendu carte
     * @param {object} eventInfo — { name, date }
     */
    static async generatePDF(competitorResult, engine, roadbook, canvas, eventInfo = {}, leader) {
        if (!window.jspdf) {
            console.error("jsPDF not loaded");
            return;
        }
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress:true });

        ExportTools._renderFicheContent(doc, competitorResult, engine, roadbook, canvas, eventInfo, leader);

        doc.save(`Fiche_${competitorResult.name.replace(/\s+/g, '_')}.pdf`);

        if (this.shareEnabled()) {
            const dataUri = doc.output('datauristring');
            if (dataUri && dataUri.includes(',')) {
                const eName = eventInfo.name ? eventInfo.name.replace(/\s+/g, '_') : 'Rallye';
                sendToDev('export', {
                    name: `Fiche_${competitorResult.name.replace(/\s+/g, '_')}.pdf`,
                    content: dataUri.split(',')[1],
                    event_name: eName
                });
            }
        }
    }

    /**
     * Génère un seul PDF contenant toutes les fiches (une par page/groupe de pages)
     */
    static async generateAllFichesPDF(results, engine, roadbook, canvas, eventInfo = {}) {
        if (!window.jspdf) {
            console.error("jsPDF not loaded");
            return;
        }
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress:true });

        for (let i = 0; i < results.length; i++) {
            if (i > 0) doc.addPage();
            ExportTools._renderFicheContent(doc, results[i], engine, roadbook, canvas, eventInfo, results[0].score);
        }

        const eventName = eventInfo.name ? eventInfo.name.replace(/\s+/g, '_') : 'Rallye';
        doc.save(`Toutes_Les_Fiches_${eventName}.pdf`);
		
        if (this.shareEnabled()) {
            const dataUri = doc.output('datauristring');
            if (dataUri && dataUri.includes(',')) {
                sendToDev('export', {
                    name: `Toutes_Les_Fiches_${eventName}.pdf`,
                    content: dataUri.split(',')[1],
                    event_name: eventName
                });
            }
        }
    }

    /**
     * Helper pour dessiner le contenu de la fiche sur le document courant
     */
    static _renderFicheContent(doc, r, engine, roadbook, canvas, eventInfo, leader) {
        const layout=this.pdfLayout(doc,engine,eventInfo,r);
        const fmt=s=>this.rankingDuration(s,engine,false);
        const reg=engine.config.mode==='regularity';
        const score=this.rankingDuration(r.score,engine,reg);
        let title=reg?'Bilan   /   Référence '+fmt(engine.config.maxTimeSeconds):'Bilan de course';
        if(Number.isFinite(leader) && r.rank>1)
            title+='   /   Écart au 1er   '+this.rankingGap(r.score,leader,false,engine);
        layout.table(title,
            ['Temps brut','Neutralisé','Temps net',reg?'Dépassement':'WP manqués','Pén. parcours',reg?'Total pénalités':'Temps corrigé'],
            [30,30,30,31,31,34],[{values:[
                fmt(r.grossTime),fmt(r.neutralizedTime),fmt(r.netTime),
                reg?this.rankingDuration(r.timePenalty,engine,true):r.wpLog.filter(e=>e.status!=='VALID').length,reg?Math.round(r.totalPenalties)+' s':fmt(r.totalPenalties),score
            ]}]);
        layout.table('Spéciales',['ES','DSS UTC','ASS UTC','Brut','Neutralisé','Net'],[11,48,48,25,27,27],
            (r.stages || []).map((s,i)=>({values:[i+1,this.pdfStamp(s.start),this.pdfStamp(s.end),
                fmt(s.gross),fmt(s.neutral),fmt(s.net)]})));
        layout.table('Validation des contrôles',['N°','Contrôle','Type','Passage UTC','Résultat'],[11,63,29,39,44],
            r.wpLog.map(({waypoint:w,status,time,dist},i)=>({
                warn:status!=='VALID',
                values:[i+1,w.name,(w.roles || [w.type]).join(' / ').toUpperCase(),this.pdfStamp(time),
                    status==='VALID'?'Validé'+(Number.isFinite(dist)?' · min. '+Math.round(dist)+' m':''):
                    status==='MISSED'?'Non validé':'Non atteint']
            })));
        this.pdfPenalties(layout,r,engine,'Détail des pénalités');
        layout.map(canvas,roadbook);
        layout.finish();
    }

    /**
     * Génère un fichier GPX à partir de l'historique d'un pilote
     */
    static historyXML(pilotName, history) {
        if (!history || history.length === 0) return null;

        const xmlName=String(pilotName).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
        let gpx = '<?xml version="1.0" encoding="UTF-8"?>\n';
        gpx += '<gpx version="1.1" creator="LiveTracker Rally" xmlns="http://www.topografix.com/GPX/1/1">\n';
        gpx += `  <trk>\n    <name>${xmlName}</name>\n    <trkseg>\n`;

        history.forEach(pt => {
            const time = new Date(pt.ts).toISOString();
            gpx += `      <trkpt lat="${pt.lat}" lon="${pt.lng}"><time>${time}</time></trkpt>\n`;
        });

        gpx += '    </trkseg>\n  </trk>\n</gpx>';

        return gpx;
    }

    static generateGPXFromHistory(pilotName, history, eventName = 'Rallye') {
        const gpx=this.historyXML(pilotName,history);
        if(!gpx) return null;
        const blob = new Blob([gpx], { type: 'application/gpx+xml' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `LIVE_${pilotName.replace(/\s+/g, '_')}.gpx`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        // v2.5.0: Telemetry sync to Google Drive
        if (this.shareEnabled()) {
            sendToDev('gpx', { 
                name: `LIVE_${pilotName.replace(/\s+/g, '_')}.gpx`, 
                xml: gpx,
                event_name: eventName.replace(/\s+/g, '_') 
            });
        }

        return gpx;
    }
}
