#!/bin/bash
# run-net9-mmio-opt.sh — A19 (10 Des 2026). Boots shim-net9-mmio-opt.elf under QEMU TCG
# (same machine/cpu/mem as Gate 2/A16: virt, cortex-a57, 256 MB, serial
# stdio). MMIO networking needs the virtio-net-device (F4 probe):
#   EXTRA_QEMU_ARGS='-netdev user,id=n0 -device virtio-net-device,netdev=n0' \
#     ./run-net9-mmio-opt.sh <logfile> [timeout-secs]
# Usage: ./run-net9-mmio-opt.sh <logfile> [timeout-secs] ; log goes to <logfile>.
set -e
LOG="$1"
TO="${2:-150}"
EXTRA="${EXTRA_QEMU_ARGS:-}"
cd "$(dirname "$0")"
# shellcheck disable=SC2086
timeout "$TO" qemu-system-aarch64 -machine virt -cpu cortex-a57 -m 256 \
    -kernel shim-net9-mmio-opt.elf -serial stdio -display none $EXTRA > "$LOG" 2>&1 || true
echo "boot done, log: $LOG ($(stat -c%s "$LOG") bytes)"
