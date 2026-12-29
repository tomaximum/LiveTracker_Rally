"""Essai du paquet généré, servi sur la boucle locale avec les CDN simulés."""
from pathlib import Path
import os
import subprocess
import sys
from playwright.sync_api import sync_playwright,expect
from browser import root,serve

server=subprocess.Popen([sys.executable,"-u",str(root/"scripts"/"preview.py"),"--no-browser","--port","0"],
    stdout=subprocess.PIPE,text=True)
try:
    url=next(line.split(" · ")[1].strip() for line in server.stdout if line.startswith("Rally Live Tracker · "))
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"))
        page=browser.new_page(service_workers="block")
        page.set_default_timeout(12000)
        page.route("**/*",lambda route:route.continue_() if route.request.url.startswith(url) else serve(route))
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.goto(url)
        for file in ("js/secrets.js","README.md","tests/v4/reference.gpx","package.json",".env"):
            assert page.request.get(url+file).status==404,file
        for file in ("favicon.png","icons/icon-512.png"):
            assert page.request.get(url+file).body().startswith(bytes.fromhex("89504e47"))
        page.locator("#wiz-events").click()
        page.locator("#sim-count").fill("6")
        page.locator("#sim-start").click()
        page.wait_for_url("**/?rally=*")
        page.wait_for_function("()=>!!window.rrState.map")
        page.locator("#rr-run").click()
        page.locator("#btn-save-rr-config").click()
        expect(page.locator("#rr-all strong")).to_have_text("4")
        expect(page.locator("#rr-excluded strong")).to_have_text("2")
        assert not errors,errors
        print("Paquet servi et simulation de six pilotes OK")
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=10)
