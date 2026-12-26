"""Contrôle des calques GPX et du périmètre des alertes, sans réseau externe."""
import os
from playwright.sync_api import sync_playwright,expect
from browser import root,serve

def exercise(browser,width):
    page=browser.new_page(viewport={"width":width,"height":844},service_workers='block')
    page.route("**/*",serve)
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.set_default_timeout(7000)
    page.goto('https://rally.test/')
    page.evaluate("Wizard.hideOverlayOnly()")
    get=page.locator
    content=(root/'tests/v4/reference.gpx').read_bytes()
    get('#gpx-file-input').set_input_files(dict(name='Épreuve <B>.gpx',mimeType='application/gpx+xml',buffer=content))
    page.wait_for_function('()=>state.loadedGpx.size===1')
    def open_tools():
        if width<720:
            get('#mobile-menu-btn').click()
        if not get('#course-tools').evaluate("e=>e.open"):
            get('#course-tools summary').click()
    def check(line,wp,count):
        page.wait_for_function("""expected=>{
            const g=[...state.loadedGpx.values()][0];
            return g && state.map.hasLayer(g.layers[0])===expected[0] &&
                state.map.hasLayer(g.wpLayer)===expected[1] && state.routePoints.length===expected[2]
        }""",arg=[line,wp,count])
    open_tools()
    expect(get('.gpx-name-span')).to_have_text('Épreuve <B>.gpx')
    expect(get('.gpx-name-span b')).to_have_count(0)
    check(True,True,4)
    display=get('.gpx-item input[type=checkbox]').first
    monitor=get('.gpx-item input[type=checkbox]').last
    display.uncheck()
    check(False,False,4)
    for toggle in ['traces','waypoints']:
        get('#toggle-'+toggle).uncheck()
        get('#toggle-'+toggle).check()
    check(False,False,4)
    monitor.uncheck()
    check(False,False,0)
    expect(get('#course-monitor')).to_contain_text('non surveillés')
    display.check()
    get('#toggle-waypoints').uncheck()
    check(True,False,0)
    assert page.evaluate('document.body.scrollWidth <= innerWidth')
    assert page.evaluate('RallyEvents.archive().then(d=>d.routes[0].monitored)') is False
    page.reload()
    page.evaluate("Wizard.hideOverlayOnly()")
    check(True,False,0)
    open_tools()
    expect(monitor).not_to_be_checked()
    expect(get('#toggle-waypoints')).not_to_be_checked()
    monitor.check()
    check(True,False,4)
    page.evaluate("window.beforeWrite=dbSaveGpx;dbSaveGpx=async()=>{throw Error('Quota simulation')}; void 0")
    monitor.click()
    expect(monitor).to_be_checked()
    check(True,False,4)
    display.uncheck()
    expect(get('#route-storage-error')).to_be_visible()
    assert page.evaluate('RallyEvents.archive().then(d=>d.routes.map(r=>r.visible))')==[False]
    page.evaluate("dbSaveGpx=window.beforeWrite; void 0")
    display.check()
    expect(get('#route-storage-error')).to_be_hidden()
    check(True,False,4)
    assert not errors,errors
    print(width,'Carte et contrôle des écarts indépendants, restauration et quota OK')
    page.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
        for width in [390,1400]:
            exercise(browser,width)
        browser.close()
