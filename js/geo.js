// Mathématiques et Géospatial

if (typeof window !== "undefined") window.haversineDistance = function(p1, p2) {
    if (!p1 || !p2) return 0;
    return GeoTools.distance(p1.lat, p1.lng ?? p1.lon, p2.lat, p2.lng ?? p2.lon);
};
class GeoTools {
    // Découpage d'un trajet à vitesse constante par l'union des couloirs
    // du roadbook. Chaque tronçon est un rectangle et deux disques.
    static corridor(route, radius) {
        const blocks=[];
        let block;
        for (let i=1;i<route.length;i++) {
            const a=route[i-1], b=route[i];
            if (b.segmentStart) continue;
            if (!block || block.lines.length===32) {
                block={lines:[],south:Infinity,north:-Infinity,east:-Infinity,west:Infinity};
                blocks.push(block);
            }
            block.lines.push([a,b]);
            block.south=Math.min(block.south,a.lat,b.lat);
            block.north=Math.max(block.north,a.lat,b.lat);
            block.west=Math.min(block.west,this._getLon(a),this._getLon(b));
            block.east=Math.max(block.east,this._getLon(a),this._getLon(b));
        }
        if (!blocks.length) throw new RangeError('Mode précision : tracé de référence absent');
        return (a,b)=>{
            const my=6371000*Math.PI/180, mx=my*Math.cos((a.lat+b.lat)*Math.PI/360);
            const lon=this._getLon(a), endLon=this._getLon(b);
            const dx=(endLon-lon)*mx, dy=(b.lat-a.lat)*my, speed2=dx*dx+dy*dy;
            const r=radius+1e-7;
            const inside=[];
            const add=(start,end)=>{
                if (start<1 && end>0 && end>start) inside.push([Math.max(0,start),Math.min(1,end)]);
            };
            const disk=(x,y)=>{
                if (!speed2) {
                    if (x*x+y*y<=r*r) add(0,1);
                    return;
                }
                const cross=x*dy-y*dx;
                const discriminant=r*r*speed2-cross*cross;
                if (discriminant<0) return;
                const mid=(x*dx+y*dy)/speed2, half=Math.sqrt(discriminant)/speed2;
                add(mid-half,mid+half);
            };
            for (const box of blocks) {
                if (box.south>Math.max(a.lat,b.lat)+r/my || box.north<Math.min(a.lat,b.lat)-r/my ||
                    box.west>Math.max(lon,endLon)+r/mx || box.east<Math.min(lon,endLon)-r/mx) continue;
                for (const [p,q] of box.lines) {
                    const x=(this._getLon(p)-lon)*mx, y=(p.lat-a.lat)*my;
                    const u=(this._getLon(q)-lon)*mx, v=(q.lat-a.lat)*my;
                    if (Math.min(x,u)>Math.max(0,dx)+r || Math.max(x,u)<Math.min(0,dx)-r ||
                        Math.min(y,v)>Math.max(0,dy)+r || Math.max(y,v)<Math.min(0,dy)-r) continue;
                    disk(x,y);
                    disk(u,v);
                    const length=Math.hypot(u-x,v-y);
                    if (!length) continue;
                    const ex=(u-x)/length, ey=(v-y)/length;
                    let start=0,end=1;
                    function clip(pos,delta,low,high) {
                        if (!delta) return pos>=low && pos<=high;
                        const l=(low-pos)/delta, h=(high-pos)/delta;
                        start=Math.max(start,Math.min(l,h));
                        end=Math.min(end,Math.max(l,h));
                        return end>start;
                    }
                    if (clip(-x*ex-y*ey,dx*ex+dy*ey,0,length) &&
                        clip(x*ey-y*ex,dy*ex-dx*ey,-r,r)) add(start,end);
                }
            }
            const outside=[];
            let cursor=0;
            for (const [start,end] of inside.sort((p,q)=>p[0]-q[0])) {
                if (start>cursor) outside.push([cursor,start]);
                cursor=Math.max(cursor,end);
                if (cursor>=1) break;
            }
            if (cursor<1) outside.push([cursor,1]);
            return outside.map(pair=>pair.map(f=>Math.round(a.time+f*(b.time-a.time))))
                .filter(([start,end])=>end>start);
        };
    }

