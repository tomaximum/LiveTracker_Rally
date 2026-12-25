// Removed import

class ScoringEngine {
    constructor(roadbook, config) {
        this.roadbook = roadbook;
        this.config = config;
    }

    getMissedWptPenalty(type) {
        let t = type ? type.toLowerCase() : '';
        if (t === 'checkpoint' && this.config.wptPenalties.cp !== undefined) t = 'cp';
        if (this.config.wptPenalties[t] !== undefined) {
            return this.config.wptPenalties[t];
        }
        return this.config.wptPenalties.default ?? 900;
    }

    // Règlement provisoire : refuser les instants ambigus sans réordonner la trace.
    static validateTracks(tracks) {
        if (!Array.isArray(tracks) || tracks.length < 2) {
            throw new RangeError("Deux positions GPS horodatées au minimum sont nécessaires.");
        }
        let previous = -Infinity;
        for (const [i, pt] of tracks.entries()) {
            const lon = pt && GeoTools._getLon(pt);
            if (!pt || !Number.isFinite(pt.lat) || Math.abs(pt.lat) > 90 ||
                !Number.isFinite(lon) || Math.abs(lon) > 180) {
                throw new RangeError("Coordonnées GPS invalides au point " + (i + 1));
            }
            if (!Number.isFinite(pt.time) || pt.time <= previous) {
                throw new RangeError("Heure absente, invalide ou non croissante au point " + (i + 1));
            }
            previous = pt.time;
        }
    }

    isGap(a, b) {
        return b.segmentStart || (this.config.maxGapSeconds > 0 &&
            b.time-a.time > this.config.maxGapSeconds*1000);
    }

    // Chercher chaque contrôle sur le reste de la trace. Les blocs incluent
    // leur extrémité commune afin de ne perdre aucun segment à la frontière.
    *passages(tracks, waypoints) {
        const size = 64;
        const blocks = [];
        for (let start=0; start<tracks.length-1; start+=size) {
            const end=Math.min(start+size,tracks.length-1);
            let south=Infinity, north=-Infinity, west=Infinity, east=-Infinity;
            for (let k=start; k<=end; k++) {
                const p=tracks[k], lon=GeoTools._getLon(p);
                south=Math.min(south,p.lat);
                north=Math.max(north,p.lat);
                west=Math.min(west,lon);
                east=Math.max(east,lon);
            }
            blocks.push({start,end,south,north,west,east});
        }

        let segment=1, fraction=0, departure=null;
        controls: for (let j=0; j<waypoints.length; j++) {
            const w=waypoints[j], lon=GeoTools._getLon(w);
            const roles=w.roles || [w.type];
            const sharedFinish=departure && roles.includes('ass') &&
                departure.lat===w.lat && GeoTools._getLon(departure)===lon;
            let firstSegment=segment;
            if (sharedFinish) {
                let exit=departure.segment;
                const outer={...w,clear:Math.max(w.clear,departure.clear)};
                while (exit<tracks.length && GeoTools.entryFraction(outer,tracks[exit],tracks[exit])===0) exit++;
                firstSegment=Math.max(firstSegment,exit+1);
            }
            // Enveloppe légèrement plus large que le cercle de entryFraction.
            const latRadius=w.clear/111000;
            const lonRadius=latRadius/Math.cos(w.lat*Math.PI/180);
            for (let k=Math.floor((firstSegment-1)/size); k<blocks.length; k++) {
                const b=blocks[k];
                if (w.lat+latRadius<b.south || w.lat-latRadius>b.north ||
                    lon+lonRadius<b.west || lon-lonRadius>b.east) continue;
                for (let i=Math.max(firstSegment,b.start+1); i<=b.end; i++) {
                    const a=tracks[i-1], point=tracks[i];
                    if (this.isGap(a,point)) continue;
                    const f=GeoTools.entryFraction(w,a,point);
                    if (f===null || (i===segment && f<fraction)) continue;
                    // Une position encore dans le cercle ne constitue pas une nouvelle entrée.
                    if (f===0 && i>1 && !this.isGap(tracks[i-2],a)) continue;
                    if (roles.includes('dss')) departure={...w,segment:i};
                    if (roles.includes('ass')) departure=null;
                    segment=i;
                    fraction=f;
                    yield {index:j,segment,time:Math.round(a.time+f*(point.time-a.time))};
                    continue controls;
                }
            }
        }
    }

