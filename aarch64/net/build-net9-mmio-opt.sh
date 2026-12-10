#!/bin/bash
# build-net9-mmio-opt.sh — A19 (10 Des 2026). Builds the OPTIMIZED
# NET9-MMIO image in this directory: startup -> net9-mmio-opt.ifs ->
# shim-net9-mmio-opt.elf. MMIO-only: the 8 DEAD-SAFE libs (incl. PCI
# modules) are removed; the full image stays available. Outputs are
# build artefacts, NOT committed.
#   source /home/hatch/qnx800/qnxsdp-env.sh
#   ./build-net9-mmio.sh       # build startup + IFS + shim
set -e
cd "$(dirname "$0")"
STARTUP_DIR="$PWD/../startup"
AS=/home/hatch/qnx800/host/linux/x86_64/usr/bin/aarch64-unknown-nto-qnx8.0.0-as
LD=/home/hatch/qnx800/host/linux/x86_64/usr/bin/aarch64-unknown-nto-qnx8.0.0-ld
QCC=qcc

echo "== 1. board startup (relocatable) =="
"$QCC" -Vgcc_ntoaarch64le -c -ffreestanding -fno-stack-protector -O2 -mgeneral-regs-only \
    -Wall -Wextra -o "$STARTUP_DIR/board.o" "$STARTUP_DIR/startup-qemu-virt.c"
"$LD" -r -u _start -o "$STARTUP_DIR/startup-qemu-virt" "$STARTUP_DIR/board.o" \
    /home/hatch/qnx800/target/qnx/aarch64le/usr/lib/libstartup.a \
    /home/hatch/qnx800/target/qnx/aarch64le/usr/lib/libfdt.a \
    /home/hatch/qnx800/target/qnx/aarch64le/usr/lib/libucl.a \
    /home/hatch/qnx800/target/qnx/aarch64le/lib/libc.a
echo "   startup-qemu-virt: $(stat -c%s "$STARTUP_DIR/startup-qemu-virt") bytes"

echo "== 2. IFS (mkifs, net9) =="
mkifs -v net9-mmio-opt.build net9-mmio-opt.ifs 2>&1 | tail -3
echo "   net9-mmio-opt.ifs: $(stat -c%s net9-mmio-opt.ifs) bytes"

echo "== 3. IFS entry address (startup_vaddr) =="
ENTRY=$(python3 -c "
import struct
d=open('net9-mmio-opt.ifs','rb').read()
off=d.find(b'\xeb\x7e\xff\x00')
assert off>=0, 'startup header not found'
sv,=struct.unpack('<I', d[off+12:off+16])
print(hex(sv))
")
echo "   entry: $ENTRY"

echo "== 4. shim-net9-mmio-opt (embeds IFS + DTB; .text follows .ifs) =="
[ -f virt.dtb ] || qemu-system-aarch64 -machine virt -cpu cortex-a57 -m 256 \
    -machine dumpdtb=virt.dtb -display none
cat > shim-net9-mmio-opt.s <<EOF
    .text
    .globl _start
_start:
    mov x0, xzr
    mov x1, xzr
    mov x2, xzr
    mov x3, xzr
    ldr x30, =$ENTRY
    br x30
    .ltorg
    .section .ifs, "a"
    .incbin "net9-mmio-opt.ifs"
    .section .dtb, "a"
    .incbin "virt.dtb"
EOF
cat > shim-net9-mmio-opt.ld <<EOF
ENTRY(_start)
SECTIONS {
  . = 0x40200000;
  .ifs : { *(.ifs) }
  .text : { *(.text) }
  . = 0x4f000000;
  .dtb : { *(.dtb) }
}
EOF
"$AS" shim-net9-mmio-opt.s -o shim-net9-mmio-opt.o && "$LD" -T shim-net9-mmio-opt.ld shim-net9-mmio-opt.o -o shim-net9-mmio-opt.elf
echo "   shim-net9-mmio-opt.elf: $(stat -c%s shim-net9-mmio-opt.elf) bytes"
echo DONE
