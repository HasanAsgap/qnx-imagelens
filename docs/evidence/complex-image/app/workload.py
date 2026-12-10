#!/usr/bin/env python3
"""ImageLens complex-workload driver (QNX 8.0 target, Python 3.13).

Exercises the stacks the complex image ships so the runtime snapshots
prove which libraries are really loaded:
  - HTTP client against the local app server (socket / http.client / ssl)
  - SHA-256 crypto loop (hashlib -> OpenSSL)
  - TLS context creation (ssl -> libssl/libcrypto)
  - json / base64 / bz2 / lzma / csv / struct / array / math / datetime

Every import is tried separately and reported ok/failed in the result
file — a failed import is a fact, not a crash (e.g. _decimal needs
libmpdec.so.3 and _ctypes needs libffi.so.8, neither of which the
SDP 8.0 sysroot ships, so those two modules can never load on target).

Writes /tmp/workload-result.json. Exit 0 even with failed imports.
"""
import json
import os
import sys
import time

RESULT_PATH = "/tmp/workload-result.json"
BASE_URL = "http://127.0.0.1:8080"


def try_import(name):
    try:
        mod = __import__(name)
        return {"ok": True, "module": name, "file": getattr(mod, "__file__", "builtin")}
    except Exception as exc:  # noqa: BLE001 - report, do not crash
        return {"ok": False, "module": name, "error": "%s: %s" % (type(exc).__name__, exc)}


def main():
    started = time.time()
    imports = {}
    for name in ["socket", "ssl", "hashlib", "json", "http.client",
                 "urllib.request", "urllib.parse", "base64", "bz2",
                 "lzma", "csv", "decimal", "ctypes", "struct", "array",
                 "math", "datetime", "threading"]:
        imports[name] = try_import(name)

    work = {}

    # 1. SHA-256 crypto loop over 1 MiB, 200 rounds.
    if imports["hashlib"]["ok"]:
        import hashlib
        buf = b"imagelens-complex-workload" * 40000  # ~1 MiB
        digest = None
        t0 = time.time()
        for _ in range(200):
            digest = hashlib.sha256(buf).hexdigest()
        work["sha256_200x1MiB_seconds"] = round(time.time() - t0, 3)
        work["sha256_digest"] = digest

    # 2. TLS context creation (loads _ssl -> libssl.so.3 + libcrypto.so.3).
    if imports["ssl"]["ok"]:
        import ssl
        ctx = ssl.create_default_context()
        work["tls_context"] = "created (protocol=%s)" % ctx.protocol

    # 3. HTTP GETs against the local app server (loads _socket etc.).
    if imports["http.client"]["ok"] and imports["json"]["ok"]:
        import http.client
        import json as json_mod
        ok = 0
        bodies = 0
        t0 = time.time()
        for _ in range(20):
            conn = http.client.HTTPConnection("127.0.0.1", 8080, timeout=10)
            conn.request("GET", "/health")
            resp = conn.getresponse()
            data = resp.read()
            conn.close()
            if resp.status == 200:
                ok += 1
                bodies += len(data)
                json_mod.loads(data.decode("utf-8"))
        work["http_get_health_ok"] = ok
        work["http_get_health_bytes"] = bodies
        work["http_get_20x_seconds"] = round(time.time() - t0, 3)
        conn = http.client.HTTPConnection("127.0.0.1", 8080, timeout=10)
        conn.request("GET", "/index.html")
        resp = conn.getresponse()
        work["http_get_index_status"] = resp.status
        work["http_get_index_bytes"] = len(resp.read())
        conn.close()

    # 4. Compression round-trips.
    if imports["bz2"]["ok"]:
        import bz2
        raw = b"qnx-imagelens" * 10000
        work["bz2_roundtrip_ok"] = bz2.decompress(bz2.compress(raw)) == raw
    if imports["lzma"]["ok"]:
        import lzma
        raw = b"qnx-imagelens" * 10000
        work["lzma_roundtrip_ok"] = lzma.decompress(lzma.compress(raw)) == raw

    # 5. csv / struct / array / math / datetime smoke.
    if imports["csv"]["ok"]:
        import csv
        import io
        rows = list(csv.reader(io.StringIO("a,b,c\n1,2,3\n")))
        work["csv_rows"] = len(rows)
    if imports["struct"]["ok"] and imports["array"]["ok"] and imports["math"]["ok"]:
        import array
        import math
        import struct
        work["struct_pack_ok"] = struct.unpack(">I", struct.pack(">I", 42))[0] == 42
        work["array_sum"] = sum(array.array("i", [1, 2, 3, 4]))
        work["math_sqrt2"] = round(math.sqrt(2), 6)
    if imports["datetime"]["ok"]:
        import datetime
        work["datetime_now"] = datetime.datetime.now(datetime.timezone.utc).isoformat()

    result = {
        "schemaVersion": 1,
        "app": "imagelens-complex-workload",
        "pid": os.getpid(),
        "elapsed_seconds": round(time.time() - started, 3),
        "python": sys.version.split()[0],
        "imports": imports,
        "work": work,
    }
    with open(RESULT_PATH, "w", encoding="utf-8") as f:
        json.dump(result, f, indent=2)
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
