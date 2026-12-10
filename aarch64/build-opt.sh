#!/bin/bash
# build-opt.sh — Gate 2 aarch64 OPTIMIZED image: startup -> IFS -> shim -> boot.
# Same as build.sh but for full-aarch64-opt.build / full-aarch64-opt.ifs / shim-opt.elf.
# The shim linker script places .text immediately AFTER .ifs (no fixed
# 0x40500000) because the full IFS (~10 MB) would overlap a fixed .text.
#   source /home/hatch/qnx800/qnxsdp-env.sh
#   ./build-opt.sh             # build startup + IFS + shim
set -e
cd "$(dirname "$0")"
GATE2="$PWD"
STARTUP_DIR="$GATE2/startup"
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
echo "   startup-qemu-virt: $(stat -c%s "$STARTUP_DIR/startup-qemu-virt") bytes, undefined: $(/home/hatch/qnx800/host/linux/x86_64/usr/bin/aarch64-unknown-nto-qnx8.0.0-nm -u "$STARTUP_DIR/startup-qemu-virt" | wc -l)"

echo "== 2. IFS (mkifs, full) =="
mkifs -v full-aarch64-opt.build full-aarch64-opt.ifs 2>&1 | tail -3
echo "   full-aarch64-opt.ifs: $(stat -c%s full-aarch64-opt.ifs) bytes"

echo "== 3. IFS entry address (startup_vaddr) =="
ENTRY=$(python3 -c "
import struct
d=open('full-aarch64-opt.ifs','rb').read()
off=d.find(b'\xeb\x7e\xff\x00')
assert off>=0, 'startup header not found'
sv,=struct.unpack('<I', d[off+12:off+16])
print(hex(sv))
")
echo "   entry: $ENTRY"

echo "== 4. shim-opt (embeds IFS + DTB; .text follows .ifs) =="
[ -f virt.dtb ] || qemu-system-aarch64 -machine virt -cpu cortex-a57 -m 256 \
    -machine dumpdtb=virt.dtb -display none
cat > shim-opt.s <<EOF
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
    .incbin "full-aarch64-opt.ifs"
    .section .dtb, "a"
    .incbin "virt.dtb"
EOF
cat > shim-opt.ld <<EOF
ENTRY(_start)
SECTIONS {
  . = 0x40200000;
  .ifs : { *(.ifs) }
  .text : { *(.text) }
  . = 0x4f000000;
  .dtb : { *(.dtb) }
}
EOF
"$AS" shim-opt.s -o shim-opt.o && "$LD" -T shim-opt.ld shim-opt.o -o shim-opt.elf
echo "   shim-opt.elf: $(stat -c%s shim-opt.elf) bytes"
echo DONE
