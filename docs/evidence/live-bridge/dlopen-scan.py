#!/usr/bin/env python3
"""Scan every ELF in the complex image (IFS elf-flat) + disk ELFs for
dynamic-load references: the .rodata dlopen scan (Task 3c).

For each ELF file:
  - DT_NEEDED entries (readelf -d)
  - printable strings mentioning '.so' (potential dlopen/plugin names)
  - whether the string 'libjail' appears anywhere
  - whether the binary imports 'dlopen' (dynamic symbol table)

Question answered: can libjail.so.1's loader be identified, and are
there dynamic loaders the runtimeGuard disk scan (mechanism B) misses?

Output: dlopen-scan.json + a human summary on stdout.
"""
import json
import os
import re
import subprocess
import sys

ELF_FLAT = "/home/hatch/workspace/qnx-imagelens/docs/evidence/complex-image/elf-flat"
DISK_FLAT = "/home/hatch/workspace/qnx-imagelens/docs/evidence/complex-image/disk-elf-dir"
OUT = "/home/hatch/workspace/qnx-imagelens/docs/evidence/live-bridge/dlopen-scan.json"

SO_RE = re.compile(rb"[A-Za-z0-9_./\-]+\.so(\.\d+)?")
STR_RE = re.compile(rb"[\x20-\x7e]{4,}")


def strings_of(path):
    with open(path, "rb") as f:
        data = f.read()
    return STR_RE.findall(data)


def dt_needed(path):
    out = subprocess.run(["readelf", "-d", "-W", path],
                         capture_output=True, text=True).stdout
    return sorted(set(re.findall(r"\(NEEDED\)\s+Shared library: \[([^\]]+)\]", out)))


def dynsyms(path):
    out = subprocess.run(["readelf", "--dyn-syms", "-W", path],
                         capture_output=True, text=True).stdout
    names = set()
    for line in out.splitlines():
        parts = line.split()
        if len(parts) >= 8 and parts[0].rstrip(":").isdigit() and parts[6] == "UND":
            names.add(parts[7].split("@")[0])
    return sorted(names)


def scan_dir(d, label):
    rows = []
    for name in sorted(os.listdir(d)):
        p = os.path.join(d, name)
        if not os.path.isfile(p):
            continue
        with open(p, "rb") as f:
            if f.read(4) != b"\x7fELF":
                continue
        strs = strings_of(p)
        so_strs = sorted(set(s.decode("utf-8", "replace")
                             for s in strs if SO_RE.search(s)))
        has_libjail = any(b"libjail" in s for s in strs)
        syms = dynsyms(p)
        rows.append({
            "file": name, "dir": label,
            "dtNeeded": dt_needed(p),
            "soStrings": so_strs,
            "hasLibjailString": has_libjail,
            "importsDlopen": "dlopen" in syms,
            "undefSymbols": [s for s in syms if s in ("dlopen", "dlsym", "dlclose", "dladdr")],
        })
    return rows


def main():
    rows = scan_dir(ELF_FLAT, "ifs") + scan_dir(DISK_FLAT, "disk")
    libjail_refs = [r for r in rows if r["hasLibjailString"]]
    dlopen_users = [r for r in rows if r["importsDlopen"]]
    # .so strings that are NOT in the file's own DT_NEEDED (candidate
    # dynamic-load names).
    extra = []
    for r in rows:
        needed = set(r["dtNeeded"])
        for s in r["soStrings"]:
            base = s.split("/")[-1]
            if base not in needed and s not in ("libjail.so.1",):
                extra.append({"file": r["file"], "dir": r["dir"], "soString": s})
    out = {
        "schemaVersion": 1,
        "elfsScanned": len(rows),
        "libjailReferences": [{"file": r["file"], "dir": r["dir"]}
                              for r in libjail_refs],
        "dlopenImporters": [{"file": r["file"], "dir": r["dir"],
                             "undefSymbols": r["undefSymbols"]}
                            for r in dlopen_users],
        "nonNeededSoStrings": extra,
        "rows": rows,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2)
    print("ELFs scanned:", len(rows))
    print("files containing 'libjail':",
          [(r["file"], r["dir"]) for r in libjail_refs])
    print("dlopen importers:", len(dlopen_users))
    for r in dlopen_users:
        print("  dlopen:", r["file"], r["dir"], r["undefSymbols"])
    print("non-DT_NEEDED .so strings:", len(extra))
    for e in extra[:40]:
        print("  ", e["file"], "->", e["soString"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
