const {JSDOM}=require('jsdom'),vm=require('node:vm'),fs=require('fs'),assert=require('node:assert/strict');
const dom=new JSDOM(fs.readFileSync('index.html','utf8'),{url:'https://example.org/',runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window;
w.document.addEventListener=()=>{};
w.SVGSVGElement.prototype.createSVGRect=()=>({});
w.alert=msg=>{throw Error(msg)};
w.fetch=()=>{throw Error('Network disabled')};
for(const f of [require.resolve('leaflet/dist/leaflet.js'),...['geo','gpx','scoring','parser','map','export','rallyranking_bridge','race-control'].map(n=>'js/'+n+'.js')]){
new vm.Script(fs.readFileSync(f,'utf8'),{filename:f}).runInContext(dom.getInternalVMContext());
}
const run=code=>vm.runInContext(code,dom.getInternalVMContext());
run("rrState.map = new RallyMap('main-map');RaceControl.init()");
w.xml=fs.readFileSync('tests/v4/reference.gpx','utf8');
run("rrState.roadbook=GPXParser.parse(xml);rrState.map.renderRoadbook(rrState.roadbook.waypoints,rrState.roadbook.route)");
w.xml='<gpx><trk><trkseg>'+[0,1,2,3,4,5].map(i=>'<trkpt lat="48" lon="'+(4+i/100)+'"><time>2026-01-01T10:0'+i+':00Z</time></trkpt>').join('')+'</trkseg></trk></gpx>';
run("rrState.pilots=[{gpx:{...GPXParser.parse(xml,{pilot:true}),name:'P01'}}];invalidateResults();calculateRRScoring()");
assert.equal(w.rrState.results.length,1);
const el=id=>w.document.getElementById('rc-'+id);
el('sync').click();
el('jump').selectedIndex=2;
el('jump').dispatchEvent(new w.Event('change'));
console.log(el('clock').textContent,el('readings').textContent,el('jump').length,w.document.querySelectorAll('.leaflet-tooltip').length);
assert.equal(el('jump').length,7);
assert.ok(el('clock').textContent.startsWith('DSS +'));
const map=w.rrState.map;
const r=w.rrState.results[0];
assert.ok(!map._checks);
assert.equal(r.rank,1);
map.highlightCompetitor(r.name);
assert.equal(map._checks.getLayers().length,r.wpLog.length);
const tracks=[{lat:48,lon:4,time:0},{lat:48,lon:5,time:1000}];
for (const type of ['OFFTRACK','OVERSPEED']) {
    map.focusOnPenalty(r.name,{type,desc:type,cost:1,startTime:200,lastTime:400},tracks);
    const line=map._tempPenLayer.getLatLngs();
    assert.equal(line[0].lng,4.2);
    assert.equal(line[1].lng,4.4);
}
map.focusOnPenalty(r.name,{type:'WPT_MISSED',desc:'Contrôle',cost:5,waypoint:{lat:48,lon:4.7}});
assert.equal(map._penPopup.getLatLng().lng,4.7);
map.clearAllCompetitors();
assert.equal(map._checks,null);
assert.equal(map._penPopup,null);
w.close();
