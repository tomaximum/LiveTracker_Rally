from browser import serve
import os
from playwright.sync_api import sync_playwright,expect
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"))
    page=browser.new_page(viewport={"width":1400,"height":800},service_workers="block")
    page.set_default_timeout(5000)
    page.route("**/*",serve)
    page.goto("https://rally.test/")
    q=page.locator
    q("#wiz-events").click()
    q("#sim-count").fill("6")
    q("#sim-start").click()
    page.wait_for_url("**/?rally=*")
    page.wait_for_function("()=>!!window.rrState?.map?.map")
    expect(q("#rr-traces small")).to_contain_text("6 traces")
    q("#rr-run").click()
    q("#btn-save-rr-config").click()
    expect(q("#rr-all strong")).to_have_text("4")
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))

    def check_layout():
        page.wait_for_function("""() => {
            const frame=document.querySelector('#main-map'), size=rrState.map.map.getSize();
            return frame.clientWidth===size.x && frame.clientHeight===size.y && size.y>150;
        }""")
        assert q("#rc-replay").evaluate("""e=>{
            const r=e.getBoundingClientRect();
            return r.top>=0 && r.bottom<=innerHeight+1 && e.scrollWidth<=e.clientWidth+1 &&
                   e.scrollHeight<=e.clientHeight+1;
        }"""),page.viewport_size
        assert q("#rc-time").bounding_box()["width"]>60,page.viewport_size
        if page.viewport_size["width"]==320:
            assert q("#rc-time").bounding_box()["width"]>250

    for w,h in [(1400,800),(390,844),(844,390),(320,650),(768,1024),(1024,768),
                (812,375),(667,375),(568,320),(1920,1080)]:
        page.set_viewport_size(dict(width=w,height=h))
        q("#rc-replay").evaluate("""async e=>{
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            e.scrollIntoView();
        }""")
        check_layout()
        assert page.evaluate("""()=>rrState.pilots.every(({gpx})=>gpx.trackPoints.every(
            p=>rrState.map.map.getBounds().contains([p.lat,p.lon??p.lng])))"""),(w,h)
        q("#rc-expand").click()
        expect(q("#rc-screen")).to_be_visible()
        check_layout()
        page.keyboard.press("Escape")
        expect(q("#rc-expand")).to_have_text("Agrandir")
        check_layout()

    q("#main-map .leaflet-control-layers-toggle").press("Enter")
    expect(q("#main-map .leaflet-control-layers-list")).to_be_visible()
    satellite=q("#main-map .leaflet-control-layers-base input").nth(1)
    satellite.hover()
    satellite.click()
    expect(satellite).to_be_checked()
    q("#rc-home").click()
    page.evaluate("()=>{rrState.map.map.setView([45,3],13,{animate:false})}")
    q("#rc-play").click()
    page.wait_for_function("()=>Number(document.querySelector('#rc-time').value)>0")
    instant=int(q("#rc-time").input_value())
    q("#rc-expand").click()
    page.wait_for_function("ms=>Number(document.querySelector('#rc-time').value)>ms",arg=instant)
    q("#rc-expand").click()
    expect(q("#rc-expand")).to_have_text("Agrandir")
    check_layout()
    assert page.evaluate("""()=>{const map=rrState.map.map;
        return map.getZoom()===13 && map.project(map.getCenter()).distanceTo(map.project([45,3]))<2}""")
    # Une police système large ne doit pas agrandir le bandeau aux dépens du replay.
    page.add_style_tag(content='*{font-family:"DejaVu Sans",Verdana,sans-serif!important}')
    for w in (1024,900,844,812,780):
        page.set_viewport_size(dict(width=w,height=375))
        assert q("#topbar").bounding_box()["height"]<=57,w
        assert page.evaluate("()=>document.querySelector('#topbar').scrollWidth<=innerWidth"),w
    assert not errors,errors
    browser.close()
