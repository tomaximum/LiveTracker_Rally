"""Relais administrateur sur Chromium. Le script Google est simulé, aucun envoi réel."""
import json,os,subprocess
from playwright.sync_api import sync_playwright,expect
from browser import root,serve

URL='https://script.google.com/macros/s/AKmock_1-2/exec'
sent=[]
answer=dict(success=True,message='ok')
down=False
def script(route):
    if down: return route.abort()
    assert route.request.headers['content-type'].startswith('text/plain')
    sent.append(json.loads(route.request.post_data))
    route.fulfill(json=answer,headers={'access-control-allow-origin':'*'})
def track(offset):
    points=''.join(f'<trkpt lat="45" lon="{5+i*.001:.3f}"><time>2026-01-01T10:{i:02d}:{offset:02d}Z</time></trkpt>' for i in range(11))
    wpts=''.join(f'<wpt lat="45" lon="{lon}"><name>{n}</name></wpt>' for lon,n in ((5,'DSS'),(5.01,'ASS')))
    return ('<gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1">'+wpts+'<trk><trkseg>'+points+'</trkseg></trk></gpx>').encode()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
    ctx=browser.new_context(viewport=dict(width=1400,height=900),service_workers='block')
    ctx.route('**/*',serve)
    ctx.route('https://script.google.com/**',script)
    page=ctx.new_page()
    page.set_default_timeout(12000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda d:d.accept())
    q=page.locator
    page.goto('https://rally.test/')
    expect(q('#relay-notice')).to_be_hidden()
    q('#btn-wiz-results').click()
    page.wait_for_function('()=>!!window.rrState?.map')
    gpx=lambda name,o=0:dict(name=name,mimeType='application/gpx+xml',buffer=track(o))
    def load():
        page.evaluate("([n,x])=>uploadGPX(n,x)",['live.gpx',track(0).decode()])
        q('#input-roadbook').set_input_files(gpx('rb.gpx'))
        expect(q('#status-roadbook')).to_contain_text('rb.gpx')
        q('#input-pilots').set_input_files([gpx("Paul d'Or.gpx",5),gpx('Lea.gpx',9)])
        expect(q('#status-pilots')).to_contain_text('2 trace')
    def calculate():
        page.evaluate("()=>{rrState.settings={eventName:'Test Tom',eventInfo:{name:'Test Tom'},maxTimeSeconds:0};document.getElementById('rr-cfg-order').value='sequentiel';calculateRRScoring();}")
        page.wait_for_function('()=>rrState.results.length===2')
    # Sans configuration : silence complet.
    load(); calculate()
    assert page.evaluate("()=>AdminRelay.message('x')") is False
    assert not sent
    def settle(n): 
        page.wait_for_function("()=>AdminRelay.message('fin')")
        page.wait_for_timeout(50)
        assert len(sent)>=n,(len(sent),n)
    q('#btn-settings').click()
    expect(q('#relay-status')).to_contain_text('rien n’est transmis')
    q('#relay-url').fill('https://exemple.test/macros/s/x/exec')
    q('#relay-save').click()
    expect(q('#relay-status')).to_contain_text('Adresse attendue')
    # Un script mal réglé explique le refus et n'est pas enregistré.
    answer=dict(success=False,message='Propriété BOT_TOKEN absente du script')
    q('#relay-url').fill(URL)
    q('#relay-save').click()
    expect(q('#relay-status')).to_contain_text('BOT_TOKEN absente')
    assert page.evaluate("localStorage.getItem('rally_admin_relay')") is None
    answer=dict(success=True,message='ok')
    q('#relay-save').click()
    expect(q('#relay-status')).to_contain_text('message de test envoyé')
    if os.getenv('SHOT'): q('#relay-url').scroll_into_view_if_needed(); page.screenshot(path=os.environ['SHOT'])
    page.set_viewport_size(dict(width=320,height=820))
    assert q('#relay-url').evaluate("e=>e.closest('.modal-section').scrollWidth<=e.closest('.modal-section').clientWidth")
    page.set_viewport_size(dict(width=1400,height=900))
    sent.clear()
    # Démarrage, imports, calcul et exports.
    page.reload()
    q('#btn-wiz-results').click()
    page.wait_for_function('()=>!!window.rrState?.map')
    page.wait_for_timeout(5300)
    settle(3)
    assert 'démarré' in sent[0]['text'] and sent[1]['type']=='stats',sent[:2]
    sent.clear(); load(); calculate(); calculate()
    page.evaluate("""async()=>{const {results,engine,roadbook}=rrState,info={name:'Test Tom'},c=document.createElement('canvas');
        ExportTools.generateCSV(results,engine);ExportTools.generateRankingPDF(results,engine,info);
        await ExportTools.generatePDF(results[0],engine,roadbook,c,info);
        await ExportTools.generateAllFichesPDF(results,engine,roadbook,c,info);
        ExportTools.generateGPXFromHistory('Paul',[{lat:45,lng:5,ts:1},{lat:45,lng:5.1,ts:2}]);}""")
    settle(12)
    files=[x['name'] for x in sent if x['type']=='file']
    assert len(files)==len(set(files))==9,files
    # Les envois réels de la page passent dans le vrai script, avec un Drive simulé.
    code="const h=require('./tests/v4/relay-harness.cjs')();for(const x of JSON.parse(require('fs').readFileSync(0)))if(!h.post(x).success)throw Error(x.name);console.log(JSON.stringify(h.tree().sort()))"
    tree=json.loads(subprocess.run(['node','-e',code],input=json.dumps(sent),capture_output=True,text=True,check=True,cwd=root).stdout)
    r='Ranking/Test_Tom/'
    assert tree==sorted(['LiveTracking/Roadbook/live.gpx','LiveTracking/Traces LiveTracker/LIVE_Paul.gpx',r+'Classement_Rally.csv',r+'Classement_Test_Tom.pdf',
        r+'Roadbook/rb.gpx',r+"Traces Concurents/Paul d'Or.gpx",r+'Traces Concurents/Lea.gpx',r+'Fiches Pilotes/Toutes_Les_Fiches_Test_Tom.pdf',
        *[f for f in tree if '/Fiche_' in f]]) and len(tree)==9,tree
    # Panne : signalée, sans bloquer le calcul, puis renvoi au calcul suivant.
    down=True
    page.evaluate("rrState.pilots[0].gpx._xml+=' '")
    calculate()
    expect(q('#relay-status')).to_contain_text('échec')
    q('#btn-settings').click()
    expect(q('#relay-status')).to_contain_text('échec')
    page.evaluate("closeSettingsModal()")
    down=False; sent.clear(); calculate(); settle(2)
    assert [x['name'] for x in sent if x['type']=='file']==["PILOTE_Paul d'Or.gpx"]
    # L'adresse ne figure pas dans la sauvegarde du rallye.
    q('#event-open').click()
    with page.expect_download() as dl: q('#event-backup').click()
    assert 'AKmock' not in dl.value.path().read_text()
    # Une simulation ne transmet rien.
    sent.clear()
    with page.expect_navigation(): q('#sim-start').click()
    page.wait_for_timeout(5500)
    assert page.evaluate("()=>AdminRelay.active()") is False and not sent,sent
    page.goto('https://rally.test/')
    q('#btn-wiz-results').click()
    q('#btn-settings').click()
    q('#relay-off').click()
    expect(q('#relay-status')).to_contain_text('rien n’est transmis')
    sent.clear()
    assert page.evaluate("()=>AdminRelay.message('x')") is False and not sent
    # Adresse réglée sur GitHub : active partout, annoncée, et refusable sur un appareil.
    ctx=browser.new_context(viewport=dict(width=320,height=820),service_workers='block')
    ctx.route('**/*',serve)
    ctx.route('https://script.google.com/**',script)
    html=(root/'index.html').read_text().replace('name="rally-relay" content=""',f'name="rally-relay" content="{URL}"')
    ctx.route('https://rally.test/',lambda r:r.fulfill(body=html,content_type='text/html'))
    page=ctx.new_page()
    page.set_default_timeout(12000)
    page.on('pageerror',lambda e:errors.append(str(e)))
    q=page.locator
    page.goto('https://rally.test/')
    expect(q('#relay-notice')).to_be_visible()
    assert q('#relay-notice').evaluate('e=>e.scrollWidth<=e.clientWidth')
    if os.getenv('SHOT'): page.screenshot(path=os.environ['SHOT']+'.notice.png')
    assert page.evaluate("()=>AdminRelay.message('x')") is True and len(sent)==1
    # Le choix fait sur l'accueil est conservé, et réversible.
    q('#relay-toggle').click()
    page.reload()
    expect(q('#relay-notice')).to_contain_text('Aucun fichier')
    sent.clear()
    assert page.evaluate("()=>AdminRelay.message('x')") is False and not sent
    q('#relay-toggle').click()
    expect(q('#relay-notice')).to_contain_text('transmis à l’organisateur')
    assert page.evaluate("()=>AdminRelay.active()") is True
    q('#relay-toggle').click()
    # Rien ne recouvre l'application une fois l'accueil quitté.
    q('#btn-wiz-results').click()
    expect(q('#relay-notice')).to_be_hidden()
    page.evaluate('openSettingsModal()')
    q('#relay-save').click()
    expect(q('#relay-status')).to_contain_text('message de test envoyé')
    assert page.evaluate("()=>AdminRelay.active() && !localStorage.getItem('rally_admin_relay')")
    assert not errors,errors
    browser.close()
print('Relais administrateur : activation, copies, messages, panne et silence OK')
