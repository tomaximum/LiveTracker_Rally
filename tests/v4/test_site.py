"""Contrôle du paquet public dans un espace temporaire sans secrets réels."""
from pathlib import Path
import tempfile
import json
import sys
import re
from shutil import copyfile

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/"scripts"))
from build_site import ASSETS, build

with tempfile.TemporaryDirectory() as tmp:
    base=Path(tmp).resolve()
    src=base/"source"
    for name in ASSETS:
        out=src/name
        out.parent.mkdir(exist_ok=True,parents=True)
        copyfile(ROOT/name,out)
    for name in ("js/secrets.js","test.gpx",".env","js/extra.js","archive.json"):
        (src/name).write_text("private fixture")
    site=base/"site"
    build(src,site)
    assert {p.relative_to(site).as_posix() for p in site.rglob("*") if p.is_file()}==set(ASSETS)
    for path,size in [("favicon.png",64),("icons/icon-192.png",192),("icons/icon-512.png",512),
                      ("icons/icon-maskable-512.png",512),("icons/apple-touch-icon.png",180)]:
        header=(site/path).read_bytes()[:24]
        assert header[:8]==bytes.fromhex("89504e470d0a1a0a")
        assert header[16:]==size.to_bytes(4,"big")*2
    for icon in json.loads((site/"manifest.json").read_text())["icons"]:
        assert icon["src"] in ASSETS
        width=int.from_bytes((site/icon["src"]).read_bytes()[16:20],"big")
        assert icon["sizes"]==f"{width}x{width}",icon
    html=(site/"index.html").read_text()
    for path in re.findall(r'(?:src|href)="([^"?#]+)',html):
        if not path.startswith("https://"):
            assert path in ASSETS,path
    assert {s.split("?")[0] for s in re.findall(r"'((?:js|css)/[^']+)'",(site/"sw.js").read_text())}<=set(ASSETS)
    # L'adresse du relais n'apparaît que si elle est fournie, et renouvelle le cache.
    assert (site/"index.html").read_text()==(ROOT/"index.html").read_text()
    relay="https://script.google.com/macros/s/AKmock/exec"
    build(src,base/"relay",relay)
    assert f'<meta name="rally-relay" content="{relay}">' in (base/"relay/index.html").read_text()
    assert (base/"relay/sw.js").read_text()!=(site/"sw.js").read_text()
    for i,bad in enumerate(("123:jeton",relay+'"><script>',relay.replace("google","exemple"))):
        try:
            build(src,base/f"bad-relay{i}",bad)
        except ValueError:
            continue
        raise AssertionError("Adresse de relais invalide acceptée")
    (src/"index.html").write_text('<script src="js/secrets.js"></script>')
    try:
        build(src,base/"bad")
    except ValueError as exc:
        assert "interdite" in str(exc)
    else:
        raise AssertionError("Une référence à un secret doit interrompre la construction")
print("Liste de publication et contrôle de confidentialité OK")

# Cohérence des documents et des versions réellement distribuées.
version=json.loads((ROOT/"package.json").read_text())["version"]
assert version==json.loads((ROOT/"package-lock.json").read_text())["version"]
display=version.replace("4.0.0-","4.0-")
for path in ("sw.js","js/app.js","index.html"):
    assert display in (ROOT/path).read_text(),path
for page in [ROOT/name for name in ("README.md","CHANGELOG.md","CONTRIBUTING.md","SECURITY.md")]+list((ROOT/"docs").glob("*.md")):
    for link in re.findall(r"\]\(([^)]+)\)",page.read_text(encoding="utf-8")):
        if not link.startswith(("https://","http://","#")):
            assert (page.parent/link.split("#")[0]).is_file(),(page,link)
print("Versions et liens locaux OK")
