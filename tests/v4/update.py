"""Mise à jour proposée dans l'application, avec un vrai service worker sur Chromium."""
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import json,mimetypes,os,re
from pathlib import Path
from threading import Thread
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
from browser import root,pdf

NOW=json.loads((root/'package.json').read_text())['version']
class Site(BaseHTTPRequestHandler):
    version=NOW
    suffix=b''
    legacy=False
    def log_message(self,*args): pass
    def do_HEAD(self):
        self.send_response(200); self.end_headers()
    def do_GET(self):
        name=urlparse(self.path).path[len('/rally/'):] or 'index.html'
        file=root/name
        if not re.fullmatch(r'index\.html|maj\.html|sw\.js|manifest\.json|(css|js)/[\w.-]+',name) or not file.is_file():
            return self.send_error(404)
        data=file.read_bytes().replace(NOW.encode(),Site.version.encode())+(Site.suffix if name=='sw.js' else b'')
        if Site.legacy and name=='js/offline.js':
            # Avant la 4.3.4 : version dans l'adresse du service worker, aucun bouton.
            data=data.replace(b"'./sw.js'",b"'./sw.js?v='+APP_VERSION")
            start,end=data.index(b"registration.addEventListener('updatefound'"),data.index(b'            lookup();\n')+len(b'            lookup();\n')
            data=data[:start]+data[end:]
        self.send_response(200)
        self.send_header('Content-type',mimetypes.guess_type(file)[0] or 'text/plain')
        self.send_header('Cache-Control','max-age=600')
        self.end_headers()
        self.wfile.write(data)
site=ThreadingHTTPServer(('127.0.0.1',0),Site)
Thread(target=site.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{site.server_port}/rally/'
def fixtures(route):
    req=urlparse(route.request.url)
    if req.hostname=='127.0.0.1': return route.continue_()
    file=dict([('unpkg.com',root/'node_modules/leaflet/dist'/Path(req.path).name),('cdnjs.cloudflare.com',pdf)]).get(req.hostname)
    if not file or not file.is_file(): return route.abort()
    route.fulfill(path=file,headers={'Access-Control-Allow-Origin':'*'})

def until(page,script,arg=None):
    # wait_for_function n'attend pas le résultat d'une fonction asynchrone.
    for _ in range(100):
        if page.evaluate(script,arg): return
        page.wait_for_timeout(100)
    raise AssertionError('Délai dépassé : '+script)

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
    ctx=browser.new_context(viewport=dict(width=320,height=760))
    ctx.route('**/*',fixtures)
    errors=[]
    def tab():
        page=ctx.new_page()
        page.set_default_timeout(15000)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(url)
        return page
    page=tab()
    q=page.locator
    def look():
        page.evaluate("document.getElementById('update-check').click()")
    version=lambda p:p.evaluate('APP_VERSION')
    page.wait_for_function('()=>!!navigator.serviceWorker.controller')
    q('#wiz-events').click()
    q('#update-check').click()
    expect(q('#update-status')).to_contain_text('À jour')
    expect(q('#app-update')).to_be_hidden()
    # Un rallye ouvert, pour vérifier qu'on y revient.
    q('#event-name').fill('Test Tom')
    with page.expect_navigation(): q('#event-new').click()
    expect(q('#event-open')).to_have_text('Test Tom')
    expect(q('#wizard-overlay')).to_be_hidden()

    # Une nouvelle version est annoncée seule au retour sur l'onglet, sans rechargement.
    page.wait_for_load_state('load')
    page.evaluate('window.sameTab=true')
    page.clock.install()
    page.clock.fast_forward(61000)
    Site.version='9.0.1'
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    expect(q('#app-update')).to_be_visible(timeout=15000)
    expect(q('#app-update-text')).to_contain_text('9.0.1')
    assert page.evaluate('window.sameTab===true') and version(page)==NOW
    assert q('#app-update').evaluate('e=>{const r=e.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth}')
    if os.getenv('SHOT'): page.screenshot(path=os.environ['SHOT'])
    q('#app-update-later').click()
    expect(q('#app-update')).to_be_hidden()
    look()
    expect(q('#app-update')).to_be_visible()

    # Un deuxième onglet bloque l'installation, qui reste possible ensuite.
    other=tab()
    other.wait_for_load_state('load')
    q('#app-update-now').click()
    expect(q('#app-update-text')).to_contain_text('autres onglets')
    assert version(page)==NOW and version(other)==NOW
    other.close()
    with page.expect_navigation(): q('#app-update-now').click()
    assert version(page)=='9.0.1'
    expect(q('#event-open')).to_have_text('Test Tom')
    expect(q('#wizard-overlay')).to_be_hidden()
    expect(q('#app-update')).to_be_hidden()
    page.wait_for_load_state('load')
    look()
    expect(q('#update-status')).to_contain_text('À jour')

    # Même version, réglage du site modifié : aucune annonce.
    Site.suffix=b'\n// relais abc\n'
    look()
    until(page,"()=>navigator.serviceWorker.getRegistration().then(r=>!r.waiting && !r.installing)")
    expect(q('#app-update')).to_be_hidden()

    # Recherche périodique sans aucune action.
    page.reload()
    page.wait_for_load_state('load')
    page.clock.fast_forward(1000)
    Site.version='9.0.2'
    page.clock.fast_forward(601000)
    expect(q('#app-update-text')).to_contain_text('9.0.2',timeout=15000)
    ctx.close()

    # Depuis une 4.2 ou 4.3, un rechargement suffit. Une version plus ancienne attend.
    for old,taken in (('4.2.0',True),('4.3.3',True),('4.1.0',False)):
        Site.version,Site.legacy=old,True
        ctx=browser.new_context()
        ctx.route('**/*',fixtures)
        page=tab()
        page.wait_for_function('()=>!!navigator.serviceWorker.controller')
        assert version(page)==old
        other=tab()
        Site.version,Site.legacy='9.0.3',False
        page.reload()
        page.wait_for_load_state('load')
        until(page,'''async v=>{const r=await navigator.serviceWorker.getRegistration();
            return v ? !r.waiting && !r.installing && (await caches.keys()).every(k=>k.endsWith('9.0.3')) : !!r.waiting;}''',taken)
        page.reload()
        page.wait_for_load_state('load')
        assert version(page)==('9.0.3' if taken else old),(old,version(page))
        if taken:
            until(page,"()=>navigator.serviceWorker.getRegistration().then(r=>r.active?.scriptURL.endsWith('/sw.js') && !r.waiting && !r.installing)")
            expect(page.locator('#app-update')).to_be_hidden()
        else:
            # Page de secours : l'application change, les données et les autres caches restent.
            page.evaluate("localStorage.setItem('temoin','1');caches.open('autre-projet')")
            other.close()
            page.goto(url+'maj.html')
            with page.expect_navigation(): page.locator('#go').click()
            page.wait_for_load_state('load')
            assert version(page)=='9.0.3'
            assert page.evaluate("localStorage.getItem('temoin')")=='1'
            until(page,"async()=>{const k=(await caches.keys()).sort();return k.length===2 && k[0]==='autre-projet' && k[1].endsWith('9.0.3')}")
            page.reload()
            assert version(page)=='9.0.3'
        ctx.close()
    assert not errors,errors
    browser.close()
print('Mises à jour : recherche, annonce, report, onglets multiples et installation OK')
