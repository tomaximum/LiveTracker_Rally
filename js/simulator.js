'use strict';
// Scénarios reproductibles : jamais de connexion au bot ni de modification des GPX d'origine.
window.RallySimulator=(()=>{
    const header='<gpx version="1.1" creator="Rally Control Simulation" xmlns="http://www.topografix.com/GPX/1/1" xmlns:or="http://www.openrally.org/xmlschemas/GpxExtensions/v1.0.3">';
    const coord=p=>'lat="'+p.lat.toFixed(7)+'" lon="'+p.lon.toFixed(7)+'"';
    function demo() {
        const points=Array.from({length:401},(_,i)=>({
            lat:30.3+0.022*Math.sin(i/38)+0.006*Math.sin(i/14),
            lon:-5.99+i*0.00072
        }));
        let xml=header;
        for(const [index,role] of [[0,'dss'],[50,'wpm'],[100,'dz'],[150,'fz'],[200,'wpe'],[275,'wpv'],[330,'wpc'],[400,'ass']]) {
            xml+='<wpt '+coord(points[index])+'><name>'+role.toUpperCase()+' '+index+'</name><extensions><or:'+role+' clear="45"/>'+
                (role==='dz'?'<or:speed>70</or:speed>':'')+'</extensions></wpt>';
        }
        xml+='<trk><trkseg>'+points.map(p=>'<trkpt '+coord(p)+'/>').join('')+'</trkseg></trk></gpx>';
        return {...GPXParser.parse(xml),_xml:xml,name:'Zagora fictif.gpx'};
    }

    // Rééchantillonnage en distance le long du tracé, y compris les deux extrémités.
    function resample(points) {
        if(points.length<2 || points.some(p=>p.segmentStart)) throw Error('Choisissez un parcours continu avec au moins deux points.');
        const sums=[0];
        for(let i=1;i<points.length;i++){
            const a=points[i-1],b=points[i];
            sums.push(sums.at(-1)+GeoTools.distance(a.lat,a.lon,b.lat,b.lon));
        }
        const total=sums.at(-1);
        if(!(total>0)) throw Error('Parcours sans distance.');
        const count=Math.max(100,Math.min(2000,Math.ceil(total/65)));
        let j=1;
        return Array.from({length:count+1},(_,i)=>{
            const d=total*i/count;
            while(j<points.length-1 && sums[j]<d) j++;
            const a=points[j-1],b=points[j];
            const ratio=(d-sums[j-1])/(sums[j]-sums[j-1]||1);
            return {lat:a.lat+(b.lat-a.lat)*ratio,lon:a.lon+(b.lon-a.lon)*ratio,d};
        });
    }
    function generate(roadbook,count=30,scenario='mixed') {
        if(!Number.isInteger(count)||count<1||count>200) throw Error('Choisir de 1 à 200 pilotes.');
        const points=resample(roadbook.route);
        const kinds=['Normal','Rapide','Arrêt','Écart','Coupure','Abandon'];
        const pilots=Array.from({length:count},(_,n)=>{
            const kind=scenario==='mixed'?kinds[n%kinds.length]:scenario;
            if(!kinds.includes(kind)) throw Error('Scénario inconnu');
            let ts=Date.UTC(2026,0,1,9,0,0)+n*30000;
            const speed=kind==='Rapide'?96:54+n%15;
            let xml=header+'<trk><trkseg>';
            const point=p=>'<trkpt '+coord(p)+'><time>'+new Date(ts).toISOString()+'</time></trkpt>';
            for(let i=0;i<points.length;i++){
                const p=points[i],f=i/(points.length-1);
                if(kind==='Abandon' && f>0.67) break;
                if(i) ts+=Math.max(1,Math.round((p.d-points[i-1].d)*3600/speed));
                if(kind==='Coupure' && f>=0.43 && f<0.56) {
                    if((i-1)/(points.length-1)<0.43) xml+='</trkseg><trkseg>';
                    continue;
                }
                const offset=kind==='Écart' && f>0.42 && f<0.58 ?
                    0.004*Math.sin((f-0.42)*Math.PI/0.16):0;
                xml+=point({...p,lat:p.lat+offset});
                if(kind==='Arrêt' && i===Math.floor(points.length*0.6)) {
                    for(let k=0;k<36;k++){ts+=10000;xml+=point(p);}
                }
            }
            return {name:'SIM '+String(n+1).padStart(3,'0')+' · '+kind,xml:xml+'</trkseg></trk></gpx>'};
        });
        return {format:'rally-control/1',simulation:true,name:'Simulation',routes:[],pilots:[],incidents:[],
            ranking:{roadbook:{name:roadbook.name,xml:roadbook._xml},pilots,config:{'rr-cfg-name':'Simulation','rr-cfg-date':'2026-01-01','rr-cfg-order':'normal'}}};
    }
    return {demo,generate};
})();
