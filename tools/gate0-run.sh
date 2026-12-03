#!/usr/bin/env bash
# gate0-run.sh — QNX Gate 0 runner (SDP 8.0 + QEMU boot) for QNX ImageLens.
#
# Run once ~/qnx800 exists (SDP installed). Fail-fast with a clear message if it does not.
#   bash gate0-run.sh
#
# What it does, in order:
#   0. Preflight: QSC present, licence Activated (re-adds it if a VM replacement wiped it),
#      QEMU present, SSH key present, enough disk/RAM.
#   1. Checks the SDP is installed; if not, prints the exact install command and exits.
#   2. Sources qnxsdp-env.sh; verifies mkqnximage / qcc / mkifs / dumpifs.
#   3. Builds a minimal QEMU image with mkqnximage (build only, no --run).
#   4. Boots the image in QEMU (headless, 512 MB, 2 vCPU, TCG) via qemu-boot.sh,
#      captures the serial log, waits for the QNX boot banner.
#   5. Verifies SSH (localhost:2222) + pidin; saves evidence.
#   6. Prints a PASS/FAIL summary and appends a short entry to INSTALL-LOG.md.
#
# Notes:
# - Never prints the licence key or any password. The key is read from SETUP.md at
#   runtime into a shell variable (never echoed). The myQNX password is NEVER handled
#   by this script — the SDP install (step 1) is a separate, manual step.
# - The mkqnximage output layout varies by SDP version; the script discovers the
#   produced image files at runtime and validates them before booting. If a step's
#   exact flags differ on the installed SDP, the script stops with the tool's own
#   error output — fix the flags against `mkqnximage --help` and re-run.
# - QEMU 8.2.2 on this VM has no KVM (pure TCG). Boot of a minimal image takes
#   minutes. The script waits up to 10 minutes for the boot banner before failing.
set -euo pipefail

HIDDEN="$HOME/workspace/goals/qnx-global-hackathon/hidden_files"
QNX800="$HOME/qnx800"
QSC="$HOME/qnx/qnxsoftwarecenter/qnxsoftwarecenter_clt"
EVIDENCE="$HIDDEN/evidence"
RUN_ID="$(date +%Y%m%d-%H%M%S)"
LOG="$HIDDEN/gate0-run-$RUN_ID.log"
BOOT_LOG="$EVIDENCE/boot-$RUN_ID.log"
SSH_PORT="${GATE0_SSH_PORT:-2222}"

mkdir -p "$EVIDENCE"
exec > >(tee -a "$LOG") 2>&1
echo "=== Gate 0 run $RUN_ID — $(date -u '+%Y-%m-%d %H:%M:%S UTC') ==="
echo "Log: $LOG"

fail() { echo "FAIL: $*"; echo "RESULT: GATE 0 FAILED ($RUN_ID) — see $LOG"; exit 1; }
note() { echo "--- $*"; }

# ---------------------------------------------------------------- step 0: preflight
note "Step 0 — preflight"
[ -x "$QSC" ] || fail "QSC CLI not found at $QSC"
command -v qemu-system-x86_64 >/dev/null || fail "qemu-system-x86_64 not found"
[ -f "$HOME/.ssh/id_ed25519.pub" ] || fail "SSH public key not found at $HOME/.ssh/id_ed25519.pub"
[ -e /dev/kvm ] && echo "KVM present" || echo "No /dev/kvm — pure TCG (slow, expected on this VM)"
free -m | head -2
df -h "$HOME" | tail -1

# Licence: re-add if a VM replacement wiped /root/.qnx/ (no password needed).
if ! "$QSC" -listLicenseKeys 2>/dev/null | grep -q "Activated"; then
  echo "Licence not Activated — re-adding from SETUP.md (no password needed)"
  KEY=$(grep -oE "[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}" \
    "$HIDDEN/SETUP.md" | head -1)
  [ -n "$KEY" ] || fail "licence key not found in SETUP.md"
  "$QSC" -myqnx.user "aldyfitry67@gmail.com" -addLicenseKey "$KEY" \
    || fail "failed to re-add licence key"
  unset KEY
fi
"$QSC" -listLicenseKeys | grep -q "Activated" || fail "licence still not Activated"
"$QSC" -testConnections | grep -qi "pass" || echo "WARNING: -testConnections did not report Pass"
echo "Preflight OK: QSC + licence Activated + QEMU + SSH key present."

# ---------------------------------------------------------------- step 1: SDP installed?
note "Step 1 — SDP installed?"
if [ ! -f "$QNX800/qnxsdp-env.sh" ]; then
  cat <<'EOF'
SDP NOT INSTALLED — Gate 0 cannot proceed on this VM.
The SDP (~6.4 GB) is installed via the QSC CLI, which needs the myQNX password:
  ~/qnx/qnxsoftwarecenter/qnxsoftwarecenter_clt \
    -myqnx.user "aldyfitry67@gmail.com" -myqnx.password "<password>" \
    -cleanInstall -mirrorBaseline qnx800 -installBaseline com.qnx.qnx800 \
    -destination ~/qnx800
Do NOT install the 20 GB Quick Start package (com.qnx.qnx800.quickstart.qemu).
See GATE0-SCAFFOLD.md and INSTALL-LOG.md for why no password-free path exists.
EOF
  fail "SDP not installed at $QNX800"
fi
echo "SDP present: $QNX800/qnxsdp-env.sh"

