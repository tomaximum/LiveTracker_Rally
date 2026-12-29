"""Construit un site statique dans un dossier neuf, sans copier le dépôt entier."""
import argparse
import hashlib
import os
import re
from pathlib import Path
from shutil import copyfile, which
from subprocess import run

ROOT = Path(__file__).resolve().parents[1]
ASSETS = (
    "index.html", "maj.html", "LICENSE", "sw.js", "manifest.json", "favicon.png", "icons/icon-512.png",
    "css/style.css", "css/race-control.css",
    *("js/"+module+".js" for module in (
        "admin-relay", "alerts", "app", "checks", "events", "export", "geo", "gpx", "live-import", "map",
        "mapCanvas", "offline", "parser", "qrcode.min", "race-control", "rallyranking_bridge",
        "rules", "scoring", "scoring-runner", "scoring-worker", "simulator", "sport-log",
        "storage", "telegram-desk", "telegram-client", "wizard"
    ))
)

RELAY_META='<meta name="rally-relay" content="">'

def add_relay(destination, url):
    """Inscrit l'adresse du relais. Elle devient publique, contrairement au jeton du bot."""
    if not re.fullmatch(r"https://script\.google\.com/(?:a/macros/[\w.-]+|macros)/s/[\w-]+/exec",url):
        raise ValueError("RELAY_URL invalide : adresse Google Apps Script en /exec attendue")
    page=destination/"index.html"
    html=page.read_text(encoding="utf-8")
    if html.count(RELAY_META)!=1:
        raise ValueError("Emplacement du relais absent de index.html")
    page.write_text(html.replace(RELAY_META,RELAY_META.replace('content=""',f'content="{url}"')),encoding="utf-8")
    # Une nouvelle adresse doit renouveler le cache, même sans nouvelle version.
    with (destination/"sw.js").open("a",encoding="utf-8") as worker:
        worker.write(f"\n// relais {hashlib.sha256(url.encode()).hexdigest()[:12]}\n")

def build(source, destination, relay=""):
    destination.mkdir(parents=True, exist_ok=False)
    for name in ASSETS:
        src = source / name
        if not src.is_file() or src.resolve()!=src:
            raise ValueError(f"Fichier absent ou lien interdit : {name}")
        if src.suffix in {".js", ".html", ".json", ".css"}:
            body=src.read_text(encoding="utf-8")
            for marker in ("secrets.js", "TELEGRAM_ADMIN_", "GDRIVE_WEBHOOK_URL", "sendToDev"):
                if marker in body:
                    raise ValueError(f"Référence interdite dans {name}")
        target=destination / name
        target.parent.mkdir(parents=True, exist_ok=True)
        if name.endswith(".png"):
            # Les originaux historiques sont des JPEG 1024 px avec une extension PNG.
            size="512" if name.startswith("icons/") else "180"
            tool=which("magick") or which("convert")
            if which("sips") and not which("magick"):
                run(["sips","-s","format","png","-Z",size,str(src),"--out",str(target)],check=True)
            elif tool:
                run([tool,str(src),"-strip","-resize",size+"x"+size,"PNG:"+str(target)],check=True)
            else:
                raise RuntimeError("Installer ImageMagick ou utiliser sips sur macOS.")
        else:
            copyfile(src, target)
    if relay:
        add_relay(destination,relay)
    print("Relais administrateur : "+("actif pour ce site" if relay else "absent"))
    print(f"{len(ASSETS)} fichiers publics dans {destination}")

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination",type=Path)
    build(ROOT,parser.parse_args().destination,os.environ.get("RELAY_URL","").strip())
