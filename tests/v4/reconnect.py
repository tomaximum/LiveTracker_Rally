"""Reconnexion du PC course sur Chromium. Toutes les réponses réseau sont locales."""
import csv
import os
import time
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect
from browser import serve

def exercise(browser, width):
    context=browser.new_context(viewport={"width":width,"height":844},service_workers="block")
    page=context.new_page()
    page.set_default_timeout(10000)
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.on("dialog",lambda d:(errors.append(d.message),d.dismiss()))
    page.add_init_script("localStorage.setItem('livetrack_settings', JSON.stringify({telegramToken:'mock',soundAlert:false}))")
    recovered=False
    returned=False
    calls=[]
    def route(request):
        url=urlparse(request.request.url)
        if url.hostname!='api.telegram.org':
            return serve(request)
        if url.path!='/botmock/getUpdates':
            return request.abort()
        offset=int(parse_qs(url.query)['offset'][0])
        calls.append(offset)
        now=int(time.time())
        def position(i,uid,age=0):
            return dict(update_id=i,message=dict(date=now-age,
                location=dict(latitude=48,longitude=4+i/1000),
                **{'from':dict(id=uid,first_name='Équipe '+str(uid))}))
        points=[position(1,11,10),position(2,22,10)]
        if recovered:
            points.extend([position(3,11,400),position(4,11)])
        if returned:
            points.append(position(5,22))
        request.fulfill(json={'ok':True,'result':[p for p in points if p['update_id']>=offset]},
                        headers={'Access-Control-Allow-Origin':'*'})
    context.route("**/*",route)
    page.goto('https://rally.test/')
    page.wait_for_function('()=>state.telegramClient?.offset===3')
    expect(page.locator('button[data-status=ok] b')).to_have_text('2')
    page.locator('button[data-status=ok]').click()
    page.locator('#pilot-search').fill('equipe 22')
    expect(page.locator('#pilot-visible')).to_have_text('1 / 2 pilotes')
    page.locator('#pilot-clear').click()
    expect(page.locator('#pilot-visible')).to_have_text('2 / 2 pilotes')
    expect(page.locator('#pilot-clear')).to_be_hidden()
    if width<=768:
        page.keyboard.press('Escape')
        expect(page.locator('#mobile-menu-btn')).to_have_attribute('aria-expanded','false')
    context.set_offline(True)
    expect(page.locator('#feed-status')).to_contain_text('Hors réseau')
    page.evaluate('''()=>{for(const p of state.participants.values()) p.data.lastUpdate-=600000;
        checkPilotHealth();}''')
    expect(page.locator('button[data-status=unverified] b')).to_have_text('2')
    assert page.evaluate('state.alertLog.length')==0
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    recovered=True
    context.set_offline(False)
    page.wait_for_function('()=>state.telegramClient?.offset===5')
    expect(page.locator('button[data-status=offline] b')).to_have_text('1')
    expect(page.locator('button[data-status=ok] b')).to_have_text('1')
    assert page.evaluate("state.alertLog.map(a=>a.participantId)")==['tg_22']
    assert page.evaluate("state.participants.get('tg_11').data.history.map(p=>p.updateId)")==[3,1,4]
    assert calls[0]==0 and 3 in calls
    page.evaluate("savePilotToLocal('tg_22',state.participants.get('tg_22').data)")
    page.locator('#rc-open').click()
    page.locator('#rc-search').fill('equipe 22')
    page.locator('#rc-kind').select_option('offline')
    page.locator('#rc-operator').fill('PC 1')
    page.locator('#rc-cases').get_by_text('Acquitter',exact=True).click()
    expect(page.locator('#rc-cases')).to_contain_text('PC 1')
    assert page.locator('#rc-dialog').evaluate('el=>el.scrollWidth<=el.clientWidth')
    page.reload()
    page.wait_for_function('()=>state.telegramClient?.offset===5')
    assert page.evaluate('state.alertLog.length')==0
    assert page.evaluate('RaceControl.snapshot().map(c=>c.step)')==[1]
    returned=True
    page.wait_for_function('()=>state.telegramClient?.offset===6')
    assert page.evaluate("state.alertLog.map(a=>a.type)")==['reconnected']
    assert page.evaluate('RaceControl.snapshot().length')==1
    assert page.evaluate('!!RaceControl.snapshot()[0].returned')
    assert page.evaluate('RaceControl.snapshot()[0].step')==1
    page.evaluate("""()=>{window.originalWrite=Storage.prototype.setItem;
        Storage.prototype.setItem=()=>{throw Error('Quota')};}""")
    page.locator('#rc-open').click()
    assert page.evaluate('RaceControl.snapshot()[0].position.lng')==4.002
    assert page.evaluate("state.participants.get('tg_22').data.lng")==4.005
    page.locator('#rc-cases').get_by_text('Position à la détection',exact=True).click()
    expect(page.locator('.rc-location')).to_contain_text('4.00200')
    page.locator('.rc-location button').click()
    expect(page.locator('#rc-dialog')).to_be_visible()
    page.locator('#rc-cases input').fill('Contact radio')
    page.locator('#rc-cases').get_by_text('Résoudre',exact=True).click()
    expect(page.locator('#rc-warning')).to_be_visible()
    assert page.evaluate("RallyEvents.archive().then(a=>a.incidents[0].step)")==3
    page.evaluate("()=>{Storage.prototype.setItem=window.originalWrite}")
    page.locator('#rc-retry').click()
    expect(page.locator('#rc-warning')).not_to_be_visible()
    assert page.evaluate("JSON.parse(localStorage.getItem(RallyEvents.incidentKey))[0].step")==3
    page.locator('#rc-exports summary').click()
    with page.expect_download() as downloaded:
        page.locator('#rc-csv').click()
    with downloaded.value.path().open(encoding='utf-8-sig',newline='') as f:
        rows=list(csv.DictReader(f,delimiter=';'))
    assert [r['Action'] for r in rows]==['Détection','Acquitter','Retour au normal signalé','Résoudre — Contact radio']
    assert rows[1]['Opérateur']=='PC 1'
    assert all(r['Longitude']=='4,002' and r['Dossier']=='INC-1' for r in rows)
    context.set_offline(True)
    page.locator('#rc-create').click()
    expect(page.locator('#rc-manual')).to_be_visible()
    page.locator('#rc-channel').select_option(label='Téléphone')
    page.locator('#rc-target').select_option(label='Équipe 11')
    page.locator('#rc-author').fill('PC 2')
    page.locator('#rc-message').fill('Panne annoncée au km 15')
    page.locator('#rc-coordinates summary').click()
    page.locator('#rc-lat').fill('48,002')
    page.locator('#rc-lng').fill('-1.22')
    assert page.locator('#rc-manual').evaluate('el=>el.scrollWidth<=el.clientWidth')
    page.locator('#rc-manual-form button').click()
    manual=page.evaluate('RaceControl.snapshot()[0]')
    assert manual['type']=='manual' and manual['channel']=='Téléphone'
    assert manual['reported']=={'lat':48.002,'lng':-1.22}
    assert manual['position']['lng']==4.004 and manual['log'][0]['operator']=='PC 2'
    assert page.evaluate("RaceControl.restoreSignals('tg_11').length")==0
    page.locator('#rc-kind').select_option('manual')
    expect(page.locator('#rc-cases article')).to_have_count(1)
    expect(page.locator('#rc-cases')).to_contain_text('Panne annoncée au km 15')
    page.locator('#rc-cases').get_by_text('Lieu signalé',exact=True).click()
    expect(page.locator('.rc-location')).to_contain_text('48.00200, -1.22000')
    page.locator('.rc-location button').click()
    with page.expect_download() as downloaded:
        page.locator('#rc-csv').click()
    with downloaded.value.path().open(encoding='utf-8-sig',newline='') as f:
        last=list(csv.DictReader(f,delimiter=';'))[-1]
    assert last['Longitude signalée']=='-1,22' and last['Longitude']=='4,004'
    assert page.evaluate("RallyEvents.archive().then(a=>{RallyEvents.check(a);return a.incidents.length})")==2
    assert not errors,errors
    print(width,'Coupure, reprise et perte de signal individuelle OK')
    context.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
        for width in [390,1400]:
            exercise(browser,width)
        browser.close()
