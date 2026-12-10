#!/bin/bash
# QNX ImageLens A13 — C-reader resmgr test (diagnostic only).
# Boots stock IFS, starts mini-resmgr on /dev/imagelens-mini, reads it
# with a tiny C program that prints read() return values verbatim.
set -u
REPO="/home/hatch/workspace/qnx-imagelens"
OUT_RES="$REPO/docs/evidence/resmgr-live"
STOCK_IFS="/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files/gate1-20261205-003940/mkqnximage-out/output/ifs.bin"
DISK="/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files/boot-latency-a13/mkqnximage-regen/out/output/disk-qemu.vmdk"
MINI="/tmp/mini-resmgr-x86_64"
READER="/tmp/reader-x86_64"
KEY="$HOME/.ssh/id_ed25519"
SSH_PORT=2222
LOG="$OUT_RES/reader-diag.log"
mkdir -p "$OUT_RES"
exec > >(tee "$LOG") 2>&1
log() { echo "[$(date -u +%H:%M:%S)] $*"; }
ssh_t() { ssh -i "$KEY" -p "$SSH_PORT" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 root@127.0.0.1 "$@"; }
scp_t() { scp -i "$KEY" -P "$SSH_PORT" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null "$1" root@127.0.0.1:"$2"; }
SERIAL="$OUT_RES/qemu-serial-reader.log"
rm -f "$SERIAL" "$SERIAL.monitor"
qemu-system-x86_64 -m 512 -smp 2 --cpu max -display none -snapshot -serial "file:$SERIAL" \
  -monitor "unix:$SERIAL.monitor,server,nowait" -no-reboot \
  -netdev "user,id=net0,hostfwd=tcp::2222-:22" -device "virtio-net-pci,netdev=net0" \
  -kernel "$STOCK_IFS" -drive "file=$DISK,if=ide,id=drv0" &
QPID=$!
log "QEMU pid $QPID"
trap 'log "killing QEMU $QPID"; kill $QPID 2>/dev/null; wait $QPID 2>/dev/null; rm -f "$SERIAL.monitor"' EXIT
for i in $(seq 1 120); do grep -q "Startup complete" "$SERIAL" 2>/dev/null && break; sleep 1; done
grep -q "Startup complete" "$SERIAL" || { log "FATAL: no boot marker"; exit 1; }
log "boot marker seen; waiting for SSH..."
SSH_UP=0
for i in $(seq 1 40); do if ssh_t 'uname -a' >/dev/null 2>&1; then SSH_UP=1; break; fi; sleep 3; done
[ "$SSH_UP" = "1" ] || { log "FATAL: SSH never came up"; exit 1; }
log "SSH up"
scp_t "$MINI" /tmp/mini-resmgr || { log "FATAL: scp mini failed"; exit 1; }
scp_t "$READER" /tmp/reader || { log "FATAL: scp reader failed"; exit 1; }
log "starting mini-resmgr..."
ssh_t '(/tmp/mini-resmgr </dev/null >/tmp/mini.log 2>&1 & echo $! > /tmp/mini.pid); sleep 2; ls -l /dev/imagelens-mini; cat /tmp/mini.log' | tee "$OUT_RES/reader-start.txt"
log "C reader on /dev/imagelens-mini..."
ssh_t '/tmp/reader /dev/imagelens-mini' | tee "$OUT_RES/reader-out.txt"
log "server log after reads:"
ssh_t 'cat /tmp/mini.log' | tee "$OUT_RES/reader-log.txt"
ssh_t 'kill $(cat /tmp/mini.pid) 2>/dev/null; echo mini-stopped'
if grep -q "HELLO-RESMGR-STATIC" "$OUT_RES/reader-out.txt"; then
  log "READER PASS: C reader got the static string"
  exit 0
else
  log "READER FAIL: C reader got nothing"
  exit 1
fi
