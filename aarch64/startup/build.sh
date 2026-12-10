#!/bin/bash
# build.sh — Gate 2 aarch64: startup (from scratch) -> IFS -> shim -> boot.
# Rebuilds the shim after any IFS change (entry address comes from the IFS
# startup header). Run from aarch64/ (repo).
#   source /home/hatch/qnx800/qnxsdp-env.sh
#   ./build.sh            # build startup + IFS + shim
#   ./build.sh boot       # also boot under QEMU (TCG), serial on stdio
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
echo "   startup-qemu-virt: $(stat -c%s "$STARTUP_DIR/startup-qemu-virt") bytes, undefined: $("$LD" --version >/dev/null 2>&1; /home/hatch/qnx800/host/linux/x86_64/usr/bin/aarch64-unknown-nto-qnx8.0.0-nm -u "$STARTUP_DIR/startup-qemu-virt" | wc -l)"

echo "== 2. IFS (mkifs) =="
mkifs -v minimal.build minimal.ifs 2>&1 | tail -3
echo "   minimal.ifs: $(stat -c%s minimal.ifs) bytes"

echo "== 3. IFS entry address (startup_vaddr) =="
ENTRY=$(python3 -c "
import struct
d=open('minimal.ifs','rb').read()
# find startup header signature
off=d.find(b'\xeb\x7e\xff\x00')
assert off>=0, 'startup header not found'
sv,=struct.unpack('<I', d[off+12:off+16])
print(hex(sv))
")
echo "   entry: $ENTRY"

echo "== 4. shim (embeds IFS + DTB) =="
[ -f virt.dtb ] || qemu-system-aarch64 -machine virt -cpu cortex-a57 -m 256 \
    -machine dumpdtb=virt.dtb -display none
cat > shim.s <<EOF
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
    .incbin "minimal.ifs"
    .section .dtb, "a"
    .incbin "virt.dtb"
EOF
cat > shim.ld <<EOF
ENTRY(_start)
SECTIONS {
  . = 0x40200000;
  .ifs : { *(.ifs) }
  . = 0x40500000;
  .text : { *(.text) }
  . = 0x4f000000;
  .dtb : { *(.dtb) }
}
EOF
"$AS" shim.s -o shim.o && "$LD" -T shim.ld shim.o -o shim.elf
echo "   shim.elf: $(stat -c%s shim.elf) bytes"

if [ "$1" = "boot" ]; then
    echo "== 5. boot (QEMU TCG, 30 s timeout, serial stdio) =="
    timeout 30 qemu-system-aarch64 -machine virt -cpu cortex-a57 -m 256 \
        -kernel shim.elf -serial stdio -display none 2>&1 | tee boot-minimal.log
    echo "QEMU exit: $?"
fi
echo DONE
