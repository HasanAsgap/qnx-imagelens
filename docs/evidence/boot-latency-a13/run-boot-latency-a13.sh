#!/usr/bin/env bash
# Boot-latency measurement — QNX ImageLens ronde A13 tugas #5a (10-boot re-run).
# Method: FIX-A11-20261210.md §4.2 (3x in A11 design) — this task: 10x per variant.
# A13 change vs A12: QEMU -snapshot (disk immutable) so every boot sees the
# pristine disk — the A12 batch degraded in runs 14-20 (mount failures) after
# repeated SIGTERM kills mutated the shared disk image.
# Marker: line "Startup complete" in the serial log (NOT bare "^#" — the old
# serial logs contain "# Path=0 - Intel 82371SB" from devb BEFORE boot completes,
# so a "^#" match would false-trigger early).
# Flags identical for both variants except -kernel (Gate 1 command).
set -u
OUT_DIR="$(cd "$(dirname "$0")" && pwd)"
STOCK_IFS="/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files/gate1-20261205-003940/mkqnximage-out/output/ifs.bin"
OPT_IFS="/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files/fix-a8/optimized-9lib.ifs"
DISK="/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files/boot-latency-a13/mkqnximage-regen/out/output/disk-qemu.vmdk"
QEMU="qemu-system-x86_64"
RUNS_PER_VARIANT="${1:-10}"
TIMEOUT_S=120

echo "stock sha256: $(sha256sum "$STOCK_IFS" | cut -d' ' -f1) size $(stat -c%s "$STOCK_IFS")"
echo "opt   sha256: $(sha256sum "$OPT_IFS" | cut -d' ' -f1) size $(stat -c%s "$OPT_IFS")"
echo "disk: $DISK size $(stat -c%s "$DISK")"
echo "qemu: $($QEMU --version | head -1) @ $(command -v $QEMU)"
: > "$OUT_DIR/runs.jsonl"

run_one() {
  local variant="$1" ifs="$2" idx="$3"
  local log="$OUT_DIR/${variant}-$(printf '%02d' "$idx").log"
  local mon="${log}.monitor"
  rm -f "$log" "$mon"
  # make sure no stray QEMU from a previous run is alive
  if pgrep -f "qemu-system-x86_64" >/dev/null; then
    echo "WARN: stray QEMU still alive before $variant-$idx — killing"
    pkill -f "qemu-system-x86_64"; sleep 2
  fi
  local t0 t1 ms marker rss_hwm rss_now status
  t0=$(date +%s%N)
  "$QEMU" -m 512 -smp 2 --cpu max -display none -snapshot -serial "file:$log" \
    -monitor "unix:$mon,server,nowait" -no-reboot \
    -netdev "user,id=net0,hostfwd=tcp::2222-:22" -device "virtio-net-pci,netdev=net0" \
    -kernel "$ifs" -drive "file=$DISK,if=ide,id=drv0" &
  local qpid=$!
  marker="none"; status="timeout"; ms=-1; rss_hwm=-1; rss_now=-1
  local deadline=$(( $(date +%s) + TIMEOUT_S ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if [ -f "$log" ] && grep -q "Startup complete" "$log" 2>/dev/null; then
      t1=$(date +%s%N)
      ms=$(( (t1 - t0) / 1000000 ))
      marker="Startup complete"; status="ok"
      if [ -r "/proc/$qpid/status" ]; then
        rss_hwm=$(awk '/VmHWM/{print $2}' "/proc/$qpid/status")
        rss_now=$(awk '/VmRSS/{print $2}' "/proc/$qpid/status")
      fi
      break
    fi
    if ! kill -0 "$qpid" 2>/dev/null; then
      t1=$(date +%s%N); ms=$(( (t1 - t0) / 1000000 ))
      marker="qemu-exited-early"; status="qemu-exited-early"
      break
    fi
    sleep 0.05
  done
  if [ "$status" = "timeout" ]; then
    t1=$(date +%s%N); ms=$(( (t1 - t0) / 1000000 ))
    if [ -r "/proc/$qpid/status" ]; then
      rss_hwm=$(awk '/VmHWM/{print $2}' "/proc/$qpid/status")
    fi
  fi
  sleep 2
  kill "$qpid" 2>/dev/null; wait "$qpid" 2>/dev/null
  rm -f "$mon"
  local logsha
  logsha=$(sha256sum "$log" | cut -d' ' -f1)
  printf '{"variant":"%s","run":%d,"ms":%s,"status":"%s","marker":"%s","rss_hwm_kb":%s,"rss_kb":%s,"log":"%s","log_sha256":"%s","qemu_pid":%s}\n' \
    "$variant" "$idx" "$ms" "$status" "$marker" "$rss_hwm" "$rss_now" "$(basename "$log")" "$logsha" "$qpid" >> "$OUT_DIR/runs.jsonl"
  echo "$variant-$idx: status=$status ms=$ms marker=$marker rss_hwm_kb=$rss_hwm rss_kb=$rss_now"
}

# Interleave variants to control for host-load drift over the batch.
for i in $(seq 1 "$RUNS_PER_VARIANT"); do
  run_one stock "$STOCK_IFS" "$i"
  run_one optimized "$OPT_IFS" "$i"
done
echo "DONE. $(wc -l < "$OUT_DIR/runs.jsonl") runs recorded."
