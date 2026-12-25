const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {JSDOM,VirtualConsole}=require('jsdom');
const {IDBFactory}=require('fake-indexeddb');
const read=f=>fs.readFileSync(path.join(__dirname,'../..',f),'utf8');

test('Démarrage dans l’ordre HTML puis chargement d’une simulation complète',async t=>{
    const issues=[];
    const virtualConsole=new VirtualConsole();
    virtualConsole.on('jsdomError',e=>issues.push(e.message));
    const dom=new JSDOM(read('index.html'),{url:'https://example.org/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole});
    const w=dom.window;
    t.after(()=>w.close());
    w.indexedDB=new IDBFactory();
    w.SVGSVGElement.prototype.createSVGRect=()=>({});
    w.fetch=async()=>{issues.push('appel externe');throw Error('offline')};
    const run=(source,filename)=>new vm.Script(source,{filename}).runInContext(dom.getInternalVMContext());
    run(fs.readFileSync(require.resolve('leaflet/dist/leaflet.js'),'utf8'),'leaflet.js');
    for(const script of w.document.scripts) {
        const f=script.getAttribute('src')?.split('?')[0];
        if(!f) run(script.textContent,'inline.js');
        else if(f.startsWith('js/') && !['js/secrets.js','js/qrcode.min.js'].includes(f)) run(read(f),f);
    }
    await new Promise(resolve=>w.addEventListener('load',resolve,{once:true}));
    const find=id=>w.document.getElementById(id);
    find('btn-wiz-results').click();
    assert.equal(find('dashboard-container').style.display,'flex');
    const data=w.RallySimulator.generate(w.RallySimulator.demo(),2);
    const id=await w.RallyEvents.create('Test séparé',data);
    assert.ok(w.RallyEvents.entries().some(e=>e.id===id));
    const rr=w.rrState;
    rr.roadbook=w.RallySimulator.demo();
    rr.pilots=data.ranking.pilots.map(p=>({gpx:{...w.GPXParser.parse(p.xml,{pilot:true}),name:p.name,_xml:p.xml}}));
    for(let i=0;i<80 && !rr.map;i++) await new Promise(r=>setTimeout(r,25));
    assert.ok(rr.map);
    find('btn-save-rr-config').click();
    assert.equal(rr.results.length,2);
    assert.equal(find('rc-pilot').options.length,3);
    assert.deepEqual(issues,[]);
});
