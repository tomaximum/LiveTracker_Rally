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
        const rule=(config?.reglement ?? config)?.survitesse;
        if(rule==null) return;
        const nonNegative=n=>Number.isFinite(n) && n>=0;
        if(rule.type==='personnel') {
            if(rule.par_kmh!==true || !nonNegative(rule.par_s) || (rule.tolerance_kmh ?? 0)!==0)
                throw Error('Barème personnel non pris en charge : coefficient par km/h requis, sans tolérance.');
        } else if(rule.type==='temps_gagne') {
            if(!Number.isFinite(rule.par_s) || rule.par_s<=0 || !Array.isArray(rule.paliers) ||
                !rule.paliers.length || rule.paliers.some((p,i)=>!nonNegative(p?.au_dela_kmh) ||
                    !Number.isFinite(p.multiplicateur) || p.multiplicateur<=0 ||
                    (i>0 && p.au_dela_kmh<=rule.paliers[i-1].au_dela_kmh)))
                throw Error('Barème temps gagné invalide : coefficient positif et paliers croissants requis.');
        } else throw Error('Barème de survitesse non pris en charge : '+rule.type);
    }

    // Proposition séparée du score. La qualification appartient à la direction de course.
    static proposedTime(rules,status) {
        if(status==='non_parti') return rules.non_parti ? {...rules.non_parti} : null;
        if(status!=='non_arrive') return null;
        if(rules.non_arrive) return {...rules.non_arrive};
        return rules.temps_max_ms ? {temps_ms:rules.temps_max_ms} : null;
    }

    static timeGained(distance,average,limit,rule) {
        const excess=average-limit;
        if(!(limit>0 && excess>0)) return 0;
        const tier=rule.paliers.findLast(p=>excess>p.au_dela_kmh);
        if(!tier) return 0;
        return Math.floor(distance*3.6*(1/limit-1/average)*tier.multiplicateur*rule.par_s);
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
        const zone = transfer ? 'transfert' : 'neutralisation';
        const rules=(this.config.reglement ?? this.config).zones_horaires?.[zone];
        const grace = rules?.tolerance_ms ?? Math.round((this.config.lateNeutralGrace ?? 60) * 1000);
        const strict = this.config.timeWindow === 'strict' || (rules && this.config.timeWindow!=='legacy');
        const early = actual < target;
        const rate = early ? rules?.avance_par_s ?? this.config.earlyNeutralRate ?? 5 : rules?.retard_par_s ?? 1;
        if (!rate || actual === target) return null;
        const delta = early ? target - actual : actual - target - grace;
        if (delta < 0) return null;
        // La première seconde de retard commence à la borne exclue.
        let seconds = Math.round(delta / 1000);
        if (strict) seconds = early || !grace ? Math.ceil(delta / 1000) : Math.floor(delta / 1000) + 1;
        if (!seconds) return null;
        const raw=seconds*rate;
        const cost=Math.min(raw,rules?.maximum ?? Infinity);
        const direction = early ? 'avance' : 'retard';
        return {
            type: early ? 'EARLY_CH' : 'LATE_CH', waypoint:exit, time,
            desc: `Sortie de ${zone} en ${direction} · ${actual/1000} s pour ${target/1000} s (tolérance ${grace/1000} s) · ${seconds} s × ${rate}${cost<raw?" (plafond "+cost+")":""}`,
            cost, beforeLimit:raw
        };
    }

    // Une rupture d'horloge entre segments est conservée pour examen.
    // Dans le même segment, l'ordre reste strictement croissant.
    static validateTracks(tracks) {
        if (!Array.isArray(tracks) || tracks.length < 2) {
            throw new RangeError("Deux positions GPS horodatées au minimum sont nécessaires.");
        }
        const resets=[];
        let previous = -Infinity;
        for (const [i, pt] of tracks.entries()) {
            const lon = pt && GeoTools._getLon(pt);
            if (!pt || !Number.isFinite(pt.lat) || Math.abs(pt.lat) > 90 ||
                !Number.isFinite(lon) || Math.abs(lon) > 180) {
                throw new RangeError("Coordonnées GPS invalides au point " + (i + 1));
            }
            if (!Number.isFinite(pt.time) || (pt.time <= previous && !pt.segmentStart)) {
                throw new RangeError("Heure absente, invalide ou non croissante au point " + (i + 1));
            }
            if(pt.time<=previous) resets.push({point:i+1,before:previous,after:pt.time,segment:true,clockReset:true});
            previous = pt.time;
        }
        return resets;
    }

    isGap(a, b) {
        return b.segmentStart || (this.config.maxGapSeconds > 0 &&
            b.time-a.time > this.config.maxGapSeconds*1000);
    }

    // Chercher chaque contrôle sur le reste de la trace. Les blocs incluent
    // leur extrémité commune afin de ne perdre aucun segment à la frontière.
    blocks(tracks) {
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

        return blocks;
    }

    // Recherche sans interpolation à travers une coupure. L'intervalle de
    // présence est fermé : à l'activation d'un contrôle, être dedans suffit.
    navigation(tracks, waypoints, passes, result) {
        const blocks=this.blocks(tracks);
        const first=tracks[0].time, last=tracks.at(-1).time;
        function find(engine,w,from) {
            for (const b of blocks) {
                if (tracks[b.end].time<from) continue;
                const dy=w.clear/111000, dx=dy/Math.cos(w.lat*Math.PI/180);
                const lon=GeoTools._getLon(w);
                if (w.lat+dy<b.south || w.lat-dy>b.north ||
                    lon+dx<b.west || lon-dx>b.east) continue;
                for(let i=b.start+1;i<=b.end;i++) {
                    const a=tracks[i-1],z=tracks[i];
                    if(z.time<from || engine.isGap(a,z)) continue;
                    const entry=GeoTools.entryFraction(w,a,z);
                    if(entry===null) continue;
                    const time=Math.round(a.time+entry*(z.time-a.time));
                    if(time>=from) return {segment:i,time};
                    const back=GeoTools.entryFraction(w,z,a);
                    if(back!==null && Math.round(z.time-back*(z.time-a.time))>=from)
                        return {segment:i,time:from};
                }
            }
        }
        const sequential=this.config.order==='sequentiel';
        let cursor=first, blocked=false;
        const used=new Set(), hits=[], controls=[], indices=[];
        const log=result.wpLog;
        for(const [index,w] of waypoints.entries()) {
            const roles=w.roles || [w.type];
            if(roles.some(r=>['dss','ass','dz','fz','dn','fn','dt','ft'].includes(r))) {
                controls.push(w);
                indices.push(index);
                continue;
            }
            const ordered=sequential && w.dans_roadbook!==false && w.hidden!==true;
            const entry=log[index]={waypoint:w,status:'MISSED'};
            if(ordered && blocked) { entry.status='BLOCKED'; continue; }
            const from=ordered?cursor:first;
            const hit=find(this,w,from);
            const pass=ordered && passes.filter(p=>p.waypoint===index+1 &&
                Number.isSafeInteger(p.time) && p.time>=from && p.time<=last &&
                (!hit || p.time<hit.time)).sort((a,b)=>a.time-b.time)[0];
            if(pass) {
                used.add(pass);
                entry.passedAt=cursor=pass.time;
                entry.status='PASSED';
            } else if(ordered) {
                if(hit) cursor=hit.time;
                else blocked=true;
            }
            // Une reprise ultérieure annule la pénalité sans déplacer le curseur.
            if(hit) hits.push({...hit,index});
        }
        result.ignoredPasses=passes.filter(p=>!used.has(p));
        // Les contrôles sportifs restent ordonnés entre eux, indépendamment de la navigation.
        for(const hit of this.passages(tracks,controls,blocks))
            hits.push({...hit,index:indices[hit.index],control:true});
        return hits.sort((a,b)=>a.time-b.time || a.segment-b.segment || a.index-b.index);
    }


    // Le dernier franchissement est-il déjà dans le cercle de w ? Si oui, donner
    // l'entrée réelle, qui a pu précéder le contrôle précédent.
    enteredBefore(tracks, w, segment, fraction) {
        const a=tracks[segment-1], b=tracks[segment];
        const lon=GeoTools._getLon(a);
        const here={lat:a.lat+fraction*(b.lat-a.lat),lon:lon+fraction*(GeoTools._getLon(b)-lon)};
        const inside=p=>GeoTools.entryFraction(w,p,p)===0;
        if (!inside(here)) return null;
        let k=segment;
        while (k>1 && inside(tracks[k-1]) && !this.isGap(tracks[k-2],tracks[k-1])) k--;
        const f=GeoTools.entryFraction(w,tracks[k-1],tracks[k]);
        return f===null ? null : {segment:k,fraction:f};
    }

    *passages(tracks, waypoints, blocks=this.blocks(tracks)) {
        const size=64;
        let segment=1, fraction=0, departure=null, started=false;
        const opened={};
        const openers={ass:'dss',fz:'dz',fn:'dn',ft:'dt'};
        controls: for (let j=0; j<waypoints.length; j++) {
            const w=waypoints[j], lon=GeoTools._getLon(w);
            const roles=w.roles || [w.type];
            // Départ et arrivée voisins : quitter les deux cercles avant de valider l'arrivée.
            const sharedFinish=departure && roles.includes('ass') &&
                GeoTools.distance(w.lat,lon,departure.lat,GeoTools._getLon(departure))<w.clear+departure.clear;
            let firstSegment=segment;
            if (sharedFinish) {
                let exit=departure.segment;
                const near=p=>[w,departure].some(c=>GeoTools.entryFraction(c,p,p)===0);
                while (exit<tracks.length && near(tracks[exit])) exit++;
                firstSegment=Math.max(firstSegment,exit+1);
            }
            const validate=(at,f)=>{
                if (roles.includes('ass')) departure=null;
                if (roles.includes('dss')) departure={...w,segment:at};
                for (const role of roles) opened[role]={segment:at,fraction:f};
                segment=at;
                fraction=f;
                started=true;
                const a=tracks[at-1];
                return {index:j,segment:at,time:Math.round(a.time+f*(tracks[at].time-a.time))};
            };
            // Cercles qui se chevauchent : le contrôle attendu peut être déjà atteint.
            // Une fin doit avoir été atteinte après le début qu'elle ferme.
            const ends=roles.filter(role=>openers[role]);
            const starts=roles.some(role=>['dss','dz','dn','dt'].includes(role));
            const entry=started && (ends.length || starts) ? this.enteredBefore(tracks,w,segment,fraction) : null;
            const reached=entry && (!sharedFinish || entry.segment>=firstSegment) && ends.every(role=>{
                const start=opened[openers[role]];
                return !start || entry.segment>start.segment ||
                    (entry.segment===start.segment && entry.fraction>start.fraction);
            });
            // Un départ seul attend d'abord un vrai retour après la liaison.
            const waitReturn=roles.includes('dss') && !ends.length;
            if (reached && !waitReturn) {
                yield validate(segment,fraction);
                continue;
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
                    yield validate(i,f);
                    continue controls;
                }
            }
            if (reached) yield validate(segment,fraction);
        }
    }

    calculateCompetitor(competitor) {
        const resets=ScoringEngine.validateTracks(competitor.tracks);
        if(resets.length) {
            // Les plages peuvent se chevaucher. Aucun temps ni score n'est déduit.
            return {review:resets.map(g=>'Horloge non croissante au point '+g.point+' · vérifier les segments'),
                gaps:resets,firstGap:resets[0],wpLog:[],stages:[],penaltiesBox:[],score:null,
                grossTime:null,netTime:null,neutralizedTime:null,totalPenalties:null};
        }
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


        const explicit=['normal','sequentiel'].includes(this.config.order);
        const hits=explicit ? this.navigation(tracks,wpts,competitor.passes || [],result) : null;
        const passages=hits ? hits.values() : this.passages(tracks,wpts);
        let passage=passages.next().value;
        let nextWptIdx = 0;
        let p_prev = tracks[0];
        
        // Status vars
        let inSpecial = false;
        let zoneLimit = null, zoneIndex = null;
        let neutralLimit = null;
        let zoneEnd=Infinity, neutralEnd=Infinity;
        const rules=this.config.reglement ?? this.config;
        const rds=rules.survitesse?.type==='temps_gagne';
        const general=competitor.vitesse_categorie_kmh ?? rules.vitesse_categorie_kmh ?? this.config.speedLimit;
        let pendingZone=null;
        const exitTime=(index,w)=>{
            for(let k=index;k<tracks.length;k++) {
                const a=tracks[k-1], b=tracks[k];
                if(this.isGap(a,b)) break;
                const f=GeoTools.entryFraction(w,b,a);
                if(f!==null && f>0) return Math.round(b.time-f*(b.time-a.time));
            }
            return Infinity;
        };
        // Le prochain contrôle ne remplace la sortie que si elle manque sur toute la trace.
        const validated=new Set(hits?.map(hit=>hit.index));
        const endOf=(start,role)=>{
            const index=wpts.findIndex((w,i)=>i>start && (w.roles || [w.type]).includes(role));
            return index<0 || validated.has(index) ? Infinity : index;
        };
        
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
        result.review = (result.ignoredPasses || []).map(p=>'Accord sans effet au WP '+p.waypoint);
        result.gaps = [];
        const timed = wpts.some(w => (w.roles || [w.type]).includes('dss'));
        // Les passages GPX sont horodatés à la milliseconde. Conserver cette
        // unité jusqu’au score pour éviter les faux écarts entre ex æquo.
        let stageNeutralMs = 0, grossMs = 0, neutralMs = 0;
        let lastPen=null;
        let previousSpeed;
        const checkSpeed = (v, start, end, a, b) => {
            if (end <= start) return;
            const limit = zoneLimit ?? neutralLimit ?? general;
            if(rds) {
                // Une seule observation par point GPS, même si plusieurs contrôles
                // découpent le segment. Un point isolé ne forme pas une infraction.
                if(end!==b.time) return;
                const measured=b.speedKmh ?? v;
                if(!previousSpeed && a.speedKmh>limit && limit && start===a.time)
                    previousSpeed={time:a.time,speed:a.speedKmh,limit};
                const prev=previousSpeed;
                previousSpeed=limit && measured>limit ? {time:end,speed:measured,limit} : null;
                if(!previousSpeed || !prev || prev.limit!==limit || prev.time!==a.time) return;
                const dist=GeoTools.distance(a.lat,GeoTools._getLon(a),b.lat,GeoTools._getLon(b));
                if(!lastPen || lastPen.lastTime!==a.time || lastPen.limit!==limit) {
                    lastPen={type:'OVERSPEED',limit,startTime:a.time,distance:0,
                        speedSum:prev.speed,count:1,maxSpeed:prev.speed,sources:[]};
                    result.penaltiesBox.push(lastPen);
                }
                lastPen.distance+=dist;
                lastPen.speedSum+=measured;
                lastPen.count++;
                lastPen.maxSpeed=Math.max(lastPen.maxSpeed,measured);
                lastPen.maxOver=lastPen.maxSpeed-limit;
                lastPen.lastTime=end;
                lastPen.durationSeconds=(end-lastPen.startTime)/1000;
                lastPen.cost=ScoringEngine.timeGained(lastPen.distance,lastPen.speedSum/lastPen.count,limit,rules.survitesse);
                lastPen.sources=[{label:'Temps gagné',start:lastPen.startTime,end}];
                return;
            }
            if (limit && v > limit) {
                const source = zoneLimit != null ? 'DZ · WP '+(zoneIndex+1)
                    : neutralLimit != null ? (neutralStartPt.end==='fn'?'DN':'DT')+' · WP '+(neutralStartPt.index+1)
                    : 'Générale';
                let over = v - limit;
                let dtSeconds = (end - start) / 1000;
                let pen = over * dtSeconds * (rules.survitesse?.par_s ?? this.config.speedCoef ?? 1);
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
                zoneLimit = neutralLimit = pendingZone = previousSpeed = null;
                p_prev = p_curr;
                continue;
            }
            result.distanceTraveled += GeoTools.distance(p_prev.lat, GeoTools._getLon(p_prev), p_curr.lat, GeoTools._getLon(p_curr));
            const speed = GeoTools.speed(p_prev, p_curr);
            let ranges;
            const checkInterval=(start,end)=>{
                if(pendingZone && pendingZone.time<=end) {
                    const split=Math.max(start,pendingZone.time);
                    checkSpeed(speed,start,split,p_prev,p_curr);
                    zoneLimit=pendingZone.limit;
                    pendingZone=null;
                    checkSpeed(speed,split,end,p_prev,p_curr);
                } else checkSpeed(speed,start,end,p_prev,p_curr);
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
                // Le numéro du prochain point franchi doit dépasser la sortie prévue.
                // Dans le modèle RDS, il faut une vraie sortie validée.
                if(!rds && j>zoneEnd) zoneLimit=pendingZone=null;
                if(!rds && j>neutralEnd) neutralLimit=null;
                // v2.9.0.006: Le premier waypoint validé active le scoring de course
                result.racingStarted = true;

                // Les WPT précédents sont ratés
                if(!explicit || passage.control) for (let k = nextWptIdx; k < j; k++) {
                    if(explicit && result.wpLog[k]) continue;
                    let missed = wpts[k];
                    // Un contrôle manqué ne fournit aucun instant de franchissement.
                    // Invalider les paires incomplètes avant de traiter le contrôle suivant.
                    const missingRoles=missed.roles || [missed.type];
                    if (missingRoles.some(role=>role==='dss' || role==='ass')) {
                        inSpecial=false;
                        inNeutral=false;
                        if(!rds) neutralLimit=null;
                    }
                    if (missingRoles.some(role=>['dn','fn','dt','ft'].includes(role))) {
                        inNeutral=false;
                        if(!rds) neutralLimit=null;
                    }
                    if (!rds && missingRoles.some(role=>role==='dz' || role==='fz')) zoneLimit=null;
                    result.penaltiesBox.push({
                        type: 'WPT_MISSED', waypoint:missed,
                        desc: `Waypoint non validé: ${missed.name} (${missed.type.toUpperCase()})`,
                        cost: this.getMissedWptPenalty(missed.type)
                    });
                    result.wpLog[k]={ waypoint: missed, status: 'MISSED' };
                }

                result.wpLog[j]={ ...result.wpLog[j], waypoint:w, status:'VALID', dist:d, time, segment:i };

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
                const previousLimit=zoneLimit;
                if (roles.has('fz')) zoneLimit=pendingZone=null;
                if (roles.has('dz')) {
                    zoneIndex=j;
                    zoneEnd=endOf(j,'fz');
                    if(rules.debut_limite_dz==='sortie') {
                        pendingZone={time:exitTime(i,w),limit:w.speedLimit};
                        zoneLimit=roles.has('fz') ? Math.max(previousLimit || 0,w.speedLimit) : null;
                    } else zoneLimit=w.speedLimit || null;
                }
                if (roles.has('dn') || roles.has('dt')) {
                    if (inNeutral) result.review.push('Zone horaire déjà ouverte');
                    inNeutral = true;
                    neutralStartPt = {time, index:j, wp:w, end:roles.has('dn') ? 'fn' : 'ft'};
                    neutralLimit = w.speedLimit || null;
                    neutralEnd=endOf(j,neutralStartPt.end);
                }


                if(!explicit || passage.control) nextWptIdx = j + 1;
                // v2.9.0.009: Fin de course dès que tous les WP sont validés
                if (explicit ? passage===hits.at(-1) && hits.length===wpts.length : nextWptIdx >= wpts.length) {
                    result.racingEnded = true;
                }
                passage=passages.next().value;
            }

            checkInterval(cursor,p_curr.time);
            p_prev = p_curr;
        }

        // Check unreached ASS
        for (let j = explicit?0:nextWptIdx; j < wpts.length; j++) {
            const entry=result.wpLog[j];
            if(entry && (entry.status==='VALID' || !entry.waypoint)) continue;
            if(entry && (entry.waypoint.roles || [entry.waypoint.type]).some(r=>['dss','ass','dz','fz','dn','fn','dt','ft'].includes(r))) continue;
            let missed = wpts[j];
            result.penaltiesBox.push({
                type: 'WPT_MISSED', waypoint:missed,
                desc: `Waypoint non atteint: ${missed.name} (${missed.type.toUpperCase()})`,
                cost: this.getMissedWptPenalty(missed.type)
            });
            result.wpLog[j] ??= { waypoint: missed, status: explicit?'MISSED':'NOT_REACHED' };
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
        const reg=rules.regularite;
        const reference=reg?.reference_ms ?? Math.round((this.config.maxTimeSeconds || 0)*1000);
        const delta=netMs-reference;
        const excessMs=regularity && reference>0
            ? Math.round(Math.abs(delta)*(delta<0?(reg?.avance_par_s ?? 0):(reg?.retard_par_s ?? 1))) : 0;
        if(rules.temps_max_ms>0 && netMs>rules.temps_max_ms) result.review.push('Temps maximum dépassé');
        if(timed && (inSpecial || !result.stages.length || result.stages.length<wpts.filter(w=>(w.roles || [w.type]).includes('ass')).length)) {
            const proposal=ScoringEngine.proposedTime(rules,'non_arrive');
            if(proposal) {
                result.proposal=proposal;
                result.review.push('Étape non terminée · proposition à confirmer : '+proposal.temps_ms/1000+' s'+
                    (proposal.penalite!=null?', pénalité '+proposal.penalite:''));
            }
        }
        result.timePenalty = excessMs / 1000;
        result.totalBeforeLimit=result.penaltiesBox.reduce((acc,p)=>acc+Math.round(p.cost),0);
        result.totalPenalties=Math.min(result.totalBeforeLimit,rules.penalite_max ?? Infinity);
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
