#!/bin/bash
# QNX ImageLens ronde A13 — interactive QEMU session: resmgr --serve live
# (tugas #4) + merge proof with two real workloads (tugas #5b).
#
# Boots the STOCK x86_64 IFS once (regen pristine disk, -snapshot so the
# base disk stays clean), then over SSH:
#   1. snapshot A — idle boot (--once)
#   2. snapshot B — boot + slog2info running in a loop (--once)
#   3. resmgr --serve live: start the server, read /dev/imagelens twice
#
# Evidence lands in docs/evidence/resmgr-live/ and docs/evidence/merge-a13/.
set -u
REPO="/home/hatch/workspace/qnx-imagelens"
OUT_RES="$REPO/docs/evidence/resmgr-live"
OUT_MERGE="$REPO/docs/evidence/merge-a13"
STOCK_IFS="/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files/gate1-20261205-003940/mkqnximage-out/output/ifs.bin"
DISK="/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files/boot-latency-a13/mkqnximage-regen/out/output/disk-qemu.vmdk"
COLLECTOR="/tmp/imagelens-collector-x86_64"
KEY="$HOME/.ssh/id_ed25519"
SSH_PORT=2222
LOG="$REPO/docs/evidence/resmgr-live/session-a13.log"
mkdir -p "$OUT_RES" "$OUT_MERGE"
exec > >(tee "$LOG") 2>&1

log() { echo "[$(date -u +%H:%M:%S)] $*"; }

ssh_t() { ssh -i "$KEY" -p "$SSH_PORT" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 root@127.0.0.1 "$@"; }
scp_t() { scp -i "$KEY" -P "$SSH_PORT" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null "$1" root@127.0.0.1:"$2"; }
scp_f() { scp -i "$KEY" -P "$SSH_PORT" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null root@127.0.0.1:"$1" "$2"; }

log "stock IFS sha256: $(sha256sum "$STOCK_IFS" | cut -d' ' -f1)"
log "collector: $(ls -l "$COLLECTOR" | awk '{print $5}') bytes"
log "booting QEMU (stock IFS + regen disk, -snapshot)..."
SERIAL="$OUT_RES/qemu-serial-a13.log"
rm -f "$SERIAL" "$SERIAL.monitor"
qemu-system-x86_64 -m 512 -smp 2 --cpu max -display none -snapshot -serial "file:$SERIAL" \
  -monitor "unix:$SERIAL.monitor,server,nowait" -no-reboot \
  -netdev "user,id=net0,hostfwd=tcp::2222-:22" -device "virtio-net-pci,netdev=net0" \
  -kernel "$STOCK_IFS" -drive "file=$DISK,if=ide,id=drv0" &
QPID=$!
log "QEMU pid $QPID"
trap 'log "killing QEMU $QPID"; kill $QPID 2>/dev/null; wait $QPID 2>/dev/null; rm -f "$SERIAL.monitor"' EXIT

# Wait for the boot marker (max 120 s).
for i in $(seq 1 120); do
  grep -q "Startup complete" "$SERIAL" 2>/dev/null && break
  sleep 1
done
grep -q "Startup complete" "$SERIAL" || { log "FATAL: no Startup complete marker"; exit 1; }
log "boot marker seen; waiting for SSH..."
SSH_UP=0
for i in $(seq 1 40); do
  if ssh_t 'uname -a' > "$OUT_RES/uname.txt" 2>/dev/null; then SSH_UP=1; break; fi
  sleep 3
done
[ "$SSH_UP" = "1" ] || { log "FATAL: SSH never came up"; exit 1; }
log "SSH up: $(cat "$OUT_RES/uname.txt")"
ssh_t 'pidin | wc -l; ls -l /dev/imagelens 2>&1; which slog2info; ls -l /tmp/imagelens-collector 2>&1' | tee "$OUT_RES/target-preflight.txt"

log "copying collector to target..."
scp_t "$COLLECTOR" /tmp/imagelens-collector || { log "FATAL: scp collector failed"; exit 1; }
ssh_t 'chmod +x /tmp/imagelens-collector && /tmp/imagelens-collector --help' | tee "$OUT_RES/collector-help.txt"

# --- Snapshot A: idle boot ---
log "snapshot A (idle boot)..."
ssh_t '/tmp/imagelens-collector --once --out /tmp/snap-idle.json' 2>&1 | tee "$OUT_RES/snap-idle-run.txt"
scp_f /tmp/snap-idle.json "$OUT_MERGE/snapshot-a13-idle.json" || { log "FATAL: scp snapshot A failed"; exit 1; }

