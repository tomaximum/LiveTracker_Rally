'use strict';
// Adaptateur Leaflet. Le modèle et les unités proviennent du même lecteur que le classement.
window.parseGPX = function(xmlText) {
    const parsed = GPXParser.parse(xmlText);
    const waypoints = parsed.allWaypoints.map(wp => {
        const km = [wp.name, wp.comment, wp.desc].join(' ').match(/(\d+(?:[.,]\d+)?)\s*km?\b/i);
        return {...wp, lng:wp.lon, validationRadius:wp.isScoringWpt ? wp.clear : 20, openingRadius:wp.open,
            km:km ? km[1].replace(',', '.') + ' km' : '', type:wp.roles.join(' / ').toUpperCase()};
    });
    return {...parsed, waypoints};
};
function parseWaypoints(xmlText) { return window.parseGPX(xmlText).waypoints; }
