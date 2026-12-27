"""Parcours V4 sans réseau, y compris les écrans étroits et les ex æquo."""
import os
from playwright.sync_api import sync_playwright, expect
from browser import serve

def exercise(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 780}, service_workers="block")
    page.set_default_timeout(7000)
    page.route("**/*", serve)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: (errors.append(d.message), d.dismiss()))
    page.goto("https://rally.test/")
    q = page.locator

    def fits(selector):
        box = q(selector)
        expect(box).to_be_visible()
        assert box.evaluate("e=>e.scrollWidth<=e.clientWidth+1"), (width, selector)

    fits(".wizard-card")
    launch_theme=q(".wizard-header [data-appearance]")
    expect(launch_theme).to_have_value("bivouac")
    launch_theme.select_option("nocturne")
    expect(q("html")).to_have_attribute("data-theme","nocturne")
    page.reload()
    expect(launch_theme).to_have_value("nocturne")
    q("#wiz-live").click()
    expect(q("#wiz-guide")).to_be_visible()
    q("#btn-wiz-next").click()
    expect(q('.wizard-step[data-step="2"]')).to_be_visible()
    q("#wiz-back").click()
    expect(q("#wiz-guide")).to_be_hidden()
    q("#wiz-events").click()
    q("#sim-count").fill("6")
    q("#sim-start").click()
    page.wait_for_url("**/?rally=*")
    page.wait_for_function("()=>!!window.rrState.map && rrState.pilots.length===6")
    fits("#topbar")
    expect(q("html")).to_have_attribute("data-theme","nocturne")
    q("#btn-settings").click()
    settings_theme=q("#modal [data-appearance]")
    expect(settings_theme).to_have_value("nocturne")
    expect(q("#modal")).to_have_css("background-color","rgb(16, 24, 38)")
    settings_theme.select_option("bivouac")
    expect(q("#modal")).to_have_css("background-color","rgb(255, 251, 243)")
    expect(launch_theme).to_have_value("bivouac")
    q("#btn-modal-cancel").click()
    fits("#rr-prepare")
    if width<=768:
        q("#mobile-menu-btn").click()
        expect(q("#mobile-menu-btn")).to_have_attribute("aria-expanded","true")
        q("#btn-calc-score").click()
        expect(q("#mobile-menu-btn")).to_have_attribute("aria-expanded","false")
        q("#close-rr-config").click()
    expect(q("#rr-traces small")).to_contain_text("6 traces")
    q("#rr-run").click()
    fits("#rr-config-modal .modal-box")
    expect(q("#rr-reference")).to_be_hidden()
    q("#rr-cfg-mode").select_option("regularity")
    expect(q("#rr-reference")).to_be_visible()
    q("#rr-cfg-source").select_option("track")
    expect(q("#rr-cfg-maxtime")).to_be_hidden()
    q("#rr-cfg-mode").select_option("time")
    page.keyboard.press("Escape")
    expect(q("#rr-config-modal")).to_be_hidden()
    expect(q("#rr-run")).to_be_focused()
    q("#rr-run").click()
    q("#btn-save-rr-config").click()
    expect(q("#rr-all strong")).to_have_text("4")
    expect(q("#rr-excluded strong")).to_have_text("2")
    fits("#rr-stats")
    q("#rr-excluded").click()
    expect(q("#rr-review article")).to_have_count(2)
    q("#rr-penalized").click()
    expect(q("#ranking-tbody tr:visible")).to_have_count(int(q("#rr-penalized strong").inner_text()))
    q("#rr-find").fill("inexistant")
    expect(q("#rr-no-match")).to_be_visible()
    q("#rr-show-all").click()
    expect(q("#ranking-tbody tr:visible")).to_have_count(4)
    fits("#rr-filters")
    fits("#ranking-table-wrapper")
    # Même trace sous deux identités distinctes pour vérifier le rang après recalcul.
    page.evaluate("""()=>{
        const [a,b]=rrState.pilots;
        b.gpx={...a.gpx,pilotId:b.gpx.pilotId,name:b.gpx.name};
    }""")
    q("#rr-recalculate").click()
    q("#btn-save-rr-config").click()
    expect(q("#ranking-tbody tr[data-leader=true]")).to_have_count(2)
    assert q("#ranking-tbody td:first-child strong").all_text_contents()==["1","1","3","4"]
    page.wait_for_function("async()=>(await RallyEvents.sportRecords()).length===2")
    assert page.evaluate("""async()=>{
        const ranks=(await RallyEvents.sportRecords()).at(-1).rows.map(r=>r.rank);
        const {results,engine}=rrState;
        return ranks.join()==='1,1,3,4' && ['rankingCSV','stageCSV'].every(key=>
            ExportTools[key](results,engine).trim().split('\\n').slice(1).map(s=>s.split(',')[0]).join()===ranks.join())
    }""")
    assert not errors, errors
    page.close()
    print(width, "Accueil, calcul, filtres, ex æquo et journal OK")

if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"))
        for width in (320,390,768,1400):
            exercise(browser,width)
        browser.close()
