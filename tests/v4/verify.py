"""Recette complète locale V4. Chaque échec rend la commande non nulle."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]

def check(name):
    command = (["npm.cmd" if os.name == "nt" else "npm", "test"] if name=="unit"
               else [sys.executable, "-u", str(ROOT / "tests" / "v4" / (name+".py"))])
    proc = subprocess.run(command, cwd=ROOT, env={**os.environ,"RALLY_100":"1"},
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    print(name, "OK" if proc.returncode==0 else "ÉCHEC", flush=True)
    if proc.returncode:
        print(proc.stdout, file=sys.stderr)
    return proc.returncode

if __name__=="__main__":
    with ThreadPoolExecutor(max_workers=3) as pool:
        codes=list(pool.map(check,["browser","unit","test_site","desk","replay","offline","layers","reconnect","telegram","alerts","open","tabs","relay","update","pdf","worker","preview"]))
    sys.exit(int(any(codes)))
