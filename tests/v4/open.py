"""Ouverture d'un rallye sans bot Telegram depuis Mes rallyes, sur Chromium."""
import os
from playwright.sync_api import sync_playwright,expect
from browser import serve

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
    for width in (320,1400):
        ctx=browser.new_context(viewport=dict(width=width,height=820),service_workers='block')
        ctx.route('**/*',serve)
        page=ctx.new_page()
        page.set_default_timeout(9000)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        q=page.locator
        def inside(name):
            page.wait_for_function('()=>!!window.rrState?.map')
            expect(q('#event-open')).to_have_text(name)
            expect(q('#wizard-overlay')).to_be_hidden()
            expect(q('#dashboard-container')).to_be_visible()
        page.goto('https://rally.test/')
        # Première visite : l'accueil reste la porte d'entrée.
        expect(q('#wizard-overlay')).to_be_visible()
        q('#wiz-events').click()
        q('#event-name').fill('Test Tom')
        with page.expect_navigation():
            q('#event-new').click()
        inside('Test Tom')
        rally=page.url
        page.reload()
        inside('Test Tom')
        # Retour à la session initiale, puis réouverture du rallye.
        for index,name in ((0,None),(1,'Test Tom')):
            q('#event-open').click()
            q('#event-choice').select_option(index=index)
            label=name or q('#event-choice option').nth(index).inner_text()
            with page.expect_navigation():
                q('#event-switch').click()
            inside(label)
        # Dans un nouvel onglet, le cas signalé : accueil, Mes rallyes, Ouvrir.
        page=ctx.new_page()
        page.set_default_timeout(9000)
        page.on('pageerror',lambda e:errors.append(str(e)))
        q=page.locator
        page.goto(rally)
        expect(q('#wizard-overlay')).to_be_visible()
        q('#wiz-events').click()
        with page.expect_navigation():
            q('#event-switch').click()
        inside('Test Tom')
        # Avec un bot, le suivi en direct reste la page d'arrivée.
        page.evaluate("localStorage.setItem(RallyEvents.settingsKey,JSON.stringify({telegramToken:'1:mock'}))")
        page.reload()
        expect(q('#wizard-overlay')).to_be_hidden()
        expect(q('#map-container')).to_be_visible()
        assert not errors,errors
        ctx.close()
    browser.close()
print('Ouverture, création, rechargement et arrivée avec ou sans bot OK')
