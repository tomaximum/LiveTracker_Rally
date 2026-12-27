"""Private invitations, group approval and tracking, with an entirely simulated bot."""
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright,expect
import os,time
from browser import serve

def exercise(browser,width):
    page=browser.new_page(viewport=dict(width=width,height=820),service_workers="block")
    page.set_default_timeout(9000)
    q=page.locator
    errors=[]
    updates=[]
    webhook=''
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.on("dialog",lambda d:d.accept())
    page.add_init_script("""if(!localStorage.livetrack_settings)
        localStorage.livetrack_settings=JSON.stringify({telegramToken:'12345:mock',soundAlert:false})""")
    def route(req):
        url=urlparse(req.request.url)
        if url.hostname!='api.telegram.org':
            return serve(req)
        assert url.path.startswith('/bot12345:mock/')
        method=url.path.split('/')[-1]
        if method=='getUpdates':
            offset=int(parse_qs(url.query)['offset'][0])
            result=[u for u in updates if u['update_id']>=offset]
        elif method=='getMe':
            result=dict(id=12345,username='RallyTestBot',is_bot=True)
        elif method=='getWebhookInfo':
            result=dict(url=webhook,pending_update_count=0)
        else:
            raise AssertionError(method)
        req.fulfill(json={'ok':True,'result':result},headers={'Access-Control-Allow-Origin':'*'})
    page.route("**/*",route)
    def message(uid,text=None,group=False,live=False):
        msg={'from':dict(id=uid,first_name='Test'),'date':int(time.time()),
             'chat':dict(id=-500 if group else uid,type='group' if group else 'private',title='PC Test')}
        if text: msg['text']=text
        else:
            msg['location']=dict(latitude=48,longitude=3)
            if live:msg['location']['live_period']=3600
        updates.append(dict(update_id=len(updates)+1,message=msg))
    def wait():
        page.wait_for_function('n=>state.telegramClient.offset>n',arg=len(updates))
    def open_desk():
        if width<=768:q('#mobile-menu-btn').click()
        q('#btn-add-pilot').click()
        expect(q('#tg-bot')).to_contain_text('0 messages')
        assert q('#modal-pilots').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    page.goto('https://rally.test/')
    open_desk()
    expect(q('#tg-link')).to_have_value('https://t.me/RallyTestBot')
    q('#tg-restricted').check()
    def invite(bib):
        q('#tg-bib').fill(bib)
        q('#tg-name').fill('Tom <b>127</b>')
        q('#tg-invite').click()
        link=q('#tg-link').input_value()
        assert 'mock' not in link and 'Tom' not in link
        return parse_qs(urlparse(link).query)['start'][0]
    code=invite('127')
    assert len(code)==35 and q('#qr-code-box img, #qr-code-box canvas').count()>0
    message(31,'/start '+code,True)
    message(31)
    wait()
    assert page.evaluate('state.participants.size')==0
    message(42,'/start '+code)
    message(43,'/start '+code)
    message(43)
    message(42,live=True)
    wait()
    expect(q('#tg-share')).to_be_hidden()
    assert page.evaluate('state.participants.size')==1
    assert page.evaluate("state.participants.get('tg_42').data.bib")=='127'
    assert page.evaluate("state.participants.get('tg_42').data.name")=='Tom <b>127</b>'
    assert q('#tg-list b').count()==0
    expect(q('#tg-list')).to_contain_text('Direct récent · GPS')
    q('#tg-bib').fill('0127')
    q('#tg-name').fill('Doublon')
    q('#tg-invite').click()
    expect(q('#tg-error')).to_contain_text('déjà')
    expired=invite('129')
    page.evaluate('''()=>{const key=RallyEvents.scoped("rc-telegram-desk");
        const data=JSON.parse(localStorage.getItem(key));data.rows.at(-1).expires=Date.now()-1;
        localStorage.setItem(key,JSON.stringify(data))}''')
    q('#tg-copy').click()
    expect(q('#tg-share')).to_be_hidden()
    message(45,'/start '+expired)
    message(45)
    wait()
    assert page.evaluate('state.participants.size')==1
    revoked=invite('128')
    q('#tg-list button').filter(has_text='Révoquer').click()
    message(44,'/start '+revoked)
    message(44)
    wait()
    assert page.evaluate('state.participants.size')==1
    q('#tg-desk summary').click()
    q('#tg-group').click()
    code2=parse_qs(urlparse(q('#tg-choose').get_attribute('href')).query)['startgroup'][0]
    message(42,'/start@RallyTestBot '+code2,True)
    wait()
    assert not page.evaluate('state.settings.alertChatId')
    q('#tg-approve').click()
    assert page.evaluate('state.settings.alertChatId')=='-500'
    archive=page.evaluate("async()=>JSON.stringify(await RallyEvents.archive())")
    assert all(value not in archive for value in (code,code2,'12345:mock',revoked))
    page.reload()
    page.wait_for_function("()=>state.participants.has('tg_42')")
    open_desk()
    expect(q('#tg-restricted')).to_be_checked()
    expect(q('#tg-destination')).to_contain_text('-500')
    expect(q('#tg-count')).to_contain_text('1 inscrit ·')
    webhook='https://invalid.example/hidden'
    q('#tg-refresh').click()
    expect(q('#tg-bot')).to_contain_text('Webhook actif')
    expect(q('#tg-invite')).to_be_disabled()
    assert 'invalid.example' not in q('#tg-desk').inner_text()
    assert not errors,errors
    page.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
        for width in (320,1400):exercise(browser,width)
        browser.close()
