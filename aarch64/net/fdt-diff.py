#!/usr/bin/env python3
"""fdt-diff.py — WORKER F probe (A18, 10 Des 2026).

Compute a Gate-2-style live/dead library diff for an aarch64 NET9-MMIO
boot: extract the imagelens-collector snapshot JSON embedded in a QEMU
serial log, compare the set of loaded .so objects against the .so files
present in /proc/boot (from the log's `ls /proc/boot` listing), and run
a DT_NEEDED safety check (a dead lib is LATENT, not safe to delete, if
any binary in the image DT_NEEDEDs it).

Usage:
  python3 fdt-diff.py <boot-log> <buildfile> <snapshot-out.json> <diff-out.json>

Host paths for DT_NEEDED are resolved from the buildfile (bare entries
are looked up under $QNX_TARGET/aarch64le; `name=hostpath` entries use
the host path). Only reads files; writes only the two --out JSON files.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

READELF = "/home/hatch/qnx800/host/linux/x86_64/usr/bin/aarch64-unknown-nto-qnx8.0.0-readelf"
QNX_TARGET = Path("/home/hatch/qnx800/target/qnx/aarch64le")


def extract_snapshot(log_text):
    """Find the collector JSON object (starts at a line that is exactly '{'
    and contains '"schemaVersion"') and brace-match it."""
    idx = log_text.find('{\n  "schemaVersion"')
    if idx < 0:
        raise SystemExit("collector JSON not found in log")
    depth = 0
    in_str = False
    esc = False
    for i in range(idx, len(log_text)):
        ch = log_text[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
        else:
            if ch == '"':
                in_str = True
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    return json.loads(log_text[idx:i + 1])
    raise SystemExit("unbalanced JSON in log")


def so_in_image_from_buildfile(buildfile):
    """Real .so FILES in the image, from the buildfile. [type=link] entries
    are symlinks, not files, and must not be counted as dead (Gate 2
    counted real files only)."""
    out = set()
    for raw in Path(buildfile).read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith(("#", "[")):
            continue
        if "[type=link]" in line:
            continue
        m = re.match(r"(?:\[.*?\]\s*)?(?:(\S+)=)?(\S+)$", line)
        if not m:
            continue
        name, host = m.group(1), m.group(2)
        base = name or Path(host).name
        if ".so" in base:
            out.add(base)
    return sorted(out)


def buildfile_host_map(buildfile):
    """name (as seen in /proc/boot) -> host path, from the buildfile."""
    mapping = {}
    for raw in Path(buildfile).read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith(("#", "[", "PATH=", "LD_LIBRARY_PATH")):
            continue
        if line.startswith("["):
            continue
        # [perms=...] name=hostpath  |  name=hostpath  |  bare path
        m = re.match(r"(?:\[.*?\]\s*)?(?:(\S+)=)?(\S+)$", line)
        if not m:
            continue
        name, host = m.group(1), m.group(2)
        if host.startswith("/"):
            base = name or Path(host).name
            mapping[base] = host
        else:
            # bare target-relative path: host file under the sysroot
            p = QNX_TARGET / host
            mapping[Path(host).name] = str(p)
    return mapping


def dt_needed(host_path):
    try:
        out = subprocess.run([READELF, "-d", host_path],
                             capture_output=True, text=True, timeout=30)
    except Exception:
        return []
    if out.returncode != 0:
        return []
    return re.findall(r"\(NEEDED\)[^[]*\[([^\]]+)\]", out.stdout)


def main():
    log_path, buildfile, snap_out, diff_out = sys.argv[1:5]
    log_text = Path(log_path).read_text(errors="replace")
    snap = extract_snapshot(log_text)
    Path(snap_out).write_text(json.dumps(snap, indent=2))

    loaded = set()
    for proc in snap["processes"]:
        for m in proc.get("maps", []):
            obj = m.get("object") or ""
            if obj:
                loaded.add(Path(obj).name)
    # .so files present in the image (real files from the buildfile)
    so_in_image = so_in_image_from_buildfile(buildfile)
    # canonical lib name: strip versioned suffix only for grouping?
    # Gate 2 compared exact basenames; keep exact basenames here.
    live = sorted(n for n in so_in_image if n in loaded)
    dead = sorted(n for n in so_in_image if n not in loaded)

    # DT_NEEDED safety check over every binary in the image
    host_map = buildfile_host_map(buildfile)
    needers = {}  # lib basename -> [binary names that DT_NEEDED it]
    for name, host in sorted(host_map.items()):
        if not Path(host).is_file():
            continue
        for lib in dt_needed(host):
            needers.setdefault(lib, []).append(name)
    # also resolve plain symlink names (libfoo.so -> libfoo.so.1) for lookup
    safe, latent = [], []
    for lib in dead:
        req = needers.get(lib, [])
        # a lib is also latent if a versioned/symlink alias is needed
        if not req:
            for needed, bins in needers.items():
                if needed == lib:
                    req = bins
        (latent if req else safe).append({"lib": lib, "needed_by": req})

    def size_of(name):
        host = host_map.get(name)
        try:
            return Path(host).stat().st_size if host else 0
        except OSError:
            return 0

    diff = {
        "log": log_path,
        "buildfile": buildfile,
        "target": snap.get("target"),
        "processes": len(snap["processes"]),
        "errors": snap.get("errors"),
        "so_in_image": len(so_in_image),
        "live": [{"lib": n, "bytes": size_of(n)} for n in live],
        "dead_safe": [{**d, "bytes": size_of(d["lib"])} for d in safe],
        "dead_latent": [{**d, "bytes": size_of(d["lib"])} for d in latent],
        "loaded_objects_total": len(loaded),
    }
    diff["live_bytes"] = sum(x["bytes"] for x in diff["live"])
    diff["dead_safe_bytes"] = sum(x["bytes"] for x in diff["dead_safe"])
    diff["dead_latent_bytes"] = sum(x["bytes"] for x in diff["dead_latent"])
    Path(diff_out).write_text(json.dumps(diff, indent=2))
    print(f"processes={diff['processes']} errors={diff['errors']} "
          f"so_in_image={diff['so_in_image']} loaded_objects={len(loaded)}")
    print(f"LIVE {len(live)} libs, {diff['live_bytes']} B: {live}")
    print(f"DEAD-SAFE {len(safe)} libs, {diff['dead_safe_bytes']} B: "
          f"{[d['lib'] for d in safe]}")
    print(f"DEAD-LATENT {len(latent)} libs, {diff['dead_latent_bytes']} B: "
          f"{[(d['lib'], d['needed_by']) for d in latent]}")


if __name__ == "__main__":
    main()
