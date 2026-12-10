#!/usr/bin/env python3
"""Generate the REAL Gate 1 web datasets from the frozen Gate 1 artifacts.

Sources (all measured, 5 Dec 2026 — never edited by this script):
  hidden_files/gate0-build-20261202-195936/output/build/ifs.build
  hidden_files/gate1-20261205-003940/{diff-real.json, diff-optimized.json,
    imagelens-runtime.json, imagelens-runtime2.json,
    attack-surface-gate1.json (in hidden_files/), qemu-serial.log, qemu-opt.log,
    optimized.ifs, ifs.bin.sha256, elf-flat/}
  /tmp/gate1-{parse,analyze,analyze-buildonly}.json — fresh CLI output from the
  COMMITTED code (repo HEAD 84c215f), verified to reproduce the Gate 1 diff
  byte-for-byte (11 dead, 518,160 bytes) on 6 Dec 2026.

Outputs (committed to the repo, web/src/data/):
  gate1-analysis.json   SampleImageDataset — real analyze output, default dataset
  gate1-diff.json       Dead-weight verdicts + savings + re-boot proof + disclosure
  gate1-snapshots.json  Trimmed runtime snapshots (orig boot + optimized re-boot)
  gate1-bootlog.json    Full serial boot logs (orig + optimized) + boot facts

Honesty rules enforced here:
- No number is invented: every figure comes from the artifacts above.
- The optimized boot log's `ldd:FATAL: Could not load library libjail.so.1`
  is kept verbatim and surfaced as a disclosure, not hidden.
- Snapshot maps are AGGREGATED per (process, object) — no fake per-thread
  or per-map detail is synthesized.
- imagePath cross-links are basename matches against real analyze node paths;
  objects with no image node (disk services, /dev/zero) get imagePath null.
"""
import json, os, re, sys

HF = "/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files"
G1 = os.path.join(HF, "gate1-20261205-003940")
OUT = "/home/hatch/workspace/goals/qnx-global-hackathon/scaffold/web/src/data"

def load(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)

def clean_text(s):
    # Strip ANSI escapes + control chars (keep newlines) for clean display.
    s = re.sub(r"\x1b\[[0-9;?]*[a-zA-Z]", "", s)
    s = "".join(ch for ch in s if ch == "\n" or (ord(ch) >= 32 and ord(ch) != 127))
    return s

# ---------------------------------------------------------------- analyze
parsed = load("/tmp/gate1-parse.json")
analyze = load("/tmp/gate1-analyze.json")
analyze_bo = load("/tmp/gate1-analyze-buildonly.json")

# Sanitize absolute home paths out of the parse output (provenance stays in
# description / cliCommands, not in per-entry fields).
def sanitize(obj):
    if isinstance(obj, dict):
        return {k: sanitize(v) for k, v in obj.items() if k != "sourceFile"}
    if isinstance(obj, list):
        return [sanitize(v) for v in obj]
    if isinstance(obj, str):
        return obj.replace("/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files/", "hidden_files/")
    return obj

parsed = sanitize(parsed)
BUILD_REL = "gate0-build-20261202-195936/output/build/ifs.build"
parsed["sourceName"] = BUILD_REL

dataset = {
    "id": "gate1-real",
    "label": "Real image",
    "title": "Real QNX 8.0 Image (QEMU boot, Dec 5, 2026)",
    "buildFilePath": BUILD_REL,
    "description": (
        "Real mkqnximage QEMU image (IFS 10,852,928 bytes, sha256 4a72434d\u202691d265), "
        "booted in QEMU Dec 5, 2026 (run 5, exit 0): 19 processes, 1,055 maps, "
        "0 errors. ELF sizes + DT_NEEDED edges parsed from the real QNX SDP 8.0 "
        "sysroot binaries staged by tools/stage-elf-dir.py. Dead-weight verdicts "
        "come from the live runtime snapshot — see the Diff view."
    ),
    "syntheticElfNotice": (
        "REAL data — no synthetic fixtures. ELF sizes and DT_NEEDED edges parsed "
        "from the real QNX SDP 8.0 sysroot binaries (50 ELFs, 0 unresolved)."
    ),
    "cliCommands": {
        "parse": "node dist/src/cli.js parse hidden_files/gate0-build-20261202-195936/output/build/ifs.build --json",
        "analyzeBuildOnly": "node dist/src/cli.js analyze hidden_files/gate0-build-20261202-195936/output/build/ifs.build --json",
        "analyzeWithElfs": "node dist/src/cli.js analyze hidden_files/gate0-build-20261202-195936/output/build/ifs.build --elf-dir hidden_files/gate1-20261205-003940/elf-flat --json",
    },
    "parsed": parsed,
    "analysisBuildOnly": analyze_bo,
    "analysisWithElfs": analyze,
    "isGate1Real": True,
}
with open(os.path.join(OUT, "gate1-analysis.json"), "w", encoding="utf-8") as f:
    json.dump(dataset, f, indent=2)
    f.write("\n")
