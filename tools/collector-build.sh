#!/usr/bin/env bash
# collector-build.sh — Cross-compile the ImageLens native collector
# (src/collector/) for the QNX 8.0 x86_64 target, on the host.
#
# ********************************************************************
# DO NOT RUN THIS SCRIPT BEFORE D1 (see tools/README-GATE1.md).
# Written + reviewed during pre-build (5 Dec 2026), NEVER executed.
# ********************************************************************
#
# Produces: <OUT_DIR>/imagelens-collector (QNX x86_64 ELF, dynamically
# linked against the SDP sysroot). The binary cannot run on the Linux
# host — it is scp'd to the QEMU target by tools/gate1-run.sh.
#
# Assumptions (from src/collector/PORTING-NOTES.md — VERIFY on Gate 1):
#   A1. qcc -V value is `gcc_ntox86_64` (BUILD-PLAN.md: locked).
#       If `qcc -V` on Gate 1 lists a different value, edit QCC_V below.
#   A2. Sources: src/collector/main.c + collector.c + resmgr.c.
#       main.c owns --once / --out / --serve; collector.c owns the
#       /proc walk + devctl() snapshot; resmgr.c owns /dev/imagelens.
#   A3. No extra libraries: the collector uses only libc + the QNX
#       procfs/resmgr headers. If the link fails on a missing symbol,
#       add the library explicitly here (do NOT guess — read the error).
#
# Usage:
#   SDP_DIR=~/qnx800 OUT_DIR=/tmp/imagelens-gate1 bash tools/collector-build.sh
#   Defaults: SDP_DIR=$HOME/qnx800, OUT_DIR=<scaffold>/../gate1-out
#   (OUT_DIR defaults under the GOAL dir, never inside the repo, so a
#   built QNX binary never lands in the git tree by accident.)
set -euo pipefail

SCAFFOLD_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SDP_DIR="${SDP_DIR:-$HOME/qnx800}"
OUT_DIR="${OUT_DIR:-$HOME/workspace/goals/qnx-global-hackathon/gate1-out}"
QCC_V="${QCC_V:-gcc_ntox86_64}"

log() { printf '[collector-build] %s\n' "$*"; }
die() { printf '[collector-build] FATAL: %s\n' "$*" >&2; exit 1; }

[[ -f "$SDP_DIR/qnxsdp-env.sh" ]] || die "SDP env not found at $SDP_DIR/qnxsdp-env.sh — run tools/restore-qnx-env.sh first"
# shellcheck disable=SC1091
source "$SDP_DIR/qnxsdp-env.sh"
command -v qcc >/dev/null 2>&1 || die "qcc not on PATH after sourcing qnxsdp-env.sh"

log "qcc -V list (verify $QCC_V is present):"
qcc -V 2>&1 | head -10
qcc -V 2>&1 | grep -q "$QCC_V" \
  || die "qcc -V does not list $QCC_V — edit QCC_V (see PORTING-NOTES.md assumption A1)"

for src in main.c collector.c resmgr.c collector.h resmgr.h; do
  [[ -f "$SCAFFOLD_DIR/src/collector/$src" ]] \
    || die "missing collector source: $SCAFFOLD_DIR/src/collector/$src"
done

mkdir -p "$OUT_DIR"
log "compiling: qcc -V$QCC_V -O2 -Wall -Wextra ..."
qcc -V"$QCC_V" -O2 -Wall -Wextra \
  -o "$OUT_DIR/imagelens-collector" \
  "$SCAFFOLD_DIR/src/collector/main.c" \
  "$SCAFFOLD_DIR/src/collector/collector.c" \
  "$SCAFFOLD_DIR/src/collector/resmgr.c"
[[ -x "$OUT_DIR/imagelens-collector" ]] || die "compile produced no binary"

log "binary: $(file "$OUT_DIR/imagelens-collector")"
log "size: $(stat -c%s "$OUT_DIR/imagelens-collector") bytes"
log "COLLECTOR BUILT: $OUT_DIR/imagelens-collector"
log "NOTE: this QNX binary cannot run on the Linux host — scp it to the target (tools/gate1-run.sh step 3)."
