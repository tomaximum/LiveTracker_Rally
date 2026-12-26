/**
 * RallyMap — Carte interactive Leaflet pour RallyRanking
 */
class RallyMap {
    constructor(containerId) {
        this.containerId = containerId;
        this.map = null;
        this.roadbookLayer = null;
        this.competitorLayers = Object.create(null); // { name: { group, polyline, color } }
        this.highlightedName = null;

        this.palette = [
            '#FF6B6B', '#4ECDC4', '#FFE66D', '#A29BFE',
            '#FD79A8', '#00CEC9', '#FDCB6E', '#74B9FF',
            '#E17055', '#55EFC4', '#6C5CE7', '#FAB1A0'
        ];
        this.colorIndex = 0;
        this.competitorColors = Object.create(null);

        this._init();
    }

    _label(value) {
        const text=document.createElement('span');
        text.textContent=String(value);
        return text.innerHTML;
    }

    _init() {
        this.map = L.map(this.containerId, {
            center: [46.5, 2.5],
            zoom: 6,
            zoomControl: true
        });

        const osm = L.tileLayer(
            'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
            { attribution: '© OpenStreetMap contributors', maxZoom: 19 }
        );
        const sat = L.tileLayer(
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            { attribution: '© Esri World Imagery', maxZoom: 19 }
        );
        const topo = L.tileLayer(
            'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
            { attribution: '© OpenTopoMap', maxZoom: 17 }
        );

        osm.addTo(this.map);

        this._overlays = Object.create(null);
        this._activeLayer = 'osm';
        this._baseLayers = { 'osm': osm, 'satellite': sat, 'topo': topo };

        this._layerControl = L.control.layers(null, this._overlays, {
            position: 'topright',
            collapsed: false
        }).addTo(this.map);

        // Bind custom UI buttons
        const layerBtns = document.querySelectorAll('#rr-map-controls .map-ctrl-btn');
        layerBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const layerKey = btn.dataset.rrlayer;
                if (layerKey === this._activeLayer) return;
                this.map.removeLayer(this._baseLayers[this._activeLayer]);
                this._baseLayers[layerKey].addTo(this.map);
                this._activeLayer = layerKey;
                layerBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            });
        });

        // ── Ré-appliquer les styles après un toggle du contrôle de couches ──
        this.map.on('overlayremove',e=>{
            if(this.highlightedName && this.competitorLayers[this.highlightedName]?.group===e.layer)
                this.clearHighlight();
        });
        this.map.on('overlayadd', (e) => {
            // On cherche quel concurrent correspond à cette couche
            const entry = Object.entries(this.competitorLayers).find(([n, v]) => v.group === e.layer);
            if (entry) {
                const [name, data] = entry;
                // Si quelqu'un est mis en évidence, on applique le style correspondant (faded ou non)
                if (this.highlightedName) {
                    this._applyStyleToEntry(name, data, name === this.highlightedName);
                } else {
                    this._applyStyleToEntry(name, data, true); // Reset normal
                }
            }
        });
    }

    // ── Roadbook ──────────────────────────────────────────────────────

    renderRoadbook(waypoints, trackPoints) {
        if (this.roadbookLayer) {
            this.map.removeLayer(this.roadbookLayer);
            this._layerControl.removeLayer(this.roadbookLayer);
        }
        this.roadbookLayer = L.layerGroup();

        const routeLatLngs = [];
        for (const point of trackPoints || []) {
            if (!routeLatLngs.length || point.segmentStart) routeLatLngs.push([]);
            routeLatLngs.at(-1).push([point.lat, point.lng ?? point.lon]);
        }
        if (routeLatLngs.some(segment => segment.length > 1)) {
            L.polyline(routeLatLngs, {
                color: '#1565C0',
                weight: 5,
                opacity: 1,
                lineJoin: 'round',
                lineCap: 'round'
            }).addTo(this.roadbookLayer);

            L.polyline(routeLatLngs, {
                color: '#FFFFFF',
                weight: 8,
                opacity: 0.35,
                lineJoin: 'round',
                lineCap: 'round'
            }).addTo(this.roadbookLayer);
        }

        waypoints.forEach((w, idx) => {
            const fillColor = this._wptColor(w.type);
            const markerLon = w.lng !== undefined ? w.lng : w.lon;
            const marker = L.circleMarker([w.lat, markerLon], {
                radius: 9,
                fillColor,
                color: '#fff',
                weight: 2.5,
                fillOpacity: 1,
                zIndexOffset: 500
            });
            marker.bindTooltip(
                `<strong>${this._label(w.name || idx + 1)}</strong> — ${this._wptLabel(w.type)}<br>Open: ${w.open} m / Clear: ${w.clear} m`,
                { direction: 'top', offset: [0, -10] }
            );
            marker.addTo(this.roadbookLayer);

            // Étiquette textuelle bien visible (fond sombre) pour contraster avec la carte claire
            L.marker([w.lat, markerLon], {
                icon: L.divIcon({
                    className: 'waypoint-label-rr',
                    html: `<div style="background:var(--bg-card); color:var(--text-bright); padding:2px 6px; border-radius:4px; font-size:10px; font-weight:700; white-space:nowrap; border:1px solid var(--border); box-shadow:0 2px 4px rgba(0,0,0,0.5);">${this._label(w.name || idx + 1)}</div>`,
                    iconSize: null, // Allow auto width
                    iconAnchor: [-10, 10] // Push slightly right and bottom
                }),
                zIndexOffset: 600
            }).addTo(this.roadbookLayer);
        });

        this.roadbookLayer.addTo(this.map);
        this._overlays['📍 Roadbook'] = this.roadbookLayer;
        this._layerControl.addOverlay(this.roadbookLayer, '📍 Roadbook');

        const pts = (trackPoints && trackPoints.length > 0) ? trackPoints : waypoints.map(w => ({ lat: w.lat, lng: w.lng !== undefined ? w.lng : w.lon }));
        if (pts.length > 0) {
            this.map.fitBounds(L.latLngBounds(pts.map(p => [p.lat, p.lng !== undefined ? p.lng : p.lon])), { padding: [30, 30] });
        }
    }

    // ── Concurrent ────────────────────────────────────────────────────

    getColor(name) {
        if (!this.competitorColors[name]) {
            this.competitorColors[name] = this.palette[this.colorIndex % this.palette.length];
            this.colorIndex++;
        }
        return this.competitorColors[name];
    }

    renderCompetitor(name, tracks, wpLog, penalties=[]) {
        this.removeCompetitor(name);

        const color = this.getColor(name);
        // Utilisation de FeatureGroup pour un meilleur support des styles et bringToFront
        const group = L.featureGroup();
        let polyline = null;

        if (tracks && tracks.length > 1) {
            const latlngs = tracks.map(p => [p.lat, p.lon]);
            polyline = L.polyline(latlngs, {
                color,
                weight: 4,
                opacity: 1,
                lineJoin: 'round',
                lineCap: 'round'
            });

            const tooltip=document.createElement('span');
            const off=penalties.filter(p=>p.type==='OFFTRACK').reduce((n,p)=>n+p.durationSeconds,0);
            tooltip.textContent=name+(off ? ' · Hors couloir '+off.toFixed(1)+' s' : '');
            polyline.bindTooltip(tooltip,{sticky:true});
            polyline.addTo(group);
            const lines=GeoTools.penaltyLines(tracks,penalties,'OFFTRACK');
            if (lines.length) L.polyline(lines,{
                color:'#f39c12',weight:6,opacity:0.8,dashArray:'10, 5'
            }).addTo(group);
        }

        group.addTo(this.map);
        this.competitorLayers[name] = { group, polyline, color, wpLog };
        this._overlays[name] = group;
        this._layerControl.addOverlay(group, `<span style="color:${color};font-size:1.1em">●</span> ${this._label(name)}`);
    }

    removeCompetitor(name) {
        if (this.competitorLayers[name]) {
            this.map.removeLayer(this.competitorLayers[name].group);
            this._layerControl.removeLayer(this.competitorLayers[name].group);
            delete this.competitorLayers[name];
            delete this._overlays[name];
        }
    }

    changeCompetitorColor(name, newColor) {
        const entry = this.competitorLayers[name];
        if (!entry) return;
        entry.color = newColor;
        this.competitorColors[name] = newColor;
        if (entry.polyline) {
            entry.polyline.setStyle({ color: newColor });
        }
        this._layerControl.removeLayer(entry.group);
        this._layerControl.addOverlay(entry.group, `<span style="color:${newColor};font-size:1.1em">●</span> ${this._label(name)}`);
    }

    _clearFocusLayers() {
        for(const key of ['_tempPenLayer','_penPopup','_checks']) {
            if(this[key]) this.map.removeLayer(this[key]);
            this[key]=null;
        }
    }

    clearAllCompetitors() {
        this._clearFocusLayers();
        this.highlightedName=null;
        Object.keys(this.competitorLayers).forEach(n => this.removeCompetitor(n));
        this.colorIndex = 0;
        this.competitorColors = Object.create(null);
    }

    // ── Mise en évidence ─────────────────────────────────────────────

    highlightCompetitor(name,fit=true,controlIndex=null) {
        this._clearFocusLayers();
        const entry=this.competitorLayers[name];
        if(!entry) return this.clearHighlight();
        this.highlightedName=name;
        if(!this.map.hasLayer(entry.group)) entry.group.addTo(this.map);
        for(const [key,data] of Object.entries(this.competitorLayers))
            this._applyStyleToEntry(key,data,key===name);

        // Seul le concurrent actif porte ses validations sur la carte.
        this._checks=L.layerGroup().addTo(this.map);
        for(const [index,item] of (entry.wpLog || []).entries()) {
            if(controlIndex!==null && index!==controlIndex) continue;
            const w=item.waypoint;
            const valid=item.status==='VALID';
            const label=document.createElement('span');
            label.textContent=name+' · WP '+(index+1)+' · '+w.name+' · '+(valid ?
                'Validé à '+new Date(item.time).toISOString().slice(0,23).replace('T',' ')+' UTC' : 'Non validé');
            if(controlIndex!==null && Number.isFinite(w.clear) && w.clear>0) {
                const zone=L.circle([w.lat,w.lon ?? w.lng],{
                    radius:w.clear,color:valid?'#00b894':'#f87171',weight:2,fillOpacity:0.1
                }).addTo(this._checks);
                this.map.fitBounds(zone.getBounds(),{padding:[35,35],maxZoom:17,animate:false});
            } else if(controlIndex!==null) this.map.setView([w.lat,w.lon ?? w.lng],16,{animate:false});
            L.circleMarker([w.lat,w.lon ?? w.lng],{
                radius:7,fillColor:valid?'#00b894':'#d63031',color:'#fff',weight:2,fillOpacity:1
            }).bindTooltip(label,{direction:'top',offset:[0,-8]}).addTo(this._checks);
        }
        if(fit && entry.polyline)
            this.map.fitBounds(entry.polyline.getBounds(),{padding:[40,40],maxZoom:17});
    }

    clearHighlight() {
        this._clearFocusLayers();
        this.highlightedName=null;
        for(const [name,data] of Object.entries(this.competitorLayers))
            this._applyStyleToEntry(name,data,true);
    }

    focusOnPenalty(name,pen,competitorTracks=[]) {
        this.highlightCompetitor(name,false);
        let bounds,location;
        if(pen.waypoint) {
            const w=pen.waypoint;
            location=[w.lat,w.lon ?? w.lng];
            bounds=L.latLngBounds([location]);
        } else if (['OVERSPEED','OFFTRACK'].includes(pen.type)) {
            const [line]=GeoTools.penaltyLines(competitorTracks,[pen],pen.type);
            if(!line) return;
            bounds=L.latLngBounds(line);
            this._tempPenLayer=L.polyline(line,{
                color:pen.type==='OFFTRACK'?'#ffab25':'#ff3434',weight:8,opacity:0.95
            }).addTo(this.map);
            location=line[Math.floor((line.length-1)/2)];
        }
        if(!bounds?.isValid()) return;
        this.map.fitBounds(bounds,{padding:[40,40],maxZoom:16,animate:false});
        const label=document.createElement('strong');
        label.textContent=name+' · '+pen.desc+' · +'+Math.round(pen.cost)+' s';
        this._penPopup=L.popup().setLatLng(location).setContent(label).openOn(this.map);
    }

    // ── Styles internes ───────────────────────────────────────────────

    _applyStyleToEntry(name, data, isActive) {
        const { polyline, group } = data;
        if (!polyline) return;

        // Mise à jour de l'opacité et de l'épaisseur
        polyline.setStyle({
            opacity: isActive ? 1 : 0.12,
            weight: isActive ? 5 : 3
        });

        // Gestion de l'ordre d'affichage (Z-index)
        if (isActive && this.map.hasLayer(group)) {
            group.bringToFront();
        }
    }

    _wptColor(type) {
        const colors = {
            dss: '#2ECC71', ass: '#E74C3C',
            dz: '#F39C12',  fz: '#27AE60',
            wpm: '#3498DB', wpe: '#3498DB', wpv: '#9B59B6',
            wps: '#E67E22', wpn: '#C0392B', wpc: '#1ABC9C',
            wpp: '#E91E8C',  // WP Précision — magenta distinct du tracé bleu
            checkpoint: '#1ABC9C',
            dn: '#95A5A6', fn: '#95A5A6',
            dt: '#BDC3C7', ft: '#BDC3C7'
        };
        return colors[(type || '').toLowerCase()] || '#3498DB';
    }

    _wptLabel(type) {
        // Labels lisibles pour chaque type de waypoint (nomenclature rally)
        const labels = {
            dss: 'Début de spéciale (DSS)',
            ass: 'Arrêt de spéciale (ASS)',
            dz:  'Début de zone (DZ)',
            fz:  'Fin de zone (FZ)',
            wpm: 'WP Masqué',
            wpe: 'WP Éclipse',
            wpv: 'WP Visible',
            wps: 'WP Sécurité',
            wpn: 'WP Navigation',
            wpc: 'WP Caché',
            wpp: 'WP Précision',   // Waypoint precision (caché + validation stricte)
            checkpoint: 'WP Caché',
            dn:  'Début neutralisation',
            fn:  'Fin neutralisation',
            dt:  'Début transfert',
            ft:  'Fin transfert'
        };
        return labels[(type || '').toLowerCase()] || (type || '').toUpperCase();
    }
}