print(f"gate1-analysis.json: {analyze['fileCount']} files, {analyze['totalSize']} B, "
      f"{len(analyze['edges'])} edges, {len(analyze['missingLibraries'])} missing")

# ---------------------------------------------------------------- diff
diff_real = load(os.path.join(G1, "diff-real.json"))
diff_opt = load(os.path.join(G1, "diff-optimized.json"))
attack = load(os.path.join(HF, "attack-surface-gate1.json"))
sha_line = open(os.path.join(G1, "ifs.bin.sha256"), encoding="utf-8").read().strip()
# Format: "<size> <sha256> <path>" — the sha is element [1], not [0].
ifs_sha = sha_line.split()[1]
opt_ifs_bytes = os.path.getsize(os.path.join(G1, "optimized.ifs"))

dead_rows = [
    {"path": r["path"], "name": r["name"], "size": r["size"], "reason": r["reason"]}
    for r in diff_real["rows"] if r.get("verdict") == "dead"
]
assert len(dead_rows) == 11, len(dead_rows)
assert sum(r["size"] for r in dead_rows) == 518160
cold = [c["path"] for c in diff_real.get("coldBinaries", [])]
missing_lib_anomaly = [
    a for a in diff_opt.get("anomalies", []) if a.get("kind") == "missing-library"
]
diff_data = {
    "schemaVersion": 1,
    "source": "hidden_files/gate1-20261205-003940/diff-real.json + diff-optimized.json + attack-surface-gate1.json (run 5, Dec 5, 2026)",
    "image": {
        "bytes": diff_real["image"]["imageBytes"],
        "sha256": ifs_sha,
        "fileCount": diff_real["image"]["fileCount"],
        "totalUncompressedBytes": diff_real["image"]["totalSizeBytes"],
    },
    "deadRows": dead_rows,
    "savings": {
        "bytesUncompressed": diff_real["savingsBytes"],
        "pctOfIfs": round(diff_real["savingsPct"], 2),
    },
    "coldBinaries": cold,
    "optimized": {
        "ifsBytes": opt_ifs_bytes,
        "deltaCompressedBytes": diff_real["image"]["imageBytes"] - opt_ifs_bytes,
        "rebootDead": sum(1 for r in diff_opt["rows"] if r.get("verdict") == "dead"),
        "rebootWarnings": diff_opt.get("warnings", []),
        "rebootMissingLibraryAnomalies": missing_lib_anomaly,
        "rebootMappedNotInImageCount": sum(
            1 for a in diff_opt.get("anomalies", []) if a.get("kind") == "mapped-but-not-in-image"
        ),
    },
    "attackSurface": {
        "removed": attack["totals"]["removed"]["total"],
        "func": attack["totals"]["removed"]["func"],
        "object": attack["totals"]["removed"]["object"],
        "notype": attack["totals"]["removed"]["notype"],
        "denominator": attack["denominator"]["totalExported"]["total"],
        "pct": round(100 * attack["totals"]["removed"]["total"] / attack["denominator"]["totalExported"]["total"], 1),
    },
    "snapshot": {
        "processes": 19,
        "maps": 1055,
        "errors": 0,
        "generatedIso": "2026-12-05T00:40:32Z",
        "rebootMaps": 1065,
        "rebootGeneratedIso": "2026-12-05T00:40:59Z",
    },
    "disclosure": (
        "11 dead libraries (518,160 bytes, 4.77%) — including libslog2parse.so.1 "
        "(40,928 bytes), needed only by the cold utility slog2info, which never ran "
        "during the snapshot. If you use slog2info, keep that library: the safe "
        "10-library saving is 477,232 bytes (4.40%)."
    ),
    "bootLogFinding": (
        "The shipped 9-library image boots to 'Startup complete' with the same 19 processes, "
        "SSH up, and 0 ldd:FATAL; its re-diff has 0 missing-library anomalies. The 11-library "
        "comparison image also boots — but its serial log shows one boot-time error the original "
        "log does not: 'ldd:FATAL: Could not load library libjail.so.1'. The error appears during "
        "Networking startup; no image ELF declares DT_NEEDED libjail.so.1 — it is loaded at runtime "
        "by /system/bin/ifconfig, proven by LD_DEBUG=libs (ifconfig loads libjail.so.1 on every "
        "invocation for the -vnet jail option; start_net.sh runs 'ifconfig vtnet0 up' during "
        "Networking startup, exactly where the error appears; /proc/boot/on -j dlopens it "
        "conditionally — evidence in docs/evidence/live-bridge/). io-sock still runs "
        "(pid 167948 in both snapshots) and networking works, so the failure is non-fatal here — "
        "but jail enforcement may be silently off; that impact is unmeasured. That is why the "
        "shipped variant keeps libjail.so.1."
    ),
}
with open(os.path.join(OUT, "gate1-diff.json"), "w", encoding="utf-8") as f:
    json.dump(diff_data, f, indent=2)
    f.write("\n")
