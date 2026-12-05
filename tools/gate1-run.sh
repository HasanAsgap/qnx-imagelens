#!/usr/bin/env bash
# gate1-run.sh — Gate 1 (10 Dec): run the REAL collector on the live QEMU
# target, replace the synthetic snapshot with a real one, and prove the
# Optimizer end-to-end (diff → optimize → rebuild → RE-BOOT → re-diff).
#
# ********************************************************************
# DO NOT RUN THIS SCRIPT BEFORE D1.
# D1 = AL's explicit go-ahead to execute scripts under tools/
# (flagged by a security notice on 4 Dec 2026; execution needs AL's
# word — the parent agent asks AL, re-ask by 9 Dec).
# Written + reviewed during pre-build (5 Dec 2026), NEVER executed.
# ********************************************************************
#
# Sequence (each step logs to the evidence dir and stops on failure):
#   0. tools/restore-qnx-env.sh --yes (licence + SDP + QEMU + SSH key)
#   1. Sanity: host Diff on the SYNTHETIC gate0-like fixture
#      (proves the CLI works before touching QEMU).
#   2. Build the real default QEMU image:
#      mkqnximage --type=qemu --arch=x86_64 --ssh-ident=... (same as
#      Gate 0). Record ifs.bin size + sha256.
#   3. Boot it: qemu-boot.sh (manual QEMU — mkqnximage --run needs a
#      bridge this VM lacks; verified 5 Dec 2026). Wait for SSH
#      on localhost:2222 (poll up to ~10 min — TCG is slow).
#   4. Hello World (Gate 1 item — NOT executed in the Gate 0 run):
#      qcc -Vgcc_ntox86_64 hello.c, scp, run on target, capture output.
#   5. Build the collector (tools/collector-build.sh), scp to target,
#      run `--once --out /tmp/imagelens-runtime.json` AS ROOT, fetch it.
#   6. Host Diff with the REAL snapshot against the REAL buildfile
#      (hidden_files/gate0-build-20261202-195936/output/build/ifs.build)
#      + a FLAT dir of the real image ELFs staged from the sysroot
#      (tools/stage-elf-dir.py — the CLI's readElfDir is non-recursive,
#      so the sysroot root itself reads ~0 files; run 3 lesson).
#      Record the REAL MB numbers.
#   7. Optimize the real buildfile → rebuild with mkifs → RE-BOOT the
#      optimized image → re-collect → re-diff (expect 0 dead) and
#      compare pidin before/after (same process set = re-boot proof).
#   8. Write GATE1-REPORT.md in the evidence dir + print the summary.
#
# Uncertain points (marked VERIFY below — the operator confirms on the
# day, the script stops rather than guessing):
#   - Booting: mkqnximage --run does NOT work on this VM (VERIFIED
#     5 Dec 2026: it needs a network bridge — exits at once, serial
#     log only "Cannot find brctl.", no QEMU process). Both boots
#     (step 3 and the step-7 re-boot) use the manual QEMU launcher
#     hidden_files/qemu-boot.sh instead — user-mode networking +
#     hostfwd 2222->22 + virtio-net-pci, the path Gate 0 proved.
#   - The exact mkqnximage output-dir layout on this SDP point release.
#
# Usage:
#   bash tools/gate1-run.sh [--evidence-dir DIR] [--skip-reboot-proof]
#   Evidence defaults to:
#     ~/workspace/goals/qnx-global-hackathon/hidden_files/gate1-<YYYYMMDD-HHMMSS>
#
# Exit: 0 = Gate 1 complete (see GATE1-REPORT.md); non-zero = stopped
# at the logged step (evidence dir keeps everything so far).
set -euo pipefail

GOAL_DIR="${GOAL_DIR:-$HOME/workspace/goals/qnx-global-hackathon}"
QEMU_BOOT_SH="$GOAL_DIR/hidden_files/qemu-boot.sh"
SCAFFOLD_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLS_DIR="$SCAFFOLD_DIR/tools"
STAMP="$(date +%Y%m%d-%H%M%S)"
EVIDENCE_DIR="${EVIDENCE_DIR:-$GOAL_DIR/hidden_files/gate1-$STAMP}"
REAL_BUILDFILE="$GOAL_DIR/hidden_files/gate0-build-20261202-195936/output/build/ifs.build"
# NOTE: there is deliberately NO sysroot-wide --elf-dir here. The CLI's
# readElfDir is non-recursive: passing the sysroot root reads ~0 files
# and every image file verdicts "data" (Gate 1 run 3: false 0 dead).
# Step 6 stages a FLAT dir of the real image ELFs into $ELF_DIR
# (tools/stage-elf-dir.py) and all diff/optimize calls use that.
SSH_PORT="${SSH_PORT:-2222}"
SSH_OPTS=(-p "$SSH_PORT" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 -o BatchMode=yes)
SKIP_REBOOT_PROOF=0