    // Même découpage temporel pour les surcouches Leaflet et PDF.
    static penaltyLines(tracks,penalties,type) {
        const lines=[];
        let i=1;
        for (const pen of penalties) {
            if (pen.type!==type) continue;
            while (i<tracks.length && tracks[i].time<=pen.startTime) i++;
            const line=[];
            for (let j=i;j<tracks.length && tracks[j-1].time<pen.lastTime;j++) {
                const a=tracks[j-1],b=tracks[j];
                if (b.segmentStart) break;
                const at=t=>{
                    const f=(t-a.time)/(b.time-a.time);
                    return [a.lat+(b.lat-a.lat)*f,this._getLon(a)+(this._getLon(b)-this._getLon(a))*f];
                };
                if (!line.length) line.push(at(Math.max(a.time,pen.startTime)));
                line.push(at(Math.min(b.time,pen.lastTime)));
            }
            if (line.length>1) lines.push(line);
        }
        return lines;
    }


    static _getLon(p) { return p.lon !== undefined ? p.lon : p.lng; }
    static _getLat(p) { return p.lat; }

    // Intersection segment / disque en projection locale. Le premier point
    // déjà dans le disque compte à son propre instant.
    static entryFraction(w, a, b) {
        const scale = 6371000 * Math.PI / 180;
        const lonScale = scale * Math.cos(w.lat * Math.PI / 180);
        const x = (this._getLon(a) - this._getLon(w)) * lonScale;
        const y = (a.lat - w.lat) * scale;
        const dx = (this._getLon(b) - this._getLon(a)) * lonScale;
        const dy = (b.lat - a.lat) * scale;
        const c = x*x + y*y - w.clear*w.clear;
        if (c <= 0) return 0;
        const aa = dx*dx + dy*dy;
        const h = x*dx + y*dy;
        const disc = h*h - aa*c;
        if (!aa || disc < 0 || h >= 0) return null;
        const t = c / (-h + Math.sqrt(disc));
        return t <= 1 ? t : null;
    }

    /**
     * Calcule la distance en mètres entre deux coordonnées géographiques
     * Formule de Haversine
     */
    static distance(lat1, lon1, lat2, lon2) {
        const R = 6371e3; // Rayon de la terre en mètres
        const φ1 = lat1 * Math.PI / 180;
        const φ2 = lat2 * Math.PI / 180;
        const Δφ = (lat2 - lat1) * Math.PI / 180;
        const Δλ = (lon2 - lon1) * Math.PI / 180;

        const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
                  Math.cos(φ1) * Math.cos(φ2) *
                  Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

        return R * c; // mètres
    }

    /**
     * Calcule la vitesse en km/h entre deux points horaires
     */
    static speed(pt1, pt2) {
        if (!Number.isFinite(pt1.time) || !Number.isFinite(pt2.time) || pt1.time === pt2.time) return 0;
        const d = this.distance(pt1.lat, this._getLon(pt1), pt2.lat, this._getLon(pt2));
        const t = Math.abs(pt2.time - pt1.time) / 1000;
        return (d / t) * 3.6;
    }

    /**
     * Distance minimale d'un point à un segment géospatial
     */
    static pointToSegmentDistance(p, a, b) {
        const lat2m = 111132;
        // v2.9.0.005: Utiliser la latitude moyenne du segment [A,B] pour une projection locale plus stable
        const midLat = (a.lat + b.lat) / 2;
        const lon2m = 111132 * Math.cos(midLat * Math.PI / 180);

        const px = this._getLon(p) * lon2m, py = p.lat * lat2m;
        const ax = this._getLon(a) * lon2m, ay = a.lat * lat2m;
        const bx = this._getLon(b) * lon2m, by = b.lat * lat2m;

        const l2 = (ax - bx) ** 2 + (ay - by) ** 2;
        if (l2 === 0) return this.distance(p.lat, this._getLon(p), a.lat, this._getLon(a));

        let t = ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l2;
        t = Math.max(0, Math.min(1, t));

        const projx = ax + t * (bx - ax);
        const projy = ay + t * (by - ay);

        return this.distance(p.lat, this._getLon(p), projy / lat2m, projx / lon2m);
    }

    /**
     * Algorithme de Ramer-Douglas-Peucker pour simplifier un tracé
     */
    static simplifyPath(points, epsilon) {
        if (points.length <= 2) return points;

        let dmax = 0;
        let index = 0;
        const end = points.length - 1;

        for (let i = 1; i < end; i++) {
            const d = this.pointToSegmentDistance(points[i], points[0], points[end]);
            if (d > dmax) {
                index = i;
                dmax = d;
            }
        }

        if (dmax > epsilon) {
            const res1 = this.simplifyPath(points.slice(0, index + 1), epsilon);
            const res2 = this.simplifyPath(points.slice(index), epsilon);
            return res1.slice(0, res1.length - 1).concat(res2);
        } else {
            return [points[0], points[end]];
        }
    }
}