    calculateCompetitor(competitor) {
        ScoringEngine.validateTracks(competitor.tracks);
        let tracks = competitor.tracks;
        let wpts = this.roadbook.waypoints;

        let result = {
            grossTime: 0,
            neutralizedTime: 0,
            netTime: 0,
            penaltiesBox: [],
            totalPenalties: 0,
            wpLog: [],
            score: 0,
            distanceTraveled: 0,
            racingStarted: false,  // v2.9.0.009: activé au 1er WP validé
            racingEnded: false     // v2.9.0.009: activé après le dernier WP validé
        };


        const passages=this.passages(tracks,wpts);
        let passage=passages.next().value;
        let nextWptIdx = 0;
        let p_prev = tracks[0];
        
        // Status vars
        let inSpecial = false;
        let zoneLimit = null;
        let neutralLimit = null;
        
        let inNeutral = false;
        let neutralStartPt = null;
        let neutralWpt = null;

        // Variables pour le mode Précision (Corridor)
        let isPrecisionMode = (this.config.mode === 'precision');
        
        // v2.9.0.008: Sélectionner uniquement un tracé GPX réel (trkpt/rtept sans timestamp)
        // trackPoints contient uniquement les trkpt AVEC timestamp (traces pilotes)
        // routePoints (= this.roadbook.route) contient les trkpt/rtept SANS timestamp (roadbook organisateur)
        let idealPath = (this.roadbook.route && this.roadbook.route.length >= 2) ? this.roadbook.route : [];
        let hasRealTrack = idealPath.some((pt,i) => i > 0 && !pt.segmentStart);
        
        if (isPrecisionMode && !hasRealTrack)
            throw new RangeError("Mode précision : tracé de référence absent");

        if (isPrecisionMode && idealPath.length > 200 && !idealPath.some(p => p.segmentStart)) {
            const beforeLen = idealPath.length;
            idealPath = GeoTools.simplifyPath(idealPath, 0.5); // 0.5 mètre de tolérance RDP (v2.9.0.005)
            console.log(`[ScoringEngine] Roadbook nettoyé par RDP : ${beforeLen} pts -> ${idealPath.length} pts`);
        }

        let lastIdealIdx = 0;
        let corridorTol = this.config.corridorTolerance ?? 20;
        let corridorCoef = this.config.corridorCoef ?? 1;

        if (isPrecisionMode) {
            console.log(`[ScoringEngine] Mode PRÉCISION / Corridor actif. Tolérance: ${corridorTol}m, Coef: ${corridorCoef}`);
        }

        let dssTime = null;
        result.stages = [];
        result.review = [];
        const timed = wpts.some(w => (w.roles || [w.type]).includes('dss'));
        let stageNeutral = 0;
        const checkSpeed = (v, start, end) => {
            if (end <= start) return;
            const limit = zoneLimit ?? neutralLimit ?? this.config.speedLimit;
            if (limit && v > limit) {
                let over = v - limit;
                let dtSeconds = (end - start) / 1000;
                let pen = over * dtSeconds * (this.config.speedCoef ?? 1);
                let lastPen = result.penaltiesBox[result.penaltiesBox.length - 1];
                if (lastPen && lastPen.type === 'OVERSPEED' && lastPen.limit === limit && start === lastPen.lastTime) {
                     lastPen.cost += pen;
                     lastPen.maxOver = Math.max(lastPen.maxOver, over);
                     lastPen.maxSpeed = Math.max(lastPen.maxSpeed || 0, Math.round(v));
                     lastPen.durationSeconds += dtSeconds;
                     lastPen.lastTime = end;
                } else {
                     result.penaltiesBox.push({
                        type: 'OVERSPEED',
                        desc: `Survitesse (${Math.round(v)} km/h > ${limit})`,
                        cost: pen,
                        limit: limit,
                        maxOver: over,
                        maxSpeed: Math.round(v),
                        durationSeconds: dtSeconds,
                        startTime: start,
                        lastTime: end
                    });
                }
            }

        };

        for (let i = 1; i < tracks.length; i++) {
            const p_curr = tracks[i];
            if (this.isGap(p_prev,p_curr)) {
                result.review.push("Rupture GPS au point " + (i+1));
                // Après une coupure, aucune durée commencée avant ne peut être certifiée.
                inSpecial = inNeutral = false;
                zoneLimit = neutralLimit = null;
                p_prev = p_curr;
                continue;
            }
            result.distanceTraveled += GeoTools.distance(p_prev.lat, GeoTools._getLon(p_prev), p_curr.lat, GeoTools._getLon(p_curr));
            const speed = GeoTools.speed(p_prev, p_curr);
            let cursor = p_prev.time;
            while (passage?.segment === i) {
                const {index:j,time}=passage;
                const w=wpts[j];
                const d = GeoTools.pointToSegmentDistance(w, p_prev, p_curr);
                const roles = new Set(w.roles || [w.type]);
                checkSpeed(speed, cursor, time);
                cursor = time;
                // v2.9.0.006: Le premier waypoint validé active le scoring de course
                result.racingStarted = true;

                // Les WPT précédents sont ratés
                for (let k = nextWptIdx; k < j; k++) {
                    let missed = wpts[k];
                    result.penaltiesBox.push({
                        type: 'WPT_MISSED',
                        desc: `Waypoint non validé: ${missed.name} (${missed.type.toUpperCase()})`,
                        cost: this.getMissedWptPenalty(missed.type)
                    });
                    result.wpLog.push({ waypoint: missed, status: 'MISSED' });
                }

                result.wpLog.push({ waypoint:w, status:'VALID', dist:d, time, segment:i });

                if (roles.has('dss')) {
                    if (inSpecial) result.review.push('DSS avant fermeture de la spéciale');
                    inSpecial = true;
                    stageNeutral = 0;
                    dssTime = time;
                }
                if (roles.has('fz')) zoneLimit = null;
                if (roles.has('dz')) zoneLimit = w.speedLimit || null;
                if (roles.has('dn') || roles.has('dt')) {
                    if (inNeutral) result.review.push('Zone horaire déjà ouverte');
                    inNeutral = true;
                    neutralStartPt = {time, end:roles.has('dn') ? 'fn' : 'ft'};
                    neutralWpt = w;
                    neutralLimit = w.speedLimit || null;
                }
                if (roles.has('fn') || roles.has('ft')) {
                    if (inNeutral && roles.has(neutralStartPt.end)) {
                        const durS = (time - neutralStartPt.time) / 1000;
                        if (inSpecial) stageNeutral += durS;
                        let allowedMins = neutralStartPt.end === 'fn'
                            ? neutralWpt.neutralization ?? neutralWpt.timecontrol
                            : neutralWpt.timecontrol;
                        if (allowedMins) {
                            let allowedS = allowedMins * 60;
                            let lateGrace = (this.config.lateNeutralGrace !== undefined) ? this.config.lateNeutralGrace : 60;
                            let late = durS - (allowedS + lateGrace);
                            let early = allowedS - durS;
                            let earlyRate = (this.config.earlyNeutralRate !== undefined) ? this.config.earlyNeutralRate : 5;
                            if (early > 0 && earlyRate > 0) {
                                result.penaltiesBox.push({
                                    type: 'EARLY_CH',
                                    desc: `Sortie de neutralisation en avance (${Math.round(early)}s)`,
                                    cost: Math.round(early) * earlyRate
                                });
                            } else if (late > 0) {
                                result.penaltiesBox.push({
                                    type: 'LATE_CH',
                                    desc: `Sortie de neutralisation en retard (+${Math.round(late)}s au-delà de la tolérance)`,
                                    cost: Math.round(late)
                                });
                            }
                        }
                    } else result.review.push('Fin de zone horaire sans début correspondant');
                    inNeutral = false;
                    neutralLimit = null;
                }
                if (roles.has('ass')) {
                    if (inSpecial) {
                        const gross = (time - dssTime) / 1000;
                        result.stages.push({start:dssTime, end:time, gross, neutral:stageNeutral, net:gross-stageNeutral});
                        result.grossTime += gross;
                        result.neutralizedTime += stageNeutral;
                    } else result.review.push('ASS sans départ');
                    if (inNeutral) result.review.push('Zone horaire ouverte à l’arrivée');
                    inSpecial = inNeutral = false;
                    neutralLimit = null;
                }

                nextWptIdx = j + 1;
                // v2.9.0.009: Fin de course dès que tous les WP sont validés
                if (nextWptIdx >= wpts.length) {
                    result.racingEnded = true;
                }
                passage=passages.next().value;
            }

            checkSpeed(speed, cursor, p_curr.time);

            // 3. Corridor / Off-track checking (Mode Précision)
            if (isPrecisionMode && idealPath.length >= 2) {
                let minDist = Infinity;
                let bestIdx = lastIdealIdx;

                let searchStart = Math.max(0, lastIdealIdx - 100); // v2.9.0.006 : Plus de look-back
                let searchEnd = Math.min(idealPath.length - 1, lastIdealIdx + 500);

                for (let k = searchStart; k < searchEnd; k++) {
                    if (idealPath[k+1].segmentStart) continue;
                    let d = GeoTools.pointToSegmentDistance(p_curr, idealPath[k], idealPath[k+1]);
                    if (d < minDist) {
                        minDist = d;
                        bestIdx = k;
                    }
                }

                if (minDist > 100) {
                    for (let k = 0; k < idealPath.length - 1; k++) {
                        if (idealPath[k+1].segmentStart) continue;
                    let d = GeoTools.pointToSegmentDistance(p_curr, idealPath[k], idealPath[k+1]);
                        if (d < minDist) {
                            minDist = d;
                            bestIdx = k;
                        }
                    }
                }

                lastIdealIdx = bestIdx;
                p_curr.offTrackDist = minDist;
                // v2.9.0.009: Actif uniquement ENTRE le 1er et le dernier WP validé
                p_curr.racingActive = (timed ? inSpecial : result.racingStarted && !result.racingEnded);

                // On ne pénalise que si la course a commencé ET pas encore terminée
                if ((timed ? inSpecial : result.racingStarted && !result.racingEnded) && minDist > corridorTol) {
                    let dtSeconds = (p_curr.time - p_prev.time) / 1000;
                    let pen = dtSeconds * corridorCoef;
                    let lastPen = result.penaltiesBox[result.penaltiesBox.length - 1];
                    if (lastPen && lastPen.type === 'OFFTRACK' && (p_curr.time - lastPen.lastTime) < 5000) {
                        lastPen.cost += pen;
                        lastPen.maxDist = Math.max(lastPen.maxDist || 0, Math.round(minDist));
                        lastPen.durationSeconds += dtSeconds;
                        lastPen.lastTime = p_curr.time;
                        lastPen.desc = `Sortie de tracé continue (Écart max ${lastPen.maxDist}m, tolérance ${corridorTol}m)`;
                    } else {
                        result.penaltiesBox.push({
                            type: 'OFFTRACK',
                            desc: `Sortie de tracé (${Math.round(minDist)}m > ${corridorTol}m)`,
                            cost: pen,
                            maxDist: Math.round(minDist),
                            durationSeconds: dtSeconds,
                            startTime: p_prev.time,
                            lastTime: p_curr.time
                        });
                    }
                }
            }

            p_prev = p_curr;
        }

        // Check unreached ASS
        for (let j = nextWptIdx; j < wpts.length; j++) {
            let missed = wpts[j];
            result.penaltiesBox.push({
                type: 'WPT_MISSED',
                desc: `Waypoint non atteint: ${missed.name} (${missed.type.toUpperCase()})`,
                cost: this.getMissedWptPenalty(missed.type)
            });
            result.wpLog.push({ waypoint: missed, status: 'NOT_REACHED' });
        }

        // Calculs temps
        if (inSpecial) result.review.push('Spéciale sans arrivée');
        if (inNeutral) result.review.push('Zone horaire non fermée');
        if (result.wpLog.some(e => e.status !== 'VALID' &&
            (e.waypoint.roles || [e.waypoint.type]).some(role => ['dss','ass','dn','fn','dt','ft','dz','fz'].includes(role))))
            result.review.push('Contrôle de zone ou de spéciale manquant');
        if (!timed) result.grossTime = (tracks.at(-1).time - tracks[0].time) / 1000;
        result.netTime = result.grossTime - result.neutralizedTime;

        // Pénalité de temps (Mode Régularité : seul le dépassement est pénalisé)
        result.timePenalty = 0;
        if (this.config.mode === 'regularity' && this.config.maxTimeSeconds > 0) {
            result.timePenalty = Math.max(0, result.netTime - this.config.maxTimeSeconds);
        }

        // Totaux
        result.totalPenalties = result.penaltiesBox.reduce((acc, p) => acc + Math.round(p.cost), 0);
        
        if (this.config.mode === 'regularity') {
            // En régularité, le score est la somme des pénalités (temps + waypoints + survitesse)
            result.score = result.timePenalty + result.totalPenalties;
        } else if (this.config.mode === 'precision') {
            // En mode Précision, on garde le temps net + toutes les pénalités (hors-piste inclus)
            result.score = result.netTime + result.totalPenalties;
        } else {
            // En Time Attack (Scratch), le score est le temps net + pénalités
            result.score = result.netTime + result.totalPenalties;
        }

        return result;
    }

    formatTime(seconds) {
        if (seconds === undefined || seconds === null || isNaN(seconds)) return "N/A";
        const total = Math.max(0, Math.round(seconds));
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = Math.floor(total % 60);
        return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
}
