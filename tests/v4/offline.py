"""Installation du service worker, coupure complète et réouverture sous un sous-chemin."""
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import csv
import mimetypes
import os
from pathlib import Path
from threading import Thread
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
from browser import root,pdf

class Site(BaseHTTPRequestHandler):
    enabled=True
    def log_message(self,*args):
        pass
    def do_HEAD(self):
        self.send_response(200 if Site.enabled and self.path=='/rally/manifest.json' else 503)
        self.end_headers()
    def do_GET(self):
        path=urlparse(self.path).path
        if not Site.enabled or not path.startswith('/rally/'):
            return self.send_error(503)
        relative=path[len('/rally/'):] or 'index.html'
        file=(root/relative).resolve()
        if (not file.is_relative_to(root) or relative=='js/secrets.js' or
            not (relative in ('index.html','sw.js','manifest.json') or
                 relative.startswith(('css/','js/'))) or not file.is_file()):
            return self.send_error(404)
        data=file.read_bytes()
        self.send_response(200)
        self.send_header('Content-type',mimetypes.guess_type(file)[0] or 'text/plain')
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(data)

site=ThreadingHTTPServer(('127.0.0.1',0),Site)
Thread(target=site.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{site.server_port}/rally/'
def fixtures(route):
    req=urlparse(route.request.url)
    if req.hostname=='127.0.0.1':
        return route.continue_()
    if not Site.enabled:
        return route.abort()
    if req.hostname=='unpkg.com':
        file=root/'node_modules/leaflet/dist'/Path(req.path).name
    elif req.hostname=='cdnjs.cloudflare.com':
        file=pdf
    else:
        return route.abort()
    if not file.is_file():
        return route.abort()
    route.fulfill(path=file,headers={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'})

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
    ctx=browser.new_context()
    ctx.route('**/*',fixtures)
    page=ctx.new_page()
    page.set_default_timeout(12000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('dialog',lambda d:(errors.append(d.message),d.dismiss()))
    page.goto(url)
    find=page.locator
    find('#wiz-events').click()
    expect(find('#offline-status')).to_have_attribute('data-ready','true',timeout=15000)
    cached=page.evaluate('''async()=> (await (await caches.open((await caches.keys())[0])).keys()).map(r=>r.url)''')
    assert all(not any(s in u for s in ['secrets.js','telegram.org','tile.','?rally=']) for u in cached)
    find('#sim-count').fill('6')
    find('#sim-start').click()
    page.wait_for_url('**/?rally=*')
    expect(find('#dashboard-container')).to_be_visible()
    # Le navigateur peut se déclarer connecté alors que le serveur est indisponible.
    Site.enabled=False
    page.reload()
    expect(find('#offline-banner')).to_contain_text('Site inaccessible')
    expect(find('#offline-banner')).to_be_visible()
    Site.enabled=True
    expect(find('#offline-banner')).to_be_hidden(timeout=10000)
    Site.enabled=False
    ctx.set_offline(True)
    expect(find('#offline-banner')).to_be_visible()
    page.reload()
    expect(find('#offline-banner')).to_be_visible()
    expect(find('#dashboard-container')).to_be_visible()
    expect(find('#offline-status')).to_have_attribute('data-ready','true')
    page.wait_for_function('()=>!!window.rrState.map')
    # Bloquer la réponse du Worker pour annuler à coup sûr avant le premier résultat.
    page.evaluate('''()=>{
        window.RealWorker=Worker;
        window.Worker=class {
            constructor(){window.pausedWorker=this;}
            postMessage(){}
            terminate(){this.stopped=true;}
        };
    }''')
    find('#btn-calc-score').click()
    find('#btn-save-rr-config').click()
    expect(find('#rr-job-status')).to_contain_text('0 / 6')
    find('#rr-cancel').click()
    expect(find('#rr-job-status')).to_contain_text('annulé')
    assert page.evaluate('''async()=>{
        window.Worker=RealWorker;
        pausedWorker.onmessage({data:{type:'ready'}});
        return pausedWorker.stopped && !rrState.results.length && !rrState.engine &&
            !(await RallyEvents.sportRecords()).length;
    }''')
    page.reload()
    page.wait_for_function('()=>!!window.rrState.map')
    expect(find('#rr-recovery')).to_be_hidden()
    # Arrêt après le premier résultat réel, avant tout enregistrement sportif.
    page.evaluate('''()=>{
        const Original=Worker;
        window.Worker=class extends Original {
            postMessage(data){
                if(data.type!=='pilot' || data.index===0) super.postMessage(data);
            }
        };
    }''')
    find('#btn-calc-score').click()
    find('#rr-cfg-wp-wpm').fill('432')
    find('#rr-cfg-window').select_option('strict')
    find('#btn-save-rr-config').click()
    expect(find('#rr-job-status')).to_contain_text('1 / 6')
    assert page.evaluate('async()=>!(await RallyEvents.sportRecords()).length && !rrState.results.length')
    current=page.url
    ids=page.evaluate('rrState.pilots.map(p=>p.gpx.pilotId)')
    page.close()
    page=ctx.new_page()
    page.set_default_timeout(12000)
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('dialog',lambda d:(errors.append(d.message),d.dismiss()))
    page.goto(current)
    find=page.locator
    expect(find('#rr-recovery')).to_be_visible()
    expect(find('#rr-recovery-info')).to_contain_text('6 traces')
    assert page.evaluate('rrState.pilots.map(p=>p.gpx.pilotId)')==ids
    assert page.evaluate('async()=>!(await RallyEvents.sportRecords()).length')
    page.wait_for_function('()=>!!window.rrState.map')
    page.evaluate('()=>{window.savedSender=window.sendToDev;window.sendToDev=()=>{throw Error("Envoi inattendu")}}')
    find('#rr-resume').click()
    expect(find('#ranking-tbody tr')).to_have_count(4)
    expect(find('#rr-recovery')).to_be_hidden()
    assert page.evaluate('rrState.engine.config.wptPenalties.wpm')==432
    assert page.evaluate('rrState.engine.config.timeWindow')=='strict'
    assert page.evaluate('async()=>(await RallyEvents.sportRecords())[0].settings.timeWindow')=='strict'
    assert page.evaluate('async()=>(await RallyEvents.sportRecords()).length')==1
    page.evaluate('()=>{window.sendToDev=window.savedSender}')
    expect(find('#rr-job')).to_have_attribute('data-method','worker')
    find('#rc-time').press('End')
    expect(find('#rc-readings')).to_contain_text('Fin de trace')
    for kind in ['csv','stages','pdf','fiches']:
        with page.expect_download() as dl:
            find('#btn-export-'+kind).click()
        data=dl.value.path().read_bytes()
        if kind in ('csv','stages'):
            assert data.startswith(b'Rang') and len(data.splitlines())==5
        else:
            assert data.startswith(b'%PDF')
    find('#rr-audit summary').click()
    reports={}
    for kind in ['scores','splits','passages','penalties','review','gaps']:
        with page.expect_download() as dl:
            find('#btn-export-'+kind).click()
        with dl.value.path().open(encoding='utf-8-sig',newline='') as f:
            reports[kind]=list(csv.DictReader(f,delimiter=';'))
    expected=page.evaluate("rrState.results.map(r=>[r.name,r.wpLog.length,r.totalPenalties+r.timePenalty])")
    nets=page.evaluate('rrState.results.map(r=>r.stages[0].net).sort((a,b)=>a-b)')
    assert len(reports['splits'])==len(nets)
    for row,net in zip(reports['splits'],nets):
        assert abs(float(row['Net (s)'].replace(',','.'))-net)<0.00051
        assert abs(float(row['Écart au meilleur net (s)'].replace(',','.'))-(net-nets[0]))<0.00051
    scores=page.evaluate('rrState.results.map(r=>r.score)')
    assert len(reports['scores'])==len(scores)
    for i,row in enumerate(reports['scores']):
        assert row['Concurrent']==expected[i][0]
        assert abs(float(row['Score (s)'].replace(',','.'))-scores[i])<0.00051
        assert abs(float(row['Écart au premier (s)'].replace(',','.'))-(scores[i]-scores[0]))<0.00051
    for name,count,cost in expected:
        assert sum(row['Concurrent']==name for row in reports['passages'])==count
        retained=[float(row['Coût retenu (s)'].replace(',','.')) for row in reports['penalties'] if row['Concurrent']==name]
        assert abs(sum(retained)-cost)<1e-6
    assert len({r['Concurrent'] for r in reports['review']})==2
    assert len(reports['gaps'])==1
    gap=reports['gaps'][0]
    assert 'SIM 005' in gap['Concurrent'] and gap['Rang']==''
    assert int(gap['Point après'])==int(gap['Point avant'])+1
    assert 'segment GPX' in gap['Motif'] and gap['Avant UTC']<gap['Après UTC']
    assert float(gap['Durée (s)'].replace(',','.'))>0
    find('#btn-calc-score').click()
    find('#rr-cfg-wp-wpe').fill('123')
    find('#btn-save-rr-config').click()
    find('#sport-log > summary').click()
    find('#sport-compare > summary').click()
    expect(find('#sport-settings')).to_contain_text('WPE (s) · 900 → 123')
    expect(find('#sport-diff')).to_contain_text('SIM 004')
    expect(find('#sport-diff')).to_contain_text('Écart de score -777 s')
    with page.expect_download() as dl:
        find('#sport-csv').click()
    with dl.value.path().open(encoding='utf-8-sig',newline='') as f:
        comparison=list(csv.DictReader(f,delimiter=';'))
    assert len(comparison)==6
    changed=next(r for r in comparison if 'SIM 004' in r['Concurrent'])
    assert changed['Écart score B − A (s)']=='-777'
    invalid=next(r for r in comparison if 'SIM 005' in r['Concurrent'])
    assert invalid['Statut B']=='Hors classement' and not invalid['Score (s) B']
    assert not invalid['Écart score B − A (s)']
    row=find('#ranking-tbody tr').filter(has_text='SIM 004')
    row.locator('[title="Renommer le concurrent"]').click()
    edit=page.locator('#ranking-tbody .td-name input[type=text]')
    edit.fill('Équipe 04')
    edit.press('Enter')
    expect(find('#sport-diff')).to_contain_text('→ Équipe 04')
    expect(find('#sport-diff article')).to_have_count(1)
    expect(find('#sport-list > details')).to_have_count(3)
    with page.expect_download() as dl:
        find('#sport-csv').click()
    with dl.value.path().open(encoding='utf-8-sig',newline='') as f:
        names=list(csv.DictReader(f,delimiter=';'))
    assert len(names)==6
    renamed=next(r for r in names if r['Nom B']=='Équipe 04')
    assert 'SIM 004' in renamed['Nom A'] and renamed['Identifiant pilote A']==renamed['Identifiant pilote B']
    assert renamed['Identifiant pilote A'] and renamed['Écart score B − A (s)']=='0'
    find('#event-open').click()
    with page.expect_download() as archive:
        find('#event-backup').click()
    assert b'rally-control/1' in archive.value.path().read_bytes()
    Site.enabled=True
    ctx.set_offline(False)
    # Chromium peut conserver navigator.onLine=true après une navigation en
    # cache. Sans événement online, attendre la sonde (15 s + 3,5 s de délai).
    expect(find('#offline-banner')).to_be_hidden(timeout=22000)
    # Une éviction partielle doit retirer l'indication de disponibilité.
    page.keyboard.press('Escape')
    page.evaluate('''async()=> {
        const cache=await caches.open((await caches.keys())[0]);
        await cache.delete(new URL('js/scoring.js',location.href));
    }''')
    find('#event-open').click()
    expect(find('#offline-status')).to_have_attribute('data-ready','false')
    find('#offline-repair').click()
    expect(find('#offline-status')).to_have_attribute('data-ready','true')
    assert page.evaluate('''async()=>!!(await caches.match(new URL('js/scoring.js',location.href)))''')
    assert not errors,errors
    print('Cache, reprise hors ligne, calcul, replay, PDF, CSV, archive et reconnexion OK',len(cached))
    browser.close()
site.shutdown()
