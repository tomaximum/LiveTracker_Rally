"""Charge accélérée du stockage réel de Chromium, sans réseau ni rendu de carte."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"))
    page=browser.new_page()
    page.route("**/*",lambda route:route.fulfill(content_type="text/html",body="<html></html>"))
    page.goto("https://rally.test/")
    for name in ("geo","telegram-client","storage"):
        page.add_script_tag(path=root/"js"/(name+".js"))
    page.evaluate("window.pilots=[]")
    for hour in range(24):
        elapsed=page.evaluate("""async hour=>{
            const start=performance.now();
            for(let tick=hour*360;tick<(hour+1)*360;tick++){
                const writes=[];
                for(let n=0;n<50;n++) {
                    const id='sim-'+n;
                    const point={id,name:id,lat:48+n/1000,lng:4+tick/100000,
                        lastUpdate:1700000000000+tick*10000,updateId:tick*50+n};
                    pilots[n]=mergeObservation(pilots[n],point,20);
                    writes.push(dbSavePilot(id,pilots[n]));
                }
                await Promise.all(writes);
            }
            return Math.round(performance.now()-start);
        }""",hour)
        print(hour+1, "h", elapsed,"ms",flush=True)
    page.reload()
    page.add_script_tag(path=root/"js"/"storage.js")
    print(page.evaluate("""async()=>{
        const rows=await dbGetAllPilots();
        if(rows.length!==50) throw Error('Pilotes manquants');
        for(const row of rows) {
            const n=Number(row.id.slice(4));
            if(row.history.length!==8640 || row.history.some((p,i)=>
                p.updateId!==i*50+n || p.ts!==1700000000000+i*10000 ||
                p.lat!==48+n/1000 || p.lng!==4+i/100000)) throw Error(row.id);
        }
        return {pilots:rows.length,positions:rows.reduce((n,r)=>n+r.history.length,0)};
    }"""))
    browser.close()
