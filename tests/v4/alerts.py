"""Alertes pilotes et choix d'accès sur Chromium. Le bot est entièrement simulé."""
import json
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
from browser import serve

def open_page(browser,width,token):
    page=browser.new_page(viewport=dict(width=width,height=820),service_workers="block")
    page.set_default_timeout(9000)
    errors,sent=[],[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.on("dialog",lambda d:d.accept())
    if token:
        page.add_init_script("""if(!localStorage.livetrack_settings)
            localStorage.livetrack_settings=JSON.stringify({telegramToken:'12345:mock',alertChatId:'-500',soundAlert:false})""")
    def route(req):
        url=urlparse(req.request.url)
        if url.hostname!='api.telegram.org':
            return serve(req)
        method=url.path.split('/')[-1]
        if method=='sendMessage':
            sent.append(json.loads(req.request.post_data)['text'])
        result={'getMe':dict(id=12345,first_name='Bot',username='RallyTestBot',is_bot=True),
                'getWebhookInfo':dict(url='',pending_update_count=0),'getUpdates':[]}.get(method,{})
        req.fulfill(json={'ok':True,'result':result},headers={'Access-Control-Allow-Origin':'*'})
    page.route("**/*",route)
    page.goto('https://rally.test/')
    return page,errors,sent

def alerts(browser,width):
    page,errors,sent=open_page(browser,width,True)
    q=page.locator
    # Le choix d'accès reste demandé jusqu'à une réponse explicite.
    expect(q('#tg-mode')).to_be_visible()
    assert q('#tg-mode').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    page.reload()
    expect(q('#tg-mode')).to_be_visible()
    q('#tg-mode-private').click()
    expect(q('#tg-mode')).to_be_hidden()
    assert page.evaluate('TelegramDesk.load().restricted') is True
    page.reload()
    page.wait_for_function('()=>!!state.map && !!state.alertEngine')
    expect(q('#tg-mode')).to_be_hidden()

    page.wait_for_function('()=>state.telegramClient?.lastPollOk && !state.telegramClient.catchingUp')
    # A roule puis se tait, B est arrêté 4 min puis se tait, C a un point aberrant, D sort de la trace.
    page.evaluate("""()=>{
        const now=Date.now();
        state.routePoints=[{lat:43.5,lng:1.4},{lat:43.5,lng:1.6}];
        const send=(id,name,lat,lng,age)=>updateParticipant({id,name,lat,lng,color:'red',source:'telegram',
            lastUpdate:now-age*1000,updateId:id+age});
        for(let i=0;i<=24;i++) {
            send('a','Roulant',43.5,1.41+i*0.002,430-i*10);
            send('b','Arrêté',43.5,1.45,430-i*10);
        }
        for(const [age,lat] of [[40,43.5],[30,43.52],[20,43.5]]) send('c','Aberrant',lat,1.46,age);
        for(const age of [40,30,20]) send('d','Sorti',43.52,1.47,age);
        checkPilotHealth();
    }""")
    log=page.evaluate('state.alertLog.map(a=>[a.participantId,a.type,!!a.stopped])')
    assert sorted(log)==[['a','offline',False],['b','offline',True],['d','off_route',False]],log
    page.wait_for_function("()=>state.alertLog.every(a=>a.delivery==='Accepté par Telegram')")
    assert len(sent)==3
    assert any("après un arrêt d'au moins 4 min" in text and 'Arrêté' in text for text in sent),sent
    cards=page.locator('.participant-card')
    expect(cards.first.locator('.p-name')).to_have_text('Arrêté')
    expect(cards.first.locator('.p-meta')).to_contain_text('Arrêté 4 min puis signal perdu')
    assert page.locator('.participant-card.lost-after-stop').count()==1
    assert page.locator('.p-marker-dot.lost-after-stop').count()==1
    q('#rc-open').click()
    expect(q('#rc-cases article').first).to_contain_text('Arrêté puis hors ligne')
    expect(q('#rc-cases article').first.locator('h3')).to_contain_text("arrêt d'au moins 4 min")
    if os.getenv('SHOTS'): page.screenshot(path=f"{os.environ['SHOTS']}/incident-{width}.png")
    page.keyboard.press('Escape')
    if os.getenv('SHOTS'):
        if width<=768: q('#mobile-menu-btn').click()
        page.screenshot(path=f"{os.environ['SHOTS']}/liste-{width}.png")
    # Le classement par gravité survit au rechargement, sans renvoyer d'alerte.
    page.reload()
    page.wait_for_function("()=>state.participants.size===4")
    page.wait_for_function("()=>document.querySelector('.participant-card .p-name')?.textContent==='Arrêté'")
    page.evaluate('checkPilotHealth()')
    assert len(sent)==3

    # Réglage conservé.
    page.evaluate("""()=>{applySettings();document.getElementById('s-offroute-count').value='5';collectSettings()}""")
    assert page.evaluate('state.alertEngine.settings.offRouteCount')==5
    assert page.evaluate("JSON.parse(localStorage.livetrack_settings).offRouteCount")==5
    assert not errors,errors
    page.close()

def wizard(browser,width):
    page,errors,_=open_page(browser,width,False)
    q=page.locator
    expect(q('#tg-mode')).to_be_hidden()
    q('#wiz-live').click()
    q('#btn-wiz-next').click()
    q('#wiz-token').fill('12345:mock')
    q('#btn-wiz-test').click()
    expect(q('#wiz-test-status')).to_contain_text('Connecté')
    q('#btn-wiz-next').click()
    q('#btn-wiz-next').click()
    expect(q('#wiz-mode-error')).to_contain_text('Choisissez')
    assert page.evaluate('TelegramDesk.load().chosen') is False
    if os.getenv('SHOTS'): page.screenshot(path=f"{os.environ['SHOTS']}/assistant-{width}.png")
    q('input[name=wiz-mode][value=private]').check()
    with page.expect_navigation():
        q('#btn-wiz-next').click()
    page.wait_for_function('()=>!!state.telegramClient')
    data=page.evaluate('TelegramDesk.load()')
    assert data['restricted'] and data['chosen'] and data['bot']=='12345',data
    expect(q('#tg-mode')).to_be_hidden()
    assert not errors,errors
    page.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
        for width in (320,1400):
            alerts(browser,width)
            wizard(browser,width)
        browser.close()
