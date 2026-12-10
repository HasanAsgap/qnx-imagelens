#!/usr/bin/env python3
"""ImageLens complex-workload HTTP app server (QNX 8.0 target, Python 3.13).

Serves the ImageLens demo www root on 0.0.0.0:8080 plus a /health JSON
endpoint. Started at boot from startup-complex.sh; logs to /tmp/httpd.log.
Standard library only (http.server + json).
"""
import http.server
import json
import os
import socketserver
import sys
import time

WWW_ROOT = "/proc/boot/app/www"
PORT = 8080


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WWW_ROOT, **kwargs)

    def do_GET(self):
        if self.path == "/health":
            body = json.dumps({
                "status": "ok",
                "app": "imagelens-complex",
                "time": time.time(),
                "pid": os.getpid(),
            }).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        return super().do_GET()

    def log_message(self, fmt, *args):
        sys.stderr.write("[httpd] %s - %s\n" % (self.address_string(), fmt % args))
        sys.stderr.flush()


def main():
    os.chdir(WWW_ROOT)
    with socketserver.ThreadingTCPServer(("0.0.0.0", PORT), Handler) as httpd:
        httpd.daemon_threads = True
        sys.stderr.write("[httpd] listening on 0.0.0.0:%d pid=%d\n" % (PORT, os.getpid()))
        sys.stderr.flush()
        httpd.serve_forever()


if __name__ == "__main__":
    main()
