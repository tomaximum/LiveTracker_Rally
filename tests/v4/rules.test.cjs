const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
function setup(t) {
    const {window:w}=new JSDOM(fs.readFileSync('index.html','utf8'),{runScripts:'outside-only'});
    t.after(()=>w.close());
    w.eval(fs.readFileSync('js/rules.js','utf8'));
    return {get:id=>w.document.getElementById('rr-cfg-'+id),rules:w.RallyRules};
}
test('Transfert du seul règlement, sans nom ni date ni identifiant',t=>{
    const {get,rules}=setup(t);
    get('name').value='Secret-organisation';
    get('date').value='2026-03-01';
    get('wp-wpp').value=0;
    get('coef').value=0.5;
    const text=rules.serialize();
    assert.doesNotMatch(text,/Secret-organisation|2026-03-01|telegram|GPX/i);
    assert.equal(rules.preview(text).changes.length,0);
    const parsed=rules.parse('\uFEFF'+text.replaceAll('\n','\r\n'));
    assert.equal(parsed['wp-wpp'],'0');
    assert.equal(parsed['wp-dss'],'');
    assert.equal(parsed.coef,'0.5');
});
test('Refus intégral des barèmes partiels, incohérents, inconnus ou en double',t=>{
    const {rules,get}=setup(t);
    const txt=rules.serialize();
    for(const bad of [txt+'speed = 20',txt+'name = A',txt.replace('wp-def = 900','wp-def = -1'),
        txt.replace('01:30:00','00:60:00'),txt.replace('wp-wpp = auto',''),
        txt.replace('gap = 0','gap = 1e5'),txt.replace('\nmode = time','\nmode = stage')])
        assert.throws(()=>rules.preview(bad));
    assert.equal(get('wp-def').value,'900');
});

test('Le règlement v1 reprend le calcul historique et la v2 exige un choix explicite',t=>{
    const {rules,get}=setup(t);
    get('window').value='strict';
    const current=rules.serialize();
    assert.equal(rules.parse(current).window,'strict');
    const incomplete=current.replace('window = strict\n','');
    assert.throws(()=>rules.parse(incomplete),/Champs absents/);
    const old=incomplete.replace('Reglement/2','Reglement/1');
    assert.equal(rules.parse(old).window,'legacy');
    assert.equal(rules.preview(old).changes.join(','),'window');
    assert.throws(()=>rules.parse(old+'window = strict'));
    assert.throws(()=>rules.parse(current.replace('window = strict','window = 1')));
});
test('Ancien règlement sans ordre et transfert des limites facultatives',t=>{
    const {rules,get}=setup(t);
    get('stage-cap').value='0';
    get('category').value='110';
    const txt=rules.serialize();
    assert.equal(rules.parse(txt)['stage-cap'],'0');
    assert.equal(rules.parse(txt).category,'110');
    assert.equal(rules.parse(txt.replace('order = normal\n','')).order,'');
    assert.throws(()=>rules.parse(txt.replace('category = 110','category = 0')));
});
