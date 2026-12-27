"""Contrôle du paquet public dans un espace temporaire sans secrets réels."""
from pathlib import Path
import tempfile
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
    for path,size in [("favicon.png",180),("icons/icon-512.png",512)]:
        header=(site/path).read_bytes()[:24]
        assert header[:8]==bytes.fromhex("89504e470d0a1a0a")
        assert header[16:]==size.to_bytes(4,"big")*2
    html=(site/"index.html").read_text()
    for path in re.findall(r'(?:src|href)="([^"?#]+)',html):
        if not path.startswith("https://"):
            assert path in ASSETS,path
    assert {s.split("?")[0] for s in re.findall(r"'((?:js|css)/[^']+)'",(site/"sw.js").read_text())}<=set(ASSETS)
    (src/"index.html").write_text('<script src="js/secrets.js"></script>')
    try:
        build(src,base/"bad")
    except ValueError as exc:
        assert "interdite" in str(exc)
    else:
        raise AssertionError("Une référence à un secret doit interrompre la construction")
print("Liste de publication et contrôle de confidentialité OK")
