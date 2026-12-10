#!/usr/bin/env bash
# Boot-latency + host-RSS measurement — QNX ImageLens ronde A18 Worker D (benchmark trim complex-image).
# Method: same as Round 2 (docs/evidence/boot-latency/run-boot-latency.sh, FIX-A11 §4.2):
# wall-clock launch -> first "Startup complete" line in serial log, poll 50 ms,
# interleaved stock/optimized, kill 2 s after marker, timeout 120 s.
# Differences vs Round 2: complex-image IFS pair + complex disk (disk-qemu.vmdk),
# hostfwd 2222->22 AND 8080->8080 (as in boot-complex.sh), 10 runs per variant.
# QEMU flags otherwise identical: -m 512 -smp 2 --cpu max -display none -no-reboot.
set -u
OUT_DIR="$(cd "$(dirname "$0")" && pwd)"
CI="$OUT_DIR/../complex-image"
STOCK_IFS="$CI/complex.ifs"
OPT_IFS="$CI/optimized-complex.ifs"
DISK="$CI/disk-qemu.vmdk"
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
  if pgrep -f "qemu-system-x86_64" >/dev/null; then
    echo "WARN: stray QEMU still alive before $variant-$idx — killing"
    pkill -f "qemu-system-x86_64"; sleep 2
  fi
  local t0 t1 ms marker rss_hwm rss_now status
  t0=$(date +%s%N)
  "$QEMU" -m 512 -smp 2 --cpu max -display none -serial "file:$log" \
    -monitor "unix:$mon,server,nowait" -no-reboot \
    -netdev "user,id=net0,hostfwd=tcp::2222-:22,hostfwd=tcp::8080-:8080" -device "virtio-net-pci,netdev=net0" \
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
  local logsha boot_class
  logsha=$(sha256sum "$log" | cut -d' ' -f1)
  boot_class="full"
  if grep -q "No system file system" "$log" 2>/dev/null; then boot_class="degraded"; fi
  printf '{"variant":"%s","run":%d,"ms":%s,"status":"%s","marker":"%s","rss_hwm_kb":%s,"rss_kb":%s,"log":"%s","log_sha256":"%s","qemu_pid":%s,"boot_class":"%s","log_lines":%s}\n' \
    "$variant" "$idx" "$ms" "$status" "$marker" "$rss_hwm" "$rss_now" "$(basename "$log")" "$logsha" "$qpid" "$boot_class" "$(wc -l < "$log")" >> "$OUT_DIR/runs.jsonl"
  echo "$variant-$idx: status=$status ms=$ms marker=$marker rss_hwm_kb=$rss_hwm rss_kb=$rss_now boot_class=$boot_class"
}

# Interleave variants to control for host-load drift over the batch.
for i in $(seq 1 "$RUNS_PER_VARIANT"); do
  run_one stock "$STOCK_IFS" "$i"
  run_one optimized "$OPT_IFS" "$i"
done
echo "DONE. $(wc -l < "$OUT_DIR/runs.jsonl") runs recorded."
