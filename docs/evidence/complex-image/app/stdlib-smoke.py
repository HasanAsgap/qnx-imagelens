#!/usr/bin/env python3
"""ImageLens stdlib smoke test (QNX 8.0 target, Python 3.13).

Imports a broad list of stdlib modules and reports ok/failed per module.
This is a DIAGNOSTIC, not a workload: it exists to catch stdlib import
chains the optimizer's snapshot-based diff cannot see (a C accelerator
removed as dead whose pure-Python fallback itself needs another C
accelerator — e.g. decimal -> _pydecimal -> contextvars -> _contextvars).

Expected failures (documented, not regressions):
  - ctypes: no libffi in the SDP 8.0 sysroot, can never load on target.
  - _sqlite3 / sqlite3: no libsqlite3.so.1 in the sysroot.
  - curses/_curses: needs libncursesw.so.1, sysroot ships .so.6.4 only.
  - _tkinter: tkinter package is not shipped in this image at all.

Writes /tmp/stdlib-smoke.json. Exit 0 always (failures are data).
"""
import json
import sys

MODULES = [
    "bisect", "heapq", "struct", "array", "math", "cmath", "statistics",
    "decimal", "fractions", "random", "datetime", "calendar", "time",
    "json", "csv", "pickle", "copyreg", "collections", "functools",
    "itertools", "operator", "enum", "typing", "dataclasses",
    "urllib.request", "urllib.parse", "http.client", "http.server",
    "email", "mimetypes", "base64", "binascii", "hashlib", "hmac",
    "ssl", "socket", "socketserver", "threading", "queue", "selectors",
    "bz2", "lzma", "gzip", "zipfile", "tarfile", "zlib",
    "xml.etree.ElementTree", "html.parser", "re", "string", "textwrap",
    "io", "os", "sys", "pathlib", "glob", "fnmatch", "shutil", "tempfile",
    "subprocess", "signal", "contextvars", "uuid", "secrets",
    "asyncio", "concurrent.futures", "multiprocessing",
    "sqlite3", "ctypes", "curses", "readline", "unicodedata", "stringprep",
    "encodings.idna", "zoneinfo", "ipaddress",
    "cProfile", "pstats", "dis", "inspect", "pkgutil", "pydoc",
    "platform", "sysconfig", "getpass", "ftplib", "smtplib", "poplib",
    "imaplib", "wave", "code", "compileall", "py_compile", "runpy",
    "doctest", "traceback", "linecache", "tokenize", "ast", "symtable",
]

RESULT_PATH = "/tmp/stdlib-smoke.json"


def main():
    results = {}
    for name in MODULES:
        try:
            __import__(name)
            results[name] = {"ok": True}
        except Exception as exc:  # noqa: BLE001 - report, do not crash
            results[name] = {"ok": False,
                             "error": "%s: %s" % (type(exc).__name__, exc)}
    ok = sorted(k for k, v in results.items() if v["ok"])
    failed = sorted(k for k, v in results.items() if not v["ok"])
    out = {"schemaVersion": 1, "app": "imagelens-stdlib-smoke",
           "python": sys.version.split()[0],
           "ok": ok, "failed": failed, "detail": results}
    with open(RESULT_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2)
    print("OK (%d): %s" % (len(ok), ", ".join(ok)))
    print("FAILED (%d): %s" % (len(failed), ", ".join(failed)))
    for name in failed:
        print("  %s: %s" % (name, results[name]["error"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
