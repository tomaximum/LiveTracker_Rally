class GPXParser {
  static getAllElements(xml, nodeName) {
      // First try normal tag name
      let nodes = Array.from(xml.getElementsByTagName(nodeName));
      if (nodes.length === 0) {
          // If strict namespacing is used, search ignoring namespace prefix
          nodes = Array.from(xml.getElementsByTagNameNS("*", nodeName));
          if (nodes.length === 0) {
              const all = Array.from(xml.getElementsByTagName("*"));
              nodes = all.filter(el => el.nodeName.toLowerCase().endsWith(nodeName) || el.localName === nodeName);
          }
      }
      return nodes;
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

      const trackPoints = this.extractTrackPoints(xml, pilot);  // Avec timestamp obligatoire (concurrents)
      const routePoints = this.extractRoutePoints(xml);   // Sans timestamp (roadbook)
      const waypoints = this.extractWaypoints(xml);

      // v3.1.9: Fallback - If no tracks or routes, generate a synthetic route by connecting waypoints
      const finalRoute = (routePoints && routePoints.length >= 2) 
          ? routePoints 
          : waypoints.map((w, i) => ({ 
              id: i, 
              lat: w.lat, 
              lon: w.lon,
              isGenerated: true 
          }));

      return { trackPoints, routePoints, waypoints, route: finalRoute };
  }

  // Points avec timestamp obligatoire — pour le calcul des concurrents
  static extractTrackPoints(xml, pilot = false) {
      const trkpts = this.getAllElements(xml, 'trkpt');
      return trkpts.map((pt, index) => {
          const lat = Number(pt.getAttribute('lat')?.trim() || NaN);
          const lon = Number(pt.getAttribute('lon')?.trim() || NaN);
          const timeNodes = this.getAllElements(pt, 'time');
          const timeNode = timeNodes[0];
          let time = null;
          if (timeNode && timeNode.textContent) {
              time = new Date(timeNode.textContent).getTime();
          }
          return { id: index, lat, lon, time };
      }).filter(pt => pilot || pt.time !== null);
  }

  // Tous les points de trace — pour l'affichage du roadbook ou de la trace sur la carte (pas de temps requis)
  static extractRoutePoints(xml) {
      // Tenter de récupérer trkpt (tracks) OU rtept (routes)
      const trkpts = this.getAllElements(xml, 'trkpt');
      const rtepts = this.getAllElements(xml, 'rtept');
      const allPts = trkpts.length >= rtepts.length ? trkpts : rtepts;
      
      return allPts.map((pt, index) => {
          const lat = parseFloat(pt.getAttribute('lat'));
          const lon = parseFloat(pt.getAttribute('lon'));
          return { id: index, lat, lon };
      }).filter(pt => !isNaN(pt.lat) && !isNaN(pt.lon));
  }

  static getExtNode(wpt, tagName) {
      const ext = wpt.getElementsByTagName("extensions")[0];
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

  static extractWaypoints(xml) {
      const wpts = Array.from(xml.getElementsByTagName("wpt"));
      
      let parsedWpts = wpts.map(wpt => {
          const lat = parseFloat(wpt.getAttribute("lat"));
          const lon = parseFloat(wpt.getAttribute("lon"));
          const nameNode = wpt.getElementsByTagName("name")[0];
          const name = nameNode ? nameNode.textContent : "WPT";
          const descNode = wpt.getElementsByTagName("desc")[0];
          const desc = descNode ? descNode.textContent : "";

          let type = null;
          let openRaw = null;
          let clearRaw = null;
          let speedLimit = null;
          let timecontrol = null;
          let neutralization = null;

          // 1. Recherche du noeud OpenRally (ex: <openrally:dss open="800" clear="90">)
          const ext = wpt.getElementsByTagName("extensions")[0];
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
                          let curPrio = type ? (tPriority[type] || 10) : -1;
                          let newPrio = tPriority[candidateType] || 10;
                          if (newPrio > curPrio) {
                              type = candidateType;
                          }
                      } else if (!type && candidateType) {
                          type = candidateType;
                      }
                      
                      if (child.hasAttribute('open')) openRaw = parseFloat(child.getAttribute('open'));
                      if (child.hasAttribute('clear')) clearRaw = parseFloat(child.getAttribute('clear'));
                      if (child.hasAttribute('speed')) speedLimit = parseFloat(child.getAttribute('speed'));
                      if (child.hasAttribute('time')) timecontrol = parseFloat(child.getAttribute('time')) / 60;
                  }

                  // 1.b Support aussi de la structure enfant (<openrally:open>800</openrally:open>)
                  if (localName === 'open' && child.textContent) openRaw = parseFloat(child.textContent);
                  if (localName === 'clear' && child.textContent) clearRaw = parseFloat(child.textContent);
                  if (localName === 'waypointtype' && child.textContent) type = child.textContent.toLowerCase().trim();
                  if (localName === 'speed' && child.textContent) speedLimit = parseFloat(child.textContent);
              }
          }

          // 2. Recherche des autres balises spécifiques (timecontrol, neutralization, speed) si non trouvées
          if (speedLimit === null) {
              const spNode = this.getExtNode(wpt, "speed");
              if (spNode && spNode.textContent) speedLimit = parseFloat(spNode.textContent);
          }
          
          const tcNode = this.getExtNode(wpt, "timecontrol");
          if (tcNode && tcNode.hasAttribute("allowed")) {
              timecontrol = parseFloat(tcNode.getAttribute("allowed")) / 60;
          }

          const neutralNode = this.getExtNode(wpt, "neutralization");
          if (neutralNode && neutralNode.textContent) {
              neutralization = parseFloat(neutralNode.textContent) / 60;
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
          
          const symNode = wpt.getElementsByTagName("sym")[0];
          if (symNode && symNode.textContent) {
              let symRaw = symNode.textContent.toLowerCase().trim();
              if (validTypes.includes(symRaw)) {
                  let curPrio = type ? (tPriorityGlobal[type] || 10) : -1;
                  let newPrio = tPriorityGlobal[symRaw] || 10;
                  if (newPrio > curPrio) type = symRaw;
              }
          }
          const stdTypeNode = wpt.getElementsByTagName("type")[0];
          if (stdTypeNode && stdTypeNode.textContent) {
              let typeRaw = stdTypeNode.textContent.toLowerCase().trim();
              if (validTypes.includes(typeRaw)) {
                  let curPrio = type ? (tPriorityGlobal[type] || 10) : -1;
                  let newPrio = tPriorityGlobal[typeRaw] || 10;
                  if (newPrio > curPrio) type = typeRaw;
              }
          }

          // Defaults en cas de valeur partielle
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

          return {
              lat, lon, name, desc, 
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
      return parsedWpts.filter(w => w.isScoringWpt);
  }

  static extractFromDesc(desc, prefix) {
      if (!desc) return null;
      // Cherche par exemple 'S=50', 'C=90', 'O=3000' (en ignorant la casse)
      const regex = new RegExp(`${prefix}\\s*(\\d+(?:\\.\\d+)?)`, "i");
      const match = desc.match(regex);
      return match ? parseFloat(match[1]) : null;
  }
}

