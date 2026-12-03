#!/usr/bin/env bash
# qemu-boot.sh — manual QEMU launcher for a QNX 8.0 image built by mkqnximage.
#
# Usage:
#   bash qemu-boot.sh <build-dir> <serial-log-path> [timeout-seconds]
#
# - Headless: -display none, serial console to the given log file.
# - Reduced resources for this VM: -m 512 -smp 2, pure TCG (no /dev/kvm here).
# - Waits for the QNX boot banner in the serial log (default timeout 600 s).
# - Exits 0 when the banner appears, 1 on timeout / QEMU failure.
# - The QEMU process is left running in the background (its PID is printed and
#   saved next to the log) so the caller can SSH into it; kill it with the
#   recorded PID when done.
#
# Image discovery: mkqnximage's output layout varies by SDP version. This script
# looks for the usual suspects (an IFS/kernel file and a disk image) under the
# build dir. If it cannot find them, it prints the build-dir tree and exits 1 —
# inspect the layout against `mkqnximage --help` / the SDP docs and adjust.
set -euo pipefail

BUILD_DIR="${1:?usage: qemu-boot.sh <build-dir> <serial-log-path> [timeout-seconds]}"
SERIAL_LOG="${2:?usage: qemu-boot.sh <build-dir> <serial-log-path> [timeout-seconds]}"
TIMEOUT="${3:-600}"
PID_FILE="${SERIAL_LOG%.log}.qemu.pid"

echo "=== qemu-boot.sh ==="
echo "Build dir : $BUILD_DIR"
echo "Serial log: $SERIAL_LOG"
echo "Timeout   : ${TIMEOUT}s (TCG is slow; a minimal image takes minutes)"
[ -d "$BUILD_DIR" ] || { echo "FAIL: build dir not found: $BUILD_DIR"; exit 1; }
: > "$SERIAL_LOG"

# --- discover the bootable artifacts ---------------------------------------
# Typical mkqnximage outputs (names vary by SDP version):
#   - a kernel/IFS file (often *.ifs, or named "ifs" / "qnx-ifs" under output/)
#   - a disk image (often *.img / *.qcow2 / "disk-qemu" under output/)
KERNEL=$(find "$BUILD_DIR" -type f \( -name "*.ifs" -o -name "ifs" -o -name "ifs-*" -o -name "qnx-ifs*" -o -name "ifs.bin" \) 2>/dev/null | head -1 || true)
# Disk: official runimage uses the .vmdk descriptor with if=ide (devb-eide in
# the IFS can only see IDE disks; there is NO devb-virtio-blk in SDP 8.0, so
# if=virtio + q35 never boots). Fall back to the raw disk if no .vmdk exists.
VMDK=$(find "$BUILD_DIR" -type f -name "disk-qemu.vmdk" 2>/dev/null | head -1 || true)
DISK=$(find "$BUILD_DIR" -type f \( -name "*.img" -o -name "*.qcow2" -o -name "disk-qemu" \) 2>/dev/null | head -1 || true)
echo "Kernel/IFS: ${KERNEL:-<not found>}"
if [ -n "$VMDK" ]; then
  echo "Disk      : $VMDK (vmdk, if=ide)"
  DISK_ARG=(-drive "file=$VMDK,if=ide,id=drv0")
elif [ -n "$DISK" ]; then
  # Disk format: qcow2 magic is "QFI\xfb"; mkqnximage's disk-qemu is a raw MBR
  # disk (DOS/MBR boot sector) — detect instead of assuming qcow2.
  DISK_FMT="raw"
  if [ "$(head -c 4 "$DISK" | od -An -tx1 | tr -d ' \n')" = "514649fb" ]; then
    DISK_FMT="qcow2"
  fi
  echo "Disk      : $DISK (fmt=$DISK_FMT, if=ide)"
  DISK_ARG=(-drive "file=$DISK,format=$DISK_FMT,if=ide,id=drv0")
else
  echo "Disk      : <not found>"
  DISK_ARG=()
fi

if [ -z "$KERNEL" ] && [ -z "$VMDK" ] && [ -z "$DISK" ]; then
  echo "FAIL: no bootable image found under $BUILD_DIR. Tree:"
  find "$BUILD_DIR" -maxdepth 4 | head -60
  exit 1
fi

# --- launch QEMU ------------------------------------------------------------
# Machine/CPU follow the official mkqnximage qemu/runimage: default pc machine
# (NOT q35) + --cpu max under TCG. Network is user-mode + hostfwd 2222->22
# (official uses a bridge, which this VM does not have).
# NIC MUST be virtio-net-pci: the image's start_net.sh brings up vtnet0
# (virtio-net). The default -nic user gives e1000, which the guest has no
# driver/interface for ("ifconfig: interface vtnet0 does not exist").
QEMU_ARGS=(-m 512 -smp 2 --cpu max -display none -serial "file:$SERIAL_LOG"
  -monitor "unix:$SERIAL_LOG.monitor,server,nowait" -no-reboot
  -netdev "user,id=net0,hostfwd=tcp::2222-:22" -device "virtio-net-pci,netdev=net0")
if [ -n "$KERNEL" ]; then QEMU_ARGS+=(-kernel "$KERNEL"); fi
QEMU_ARGS+=("${DISK_ARG[@]}")
# NOTE: the -drive format above assumes qcow2; if the disk is a raw image, the
# boot will fail fast with a clear QEMU error — adjust the format and re-run.
# If the image is meant to be booted via mkqnximage's own launcher instead,
# prefer `mkqnximage --run` (it knows the exact invocation for its output).

echo "QEMU cmd: qemu-system-x86_64 ${QEMU_ARGS[*]}"
qemu-system-x86_64 "${QEMU_ARGS[@]}" &
QEMU_PID=$!
echo "$QEMU_PID" > "$PID_FILE"
echo "QEMU PID $QEMU_PID (saved to $PID_FILE). Waiting for boot banner..."

# --- wait for the boot banner ------------------------------------------------
ELAPSED=0
while [ "$ELAPSED" -lt "$TIMEOUT" ]; do
  if grep -qi "QNX.*8\.0" "$SERIAL_LOG" 2>/dev/null; then
    echo "Boot banner found after ${ELAPSED}s."
    grep -i "QNX.*8\.0" "$SERIAL_LOG" | head -3
    echo "QEMU still running as PID $QEMU_PID — SSH should follow (commonly localhost:2222)."
    exit 0
  fi
  if ! kill -0 "$QEMU_PID" 2>/dev/null; then
    echo "FAIL: QEMU exited early (PID $QEMU_PID gone). Last 30 lines of serial log:"
    tail -30 "$SERIAL_LOG"
    exit 1
  fi
  sleep 10
  ELAPSED=$((ELAPSED + 10))
done

echo "FAIL: no QNX 8.0 boot banner within ${TIMEOUT}s. Last 40 lines of serial log:"
tail -40 "$SERIAL_LOG"
echo "QEMU PID $QEMU_PID still running — inspect manually, then kill it."
exit 1
