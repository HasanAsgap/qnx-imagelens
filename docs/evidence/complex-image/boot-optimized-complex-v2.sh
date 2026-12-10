#!/usr/bin/env bash
# Boot the A15 complex image in QEMU (TCG). Leaves QEMU running; kill by PID file.
set -u
E="$(cd "$(dirname "$0")" && pwd)"
LOG="$E/boot-optimized-complex-v2.log"
PIDF="$E/boot-optimized-complex-v2.qemu.pid"
: > "$LOG"
qemu-system-x86_64 -m 512 -smp 2 --cpu max -display none \
  -serial "file:$LOG" -monitor "unix:$LOG.monitor,server,nowait" -no-reboot \
  -netdev "user,id=net0,hostfwd=tcp::2222-:22,hostfwd=tcp::8080-:8080" \
  -device virtio-net-pci,netdev=net0 \
  -kernel "$E/optimized-complex-v2.ifs" \
  -drive "file=$E/disk-qemu.vmdk,if=ide,id=drv0" &
echo $! > "$PIDF"
echo "QEMU PID $(cat "$PIDF") log $LOG"
