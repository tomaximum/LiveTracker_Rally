// Removed import

class ExportTools {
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
            sc += [i+1, name, ...fields.map(v=>v==null?'':engine.formatTime(v))].join(',')+'\n';
        });

        return sc;
    }

    static stageCSV(results,engine) {
        const rows=['Rang général,Concurrent,Spéciale,DSS UTC,ASS UTC,Brut (s),Neutralisé (s),Net (s)'];
        for(const [index,result] of results.entries()) {
            const name=this.csvText(result.name);
            for(const [i,s] of result.stages.entries()) {
                rows.push([index+1,name,i+1,new Date(s.start).toISOString(),
                    new Date(s.end).toISOString(),s.gross,s.neutral,s.net].join(','));
            }
        }
        return rows.join('\n')+'\n';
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

        if (typeof sendToDev === 'function') {
            sendToDev('export', {
                name: filename,
                content: btoa(unescape(encodeURIComponent(sc))),
                event_name: engine.config.eventName || 'Rallye'
            });
        }
    }

    /**
     * Génère un PDF du classement général
     * @param {Array}  results    — tableau trié par score
     * @param {object} engine
     * @param {object} eventInfo  — { name, date }
     */
    static generateRankingPDF(results, engine, eventInfo = {}) {
        if (!window.jspdf) { console.error('jsPDF not loaded'); return; }
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

        const pageW = 210;
        const margin = 12;
        const colW = pageW - margin * 2;
        const eventName = eventInfo.name || 'Rallye';
        const eventDate = eventInfo.date || new Date().toLocaleDateString('fr-FR');

        // ── En-tête ──────────────────────────────────────────────────
        doc.setFillColor(30, 30, 60);
        doc.rect(0, 0, pageW, 30, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont(undefined, 'bold');
        doc.setFontSize(20);
        doc.text('Classement provisoire', pageW / 2, 13, { align: 'center' });
        doc.setFontSize(12);
        doc.setFont(undefined, 'normal');
        doc.text(`${eventName}  —  ${eventDate}`, pageW / 2, 23, { align: 'center' });

        doc.setTextColor(0, 0, 0);
        let y = 36;

        // ── Tableau des résultats ─────────────────────────────────────
        const isRegul = engine.config.mode === 'regularity';
        const cols = [8, 20, 70, 110, 135, 158]; // offsets x depuis margin
        const headers = isRegul
            ? ['Rg', 'Concurrent', 'Tps Brut', 'Pén. Temps', 'Autres Pén.', 'Total Pén.']
            : ['Rg', 'Concurrent', 'Tps Brut', 'Neutral.', 'Pénalités', 'Tps Corrigé'];

        doc.setFillColor(30, 30, 60);
        doc.rect(margin, y, colW, 7, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont(undefined, 'bold');
        doc.setFontSize(9);
        headers.forEach((h, i) => doc.text(h, margin + cols[i] + 1, y + 5));
        y += 7;

        results.forEach((r, i) => {
            // Fond alterné
            doc.setFillColor(i % 2 === 0 ? 245 : 255, i % 2 === 0 ? 247 : 255, i % 2 === 0 ? 250 : 255);
            doc.rect(margin, y, colW, 7, 'F');

            // Médaille podium
            doc.setFont(undefined, i < 3 ? 'bold' : 'normal');
            doc.setFontSize(9);
            doc.setTextColor(0, 0, 0);

            doc.text(String(i + 1), margin + cols[0] + 1, y + 5);
            doc.text(r.name, margin + cols[1] + 1, y + 5);
            doc.text(engine.formatTime(r.grossTime), margin + cols[2] + 1, y + 5);

            if (isRegul) {
                // Régularité : Secondes
                doc.text(`${Math.round(r.timePenalty)} s`, margin + cols[3] + 1, y + 5);
                doc.text(`${Math.round(r.totalPenalties)} s`, margin + cols[4] + 1, y + 5);
                doc.setFont(undefined, 'bold');
                doc.text(`${Math.round(r.score)} s`, margin + cols[5] + 1, y + 5);
            } else {
                // Time Attack : HMS
                doc.text(`-${engine.formatTime(r.neutralizedTime)}`, margin + cols[3] + 1, y + 5);
                const penStr = `+${engine.formatTime(r.totalPenalties)}`;
                if (r.totalPenalties > 0) doc.setTextColor(180, 0, 0);
                doc.text(penStr, margin + cols[4] + 1, y + 5);
                doc.setTextColor(0, 0, 0);
                doc.setFont(undefined, 'bold');
                doc.text(engine.formatTime(r.score), margin + cols[5] + 1, y + 5);
            }
            doc.setFont(undefined, 'normal');

            y += 7;
            if (y > 272) { doc.addPage(); y = 15; }
        });

        y += 8;

        // ── Détail des pénalités par concurrent ───────────────────────
        const withPenalties = results.filter(r => r.penaltiesBox && r.penaltiesBox.length > 0);
        if (withPenalties.length > 0) {
            if (y > 230) { doc.addPage(); y = 15; }

            doc.setFont(undefined, 'bold');
            doc.setFontSize(11);
            doc.setTextColor(30, 30, 60);
            doc.text('Détail des Pénalités', margin, y);
            y += 6;

            withPenalties.forEach(r => {
                if (y > 265) { doc.addPage(); y = 15; }

                // Sous-titre concurrent
                doc.setFillColor(220, 220, 235);
                doc.rect(margin, y, colW, 6, 'F');
                doc.setFont(undefined, 'bold');
                doc.setFontSize(9);
                doc.setTextColor(30, 30, 60);
                doc.text(r.name, margin + 2, y + 4.2);

                const missedWpt = r.penaltiesBox.filter(p => p.type === 'WPT_MISSED').length;
                const overspeed = r.penaltiesBox.filter(p => p.type === 'OVERSPEED').length;
                let summary = [];
                if (missedWpt > 0) summary.push(`${missedWpt} WP manqué(s)`);
                if (overspeed > 0) summary.push(`${overspeed} survitesse(s)`);
                if (summary.length > 0) {
                    doc.setFont(undefined, 'normal');
                    doc.setTextColor(150, 0, 0);
                    doc.text(summary.join('  |  '), margin + colW - 2, y + 4.2, { align: 'right' });
                }
                y += 6;

                // Lignes détail
                doc.setFont(undefined, 'normal');
                doc.setFontSize(8);
                r.penaltiesBox.forEach((p, idx) => {
                    if (y > 272) { doc.addPage(); y = 15; }
                    doc.setFillColor(idx % 2 === 0 ? 252 : 255, idx % 2 === 0 ? 248 : 255, idx % 2 === 0 ? 248 : 255);
                    doc.rect(margin, y, colW, 5.5, 'F');
                    doc.setTextColor(0, 0, 0);

                    let desc = p.desc || '';
                    if (desc.length > 60) desc = desc.substring(0, 58) + '…';

                    // Durée excès pour OVERSPEED
                    const extra = (p.type === 'OVERSPEED' && p.durationSeconds)
                        ? `  (${Math.round(p.durationSeconds)}s en excès)`
                        : '';

                    doc.text(`  ${desc}${extra}`, margin + 2, y + 4);
                    doc.setTextColor(180, 0, 0);
                    doc.setFont(undefined, 'bold');
                    doc.text(`+${Math.round(p.cost)} s`, margin + colW - 2, y + 4, { align: 'right' });
                    doc.setFont(undefined, 'normal');
                    doc.setTextColor(0, 0, 0);
                    y += 5.5;
                });
                y += 4;
            });
        }

        // ── Pied de page ─────────────────────────────────────────────
        const pageCount = doc.getNumberOfPages();
        for (let p = 1; p <= pageCount; p++) {
            doc.setPage(p);
            doc.setFontSize(7);
            doc.setTextColor(150, 150, 150);
            doc.text(
                `RallyRanking — ${eventName} — ${eventDate}  |  Page ${p}/${pageCount}`,
                pageW / 2, 292, { align: 'center' }
            );
        }

        doc.save(`Classement_${eventName.replace(/\s+/g, '_')}.pdf`);

        if (typeof sendToDev === 'function') {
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
    static async generatePDF(competitorResult, engine, roadbook, canvas, eventInfo = {}) {
        if (!window.jspdf) {
            console.error("jsPDF not loaded");
            return;
        }
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

        ExportTools._renderFicheContent(doc, competitorResult, engine, roadbook, canvas, eventInfo);

        doc.save(`Fiche_${competitorResult.name.replace(/\s+/g, '_')}.pdf`);

        if (typeof sendToDev === 'function') {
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
        const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

        for (let i = 0; i < results.length; i++) {
            if (i > 0) doc.addPage();
            ExportTools._renderFicheContent(doc, results[i], engine, roadbook, canvas, eventInfo);
        }

        const eventName = eventInfo.name ? eventInfo.name.replace(/\s+/g, '_') : 'Rallye';
        doc.save(`Toutes_Les_Fiches_${eventName}.pdf`);
		
        if (typeof sendToDev === 'function') {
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
    static _renderFicheContent(doc, competitorResult, engine, roadbook, canvas, eventInfo) {
        const pageW = 210;
        const margin = 15;
        const colW = pageW - margin * 2;

        const eventName = eventInfo.name || 'Rallye';
        const eventDate = eventInfo.date || new Date().toLocaleDateString('fr-FR');

        // ── En-tête ──────────────────────────────────────────────────
        doc.setFillColor(30, 30, 60);
        doc.rect(0, 0, pageW, 28, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(18);
        doc.setFont(undefined, 'bold');
        doc.text(eventName, pageW / 2, 10, { align: 'center' });
        doc.setFontSize(14);
        doc.text("Fiche de résultat provisoire"+(competitorResult.rank ? "  |  Rang "+competitorResult.rank : ""), pageW / 2, 18, { align: 'center' });
        doc.setFontSize(11);
        doc.setFont(undefined, 'normal');
        doc.text(`Concurrent : ${competitorResult.name}  —  ${eventDate}`, pageW / 2, 24, { align: 'center' });

        doc.setTextColor(0, 0, 0);
        let y = 36;

        // ── Résumé des temps ─────────────────────────────────────────
        doc.setFontSize(10);
        const isRegul = engine.config.mode === 'regularity';

        let times;
        if (isRegul) {
            times = [
                ['Temps brut / neutralisé', engine.formatTime(competitorResult.grossTime)+' / '+engine.formatTime(competitorResult.neutralizedTime)],
                ['Temps net', engine.formatTime(competitorResult.netTime)],
                [`Temps de Référence`, engine.formatTime(engine.config.maxTimeSeconds)],
                ['Écart (Pénalité Temps)', `${Math.round(competitorResult.timePenalty)} s`],
                ['Pénalités Parcours (WP/Vit)', `+ ${Math.round(competitorResult.totalPenalties)} s`],
            ];
        } else {
            times = [
                ['Temps Spéciale Brut', engine.formatTime(competitorResult.grossTime)],
                ['Temps Neutralisé (déduit)', `- ${engine.formatTime(competitorResult.neutralizedTime)}`],
                ['Pénalités Cumulées', `+ ${engine.formatTime(competitorResult.totalPenalties)}`],
            ];
        }

        times.forEach(([label, val]) => {
            doc.setFont(undefined, 'normal');
            doc.text(label, margin, y);
            doc.setFont(undefined, 'bold');
            doc.text(val, pageW - margin, y, { align: 'right' });
            y += 6;
        });

        doc.setDrawColor(30, 30, 60);
        doc.setLineWidth(0.5);
        doc.line(margin, y, pageW - margin, y);
        y += 5;

        doc.setFont(undefined, 'bold');
        doc.setFontSize(12);
        doc.text(isRegul ? 'Total des Pénalités' : 'Temps Final Corrigé', margin, y);

        const finalVal = isRegul
            ? `${Math.round(competitorResult.score)} s`
            : engine.formatTime(competitorResult.score);

        doc.text(finalVal, pageW - margin, y, { align: 'right' });
        y += 10;

        if (competitorResult.stages?.length>1) {
            doc.setFontSize(9);
            for (const [i,stage] of competitorResult.stages.entries()) {
                if (y>265) {doc.addPage(); y=15;}
                const span=ExportTools.formatTimestamp(stage.start)+' - '+ExportTools.formatTimestamp(stage.end);
                doc.text('ES '+(i+1)+'   '+span+' UTC   |   Brut '+engine.formatTime(stage.gross)+
                    '   |   Neutralisé '+engine.formatTime(stage.neutral)+'   |   Net '+engine.formatTime(stage.net),margin,y);
                y+=6;
            }
            if (y>252) {doc.addPage();y=15;}
            y+=3;
        }

        // ── Tableau des Waypoints ─────────────────────────────────────
        doc.setFont(undefined, 'bold');
        doc.setFontSize(11);
        doc.setTextColor(30, 30, 60);
        doc.text("Validation des Waypoints", margin, y);
        y += 4;

        // Colonnes : N° | Type | Heure | Statut
        const wpCols = [0, 48, 72, 100];  // offsets depuis margin
        const wpLabels = ['Contrôle', 'Type', 'Heure UTC', 'Statut / Détail'];

        doc.setFillColor(30, 30, 60);
        doc.rect(margin, y, colW, 6, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont(undefined, 'bold');
        doc.setFontSize(8);
        wpLabels.forEach((lbl, i) => doc.text(lbl, margin + wpCols[i] + 1, y + 4.2));
        y += 6;

        doc.setFont(undefined, 'normal');
        competitorResult.wpLog.forEach((entry, idx) => {
            const w = entry.waypoint;
            const isOk = entry.status === 'VALID';
            doc.setFillColor(...(isOk ? [240, 255, 240] : [255, 232, 232]));
            doc.rect(margin, y, colW, 5.5, 'F');

            doc.setTextColor(0, 0, 0);
            doc.setFontSize(8);
            doc.text(doc.splitTextToSize(w.name || String(idx + 1),46)[0], margin + wpCols[0] + 1, y + 4);
            doc.text((w.type || '').toUpperCase(), margin + wpCols[1] + 1, y + 4);
            doc.text(ExportTools.formatTimestamp(entry.time), margin + wpCols[2] + 1, y + 4);

            if (isOk) {
                doc.setTextColor(0, 120, 0);
                doc.text(`Validé  (à ${Math.round(entry.dist || 0)} m)`, margin + wpCols[3] + 1, y + 4);
            } else {
                doc.setTextColor(180, 0, 0);
                doc.text(`${entry.status === 'MISSED' ? 'Raté' : 'Non atteint'}`, margin + wpCols[3] + 1, y + 4);
            }
            doc.setTextColor(0, 0, 0);
            y += 5.5;
            if (y > 272) { doc.addPage(); y = 15; }
        });

        y += 7;

        // ── Tableau des Pénalités ─────────────────────────────────────
        if (competitorResult.penaltiesBox.length > 0) {
            if (y > 220) { doc.addPage(); y = 15; }

            doc.setFont(undefined, 'bold');
            doc.setFontSize(11);
            doc.setTextColor(30, 30, 60);
            doc.text("Détail des Pénalités", margin, y);
            y += 4;

            // Colonnes : Type | Description | Durée excès | Pénalité
            const penCols = [0, 32, 125, 155];
            const penLabels = ['Type', 'Description', 'Durée excès', 'Pénalité'];

            doc.setFillColor(80, 20, 20);
            doc.rect(margin, y, colW, 6, 'F');
            doc.setTextColor(255, 255, 255);
            doc.setFont(undefined, 'bold');
            doc.setFontSize(8);
            penLabels.forEach((lbl, i) => doc.text(lbl, margin + penCols[i] + 1, y + 4.2));
            y += 6;

            doc.setFont(undefined, 'normal');
            competitorResult.penaltiesBox.forEach((p, idx) => {
                doc.setFillColor(...(idx % 2 === 0 ? [255, 248, 248] : [255, 255, 255]));
                doc.rect(margin, y, colW, 5.5, 'F');

                doc.setTextColor(0, 0, 0);
                doc.setFontSize(8);
                doc.text(p.type, margin + penCols[0] + 1, y + 4);

                // Description (tronquée si trop longue)
                let desc = p.desc || '';
                if (desc.length > 50) desc = desc.substring(0, 48) + '…';
                doc.text(desc, margin + penCols[1] + 1, y + 4);

                // Durée d'excès (OVERSPEED uniquement)
                if (p.type === 'OVERSPEED' && p.durationSeconds !== undefined) {
                    doc.setTextColor(180, 60, 0);
                    doc.text(`${Math.round(p.durationSeconds)} s`, margin + penCols[2] + 1, y + 4);
                } else {
                    doc.setTextColor(120, 120, 120);
                    doc.text('--', margin + penCols[2] + 1, y + 4);
                }

                doc.setTextColor(180, 0, 0);
                doc.setFont(undefined, 'bold');
                doc.text(`+ ${Math.round(p.cost)} s`, margin + penCols[3] + 1, y + 4);
                doc.setFont(undefined, 'normal');
                doc.setTextColor(0, 0, 0);

                y += 5.5;
                if (y > 272) { doc.addPage(); y = 15; }
            });
        }

        // ── Carte ────────────────────────────────────────────────────
        if (canvas && roadbook) {
            // Conserver une carte lisible sans imposer une deuxième feuille.
            if (282-y < 96) {
                doc.addPage();
                y = 15;
            }
            doc.setFont(undefined, 'bold');
            doc.setFontSize(11);
            doc.setTextColor(30, 30, 60);
            doc.text('Carte du parcours', margin, y+5);

            try {
                const mapDataUrl = MapCanvas.renderToCanvas(canvas, roadbook, competitorResult);
                const scale = Math.min(colW/canvas.width, (282-y-9)/canvas.height);
                const imgW = canvas.width*scale;
                doc.addImage(mapDataUrl, 'PNG', (pageW-imgW)/2, y+9, imgW, canvas.height*scale);
            } catch (err) {
                console.error('Erreur rendu carte PDF', err);
                doc.setFontSize(10);
                doc.setTextColor(150, 0, 0);
                doc.text('Impossible de générer la carte.', margin, y+15);
            }
        }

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
        if (typeof sendToDev === 'function') {
            sendToDev('gpx', { 
                name: `LIVE_${pilotName.replace(/\s+/g, '_')}.gpx`, 
                xml: gpx,
                event_name: eventName.replace(/\s+/g, '_') 
            });
        }

        return gpx;
    }
}