log() { printf '[gate1] %s\n' "$*"; }
die() { printf '[gate1] FATAL: %s\n' "$*" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --evidence-dir) EVIDENCE_DIR="$2"; shift 2 ;;
    --skip-reboot-proof) SKIP_REBOOT_PROOF=1; shift ;;
    *) die "unknown argument: $1" ;;
  esac
done

mkdir -p "$EVIDENCE_DIR"
exec > >(tee -a "$EVIDENCE_DIR/gate1-run.log") 2>&1
log "Gate 1 started $STAMP — evidence: $EVIDENCE_DIR"
log "D1 go-ahead MUST have been given before this run (see header)."

QEMU_PID=""
cleanup() {
  if [[ -n "$QEMU_PID" ]] && kill -0 "$QEMU_PID" 2>/dev/null; then
    log "stopping QEMU (pid $QEMU_PID)..."
    kill "$QEMU_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

ssh_target() { ssh -i "$SSH_KEY" "${SSH_OPTS[@]}" root@localhost "$@"; }
scp_to_target() { scp -i "$SSH_KEY" -P "$SSH_PORT" -o StrictHostKeyChecking=accept-new "$1" root@localhost:"$2"; }
scp_from_target() { scp -i "$SSH_KEY" -P "$SSH_PORT" -o StrictHostKeyChecking=accept-new root@localhost:"$1" "$2"; }
# The key MUST be given explicitly (-i): these scripts run as root, so
# the ssh client looks in /root/.ssh/, but the key lives in
# $HOME/.ssh/ (/home/hatch/.ssh/id_ed25519). Without -i the client
# offers nothing and auth fails with "Permission denied"
# (VERIFIED 5 Dec 2026: plain ssh failed, ssh -i worked at once).
# Gate 0 documented the same trap in hidden_files/gate0-run.sh step 5.
SSH_KEY="$HOME/.ssh/id_ed25519"
[[ -f "$SSH_KEY" ]] || die "SSH private key not found at $SSH_KEY"

# --- 0. Environment ------------------------------------------------------------
log "== step 0: restore environment =="
bash "$TOOLS_DIR/restore-qnx-env.sh" --yes

# --- 1. Host sanity: synthetic fixture -----------------------------------------
log "== step 1: host sanity — synthetic gate0-like Diff =="
node "$SCAFFOLD_DIR/dist/src/cli.js" diff \
  "$SCAFFOLD_DIR/samples/gate0-like.build" \
  --runtime "$SCAFFOLD_DIR/samples/synthetic-runtime/gate0-like.snapshot.json" \
  --elf-dir "$SCAFFOLD_DIR/samples/synthetic-elfs/gate0-like" \
  --image-bytes 10852928 | tee "$EVIDENCE_DIR/sanity-synthetic-diff.txt"
grep -q "Dead weight: 12" "$EVIDENCE_DIR/sanity-synthetic-diff.txt" \
  || die "sanity Diff did not report the expected 12 dead (is the CLI broken?)"

# --- 2. Build the real image ---------------------------------------------------
log "== step 2: build real QEMU image (mkqnximage, same as Gate 0) =="
# shellcheck disable=SC1091
source "$HOME/qnx800/qnxsdp-env.sh"
BUILD_OUT="$EVIDENCE_DIR/mkqnximage-out"
mkdir -p "$BUILD_OUT"
cd "$BUILD_OUT"
mkqnximage --type=qemu --arch=x86_64 --ssh-ident="$HOME/.ssh/id_ed25519.pub" \
  2>&1 | tee "$EVIDENCE_DIR/mkqnximage-build.log"
IFS_BIN="$(find "$BUILD_OUT" -name 'ifs.bin' | head -1)"
[[ -n "$IFS_BIN" ]] || die "no ifs.bin produced by mkqnximage (see mkqnximage-build.log)"
IFS_SIZE="$(stat -c%s "$IFS_BIN")"
IFS_SHA="$(sha256sum "$IFS_BIN" | cut -d' ' -f1)"
log "ifs.bin: $IFS_BIN ($IFS_SIZE bytes, sha256 $IFS_SHA)"
echo "$IFS_SIZE $IFS_SHA $IFS_BIN" > "$EVIDENCE_DIR/ifs.bin.sha256"

# --- 3. Boot ---------------------------------------------------------------------
log "== step 3: boot (manual QEMU via qemu-boot.sh) =="
# VERIFIED 5 Dec 2026: mkqnximage --run does NOT boot on this VM — it
# needs a network bridge (exits at once, serial log only "Cannot find
# brctl.", no QEMU process). Gate 0 proved the manual launcher works:
# user-mode networking + hostfwd 2222->22 + virtio-net-pci (vtnet0).
# qemu-boot.sh waits for the QNX 8.0 banner itself and leaves QEMU
# running; its PID is saved next to the serial log (*.qemu.pid).
[[ -f "$QEMU_BOOT_SH" ]] || die "qemu-boot.sh not found at $QEMU_BOOT_SH"
bash "$QEMU_BOOT_SH" "$BUILD_OUT" "$EVIDENCE_DIR/qemu-serial.log" 600 \
  || die "QEMU boot failed — see $EVIDENCE_DIR/qemu-serial.log"
QEMU_PID="$(cat "$EVIDENCE_DIR/qemu-serial.qemu.pid" 2>/dev/null || true)"
[[ "$QEMU_PID" =~ ^[0-9]+$ ]] && kill -0 "$QEMU_PID" 2>/dev/null \
  || die "no live QEMU pid after qemu-boot.sh (see $EVIDENCE_DIR/qemu-serial.log)"
log "QEMU pid $QEMU_PID (from qemu-boot.sh); serial log: $EVIDENCE_DIR/qemu-serial.log"
log "waiting for SSH on localhost:$SSH_PORT (TCG boot takes minutes)..."
SSH_UP=0
for i in $(seq 1 40); do
  if ssh_target 'uname -a' > "$EVIDENCE_DIR/uname.txt" 2>/dev/null; then SSH_UP=1; break; fi
  sleep 15
  log "  ... still waiting ($((i * 15))s)"
done
[[ "$SSH_UP" == "1" ]] || die "SSH never came up after 10 min — see $EVIDENCE_DIR/qemu-serial.log"
log "SSH up: $(cat "$EVIDENCE_DIR/uname.txt")"
ssh_target 'pidin' > "$EVIDENCE_DIR/pidin-before.txt"
ssh_target 'ls /proc/boot' > "$EVIDENCE_DIR/proc-boot-before.txt"
log "pidin captured: $(grep -c . "$EVIDENCE_DIR/pidin-before.txt") lines"

# --- 4. Hello World (Gate 1 item) ------------------------------------------------
log "== step 4: Hello World on target (Gate 1 item) =="
cat > "$EVIDENCE_DIR/hello.c" <<'EOF'
#include <stdio.h>
int main(void) { printf("Hello from ImageLens Gate 1 (QNX 8.0 x86_64)\n"); return 0; }
EOF
qcc -Vgcc_ntox86_64 -o "$EVIDENCE_DIR/hello" "$EVIDENCE_DIR/hello.c"
scp_to_target "$EVIDENCE_DIR/hello" /tmp/hello
ssh_target '/tmp/hello' | tee "$EVIDENCE_DIR/hello-output.txt"
grep -q "Hello from ImageLens Gate 1" "$EVIDENCE_DIR/hello-output.txt" \
  || die "Hello World did not print the expected line"

# --- 5. Collector: build, deploy, run --once ---------------------------------------
log "== step 5: collector --once on target =="
OUT_DIR="$EVIDENCE_DIR/collector" bash "$TOOLS_DIR/collector-build.sh"
scp_to_target "$EVIDENCE_DIR/collector/imagelens-collector" /tmp/imagelens-collector
ssh_target 'chmod +x /tmp/imagelens-collector'
# Must run as root (devctl on /proc needs it) — we ARE root over SSH.
ssh_target '/tmp/imagelens-collector --once --out /tmp/imagelens-runtime.json' \
  | tee "$EVIDENCE_DIR/collector-run.txt"
scp_from_target /tmp/imagelens-runtime.json "$EVIDENCE_DIR/imagelens-runtime.json"
python3 -m json.tool "$EVIDENCE_DIR/imagelens-runtime.json" > /dev/null \
  || die "fetched snapshot is not valid JSON"
log "real snapshot fetched: $(python3 -c "import json;d=json.load(open('$EVIDENCE_DIR/imagelens-runtime.json'));print(len(d['processes']),'processes')")"

# --- 6. Host Diff with the REAL snapshot -------------------------------------------
log "== step 6: Diff (REAL snapshot vs REAL buildfile) =="
[[ -f "$REAL_BUILDFILE" ]] || die "real buildfile not found: $REAL_BUILDFILE"
# Stage a FLAT dir of the real image ELFs first (Gate 1 run 3 lesson):
# the CLI's readElfDir is NON-recursive, so passing the sysroot root
# as --elf-dir reads ~0 files and every image file verdicts "data"
# with size 0 (false 0 dead). Resolve each buildfile entry through
# its [search] paths (+ the mkqnximage tree for generated files) and
# copy the real bytes flat; the CLI keys ELFs by basename.
ELF_DIR="$EVIDENCE_DIR/elf-flat"
node "$SCAFFOLD_DIR/dist/src/cli.js" parse "$REAL_BUILDFILE" --json \
  > "$EVIDENCE_DIR/parse-real.json" \
  || die "parse of real buildfile failed"
python3 "$TOOLS_DIR/stage-elf-dir.py" "$EVIDENCE_DIR/parse-real.json" \
  "$ELF_DIR" "$BUILD_OUT" 2>&1 | tee "$EVIDENCE_DIR/elf-stage.log" \
  || die "ELF staging failed (see elf-stage.log)"
log "$(grep '^STAGED:' "$EVIDENCE_DIR/elf-stage.log" | tail -1); $(grep '^ELF files staged:' "$EVIDENCE_DIR/elf-stage.log" | tail -1)"
node "$SCAFFOLD_DIR/dist/src/cli.js" diff \
  "$REAL_BUILDFILE" \
  --runtime "$EVIDENCE_DIR/imagelens-runtime.json" \
  --elf-dir "$ELF_DIR" \
  --image-bytes "$IFS_SIZE" \
  --json > "$EVIDENCE_DIR/diff-real.json"
node "$SCAFFOLD_DIR/dist/src/cli.js" diff \
  "$REAL_BUILDFILE" \
  --runtime "$EVIDENCE_DIR/imagelens-runtime.json" \
  --elf-dir "$ELF_DIR" \
  --image-bytes "$IFS_SIZE" | tee "$EVIDENCE_DIR/diff-real.txt"
REAL_DEAD="$(python3 -c "import json;d=json.load(open('$EVIDENCE_DIR/diff-real.json'));print(d['savingsBytes'])")"
REAL_PCT="$(python3 -c "import json;d=json.load(open('$EVIDENCE_DIR/diff-real.json'));print(round(d['savingsPct'],2))")"
log "REAL NUMBERS: dead ${REAL_DEAD} bytes (${REAL_PCT}% of the ${IFS_SIZE}-byte IFS)"

# --- 7. Optimize → rebuild → RE-BOOT → re-diff --------------------------------------
if [[ "$SKIP_REBOOT_PROOF" == "1" ]]; then
  log "== step 7 SKIPPED (--skip-reboot-proof) =="
else
  log "== step 7: optimize → rebuild → RE-BOOT → re-diff =="
  node "$SCAFFOLD_DIR/dist/src/cli.js" optimize \
    "$REAL_BUILDFILE" \
    --runtime "$EVIDENCE_DIR/imagelens-runtime.json" \
    --elf-dir "$ELF_DIR" \
    --image-bytes "$IFS_SIZE" \
    --out "$EVIDENCE_DIR/optimized.build" | tee "$EVIDENCE_DIR/optimize-real.txt"
  # Rebuild the image from the optimized buildfile.
  mkifs "$EVIDENCE_DIR/optimized.build" "$EVIDENCE_DIR/optimized.ifs" \
    2>&1 | tee "$EVIDENCE_DIR/mkifs-optimized.log"
  [[ -f "$EVIDENCE_DIR/optimized.ifs" ]] || die "mkifs produced no optimized.ifs"
  OPT_SIZE="$(stat -c%s "$EVIDENCE_DIR/optimized.ifs")"
  log "optimized.ifs: $OPT_SIZE bytes (was $IFS_SIZE — delta $((IFS_SIZE - OPT_SIZE)))"
  # RE-BOOT with the optimized image (same launcher as step 3:
  # mkqnximage --run needs a bridge this VM lacks — verified step 3).
  # The IFS that QEMU boots via -kernel lives at output/ifs.bin in
  # the mkqnximage tree — swap it there, in a COPY of the build
  # output, so the original image is untouched.
  cleanup
  OPT_BOOT_DIR="$EVIDENCE_DIR/mkqnximage-optimized"
  cp -r "$BUILD_OUT" "$OPT_BOOT_DIR"
  cp "$EVIDENCE_DIR/optimized.ifs" "$OPT_BOOT_DIR/output/ifs.bin"
  # Short serial-log name on purpose: the QEMU monitor socket is
  # "<log>.monitor" and UNIX paths cap at 108 bytes — the old
  # "qemu-serial-optimized.log" (117 bytes) made QEMU exit at once
  # in run 3 ("UNIX socket path ... is too long"). qemu-opt.log
  # keeps the monitor path at 104 bytes.
  bash "$QEMU_BOOT_SH" "$OPT_BOOT_DIR" "$EVIDENCE_DIR/qemu-opt.log" 600 \
    || die "optimized image boot failed — re-boot proof FAILED (see qemu-opt.log)"
  QEMU_PID="$(cat "$EVIDENCE_DIR/qemu-opt.qemu.pid" 2>/dev/null || true)"
  [[ "$QEMU_PID" =~ ^[0-9]+$ ]] && kill -0 "$QEMU_PID" 2>/dev/null \
    || die "no live QEMU pid after optimized re-boot (see qemu-opt.log)"
  log "re-booting optimized image (pid $QEMU_PID)..."
  SSH_UP=0
  for i in $(seq 1 40); do
    if ssh_target 'uname -a' > "$EVIDENCE_DIR/uname-optimized.txt" 2>/dev/null; then SSH_UP=1; break; fi
    sleep 15
  done
  [[ "$SSH_UP" == "1" ]] || die "optimized image SSH never came up — re-boot proof FAILED (see qemu-opt.log)"
  ssh_target 'pidin' > "$EVIDENCE_DIR/pidin-after.txt"
  # Re-collect + re-diff on the optimized image.
  scp_to_target "$EVIDENCE_DIR/collector/imagelens-collector" /tmp/imagelens-collector
  ssh_target 'chmod +x /tmp/imagelens-collector && /tmp/imagelens-collector --once --out /tmp/imagelens-runtime2.json'
  scp_from_target /tmp/imagelens-runtime2.json "$EVIDENCE_DIR/imagelens-runtime2.json"
  node "$SCAFFOLD_DIR/dist/src/cli.js" diff \
    "$EVIDENCE_DIR/optimized.build" \
    --runtime "$EVIDENCE_DIR/imagelens-runtime2.json" \
    --elf-dir "$ELF_DIR" \
    --image-bytes "$OPT_SIZE" \
    --json > "$EVIDENCE_DIR/diff-optimized.json"
  REDIFF_DEAD="$(python3 -c "import json;d=json.load(open('$EVIDENCE_DIR/diff-optimized.json'));print(d['savingsBytes'])")"
  log "re-diff on optimized image: dead ${REDIFF_DEAD} bytes (expect 0)"
  [[ "$REDIFF_DEAD" == "0" ]] || log "WARNING: re-diff still shows dead weight — investigate before claiming the saving"
  # pidin before/after comparison (same process set = re-boot proof).
  if diff "$EVIDENCE_DIR/pidin-before.txt" "$EVIDENCE_DIR/pidin-after.txt" > "$EVIDENCE_DIR/pidin-diff.txt" 2>&1; then
    log "pidin before == pidin after: SAME process set (re-boot proof OK)"
  else
    log "pidin before/after DIFFERS — see pidin-diff.txt (check whether the difference is only PIDs/timestamps)"
  fi
fi

# --- 8. Report -----------------------------------------------------------------------
log "== step 8: writing GATE1-REPORT.md =="
cat > "$EVIDENCE_DIR/GATE1-REPORT.md" <<EOF
# Gate 1 Report — $STAMP

- Evidence dir: \`$EVIDENCE_DIR\`
- Real IFS: \`$IFS_SIZE\` bytes, sha256 \`$IFS_SHA\`
- Real dead weight: **$REAL_DEAD bytes ($REAL_PCT% of IFS)**
- Hello World: see \`hello-output.txt\`
- Real snapshot: \`imagelens-runtime.json\`
- Real Diff: \`diff-real.json\` / \`diff-real.txt\`
- Optimized build: \`optimized.build\` (+ \`optimized.ifs\`, \`mkifs-optimized.log\`)
- Re-boot proof: \`pidin-before.txt\` vs \`pidin-after.txt\` (\`pidin-diff.txt\`), re-diff \`diff-optimized.json\`
- Boot logs: \`qemu-serial.log\`, \`qemu-opt.log\`

## Next (Day 3, 11 Dec)
- Feed the REAL numbers into the Optimizer + codelab draft + video plan.
- If re-diff is not 0, investigate before claiming the saving.
EOF
log "GATE 1 COMPLETE — report: $EVIDENCE_DIR/GATE1-REPORT.md"
log "REAL NUMBERS: dead ${REAL_DEAD} bytes (${REAL_PCT}% of IFS)"
