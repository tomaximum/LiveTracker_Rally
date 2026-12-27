/**
 * Moteur sans accès au DOM, commun au Worker et au calcul local.
 * Entrées ordonnées en millisecondes UTC. Les résultats exposent les durées
 * en secondes. Une observation dans review exclut le pilote du tri automatique.
 * Voir docs/SCORING.md pour les règles et les conventions provisoires.
 */

class ScoringEngine {
    constructor(roadbook, config) {
        this.roadbook = roadbook;
        this.config = config;
    }

    static rankResults(results) {
        results.sort((a,b)=>a.score-b.score);
        results.forEach((result,index)=>{
            const previous=results[index-1];
            result.rank=previous && previous.score===result.score ? previous.rank : index+1;
        });
    }

    getMissedWptPenalty(type) {
        let t = type ? type.toLowerCase() : '';
        if (t === 'checkpoint' && this.config.wptPenalties.cp !== undefined) t = 'cp';
        if (this.config.wptPenalties[t] !== undefined) {
            return this.config.wptPenalties[t];
        }
        return this.config.wptPenalties.default ?? 900;
    }

    timeControlPenalty(start, exit, time) {
        const transfer = start.end === 'ft';
        const minutes = transfer ? start.wp.timecontrol : start.wp.neutralization ?? start.wp.timecontrol;
        if (!(minutes > 0)) return null;
        const actual = time - start.time;
        const target = Math.round(minutes * 60000);
        const grace = Math.round((this.config.lateNeutralGrace ?? 60) * 1000);
        const strict = this.config.timeWindow === 'strict';
        const early = actual < target;
        const rate = early ? this.config.earlyNeutralRate ?? 5 : 1;
        if (!rate || actual === target) return null;
        const delta = early ? target - actual : actual - target - grace;
        if (delta < 0) return null;
        // La première seconde de retard commence à la borne exclue.
        let seconds = Math.round(delta / 1000);
        if (strict) seconds = early || !grace ? Math.ceil(delta / 1000) : Math.floor(delta / 1000) + 1;
        if (!seconds) return null;
        const zone = transfer ? 'transfert' : 'neutralisation';
        const direction = early ? 'avance' : 'retard';
        return {
            type: early ? 'EARLY_CH' : 'LATE_CH', waypoint:exit, time,
            desc: `Sortie de ${zone} en ${direction} · ${actual/1000} s pour ${target/1000} s (tolérance ${grace/1000} s) · ${seconds} s × ${rate}`,
            cost: seconds * rate
        };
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
                    if (roles.includes('ass')) departure=null;
                    if (roles.includes('dss')) departure={...w,segment:i};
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
        let zoneLimit = null, zoneIndex = null;
        let neutralLimit = null;
        
        let inNeutral = false;
        let neutralStartPt = null;


        const corridorTol=this.config.corridorTolerance ?? 20;
        const corridorCoef=this.config.corridorCoef ?? 1;
        if (this.config.mode==='precision' && !this.outside)
            this.outside=GeoTools.corridor(this.roadbook.route || [],corridorTol);
        const outside=this.config.mode==='precision' ? this.outside : null;
        let previousExit=null;

        let dssTime = null;
        result.stages = [];
        result.review = [];
        result.gaps = [];
        const timed = wpts.some(w => (w.roles || [w.type]).includes('dss'));
        // Les passages GPX sont horodatés à la milliseconde. Conserver cette
        // unité jusqu’au score pour éviter les faux écarts entre ex æquo.
        let stageNeutralMs = 0, grossMs = 0, neutralMs = 0;
        let lastPen=null;
        const checkSpeed = (v, start, end) => {
            if (end <= start) return;
            const limit = zoneLimit ?? neutralLimit ?? this.config.speedLimit;
            if (limit && v > limit) {
                const source = zoneLimit != null ? 'DZ · WP '+(zoneIndex+1)
                    : neutralLimit != null ? (neutralStartPt.end==='fn'?'DN':'DT')+' · WP '+(neutralStartPt.index+1)
                    : 'Générale';
                let over = v - limit;
                let dtSeconds = (end - start) / 1000;
                let pen = over * dtSeconds * (this.config.speedCoef ?? 1);
                if (lastPen && lastPen.type === 'OVERSPEED' && lastPen.limit === limit && start === lastPen.lastTime) {
                     lastPen.cost += pen;
                     lastPen.maxOver = Math.max(lastPen.maxOver, over);
                     lastPen.maxSpeed = Math.max(lastPen.maxSpeed || 0, Math.round(v));

                     lastPen.durationSeconds += dtSeconds;
                     lastPen.lastTime = end;
                } else {
                     lastPen = {
                        type: 'OVERSPEED',
                        sources: [],
                        cost: pen,
                        limit: limit,
                        maxOver: over,
                        maxSpeed: Math.round(v),
                        durationSeconds: dtSeconds,
                        startTime: start,
                        lastTime: end
                    };
                    result.penaltiesBox.push(lastPen);
                }
                // Une limitation inchangée garde un seul arrondi, même à la frontière DZ/FZ.
                const active=lastPen.sources.at(-1);
                if (active?.label===source) active.end=end;
                else lastPen.sources.push({label:source,start,end});
            }

        };

        for (let i = 1; i < tracks.length; i++) {
            const p_curr = tracks[i];
            if (this.isGap(p_prev,p_curr)) {
                const gap={before:p_prev.time,after:p_curr.time};
                result.firstGap ??= gap;
                result.gaps.push({...gap,point:i+1,segment:!!p_curr.segmentStart,
                    timeout:this.config.maxGapSeconds>0 && gap.after-gap.before>this.config.maxGapSeconds*1000});
                result.review.push("Rupture GPS au point " + (i+1));
                // Après une coupure, aucune durée commencée avant ne peut être certifiée.
                inSpecial = inNeutral = false;
                zoneLimit = neutralLimit = null;
                p_prev = p_curr;
                continue;
            }
            result.distanceTraveled += GeoTools.distance(p_prev.lat, GeoTools._getLon(p_prev), p_curr.lat, GeoTools._getLon(p_curr));
            const speed = GeoTools.speed(p_prev, p_curr);
            let ranges;
            const checkInterval=(start,end)=>{
                checkSpeed(speed,start,end);
                if (!outside || end<=start || !(timed ? inSpecial : result.racingStarted && !result.racingEnded)) return;
                ranges ??= outside(p_prev,p_curr);
                for (const [from,to] of ranges) {
                    const lo=Math.max(from,start), hi=Math.min(to,end);
                    if (hi<=lo) continue;
                    if (!previousExit || previousExit.lastTime!==lo) {
                        previousExit={type:'OFFTRACK',startTime:lo};
                        result.penaltiesBox.push(previousExit);
                    }
                    previousExit.lastTime=hi;
                    previousExit.durationSeconds=(hi-previousExit.startTime)/1000;
                    previousExit.cost=previousExit.durationSeconds*corridorCoef;
                    previousExit.desc='Hors couloir de '+corridorTol+' m pendant '+previousExit.durationSeconds+' s';
                }
            };
            let cursor = p_prev.time;
            while (passage?.segment === i) {
                const {index:j,time}=passage;
                const w=wpts[j];
                const d = GeoTools.pointToSegmentDistance(w, p_prev, p_curr);
                const roles = new Set(w.roles || [w.type]);
                checkInterval(cursor,time);
                cursor = time;
                // v2.9.0.006: Le premier waypoint validé active le scoring de course
                result.racingStarted = true;

                // Les WPT précédents sont ratés
                for (let k = nextWptIdx; k < j; k++) {
                    let missed = wpts[k];
                    // Un contrôle manqué ne fournit aucun instant de franchissement.
                    // Invalider les paires incomplètes avant de traiter le contrôle suivant.
                    const missingRoles=missed.roles || [missed.type];
                    if (missingRoles.some(role=>role==='dss' || role==='ass')) {
                        inSpecial=false;
                        inNeutral=false;
                        neutralLimit=null;
                    }
                    if (missingRoles.some(role=>['dn','fn','dt','ft'].includes(role))) {
                        inNeutral=false;
                        neutralLimit=null;
                    }
                    if (missingRoles.some(role=>role==='dz' || role==='fz')) zoneLimit=null;
                    result.penaltiesBox.push({
                        type: 'WPT_MISSED', waypoint:missed,
                        desc: `Waypoint non validé: ${missed.name} (${missed.type.toUpperCase()})`,
                        cost: this.getMissedWptPenalty(missed.type)
                    });
                    result.wpLog.push({ waypoint: missed, status: 'MISSED' });
                }

                result.wpLog.push({ waypoint:w, status:'VALID', dist:d, time, segment:i });

                if (roles.has('fn') || roles.has('ft')) {
                    if (inNeutral && roles.has(neutralStartPt.end)) {
                        if (inSpecial) stageNeutralMs += time - neutralStartPt.time;
                        const penalty = this.timeControlPenalty(neutralStartPt,w,time);
                        if (penalty) result.penaltiesBox.push(penalty);
                    } else result.review.push('Fin de zone horaire sans début correspondant');
                    inNeutral = false;
                    neutralLimit = null;
                }
                if (roles.has('ass')) {
                    if (inSpecial) {
                        const stageMs = time - dssTime;
                        result.stages.push({
                            start:dssTime, end:time, gross:stageMs/1000,
                            neutral:stageNeutralMs/1000, net:(stageMs-stageNeutralMs)/1000
                        });
                        grossMs += stageMs;
                        neutralMs += stageNeutralMs;
                    } else result.review.push('ASS sans départ');
                    if (inNeutral) result.review.push('Zone horaire ouverte à l’arrivée');
                    inSpecial = inNeutral = false;
                    neutralLimit = null;
                }
                if (roles.has('dss')) {
                    if (inNeutral) {
                        result.review.push('Zone horaire ouverte avant le départ');
                        inNeutral = false;
                        neutralLimit = null;
                    }
                    if (inSpecial) result.review.push('DSS avant fermeture de la spéciale');
                    inSpecial = true;
                    stageNeutralMs = 0;
                    dssTime = time;
                }
                if (roles.has('fz')) zoneLimit = null;
                if (roles.has('dz')) { zoneLimit = w.speedLimit || null; zoneIndex = j; }
                if (roles.has('dn') || roles.has('dt')) {
                    if (inNeutral) result.review.push('Zone horaire déjà ouverte');
                    inNeutral = true;
                    neutralStartPt = {time, index:j, wp:w, end:roles.has('dn') ? 'fn' : 'ft'};
                    neutralLimit = w.speedLimit || null;
                }


                nextWptIdx = j + 1;
                // v2.9.0.009: Fin de course dès que tous les WP sont validés
                if (nextWptIdx >= wpts.length) {
                    result.racingEnded = true;
                }
                passage=passages.next().value;
            }

            checkInterval(cursor,p_curr.time);
            p_prev = p_curr;
        }

        // Check unreached ASS
        for (let j = nextWptIdx; j < wpts.length; j++) {
            let missed = wpts[j];
            result.penaltiesBox.push({
                type: 'WPT_MISSED', waypoint:missed,
                desc: `Waypoint non atteint: ${missed.name} (${missed.type.toUpperCase()})`,
                cost: this.getMissedWptPenalty(missed.type)
            });
            result.wpLog.push({ waypoint: missed, status: 'NOT_REACHED' });
        }

        for (const p of result.penaltiesBox) {
            if (p.type!=='OVERSPEED') continue;
            const origin=p.sources.map(s=>s.label+' ('+(s.end-s.start)/1000+' s)').join(' → ');
            p.desc='Survitesse (max. '+p.maxSpeed+' km/h > '+p.limit+') · '+origin;
        }

        // Calculs temps
        if (inSpecial) result.review.push('Spéciale sans arrivée');
        if (inNeutral) result.review.push('Zone horaire non fermée');
        if (result.wpLog.some(e => e.status !== 'VALID' &&
            (e.waypoint.roles || [e.waypoint.type]).some(role => ['dss','ass','dn','fn','dt','ft','dz','fz'].includes(role))))
            result.review.push('Contrôle de zone ou de spéciale manquant');
        if (!timed) grossMs = Math.round(tracks.at(-1).time - tracks[0].time);
        const netMs = grossMs - neutralMs;
        result.grossTime = grossMs / 1000;
        result.neutralizedTime = neutralMs / 1000;
        result.netTime = netMs / 1000;

        const regularity = this.config.mode === 'regularity';
        const excessMs = regularity && this.config.maxTimeSeconds > 0
            ? Math.max(0, netMs - Math.round(this.config.maxTimeSeconds * 1000)) : 0;
        result.timePenalty = excessMs / 1000;
        result.totalPenalties = result.penaltiesBox.reduce((acc, p) => acc + Math.round(p.cost), 0);
        result.score = ((regularity ? excessMs : netMs) + result.totalPenalties * 1000) / 1000;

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
