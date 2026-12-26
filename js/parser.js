class GPXParser {
  static getAllElements(xml, nodeName) {
      // Une trace peut combiner un préfixe et le namespace GPX par défaut.
      const nodes = Array.from(xml.getElementsByTagNameNS?.("*", nodeName) || []);
      if (!nodes.length) return Array.from(xml.getElementsByTagName(nodeName));
      return nodes;
  }

  static isGPX(node) {
      return !node.namespaceURI || /^https?:\/\/www\.topografix\.com\/GPX\/1\/[01]\/?$/.test(node.namespaceURI);
  }

  static points(xml, tag) {
      return this.getAllElements(xml,tag).filter(node=>{
          if (!this.isGPX(node)) return false;
          for(let parent=node.parentElement;parent;parent=parent.parentElement) {
              if(parent.localName==='extensions' || !this.isGPX(parent)) return false;
          }
          return true;
      });
  }

  static coordinate(point,key) {
      const raw=point.getAttribute(key)?.trim();
      return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw || '') ? Number(raw) : NaN;
  }

  static pointTime(point) {
      const nodes=this.getAllElements(point,'time').filter(n=>
          (!n.parentNode || n.parentNode===point) && this.isGPX(n));
      if(!nodes.length) return {time:null};
      if(nodes.length!==1 || nodes[0].childElementCount) return {time:NaN};
      const raw=nodes[0].textContent.trim();
      // Date.parse normalise certaines dates impossibles (31 février, par exemple).
      const match=/^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))?$/i.exec(raw);
      if(!match) return {time:NaN};
      const [,year,month,day,zone]=match;
      const leap=year%4===0 && (year%100!==0 || year%400===0);
      const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
      if(+month<1 || +month>12 || +day<1 || +day>days[month-1]) return {time:NaN};
      const time=Date.parse(raw);
      return zone?{time}:{time,localTime:true};
  }

  /**
   * Parse a GPX string and returns tracks and waypoints
   * @param {string} gpxString 
   */
  static parse(gpxString, { pilot = false } = {}) {
      const parser = new DOMParser();
      // Remove bad characters if any or just parse
      const xml = parser.parseFromString(gpxString, "text/xml");
      
      const errorNode = xml.querySelector("parsererror");
      if (errorNode) {
          console.error("XML Parsing Error", errorNode.textContent);
          throw new Error("Erreur lors de la lecture du fichier GPX. Le format est invalide.");
      }

      if (xml.documentElement.localName !== 'gpx') throw new Error('Racine GPX attendue');
      if (!this.isGPX(xml.documentElement)) throw new Error('Espace de noms GPX non reconnu');
      const nodes=this.points(xml,'trkpt');
      const trackPoints = this.extractTrackPoints(xml, true, nodes);
      const routePoints = this.extractRoutePoints(xml, nodes, trackPoints);
      const allWaypoints = this.extractWaypoints(xml, true);
      const waypoints = allWaypoints.filter(w => w.isScoringWpt);

      const segments = [];
      for (const point of routePoints) {
          if (!segments.length || point.segmentStart) segments.push([]);
          segments.at(-1).push(point);
      }
      const issues = pilot ? [] : this.audit(waypoints);
      const warn = (message,wp) => issues.push({message,wp,blocking:false});
      if (!pilot) {
          const timed=trackPoints.some(p=>p.time!==null);
          if(timed) {
              const bad=trackPoints.findIndex((p,i)=>!Number.isFinite(p.time) ||
                  (i>0 && (p.segmentStart || p.time<=trackPoints[i-1].time)));
              if(bad>=0) warn('Référence de régularité indisponible · heure ou continuité à vérifier au point '+(bad+1));
              if(trackPoints.some(p=>p.localTime)) warn('Heure sans fuseau · interprétation locale du navigateur.');
          }
          for (const wp of allWaypoints) {
              if (!wp.isScoringWpt && wp.roles.some(role => role !== 'note'))
                  warn(wp.name + " : contrôle ignoré, rayons absents",wp);
              if (wp.defaultClear) warn(wp.name + " : rayon de validation par défaut (90 m)",wp);
          }
          if (!routePoints.some((pt,i)=>i && !pt.segmentStart))
              warn("Tracé insuffisant : contrôle du corridor indisponible.");
          if (!waypoints.some(w=>w.roles.includes('dss'))) warn("Aucune spéciale DSS/ASS définie.");
      }
      const diagnostics = issues.map(issue=>issue.message);
      return { trackPoints, routePoints, waypoints, route: routePoints, segments, diagnostics, issues, allWaypoints };
  }

  static audit(waypoints) {
      const issues = [];
      const fail = (wp,reason)=>issues.push({wp,message:wp.name+' : '+reason,blocking:true});
      const pairs = [['dss','ass'],['dz','fz'],['dn','fn'],['dt','ft']];
      const active = new Map();
      for (const wp of waypoints) {
          for (const [start,end] of pairs) {
              if (wp.roles.includes(end) && !active.delete(start)) fail(wp,end+' sans '+start);
          }
          if (wp.roles.includes('dss') && (active.has('dn') || active.has('dt')))
              fail(wp,'zone horaire ouverte avant le départ');
          if (wp.roles.includes('ass') && (active.has('dn') || active.has('dt')))
              fail(wp,'zone horaire ouverte à l’arrivée');
          for (const [start,end] of pairs) {
              if (!wp.roles.includes(start)) continue;
              if (active.has(start)) fail(active.get(start),end+' manquant');
              if ((start==='dn' && active.has('dt')) || (start==='dt' && active.has('dn')))
                  fail(wp,'neutralisation et transfert superposés');
              if (start==='dz' && !(wp.speedLimit>0)) fail(wp,'vitesse absente');
              active.set(start,wp);
          }
      }
      for (const [start,end] of pairs) if (active.has(start)) fail(active.get(start),end+' manquant');
      return issues;
  }

  static diagnose(waypoints) {
      return this.audit(waypoints).map(issue=>issue.message);
  }

  // Points avec timestamp obligatoire — pour le calcul des concurrents
  static extractTrackPoints(xml, pilot = false, trkpts=this.points(xml,'trkpt')) {
      return trkpts.map((pt, index) => {
          const lat = this.coordinate(pt,'lat');
          const lon = this.coordinate(pt,'lon');
          return {id:index,lat,lon,...this.pointTime(pt),segmentStart:index>0 && pt.parentNode!==trkpts[index-1].parentNode};
      }).filter(pt => pilot || pt.time !== null);
  }

  // Tous les points de trace — pour l'affichage du roadbook ou de la trace sur la carte (pas de temps requis)
  static extractRoutePoints(xml,trkpts=this.points(xml,'trkpt'),tracks=null) {
      // Tenter de récupérer trkpt (tracks) OU rtept (routes)
      const rtepts = this.points(xml, 'rtept');
      const allPts = trkpts.length >= rtepts.length ? trkpts : rtepts;
      
      return allPts.map((pt, index) => {
          const lat = this.coordinate(pt,'lat');
          const lon = this.coordinate(pt,'lon');
          if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new Error("Point GPS invalide : " + (index+1));
          const ele = this.getAllElements(pt, 'ele')[0]?.textContent;
          const time = tracks && allPts===trkpts ? tracks[index].time : this.pointTime(pt).time;
          return { id:index, lat, lon, lng:lon, ele:ele ? Number(ele) : null,
              time,
              segmentStart:index > 0 && pt.parentNode !== allPts[index-1].parentNode };
      });
  }

  static getExtNode(wpt, tagName) {
      const ext = wpt.getElementsByTagNameNS("*", "extensions")[0];
      if (!ext) return null;

      // 1. Essai avec le namespace wildcard
      let nodes = wpt.getElementsByTagNameNS("*", tagName);
      if (nodes.length > 0 && nodes[0].parentNode.nodeName !== 'wpt') return nodes[0];
      
      // 2. Essai sans prefix (si le xml utilise le namespace par défaut mal configuré)
      nodes = wpt.getElementsByTagName(tagName);
      if (nodes.length > 0 && nodes[0].parentNode.nodeName !== 'wpt') return nodes[0];

      // 3. Essai explicite
      nodes = wpt.getElementsByTagName(`openrally:${tagName}`);
      if (nodes.length > 0) return nodes[0];

      // 4. Fallback manuel en inspectant le nom local
      const allExts = ext.getElementsByTagName("*");
      for (let i = 0; i < allExts.length; i++) {
          let nodeName = allExts[i].localName || allExts[i].nodeName;
          if (nodeName.includes(":")) nodeName = nodeName.split(":")[1];
          if (nodeName === tagName) return allExts[i];
      }

      return null;
  }

  static extractWaypoints(xml, includeNotes = false) {
      const wpts = this.points(xml, "wpt");
      
      const imperial = this.getAllElements(xml, 'units').find(n=>
          this.isGPX(n) || /^https?:\/\/www\.openrally\.org\//i.test(n.namespaceURI))?.textContent.trim() === 'statute';
      let parsedWpts = wpts.map((wpt,index) => {
          const numeric = value => {
              const raw = value?.trim();
              if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw || '') || !Number.isFinite(Number(raw)))
                  throw Error('Valeur GPX invalide au waypoint ' + (index + 1));
              return Number(raw);
          };
          const lat = numeric(wpt.getAttribute("lat"));
          const lon = numeric(wpt.getAttribute("lon"));
          const nameNode = wpt.getElementsByTagNameNS("*", "name")[0];
          const name = nameNode ? nameNode.textContent : "WPT";
          const descNode = wpt.getElementsByTagNameNS("*", "desc")[0];
          const desc = descNode ? descNode.textContent : "";

          const roles = new Set();
          let type = null;
          let openRaw = null;
          let clearRaw = null;
          let speedLimit = null;
          let timecontrol = null;
          let neutralization = null;

          // 1. Recherche du noeud OpenRally (ex: <openrally:dss open="800" clear="90">)
          const ext = wpt.getElementsByTagNameNS("*", "extensions")[0];
          let orNode = null;
          
          if (ext) {
              const children = ext.children;
              for (let i = 0; i < children.length; i++) {
                  const child = children[i];
                  const prefix = child.prefix || (child.nodeName.includes(':') ? child.nodeName.split(':')[0] : '');
                  const localName = child.localName ? child.localName.toLowerCase() : '';
                  const nodeNameLower = child.nodeName.toLowerCase();
                  
                  // Verification si c'est la balise du type de waypoint
                  // On trouve la balise si elle a open et clear, OU si c'est un nom connu
                  const isKnownType = ['dss', 'ass', 'dz', 'fz', 'wpm', 'wpe', 'wps', 'wpc', 'wpv', 'wpp', 'wpn', 'checkpoint', 'dn', 'fn', 'dt', 'ft'].includes(localName);
                  const hasProps = child.hasAttribute('open') || child.hasAttribute('clear');

                  // Si c'est un tag OpenRally décrivant le waypoint scoring
                  if ((prefix === 'openrally' || isKnownType) && (hasProps || isKnownType)) {
                      orNode = child;
                      
                      // Gestion de priorité pour éviter qu'un "DZ" n'écrase un "DT" ou "DN"
                      let candidateType = localName === 'waypointextension' ? null : localName;
                      const tPriority = { 'dss': 100, 'ass': 100, 'dn': 90, 'dt': 90, 'fn': 90, 'ft': 90, 'checkpoint': 80, 'dz': 50, 'fz': 50 };
                      if (candidateType && isKnownType) {
                          roles.add(candidateType);
                          let curPrio = type ? (tPriority[type] || 10) : -1;
                          let newPrio = tPriority[candidateType] || 10;
                          if (newPrio > curPrio) {
                              type = candidateType;
                          }
                      } else if (!type && candidateType) {
                          type = candidateType;
                      }
                      
                      if (child.hasAttribute('open')) openRaw = numeric(child.getAttribute('open'));
                      if (child.hasAttribute('clear')) clearRaw = numeric(child.getAttribute('clear'));
                      if (child.hasAttribute('speed')) speedLimit = numeric(child.getAttribute('speed'));
                      if (child.hasAttribute('time')) timecontrol = numeric(child.getAttribute('time')) / 60;
                  }

                  // 1.b Support aussi de la structure enfant (<openrally:open>800</openrally:open>)
                  if (localName === 'open' && child.textContent) openRaw = numeric(child.textContent);
                  if (localName === 'clear' && child.textContent) clearRaw = numeric(child.textContent);
                  if (localName === 'waypointtype' && child.textContent) type = child.textContent.toLowerCase().trim();
                  if (localName === 'speed' && child.textContent) speedLimit = numeric(child.textContent);
              }
          }

          // 2. Recherche des autres balises spécifiques (timecontrol, neutralization, speed) si non trouvées
          if (speedLimit === null) {
              const spNode = this.getExtNode(wpt, "speed");
              if (spNode && spNode.textContent) speedLimit = numeric(spNode.textContent);
          }
          
          const tcNode = this.getExtNode(wpt, "timecontrol");
          if (tcNode && tcNode.hasAttribute("allowed")) {
              timecontrol = numeric(tcNode.getAttribute("allowed"));
          }

          const neutralNode = this.getExtNode(wpt, "neutralization");
          if (neutralNode && neutralNode.textContent) {
              neutralization = numeric(neutralNode.textContent) / 60;
          }

          // 3. Fallback "Rally Navigator" (desc) uniquement si absent du XML formel
          let open = openRaw !== null ? openRaw : this.extractFromDesc(desc, "O=");
          let clear = clearRaw !== null ? clearRaw : this.extractFromDesc(desc, "C=");
          if (speedLimit === null) speedLimit = this.extractFromDesc(desc, "S=");
          if (timecontrol === null) timecontrol = this.extractFromDesc(desc, "T=");
          if (neutralization === null) neutralization = this.extractFromDesc(desc, "N=");

          // Détermination de si c'est un waypoint de compétition ou juste une info visuelle
          // Si on n'a ni OPEN ni CLEAR, ce n'est pas un waypoint validable
          let isScoringWpt = true;
          if (open === null && clear === null) {
              isScoringWpt = false;
          }

          // 4. Support étendu pour les balises génériques <sym> et <type> (Tripy, MapSource, Garmin)
          const validTypes = ['dss', 'ass', 'dz', 'fz', 'wpm', 'wpe', 'wps', 'wpc', 'wpv', 'wpp', 'wpn', 'checkpoint', 'dn', 'fn', 'dt', 'ft'];
          const tPriorityGlobal = { 'dss': 100, 'ass': 100, 'dn': 90, 'dt': 90, 'fn': 90, 'ft': 90, 'checkpoint': 80, 'dz': 50, 'fz': 50 };
          
          const symNode = wpt.getElementsByTagNameNS("*", "sym")[0];
          if (symNode && symNode.textContent) {
              let symRaw = symNode.textContent.toLowerCase().trim();
              if (validTypes.includes(symRaw)) {
                  let curPrio = type ? (tPriorityGlobal[type] || 10) : -1;
                  let newPrio = tPriorityGlobal[symRaw] || 10;
                  if (newPrio > curPrio) type = symRaw;
              }
          }
          const stdTypeNode = wpt.getElementsByTagNameNS("*", "type")[0];
          if (stdTypeNode && stdTypeNode.textContent) {
              let typeRaw = stdTypeNode.textContent.toLowerCase().trim();
              if (validTypes.includes(typeRaw)) {
                  let curPrio = type ? (tPriorityGlobal[type] || 10) : -1;
                  let newPrio = tPriorityGlobal[typeRaw] || 10;
                  if (newPrio > curPrio) type = typeRaw;
              }
          }

          const defaultClear = isScoringWpt && clear === null;
          if ([open,speedLimit,timecontrol,neutralization].some(n=>n!==null && (!Number.isFinite(n) || n<0)))
              throw Error(name+' : rayon, vitesse ou durée invalide');
          // Defaults en cas de valeur partielle
          if (imperial) {
              if (clear !== null) clear *= 0.9144;
              if (open !== null) open *= 0.9144;
              if (speedLimit !== null) speedLimit *= 1.609344;
          }
          if (open === null) open = Math.max(800, clear || 0);
          if (clear === null) clear = 90;

          // 5. Auto-promotion des zones de vitesse vers des Départs de Neutra / Transfert
          // Si Rally Navigator oublie la balise <openrally:dn> et met juste <openrally:neutralization> + <openrally:dz>
          if (type !== 'dn' && type !== 'dt' && type !== 'fn' && type !== 'ft') {
              if (neutralization !== null) {
                  type = 'dn';
              } else if (timecontrol !== null) {
                  type = 'dt';
              }
          }

          if (!(Math.abs(lat)<=90 && Math.abs(lon)<=180) || !Number.isFinite(clear) || clear<=0)
              throw new Error(name + ' : position ou rayon invalide');
          roles.add(type || (isScoringWpt ? 'wpm' : 'note'));
          const comment = this.getAllElements(wpt, "cmt")[0]?.textContent || "";
          return {
              roles: [...roles], defaultClear, comment, lat, lon, name, desc, 
              type: type || 'wpm', 
              open: parseFloat(open), 
              clear: parseFloat(clear), 
              speedLimit: isNaN(speedLimit) ? null : speedLimit,
              timecontrol: isNaN(timecontrol) ? null : timecontrol,
              neutralization: isNaN(neutralization) ? null : neutralization,
              isScoringWpt
          };
      });

      // Filtre : on expurge les cases du roadbook pur
      return includeNotes ? parsedWpts : parsedWpts.filter(w => w.isScoringWpt);
  }

  static extractFromDesc(desc, prefix) {
      if (!desc) return null;
      // Cherche par exemple 'S=50', 'C=90', 'O=3000' (en ignorant la casse)
      const regex = new RegExp(`${prefix}\\s*(\\d+(?:\\.\\d+)?)`, "i");
      const match = desc.match(regex);
      return match ? parseFloat(match[1]) : null;
  }
}
window.GPXParser = GPXParser;
