#!/usr/bin/env bash
# restore-qnx-env.sh — Restore the QNX 8.0 toolchain environment after a
# VM replacement (SDP licence + QEMU + SSH key + known_hosts).
#
# ********************************************************************
# DO NOT RUN THIS SCRIPT BEFORE D1.
# D1 = AL's explicit go-ahead to execute scripts under tools/
# (the tools/ scripts were flagged by a security notice on 4 Dec 2026;
# execution needs AL's word — the parent agent asks AL, re-ask by 9 Dec).
# This file was WRITTEN + REVIEWED during pre-build (5 Dec 2026) and
# has NEVER been executed. It is a Gate 1 (10 Dec) script.
# ********************************************************************
#
# What it does, in order:
#   1. Licence: checks `qnxsoftwarecenter_clt -listLicenseKeys` for
#      "Activated". If missing, restores it with -addLicenseKey, reading
#      the key from hidden_files/SETUP.md at RUNTIME via grep (the key
#      is NEVER printed, NEVER echoed, NEVER stored in this script).
#      Then verifies -testConnections ("Pass").
#   2. SDP: if ~/qnx800 is missing, installs the baseline. THIS NEEDS
#      THE myQNX PASSWORD — from env QNX_MYQNX_PASSWORD, or typed
#      interactively at the prompt. The password is NEVER written to a
#      file by this script. If neither is available, the script stops
#      with a clear message (do NOT proceed without the SDP).
#      The 20 GB Quick Start package is NEVER installed.
#   3. QEMU: reinstalls qemu-system-x86 (apt) if qemu-system-x86_64 is
#      not on PATH (QEMU vanishes on every VM replacement).
#   4. Toolchain: sources ~/qnx800/qnxsdp-env.sh and verifies
#      mkqnximage, qcc, mkifs resolve (dumpifs is a TARGET binary —
#      verified in the target tree, not on host PATH).
#   5. SSH key: ensures $HOME/.ssh/id_ed25519.pub exists (mkqnximage
#      --ssh-ident needs it); generates it if missing.
#   6. known_hosts: removes the stale [localhost]:2222 entry (the QEMU
#      guest host key changes on every fresh image — Gate 0 evidence
#      shows the "REMOTE HOST IDENTIFICATION HAS CHANGED" warning).
#
# Usage:
#   bash tools/restore-qnx-env.sh [--yes]
#   --yes: skip the interactive confirmation prompt.
#
# Exit codes: 0 = environment ready; 1 = a step failed (see log);
#             2 = missing prerequisite that needs AL (myQNX password).
set -euo pipefail

GOAL_DIR="${GOAL_DIR:-$HOME/workspace/goals/qnx-global-hackathon}"
QSC="$HOME/qnx/qnxsoftwarecenter/qnxsoftwarecenter_clt"
SDP_DIR="${SDP_DIR:-$HOME/qnx800}"
MYQNX_USER="aldyfitry67@gmail.com"
SETUP_MD="$GOAL_DIR/hidden_files/SETUP.md"

log() { printf '[restore-qnx-env] %s\n' "$*"; }
die() { printf '[restore-qnx-env] FATAL: %s\n' "$*" >&2; exit 1; }

if [[ "${1:-}" != "--yes" ]]; then
  printf 'This restores the QNX SDP licence + toolchain. Continue? [y/N] '
  read -r ans
  [[ "$ans" == "y" || "$ans" == "Y" ]] || die "aborted by operator"
fi

# --- 0. QSC CLI must exist -------------------------------------------------
[[ -x "$QSC" ]] || die "QSC CLI not found at $QSC (QSC install is gone?)"

# --- 1. Licence -------------------------------------------------------------
log "checking licence activation..."
if "$QSC" -listLicenseKeys 2>/dev/null | grep -qi "activated"; then
  log "licence already Activated."
else
  log "licence NOT activated — restoring via -addLicenseKey (key read from SETUP.md, never printed)..."
  [[ -f "$SETUP_MD" ]] || die "SETUP.md not found at $SETUP_MD — cannot read the licence key"
  KEY="$(grep -oE '[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}' "$SETUP_MD" | head -1)"
  [[ -n "$KEY" ]] || die "no licence key pattern found in SETUP.md"
  # The key travels only in a shell variable, never in output.
  "$QSC" -myqnx.user "$MYQNX_USER" -addLicenseKey "$KEY"
  unset KEY
  "$QSC" -listLicenseKeys 2>/dev/null | grep -qi "activated" \
    || die "licence still not Activated after -addLicenseKey"
  log "licence Activated."
