"""Recrée les PNG à partir de icons/src. À lancer après une modification du dessin."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
ICONS=(("icon","icons/icon-512.png",512),("icon","icons/icon-192.png",192),
       ("maskable","icons/icon-maskable-512.png",512),
       ("apple","icons/apple-touch-icon.png",180),("favicon","favicon.png",64))

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"))
    for source,target,size in ICONS:
        page=browser.new_page(viewport={"width":size,"height":size})
        svg=(ROOT/"icons/src"/(source+".svg")).read_text(encoding="utf-8")
        page.set_content("<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>"+svg)
        page.screenshot(path=ROOT/target,omit_background=True)
        page.close()
        print(target,size)
    browser.close()
