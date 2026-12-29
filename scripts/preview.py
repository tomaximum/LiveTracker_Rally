"""Lance la préproduction locale. Ne sert jamais le dossier source."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import tempfile
import webbrowser
from build_site import build, ROOT

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        # Aucune URL d’épreuve dans le terminal.
        pass

    def send_head(self):
        if self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}":
            self.send_error(403)
            return None
        return super().send_head()

    def list_directory(self,path):
        self.send_error(404)
        return None

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--no-browser",action="store_true")
    parser.add_argument("--port",type=int,default=8758)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        folder=Path(tmp)/"site"
        build(ROOT,folder)
        handler=partial(Handler,directory=os.fspath(folder))
        with ThreadingHTTPServer(("127.0.0.1",args.port),handler) as server:
            url=f"http://127.0.0.1:{server.server_port}/"
            print(f"Rally Live Tracker · {url}\nGarder cette fenêtre ouverte. Ctrl+C pour arrêter.",flush=True)
            if not args.no_browser:
                webbrowser.open(url)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass

if __name__=="__main__":
    main()