# --- Snapshot B: boot + slog2info live ---
log "snapshot B (slog2info -W wait mode — long-lived)..."
# slog2info -W listens for new prints until killed: a STABLE long-lived
# process mapping libslog2parse.so.1. (A tight re-run loop loses the
# race: the collector scans /proc sequentially over ~10 s, so a
# 3 s-lived slog2info instance is dead before its turn — attempts 1-3
# of runs 2 and 3 all missed for exactly this reason.)
ssh_t "nohup slog2info -W >/dev/null 2>&1 </dev/null & echo \$! > /tmp/slogwait.pid; echo wait-started" | tee "$OUT_RES/slog2info-loops.txt"
sleep 2
ssh_t 'pidin | grep slog2info | head -3' | tee "$OUT_RES/slogwait-check.txt"
for attempt in 1 2 3; do
  ssh_t '/tmp/imagelens-collector --once --out /tmp/snap-slog2info.json' 2>&1 | tee "$OUT_RES/snap-slog2info-run-attempt$attempt.txt"
  scp_f /tmp/snap-slog2info.json "$OUT_MERGE/snapshot-a13-slog2info.json"
  if python3 -c "
import json,sys
d = json.load(open('$OUT_MERGE/snapshot-a13-slog2info.json'))
hit = [p for p in d['processes'] if 'slog2info' in p.get('exe','')]
mapped = any('libslog2parse' in str(o) for p in d['processes'] for o in p.get('maps',[]))
print('slog2info procs:', len(hit), '| libslog2parse mapped:', mapped)
sys.exit(0 if (hit and mapped) else 1)
"; then log "snapshot B captured slog2info + libslog2parse (attempt $attempt)"; break; fi
  log "snapshot B attempt $attempt missed live slog2info — retrying"
done
ssh_t 'kill $(cat /tmp/slogwait.pid) 2>/dev/null; echo wait-killed'

# --- resmgr --serve live ---
log "starting collector --serve..."
ssh_t '(/tmp/imagelens-collector --serve </dev/null >/tmp/serve.log 2>&1 & echo $! > /tmp/serve.pid) ; sleep 2; ls -l /dev/imagelens; echo serve-pid: $(cat /tmp/serve.pid); cat /tmp/serve.log' | tee "$OUT_RES/serve-start.txt"
log "dd diagnostic read (1024-byte chunks)..."
ssh_t 'dd if=/dev/imagelens of=/tmp/read-dd.bin bs=1024 count=4 2>/tmp/dd.err; echo dd-exit: $?; ls -l /tmp/read-dd.bin; cat /tmp/dd.err' | tee "$OUT_RES/serve-dd.txt"
scp_f /tmp/read-dd.bin "$OUT_RES/dev-imagelens-dd.bin" 2>/dev/null || true
log "reading /dev/imagelens (read 1)..."
ssh_t 'cat /dev/imagelens' > "$OUT_RES/dev-imagelens-read1.json" 2> "$OUT_RES/dev-imagelens-read1.err"
log "read 1 exit: $? bytes: $(stat -c%s "$OUT_RES/dev-imagelens-read1.json")"
sleep 2
log "reading /dev/imagelens (read 2 — freshness check)..."
ssh_t 'cat /dev/imagelens' > "$OUT_RES/dev-imagelens-read2.json" 2> "$OUT_RES/dev-imagelens-read2.err"
log "read 2 exit: $? bytes: $(stat -c%s "$OUT_RES/dev-imagelens-read2.json")"
ssh_t 'cat /tmp/serve.log; kill $(cat /tmp/serve.pid) 2>/dev/null; echo serve-stopped' | tee "$OUT_RES/serve-stop.txt"
scp_f /tmp/serve.log "$OUT_RES/serve.log" 2>/dev/null || true

log "session done — verifying evidence on host..."
python3 - "$OUT_RES" "$OUT_MERGE" <<'PYEOF'
import json, sys
res, merge = sys.argv[1], sys.argv[2]
ok = True
for f in [f"{res}/dev-imagelens-read1.json", f"{res}/dev-imagelens-read2.json"]:
    d = json.load(open(f))
    print(f.split('/')[-1], "-> procs:", len(d.get('processes', [])), "target:", d.get('target'), "synthetic:", d.get('synthetic'))
    if not d.get('processes'):
        print("FAIL: empty snapshot in", f); ok = False
for f in [f"{merge}/snapshot-a13-idle.json", f"{merge}/snapshot-a13-slog2info.json"]:
    d = json.load(open(f))
    print(f.split('/')[-1], "-> procs:", len(d.get('processes', [])), "maps:", sum(len(p.get('maps', [])) for p in d.get('processes', [])))
sys.exit(0 if ok else 1)
PYEOF
[ $? -eq 0 ] || { log "FATAL: resmgr read verification failed (empty/invalid snapshot)"; exit 1; }
(cd "$OUT_RES" && sha256sum dev-imagelens-read1.json dev-imagelens-read2.json serve.log qemu-serial-a13.log > SHA256SUMS)
(cd "$OUT_MERGE" && sha256sum diff-merged-9lib-second.json diff-single-9lib.json diff-single-second.json snapshot-a13-idle.json snapshot-a13-slog2info.json > SHA256SUMS)
log "ALL DONE"
