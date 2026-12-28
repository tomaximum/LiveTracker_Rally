'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), harness=require('./relay-harness.cjs');
const file=(name,text,event="L'Étape 1")=>({type:'file',name,event,text});

test('Relais : classement des fichiers et doublons, même avec une apostrophe',()=>{
    const s=harness();
    for(const n of ['ROADBOOK_LIVE_rb.gpx','LIVE_Paul.gpx','ROADBOOK_REF_rb.gpx',"PILOTE_Paul d'Or.gpx",'Classement_Rally.csv'])
        assert.equal(s.post(file(n,'a')).success,true);
    s.post({type:'file',name:'Fiche_Paul.pdf',event:"L'Étape 1",base64:Buffer.from([0,255,37]).toString('base64')});
    const expected=["LiveTracking/Roadbook/rb.gpx","LiveTracking/Traces LiveTracker/LIVE_Paul.gpx",
        "Ranking/L'Étape 1/Classement_Rally.csv","Ranking/L'Étape 1/Fiches Pilotes/Fiche_Paul.pdf",
        "Ranking/L'Étape 1/Roadbook/rb.gpx","Ranking/L'Étape 1/Traces Concurents/Paul d'Or.gpx"];
    assert.deepEqual(s.tree().sort(),expected);
    // Même contenu : rien. Contenu modifié : nouvelle version, puis doublon de cette version.
    s.post(file("PILOTE_Paul d'Or.gpx",'a'));
    assert.equal(s.tree().length,6);
    for(let i=0;i<2;i++) s.post(file("PILOTE_Paul d'Or.gpx",'b'));
    s.post(file("PILOTE_Paul d'Or.gpx",'c'));
    assert.deepEqual(s.tree().filter(n=>n.includes('MAJ')).length,2);
    assert.equal(new Set(s.tree()).size,8);
    // Un nom voisin n'est pas confondu.
    s.post(file("PILOTE_Paul.gpx",'a'));
    assert.ok(s.tree().includes("Ranking/L'Étape 1/Traces Concurents/Paul.gpx"));
});
test('Relais : chemins, formats et formules neutralisés',()=>{
    const s=harness();
    s.post(file('PILOTE_../../x.gpx','a','=IMPORT/../autre'));
    assert.ok(s.tree().every(n=>n.split('/').length===4));
    assert.equal(s.sheets.Uploads.rows[1][1][0],"'");
    assert.equal(s.post(file('page.html','a')).success,false);
    assert.equal(s.post({type:'inconnu'}).success,false);
});
test('Relais : le jeton ne sort jamais dans une réponse',()=>{
    let s=harness();
    assert.equal(s.post({type:'test'}).success,true);
    assert.equal(s.messages[0].chat_id,'7');
    s=harness(undefined,401);
    const refused=s.post({type:'message',text:'x'});
    assert.match(refused.message,/BOT_TOKEN/);
    assert.doesNotMatch(JSON.stringify(refused),/1:mock/);
    assert.match(harness({}).post({type:'test'}).message,/FOLDER_ID absente/);
    assert.match(harness({FOLDER_ID:'autre'}).post({type:'test'}).message,/inaccessible/);
});