fi
log "testing QSC connections..."
"$QSC" -testConnections 2>&1 | grep -qi "pass" \
  || die "-testConnections did not report Pass"

# --- 2. SDP ------------------------------------------------------------------
if [[ -d "$SDP_DIR" && -f "$SDP_DIR/qnxsdp-env.sh" ]]; then
  log "SDP present at $SDP_DIR."
else
  log "SDP missing at $SDP_DIR — installing baseline (needs myQNX password)..."
  if [[ -z "${QNX_MYQNX_PASSWORD:-}" ]]; then
    printf 'myQNX password for %s (typed, not stored): ' "$MYQNX_USER"
    read -rs QNX_MYQNX_PASSWORD
    printf '\n'
    [[ -n "$QNX_MYQNX_PASSWORD" ]] || { echo "no password given" >&2; exit 2; }
  fi
  # shellcheck disable=SC2154 — password from env or the prompt above.
  "$QSC" -myqnx.user "$MYQNX_USER" -myqnx.password "$QNX_MYQNX_PASSWORD" \
    -cleanInstall -mirrorBaseline qnx800 -installBaseline com.qnx.qnx800 \
    -destination "$SDP_DIR"
  unset QNX_MYQNX_PASSWORD
  [[ -f "$SDP_DIR/qnxsdp-env.sh" ]] || die "SDP install finished but qnxsdp-env.sh is missing"
  log "SDP installed."
fi

# --- 3. QEMU -----------------------------------------------------------------
if command -v qemu-system-x86_64 >/dev/null 2>&1; then
  log "QEMU present: $(qemu-system-x86_64 --version | head -1)"
else
  log "QEMU missing — installing qemu-system-x86 via apt..."
  sudo apt-get update -qq
  sudo apt-get install -y -qq qemu-system-x86
  command -v qemu-system-x86_64 >/dev/null 2>&1 \
    || die "qemu-system-x86_64 still not on PATH after apt install"
  log "QEMU installed: $(qemu-system-x86_64 --version | head -1)"
fi

# --- 4. Toolchain ------------------------------------------------------------
# shellcheck disable=SC1091
source "$SDP_DIR/qnxsdp-env.sh"
for tool in mkqnximage qcc mkifs; do
  command -v "$tool" >/dev/null 2>&1 || die "$tool not on PATH after sourcing qnxsdp-env.sh"
  log "$tool: $(command -v "$tool")"
done
# dumpifs is a TARGET binary, not a host tool (Gate 0 log: "dumpifs (target)
# -> $SDP_DIR/target/qnx/x86_64/bin/dumpifs") — check the target tree, not PATH.
[[ -x "$SDP_DIR/target/qnx/x86_64/bin/dumpifs" ]] \
  || die "dumpifs missing from target tree $SDP_DIR/target/qnx/x86_64/bin/dumpifs"
log "dumpifs (target): $SDP_DIR/target/qnx/x86_64/bin/dumpifs"
log "qcc -V check (expect a gcc_ntox86_64 line):"
qcc -V 2>&1 | head -5 || true

# --- 5. SSH key ---------------------------------------------------------------
if [[ -f "$HOME/.ssh/id_ed25519.pub" ]]; then
  log "SSH key present: $HOME/.ssh/id_ed25519.pub"
else
  log "generating SSH key (no passphrase — mkqnximage --ssh-ident)..."
  mkdir -p "$HOME/.ssh"
  ssh-keygen -t ed25519 -f "$HOME/.ssh/id_ed25519" -N "" -C "qnx-imagelens"
fi

# --- 6. Stale guest host key --------------------------------------------------
for kh in "$HOME/.ssh/known_hosts" /root/.ssh/known_hosts; do
  if [[ -f "$kh" ]]; then
    ssh-keygen -f "$kh" -R '[localhost]:2222' >/dev/null 2>&1 || true
    log "cleared [localhost]:2222 from $kh (if present)"
  fi
done

log "ENVIRONMENT READY: licence Activated, SDP + QEMU + toolchain + SSH key OK."
