"""Smoke tests for the standalone mock-up, with no external requests."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright,expect
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"))
    for width in (320,390,844):
        page=browser.new_page(viewport={"width":width,"height":390 if width==844 else 820})
        page.set_default_timeout(4000)
        page.goto(Path(__file__).with_name('prototype.html').resolve().as_uri())
        q=page.locator
        for selector in ('#theme','#action','button[value=yes]','#offline','#jump'):
            q(selector).click()
        assert int(q('#pending').inner_text())>=2400
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        q('#action').click()
        q('button[value=yes]').click()
        expect(q('#status')).to_have_text('Suivi arrêté')
        q('#sos').click()
        q('button[value=yes]').click()
        expect(q('#detail')).to_contain_text('aucun envoi')
        q('#offline').click()
        page.evaluate('tick(30)')
        expect(q('#pending')).to_have_text('0')
        assert q('#total').inner_text()==q('#received').inner_text()
        page.close()
        print(width,'OK')
    browser.close()
