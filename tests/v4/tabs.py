"""Mode d'accès Telegram avec deux onglets sur le même rallye, sur Chromium."""
import os
from playwright.sync_api import sync_playwright,expect
from browser import serve

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
    for button,restricted in (('#tg-mode-private',True),('#tg-mode-open',False)):
        ctx=browser.new_context(viewport=dict(width=1400,height=900),service_workers='block')
        ctx.route('**/*',serve)
        ctx.route('https://api.telegram.org/**',lambda r:r.fulfill(json=dict(ok=True,result=[])))
        ctx.add_init_script("if(!localStorage.getItem('livetrack_settings')) localStorage.setItem('livetrack_settings',JSON.stringify({telegramToken:'1:mock'}))")
        tabs=[ctx.new_page() for _ in range(2)]
        for page in tabs:
            page.set_default_timeout(9000)
            page.on('dialog',lambda d:d.accept())
            page.goto('https://rally.test/')
            expect(page.locator('#tg-mode')).to_be_visible()
        # Le choix fait dans A retire le bandeau de B, qui ne peut plus l'annuler.
        tabs[0].locator(button).click()
        for page in tabs:
            expect(page.locator('#tg-mode')).to_be_hidden()
            assert page.evaluate('TelegramDesk.load().restricted') is restricted
        ctx.close()
    browser.close()
print('Mode d’accès partagé entre deux onglets OK')
