#!/bin/bash
# QNX ImageLens A13 — MINIMAL resmgr --serve diagnostic (no snapshots).
# Boots stock IFS once, starts --serve, reads /dev/imagelens with dd + cat,
# prints the server debug log. Exits 0 only if a read returns valid JSON.
set -u
REPO="/home/hatch/workspace/qnx-imagelens"
OUT_RES="$REPO/docs/evidence/resmgr-live"
STOCK_IFS="/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files/gate1-20261205-003940/mkqnximage-out/output/ifs.bin"
DISK="/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files/boot-latency-a13/mkqnximage-regen/out/output/disk-qemu.vmdk"
COLLECTOR="/tmp/imagelens-collector-x86_64"
KEY="$HOME/.ssh/id_ed25519"
SSH_PORT=2222
LOG="$OUT_RES/serve-diag.log"
mkdir -p "$OUT_RES"
exec > >(tee "$LOG") 2>&1
log() { echo "[$(date -u +%H:%M:%S)] $*"; }
ssh_t() { ssh -i "$KEY" -p "$SSH_PORT" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 root@127.0.0.1 "$@"; }
scp_t() { scp -i "$KEY" -P "$SSH_PORT" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null "$1" root@127.0.0.1:"$2"; }

log "collector: $(ls -l "$COLLECTOR" | awk '{print $5}') bytes"
SERIAL="$OUT_RES/qemu-serial-diag.log"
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
scp_t "$COLLECTOR" /tmp/imagelens-collector || { log "FATAL: scp failed"; exit 1; }
ssh_t 'chmod +x /tmp/imagelens-collector' || { log "FATAL: chmod failed"; exit 1; }
log "starting --serve..."
ssh_t '(/tmp/imagelens-collector --serve </dev/null >/tmp/serve.log 2>&1 & echo $! > /tmp/serve.pid); sleep 2; ls -l /dev/imagelens; cat /tmp/serve.log' | tee "$OUT_RES/serve-diag-start.txt"
log "dd read (bs=1024 count=4)..."
ssh_t 'dd if=/dev/imagelens of=/tmp/read-dd.bin bs=1024 count=4 2>/tmp/dd.err; echo dd-exit: $?; ls -l /tmp/read-dd.bin; cat /tmp/dd.err' | tee "$OUT_RES/serve-diag-dd.txt"
log "cat read..."
ssh_t 'cat /dev/imagelens' > "$OUT_RES/dev-imagelens-diag.json" 2> "$OUT_RES/dev-imagelens-diag.err"
log "cat exit: $? bytes: $(stat -c%s "$OUT_RES/dev-imagelens-diag.json")"
log "server log after reads:"
ssh_t 'cat /tmp/serve.log' | tee "$OUT_RES/serve-diag-log.txt"
ssh_t 'kill $(cat /tmp/serve.pid) 2>/dev/null; echo serve-stopped' | tee "$OUT_RES/serve-diag-stop.txt"
if python3 -c "import json; d=json.load(open('$OUT_RES/dev-imagelens-diag.json')); print('cat JSON procs:', len(d.get('processes', []))); assert d.get('processes')"; then
  log "DIAG PASS: cat read returned valid snapshot JSON"
  exit 0
else
  log "DIAG FAIL: cat read empty/invalid"
  exit 1
fi
