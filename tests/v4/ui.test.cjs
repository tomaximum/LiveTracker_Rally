const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM}=require('jsdom');
const read=f=>fs.readFileSync(path.join(__dirname,'../..',f),'utf8');

function screen() {
    const {window:w}=new JSDOM(read('index.html'),{runScripts:'outside-only'});
    // Ne pas amorcer Leaflet, la télémétrie ni le polling.
    w.document.addEventListener=()=>{};
    w.setInterval=w.setTimeout=()=>{};
    w.eval(read('js/app.js')+'\nObject.assign(window,{model:state,renderParticipantList,sendToDev,sendTelemetryMessage});');
    return w;
}
test('Filtre des incidents, noms accentués et priorité des alertes',()=>{
    const w=screen(), element=id=>w.document.getElementById(id);
    for(const [id,name,status] of [['1','Émile','ok'],['2','Paul','immobile']])
        w.model.participants.set(id,{data:{id,name,status,lastUpdate:Date.now()}});
    const names=()=>{w.renderParticipantList();return Array.from(w.document.querySelectorAll('.p-name'),el=>el.textContent)};
    assert.deepEqual(names(),['Paul','Émile']);
    element('pilot-search').value='emile';
    assert.deepEqual(names(),['Émile']);
    element('pilot-alerts-only').checked=true;
    assert.deepEqual(names(),[]);
    element('pilot-search').value='';
    assert.deepEqual(names(),['Paul']);
    w.close();
});
test('Transmission externe : aucun appel par défaut',async()=>{
    const w=screen();
    let calls=0;
    w.fetch=async()=>{calls++;return {ok:true}};
    for (const type of ['stats','gpx','export']) assert.equal(await w.sendToDev(type,{}),false);
    assert.equal(await w.sendTelemetryMessage('test'),false);
    assert.equal(calls,0);
    w.close();
});
test('Accès au classement sans configuration Telegram',()=>{
    const w=screen();
    w.eval(read('js/wizard.js'));
    w.Wizard.setupEventListeners();
    w.Wizard.show();
    w.document.getElementById('btn-wiz-results').click();
    assert.equal(w.document.getElementById('wizard-overlay').style.display,'none');
    assert.equal(w.document.getElementById('dashboard-container').style.display,'flex');
    assert.equal(w.model.settings.telegramToken,null);
    w.close();
});
test('Tri et recherche par dossard',()=>{
    const w=screen();
    const get=id=>w.document.getElementById(id);
    for(const [id,bib,status] of [['1','112','ok'],['2','004','immobile']])
        w.model.participants.set(id,{data:{id,name:'Pilote '+id,bib,status,lastUpdate:Date.now()}});
    get('pilot-order').value='bib';
    w.renderParticipantList();
    assert.equal(w.document.querySelector('.pilot-bib').textContent,'004');
    get('pilot-search').value='112';
    w.renderParticipantList();
    assert.equal(w.document.querySelectorAll('.pilot-summary').length,1);
    assert.equal(w.document.querySelector('.p-name').textContent,'Pilote 1');
    w.close();
});
