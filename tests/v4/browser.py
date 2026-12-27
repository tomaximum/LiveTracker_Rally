"""Recette Chromium locale. Aucune connexion au bot ou aux services de carte."""
from pathlib import Path
from urllib.parse import urlparse
import json
import os
import tempfile
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[2]
pdf = Path(os.environ.get("JSPDF_FILE",root/"node_modules/jspdf/dist/jspdf.umd.min.js"))
assert pdf.is_file(), "Renseigner JSPDF_FILE (jsPDF 2.5.1)"

def serve(route):
    url = urlparse(route.request.url)
    relative = url.path.lstrip("/") or "index.html"
    if url.hostname == "unpkg.com":
        path = root / "node_modules/leaflet/dist" / Path(relative).name
    elif url.hostname == "cdnjs.cloudflare.com" and relative.endswith("jspdf.umd.min.js"):
        path = pdf
    elif url.hostname == "rally.test" and relative != "js/secrets.js":
        path = (root / relative).resolve()
        if not path.is_relative_to(root):
            return route.abort()
    else:
        return route.abort()
    if path.is_file():
        return route.fulfill(path=path)
    return route.abort()

def exercise(browser,folder,width,count,ranked):
    page = browser.new_page(viewport={"width":width,"height":844},service_workers="block")
    page.set_default_timeout(12000)
    page.route("**/*",serve)
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.on("dialog",lambda d:d.accept() if d.message.startswith('Retirer « Copie »') else (errors.append(d.message),d.dismiss()))
    page.goto("https://rally.test/")
    select = page.locator
    select("#wiz-events").click()
    select("#sim-count").fill(str(count))
    select("#sim-start").click()
    page.wait_for_url("**/?rally=*")
    expect(select("#dashboard-container")).to_be_visible()
    page.wait_for_function("() => !!window.rrState.map")
    def sidebar():
        if width < 720:
            page.locator("#mobile-menu-btn").click()
    sidebar()
    select("#btn-calc-score").click()
    with page.expect_download() as rules:
        select("#rules-export").click()
    text=rules.value.path().read_text()
    assert "wp-dss = auto" in text
    profile=folder/"rules.txt"
    profile.write_text(text.replace("wp-dss = auto","wp-dss = 0").replace("wp-wpp = auto","wp-wpp = 75"))
    select("#rules-file").set_input_files(profile)
    expect(select("#rules-changes li")).to_have_count(2)
    expect(select("#rr-cfg-wp-dss")).to_have_value("")
    select("#rules-apply").click()
    expect(select("#rr-cfg-wp-dss")).to_have_value("0")
    select("#rr-cfg-mode").select_option("precision")
    assert select("#rr-config-modal .modal-box").evaluate("el=>el.scrollWidth<=el.clientWidth")
    select("#btn-save-rr-config").click()
    expect(select("#ranking-tbody tr")).to_have_count(ranked)
    expect(select("#rr-job")).to_have_attribute("data-method","worker")
    expect(select("#rr-review button")).to_have_count(count-ranked)
    penalties=page.evaluate("rrState.engine.config.wptPenalties")
    assert penalties["dss"]==0 and penalties["ass"]==3600 and penalties["wpp"]==75
    assert penalties["dn"]==penalties["default"] and penalties["fz"]==penalties["dz"]
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    sidebar()
    select('#traces-open').click()
    select('#traces-filter').select_option('out')
    expect(select('#traces-list article')).to_have_count(count-ranked)
    select('#traces-dialog form button').click()
    if width<720:
        select('#sidebar-overlay').click(position={'x':380,'y':200})
    select("#sport-log > summary").click()
    expect(select("#sport-list > details")).to_have_count(1)
    expect(select("#sport-compare")).to_be_hidden()
    expect(select("#sport-list > details p")).to_have_count(0)
    select("#sport-list > details > summary").click()
    expect(select("#sport-list > details")).to_contain_text("SIM 002")
    select("#sport-list > details > summary").click()
    select("#sport-author").fill("PC test")
    select("#sport-reason").fill("Contrôle des arrivées")
    select("#sport-submit").click()
    expect(select("#sport-list article")).to_have_count(1)
    page.reload()
    expect(select("#dashboard-container")).to_be_visible()
    select("#sport-log > summary").click()
    expect(select("#sport-list article")).to_contain_text("Contrôle des arrivées")
    select("#event-open").click()
    with page.expect_download() as dl:
        select("#event-backup").click()
    archive=json.loads(dl.value.path().read_text())
    assert len(archive["sportLog"])==2 and len(archive["ranking"]["pilots"])==count
    assert archive["simulation"]
    identities={p['name']:p['pilotId'] for p in archive['ranking']['pilots']}
    assert len(set(identities.values()))==count
    for r in archive['sportLog'][0]['rows']+archive['sportLog'][0]['review']:
        assert r['pilotId']==identities[r['name']]
    names=[(r["name"],r["score"]) for r in archive["sportLog"][0]["rows"]]
    backup=folder/"rally.json"
    dl.value.save_as(backup)
    page.close()
    # browser.new_page crée un contexte vierge, sans stockage partagé.
    page=browser.new_page(viewport={"width":width,"height":844},service_workers="block")
    page.route("**/*",serve)
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.on("dialog",lambda d:d.accept() if d.message.startswith('Retirer « Copie »') else (errors.append(d.message),d.dismiss()))
    page.goto("https://rally.test/?rally=missing")
    select=page.locator
    expect(select("#event-header")).to_contain_text("Rallye absent")
    page.keyboard.press("Escape")
    expect(select("#event-dialog")).to_be_visible()
    assert page.evaluate("indexedDB.databases().then(dbs=>dbs.length)") == 0
    expect(select("#event-choice option")).to_have_count(1)
    select("#event-file").set_input_files(backup)
    select("#event-import").click()
    page.wait_for_url("**/?rally=*")
    expect(select("#dashboard-container")).to_be_visible()
    page.wait_for_function("() => !!window.rrState.map")
    select("#sport-log > summary").click()
    expect(select("#sport-list article")).to_contain_text("Contrôle des arrivées")
    sidebar()
    select("#btn-calc-score").click()
    expect(select("#rr-cfg-mode")).to_have_value("precision")
    select("#btn-save-rr-config").click()
    expect(select("#ranking-tbody tr")).to_have_count(ranked)
    expect(select("#rr-job")).to_have_attribute("data-method","worker")
    select("#sport-compare > summary").click()
    expect(select("#sport-count")).to_contain_text("0 / "+str(count))
    expect(select("#sport-diff article")).to_have_count(0)
    select("#sport-changes").uncheck()
    expect(select("#sport-diff article")).to_have_count(count)
    assert select("#sport-compare").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
    select("#sport-compare > summary").click()
    assert page.evaluate("Object.fromEntries(rrState.pilots.map(({gpx})=>[gpx.name,gpx.pilotId]))")==identities
    recovered=page.evaluate("rrState.results.map(r=>[r.name,r.score])")
    assert [tuple(row) for row in recovered]==names
    assert page.evaluate("!rrState.map._checks")
    assert page.evaluate("Object.values(rrState.map.competitorLayers).every(e=>e.group.getLayers().length<=2)")
    gap=select("#ranking-tbody tr").filter(has_text="SIM 002").locator(".rr-gap")
    initial_gap=gap.inner_text()
    assert select(".rr-gap").first.inner_text()=="1er"
    assert page.evaluate('''[59.999,60,3600.01].map(s=>ExportTools.rankingDuration(s,rrState.engine,false))''')==['00:00:59,999','00:01:00','01:00:00,01']
    select("#rr-find").fill("sim 002")
    select("#rr-filter").select_option("OVERSPEED")
    expect(select("#ranking-tbody tr:visible")).to_have_count(1)
    assert gap.inner_text()==initial_gap
    select("#rr-view").select_option("0")
    expect(select("#ranking-table-wrapper")).to_be_hidden()
    expect(select("#rr-es-list article")).to_have_count(ranked)
    expect(select("#rr-es-list article:visible")).to_have_count(1)
    expect(select("#rr-es-list article:visible")).to_contain_text("SIM 002")
    assert page.evaluate("""()=>{
        const list=document.querySelector('#rr-es-list');
        const stages=[...list.children].map(c=>rrState.results[c.dataset.row].stages[0]);
        return list.scrollWidth<=list.clientWidth+1 && stages.every((s,i)=>!i||s.net>=stages[i-1].net);
    }""")
    for title,key in [('DSS','start'),('ASS','end')]:
        button=select("#rr-es-list article:visible button").filter(has_text=title)
        button.click()
        expect(select("#rc-reason")).to_contain_text("ES 1 · "+title)
        assert page.evaluate("""key=>{
            const r=rrState.results.find(r=>r.name.includes("SIM 002"));
            return Math.abs(+document.querySelector('#rc-time').value-(r.stages[0][key]-r.tracks[0].time))<=1;
        }""",key)
        select("#rc-return").click()
        expect(button).to_be_focused()
        expect(select("#rr-view")).to_have_value("0")
    select("#rr-view").select_option("wp")
    expect(select("#rr-wp option")).to_have_count(8)
    expect(select("#rr-wp-prev")).to_be_disabled()
    select("#rr-wp-next").click()
    expect(select("#rr-wp")).to_have_value("1")
    expect(select("#rr-es-list article:visible")).to_have_count(1)
    replay=select("#rr-es-list article:visible button")
    replay.click()
    expect(select("#rc-reason")).to_contain_text("WP 2 · WPM 50")
    assert page.evaluate("""()=>{
        const r=rrState.results.find(r=>r.name.includes('SIM 002'));
        return Math.abs(+document.querySelector('#rc-time').value-(r.wpLog[1].time-r.tracks[0].time))<=1 &&
            rrState.map._checks.getLayers()[0].getRadius()===45;
    }""")
    select("#rc-return").click()
    expect(replay).to_be_focused()
    select("#rr-wp-missing").check()
    expect(select("#rr-no-match")).to_be_visible()
    select("#rr-reset-filter").click()
    expect(select("#rr-wp-missing")).not_to_be_checked()
    select("#rr-wp").select_option("4")
    select("#rr-wp-missing").check()
    missed=select("#rr-es-list article:visible")
    total=page.evaluate("rrState.results.filter(r=>r.wpLog[4].status!=='VALID').length")
    assert total>0
    expect(missed).to_have_count(total)
    expect(missed.first).to_contain_text('Manqué')
    missed.first.locator('button').click()
    expect(select("#rc-reason")).to_contain_text('WP 5 · WPE 200')
    expect(select("#rc-reason")).to_contain_text('Replay depuis le WP 4')
    assert page.evaluate("""()=>{
        const r=rrState.results.find(r=>r.name===document.querySelector('#rc-pilot').value);
        const wp=r.wpLog[4].waypoint;
        return Math.abs(+document.querySelector('#rc-time').value-(r.wpLog[3].time-r.tracks[0].time))<=1 &&
            rrState.map.map.getBounds().contains([wp.lat,wp.lon]);
    }""")
    select("#rc-return").click()
    expect(select("#rr-wp")).to_have_value("4")
    expect(missed).to_have_count(total)
    select("#rr-wp").select_option("7")
    expect(select("#rr-wp-next")).to_be_disabled()
    select("#rr-wp-prev").click()
    expect(select("#rr-wp")).to_have_value("6")
    select("#rr-reset-filter").click()
    select("#rr-find").fill("sim 002")
    select("#rr-filter").select_option("OVERSPEED")
    select("#rr-view").select_option("")
    expect(select("#ranking-tbody tr:visible")).to_have_count(1)
    select("#ranking-tbody tr").filter(has_text="SIM 002").locator(".rr-details").click()
    expect(select(".rr-stage")).to_contain_text("ES 1")
    if width==390:
        overnight=page.evaluate("""()=>{
            const r=rrState.results.find(r=>r.name===rrState.selectedCompetitors[0]);
            const old=r.stages;
            try {
                r.stages=[{start:Date.UTC(2026,11,26,23,59,59),end:Date.UTC(2026,11,27,0,0,0,123),
                    gross:1.123,neutral:0,net:1.123}];
                renderPenaltyDetailsUI();
                return document.querySelector('.rr-stage').textContent;
            } finally { r.stages=old; renderPenaltyDetailsUI(); }
        }""")
        assert '2026-12-26 23:59:59 → 2026-12-27 00:00:00.123 UTC' in overnight
        assert 'Net 00:00:01,123' in overnight
    assert page.evaluate("rrState.map._checks.getLayers().length") == 8
    select(".rr-penalty").filter(has_text="Survitesse").first.click()
    expect(select("#main-map .leaflet-popup-content")).to_contain_text("Survitesse")
    expect(select("#rc-inspection")).to_be_visible()
    assert "SIM 002" in select("#rc-pilot").input_value()
    assert page.evaluate("""()=>{
        const result=rrState.results.find(r=>r.name.includes('SIM 002'));
        const pen=result.penaltiesBox.find(p=>p.type==='OVERSPEED');
        return +document.querySelector('#rc-time').value===pen.startTime-result.tracks[0].time;
    }""")
    select("#rc-return").click()
    expect(select("#rc-pilot")).to_have_value("")
    expect(select("#ranking-tbody tr:visible")).to_have_count(1)
    select("#rr-reset-filter").click()
    expect(select("#ranking-tbody tr:visible")).to_have_count(ranked)
    select("#rr-review > summary").click()
    select("#rr-review button").filter(has_text="SIM 005").click()
    expect(select("#rc-reason")).to_contain_text("coupure")
    assert int(select("#rc-time").input_value())>0
    select("#rc-return").click()
    for pilot,side,label in [('SIM 005','after','Après la coupure'),('SIM 006','end','Dernier relevé GPS'),('SIM 006','wp','Passage observé')]:
        row=select("#rr-review article").filter(has_text=pilot)
        row.locator("select").select_option(side)
        assert row.evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        row.locator("button").click()
        expect(select("#rc-reason")).to_contain_text(label)
        assert page.evaluate("""side=>{
            const name=document.querySelector('#rc-pilot').value;
            const r=rrState.review.find(e=>e.name===name);
            const points=rrState.pilots.find(p=>p.gpx.name===name).gpx.trackPoints;
            const instant=side==='end'?points.at(-1).time:side==='wp'?r.observed.time:r.gap.after;
            return !rrState.results.some(e=>e.name===name) &&
                Math.abs(+document.querySelector('#rc-time').value-(instant-points[0].time))<=1;
        }""",side)
        select("#rc-return").click()
        expect(row.locator("button")).to_be_focused()
    if width>720:
        for kind in ("csv","stages","pdf","fiches"):
            with page.expect_download(timeout=30000) as dl:
                select("#btn-export-"+kind).click()
            file=folder/kind
            dl.value.save_as(file)
            if kind in ("csv","stages"):
                assert len(file.read_text().splitlines())==ranked+1
            else:
                assert file.read_bytes().startswith(b"%PDF")
    # Position reçue pendant la sélection, puis contrôle de la copie et de sa restauration.
    await_points="""async()=>{
        const t=Date.now()-20000;
        await updateParticipant({id:'local-7',name:'Essai',lat:49,lng:4,lastUpdate:t,updateId:1});
        await updateParticipant({id:'local-7',name:'Essai',lat:49,lng:4.01,lastUpdate:t+10000,updateId:2});
    }"""
    page.evaluate(await_points)
    sidebar()
    select("#li-open").click()
    expect(select("#li-rows input")).to_be_checked()
    page.evaluate("updateParticipant({id:'local-7',name:'Essai',lat:49,lng:4.02,lastUpdate:Date.now(),updateId:3})")
    select("#li-apply").click()
    assert page.evaluate("rrState.pilots.at(-1).gpx.trackPoints.length")==2
    live_identity=page.evaluate("rrState.pilots.at(-1).gpx.pilotId")
    assert live_identity and live_identity!='local-7'
    assert page.evaluate("state.participants.get('local-7').data.history.length")==3
    assert page.evaluate("rrState.results.length")==0
    expect(select("#rr-audit")).to_be_hidden()
    expect(select("#rr-view")).to_be_hidden()
    expect(select("#rr-es-list article")).to_have_count(0)
    page.evaluate("RallyEvents.save()")
    page.reload()
    page.wait_for_function("()=>state.participants.has('local-7') && rrState.pilots.length>0")
    sidebar()
    select("#li-open").click()
    expect(select("#li-rows input")).not_to_be_checked()
    select("#li-rows input").check()
    select("#li-apply").click()
    assert page.evaluate("rrState.pilots.length")==count+1
    assert page.evaluate("rrState.pilots.at(-1).gpx.trackPoints.length")==3
    assert page.evaluate("rrState.pilots.at(-1).gpx.pilotId")==live_identity
    # Lot mixte, collisions, protection du direct et persistance.
    def gpx(name,x):
        raw=f'<gpx><trk><trkseg><trkpt lat="48" lon="{x}"><time>2026-01-01T10:00:00Z</time></trkpt><trkpt lat="48" lon="4"><time>2026-01-01T10:00:10Z</time></trkpt></trkseg></trk></gpx>'
        return dict(name=name+'.GpX',mimeType='application/gpx+xml',buffer=raw.encode())
    def send(files):
        select('#input-pilots').set_input_files(files)
    def finish():
        page.wait_for_function('()=>!RallyEvents.pending.size')
    live=page.evaluate('rrState.pilots.at(-1).gpx.name')
    send([gpx(f'Lot{i}',i/100) for i in range(count)]+[
        gpx('Lot0',2),gpx('Copie',0),gpx('Erreur',181),gpx(live,3)])
    finish()
    assert page.evaluate('rrState.pilots.length')==count*2+2
    expect(select('#gpx-rejected p')).to_have_count(3)
    expect(select('#gpx-list')).to_contain_text('trace identique à Lot0')
    page.evaluate("document.getElementById('gpx-checks').open=true")
    with page.expect_download() as report:
        select('#gpx-report').click()
    assert 'Copie' in report.value.path().read_text()
    lot=page.evaluate("rrState.pilots.find(p=>p.gpx.name==='Lot0').gpx.pilotId")
    assert lot
    send([gpx('Lot0',4),gpx('Lot1',5)])
    select('#gpx-choices input').first.check()
    select('#gpx-conflicts [value=apply]').click()
    finish()
    send([gpx('Lot0',6)])
    expect(select('#gpx-conflicts')).to_be_visible()
    page.keyboard.press('Escape')
    finish()
    page.evaluate('RallyEvents.save()')
    page.reload()
    page.wait_for_function('()=>rrState.pilots.length>0')
    assert page.evaluate("rrState.pilots.filter(p=>['Lot0','Lot1'].includes(p.gpx.name)).map(p=>p.gpx.trackPoints[0].lon)")==[4,.01]
    assert page.evaluate("rrState.pilots.filter(p=>p.gpx.liveId).length")==1
    assert page.evaluate("rrState.pilots.find(p=>p.gpx.name==='Lot0').gpx.pilotId")==lot
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    sidebar()
    select('#traces-open').click()
    select('#traces-filter').select_option('live')
    expect(select('#traces-list article')).to_have_count(1)
    select('#traces-filter').select_option('flag')
    select('#traces-query').fill('cOPie')
    expect(select('#traces-list article')).to_have_count(0)  # Lot0 a été remplacé
    select('#traces-filter').select_option('all')
    expect(select('#traces-list article')).to_have_count(1)
    assert select('#traces-dialog').evaluate("el=>el.scrollWidth<=el.clientWidth")
    with page.expect_download() as source:
        select('#traces-list button').nth(1).click()
    assert source.value.path().read_bytes()==gpx('Copie',0)['buffer']
    select('#traces-list button').last.click()
    expect(select('#traces-list article')).to_have_count(0)
    select('#traces-dialog form button').click()
    page.evaluate('RallyEvents.save()')
    page.reload()
    page.wait_for_function('()=>rrState.pilots.length>0')
    assert page.evaluate('rrState.pilots.length')==count*2+1
    assert page.evaluate("state.participants.has('local-7')")
    bad=(root/"tests/v4/reference.gpx").read_text().replace('<o:fz clear="15"/>','')
    select('#input-roadbook').set_input_files(dict(name="incomplet.gpx",mimeType="application/gpx+xml",buffer=bad.encode()))
    finish()
    expect(select('#gpx-checks')).to_have_attribute('data-level','error')
    expect(select('#gpx-list')).to_contain_text('fz manquant')
    assert not page.evaluate("validateRankingInputs('time')")
    assert 'fz manquant' in errors.pop()
    assert page.evaluate('rrState.results.length')==0
    assert not errors,errors
    print(width,count,ranked,"OK")
    page.close()

if __name__=="__main__":
    with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
        browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"))
        if not os.getenv("ONLY_MOBILE"): exercise(browser,Path(tmp),1400,30,20)
        exercise(browser,Path(tmp),390,50,34)
        if os.getenv("RALLY_100"):
            exercise(browser,Path(tmp),1280,100,68)
        if os.getenv("RALLY_200"):
            exercise(browser,Path(tmp),1440,200,134)
        browser.close()