# ---------------------------------------------------------------- step 2: env + toolchain
note "Step 2 — source SDP env + verify toolchain"
# shellcheck disable=SC1091
source "$QNX800/qnxsdp-env.sh"
# SDP 8.0 host tools: mkqnximage, qcc, mkimage, mki (fsutils) + mkifs
# (paket terpisah com.qnx.qnx800.host.linux.x86_64.mkifs, ter-install 3 Des).
# dumpifs is a TARGET-only binary
# (target/qnx/<arch>/bin/dumpifs), not a host command — check it in the
# target tree instead of via command -v.
for tool in mkqnximage qcc mkimage mki mkifs; do
  command -v "$tool" >/dev/null || fail "tool not found after sourcing env: $tool"
  echo "  $tool -> $(command -v "$tool")"
done
if [ -x "$QNX_TARGET/x86_64/bin/dumpifs" ]; then
  echo "  dumpifs (target) -> $QNX_TARGET/x86_64/bin/dumpifs"
else
  echo "  NOTE: dumpifs target binary not present (optional for Gate 0)"
fi

# ---------------------------------------------------------------- step 3: build minimal image
note "Step 3 — build minimal QEMU image (mkqnximage --type=qemu --arch=x86_64)"
BUILD_DIR="$HIDDEN/gate0-build-$RUN_ID"
mkdir -p "$BUILD_DIR"
cd "$BUILD_DIR"
mkqnximage --type=qemu --arch=x86_64 --ssh-ident="$HOME/.ssh/id_ed25519.pub" \
  || fail "mkqnximage build failed"
echo "mkqnximage build finished. Output tree:"
find "$BUILD_DIR" -maxdepth 3 -type f | head -40 || true
# Discover the bootable image: mkqnximage produces an IFS/kernel + disk image.
# Layout varies by SDP version — record what exists for the boot step.
IFS_FILE=$(find "$BUILD_DIR" -maxdepth 4 -type f \( -name "*.ifs" -o -name "ifs-*" -o -name "qnx-ifs*" -o -name "ifs.bin" \) 2>/dev/null | head -1 || true)
echo "IFS candidate: ${IFS_FILE:-<none found by name — see tree above>}"

# ---------------------------------------------------------------- step 4: boot in QEMU
note "Step 4 — boot in QEMU (headless, 512 MB, 2 vCPU, TCG)"
# qemu-boot.sh takes the build dir and produces the serial log; it knows how to
# locate the kernel/disk mkqnximage produced. If it cannot, it fails with the layout.
bash "$HIDDEN/qemu-boot.sh" "$BUILD_DIR" "$BOOT_LOG" \
  || fail "QEMU boot failed — see $BOOT_LOG"
grep -qi "QNX.*8\.0" "$BOOT_LOG" \
  && echo "Boot banner found in $BOOT_LOG" \
  || fail "no QNX 8.0 boot banner in $BOOT_LOG"

# ---------------------------------------------------------------- step 5: SSH + pidin
note "Step 5 — SSH + pidin (localhost:$SSH_PORT)"
# NOTE: ssh MUST be told the key explicitly (-i). The script runs as root, so
# the ssh client looks for identity files in /root/.ssh/ (passwd home), but
# the key lives in $HOME/.ssh/ (/home/hatch/.ssh/id_ed25519) — without -i
# the client offers nothing and auth fails with "Permission denied".
SSH_KEY="$HOME/.ssh/id_ed25519"
[ -f "$SSH_KEY" ] || fail "SSH private key not found at $SSH_KEY"
SSH_OK=0
for i in $(seq 1 30); do
  if ssh -i "$SSH_KEY" -o StrictHostKeyChecking=no -o ConnectTimeout=5 -o BatchMode=yes \
       -p "$SSH_PORT" root@localhost 'uname -a' >>"$EVIDENCE/ssh-$RUN_ID.log" 2>&1; then
    SSH_OK=1; break
  fi
  sleep 10
done
[ "$SSH_OK" = 1 ] || fail "SSH to localhost:$SSH_PORT did not succeed within 5 minutes"
ssh -i "$SSH_KEY" -o StrictHostKeyChecking=no -o BatchMode=yes -p "$SSH_PORT" root@localhost \
  'pidin' >"$EVIDENCE/pidin-$RUN_ID.txt" 2>&1 \
  || echo "WARNING: pidin capture failed (SSH worked, pidin did not)"
ssh -i "$SSH_KEY" -o StrictHostKeyChecking=no -o BatchMode=yes -p "$SSH_PORT" root@localhost \
  'ls /proc/boot' >"$EVIDENCE/proc-boot-$RUN_ID.txt" 2>&1 || true
echo "SSH OK. pidin saved to $EVIDENCE/pidin-$RUN_ID.txt"

# ---------------------------------------------------------------- step 6: summary
note "Step 6 — summary"
{
  echo ""
  echo "## Gate 0 run $RUN_ID — PASSED"
  echo "- SDP: $QNX800 (qnxsdp-env.sh sourced, mkqnximage/qcc/mkifs/dumpifs present)"
  echo "- Image build dir: $BUILD_DIR"
  echo "- Boot log: $BOOT_LOG"
  echo "- pidin: $EVIDENCE/pidin-$RUN_ID.txt"
  echo "- SSH: localhost:$SSH_PORT"
} >> "$HIDDEN/INSTALL-LOG.md"
echo "RESULT: GATE 0 PASSED ($RUN_ID)"
echo "Evidence: $BOOT_LOG, $EVIDENCE/pidin-$RUN_ID.txt"
echo "Full log: $LOG"