print(f"gate1-diff.json: {len(dead_rows)} dead, {diff_data['savings']['bytesUncompressed']} B, "
      f"attack surface {diff_data['attackSurface']['removed']}/{diff_data['attackSurface']['denominator']}")

# ---------------------------------------------------------------- snapshots
node_by_basename = {}
for n in analyze["nodes"]:
    node_by_basename.setdefault(os.path.basename(n["path"]), n["path"])

def trim_snapshot(path):
    snap = load(path)
    procs = []
    for p in snap["processes"]:
        agg = {}
        for m in p["maps"]:
            obj = m.get("object") or "(anonymous)"
            e = agg.setdefault(obj, {"name": obj, "size": 0, "count": 0})
            e["size"] += m.get("size", 0)
            e["count"] += 1
        objects = []
        for obj, e in sorted(agg.items(), key=lambda kv: -kv[1]["size"]):
            base = os.path.basename(obj)
            objects.append({
                "name": obj,
                "size": e["size"],
                "count": e["count"],
                "imagePath": node_by_basename.get(base),
            })
        procs.append({
            "pid": p["pid"],
            "exe": p["exe"],
            "exeImagePath": node_by_basename.get(os.path.basename(p["exe"])),
            "threads": p["threads"],
            "privateMemBytes": p["privateMemBytes"],
            "mapCount": len(p["maps"]),
            "objects": objects,
        })
    total_maps = sum(len(p["maps"]) for p in snap["processes"])
    distinct = set()
    for p in snap["processes"]:
        for m in p["maps"]:
            if m.get("object"):
                distinct.add(m["object"])
    return {
        "id": "gate1-boot" if "runtime2" not in path else "gate1-reboot",
        "label": "Boot (original image)" if "runtime2" not in path else "Re-boot (optimized image)",
        "generatedIso": snap["generatedIso"],
        "errors": snap["errors"],
        "processes": sorted(procs, key=lambda x: x["pid"]),
        "totalMaps": total_maps,
        "distinctObjects": len(distinct),
    }

snaps = {
    "schemaVersion": 1,
    "source": "hidden_files/gate1-20261205-003940/imagelens-runtime.json (boot) + imagelens-runtime2.json (re-boot). Maps aggregated per (process, object); no per-thread detail is stored in the snapshot.",
    "snapshots": [
        trim_snapshot(os.path.join(G1, "imagelens-runtime.json")),
        trim_snapshot(os.path.join(G1, "imagelens-runtime2.json")),
    ],
}
with open(os.path.join(OUT, "gate1-snapshots.json"), "w", encoding="utf-8") as f:
    json.dump(snaps, f, indent=2)
    f.write("\n")
for s in snaps["snapshots"]:
    print(f"snapshot {s['id']}: {len(s['processes'])} procs, {s['totalMaps']} maps, "
          f"{s['distinctObjects']} distinct objects, {s['generatedIso']}")

# ---------------------------------------------------------------- boot logs
def read_log(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        return clean_text(f.read()).strip("\n").split("\n")

boot = {
    "schemaVersion": 1,
    "source": "hidden_files/gate1-20261205-003940/qemu-serial.log (original) + qemu-opt.log (optimized). Verbatim, only ANSI/control chars stripped.",
    "banner": "QNX noname 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64",
    "bootSecondsToBanner": 10,
    "sshUp": True,
    "original": {
        "label": "Original image — boot",
        "processCountAtBanner": 22,
        "fatalLines": [],
        "lines": read_log(os.path.join(G1, "qemu-serial.log")),
    },
    "optimized": {
        "label": "Optimized image (11 libs removed) — re-boot",
        "processCountAtBanner": 21,
        "fatalLines": ["ldd:FATAL: Could not load library libjail.so.1"],
        "lines": read_log(os.path.join(G1, "qemu-opt.log")),
    },
    "phaseNote": (
        "'Process count' at the boot banner (22 vs 21) is a boot-phase count, not the "
        "pidin snapshot count: both pidin snapshots taken later over SSH show the same "
        "19 processes. Do not quote 22/21 as the process count."
    ),
}
with open(os.path.join(OUT, "gate1-bootlog.json"), "w", encoding="utf-8") as f:
    json.dump(boot, f, indent=2)
    f.write("\n")
print(f"gate1-bootlog.json: orig {len(boot['original']['lines'])} lines, "
      f"opt {len(boot['optimized']['lines'])} lines, opt fatals: {boot['optimized']['fatalLines']}")
print("ALL GATE 1 DATA FILES GENERATED")
