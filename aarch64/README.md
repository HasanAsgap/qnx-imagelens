# aarch64 validation (QNX ImageLens)

End-to-end validation of ImageLens on a second architecture: QNX 8.0 aarch64le on QEMU `virt`. Completed 10 Dec 2026 (boot, snapshot, diff, optimize, re-boot, re-diff 0).

## Why

The x86_64 validation covered only one stock image on one architecture,
with no embedded workload proven. This is the direct answer: the same
collector + the same static-vs-runtime method, on aarch64, with a live
runtime snapshot.

## What was built

`mkqnximage --type=qemu --arch=aarch64le` cannot run on this SDP: the
`startup-qemu-virt` board startup is missing from the SDP install (and
`devb-virtio` with it). Instead of waiting for a myQNX download, this
validation wrote the board startup from scratch (`startup/startup-qemu-virt.c`,
~850 lines, from `libstartup.a` + `sys/startup.h`): FDT scan, GICv2,
PL011 debug callout, generic timer, MMU, syspage finalisation, IFS
asinfo registration — seven fixes (FIX 1–7) from a silent hang to a
booting kernel with a ksh prompt.

## Measured results (live, 10 Dec 2026)

| | Minimal image | Full stock image | Optimized image |
|---|---|---|---|
| IFS (mkifs, measured) | 2,424,900 B | 9,588,804 B | **3,760,196 B** |
| Processes in snapshot | 3 | 5 | 5 |
| Snapshot errors | 0 | 0 | 0 |
| Libs in image | — | 25 | 10 |
| Live libs | — | 7 | 7 |
| Dead libs | — | 18 / 7,215,768 B (75.25%) | 3 latent only |
| Saving vs full | — | — | **5,828,608 B (60.79%)** |

- Dead set (18, 7,215,768 B): cam-disk.so, fs-dos.so, fs-qnx6.so,
  fs-qtd.so, io-blk.so, libcam.so.2, libcrypto.so.3 (5,000,216 B),
  libjail.so.1, libjson.so.1, libm.so.3, libpci.so.3.0,
  libqcrypto.so.1.0, libregex.so.1, libslog2parse.so.1,
  libslog2shim.so.1, libsocket.so.4, libz.so.2, qcrypto-openssl-3.so.
- DT_NEEDED safety check: 15 libs safe to remove (6,766,016 B);
  3 latent kept (libm.so.3, libz.so.2, libslog2parse.so.1 — needed by
  toybox/slog2info on demand; 449,752 B).
- Re-boot of the optimized image: clean — kernel banner, devc-serpl011
  + slogger2 + fsevmgr running, collector 5 processes / 0 errors, ksh
  prompt, no ELIBACC / "Unable to start".
- Re-diff: the only not-loaded libs are exactly the 3 latent ones.
  0 unexpected dead, 0 missing libs. (The aarch64 equivalent of the
  x86_64 re-diff-0 check.)
- Cross-architecture consistency: fs-dos.so, fs-qtd.so, libjson.so.1,
  libjail.so.1, libslog2shim.so.1, libslog2parse.so.1 and the libpci
  family are dead on BOTH x86_64 and aarch64.

## Honest limits (read before quoting the numbers)

- **Diskless + no network.** This image has no devb-virtio and no
  io-sock, so the whole disk stack (~1.09 MB), network stack
  (libsocket.so.4, 329,168 B) and crypto stack (libcrypto.so.3,
  5,000,216 B + libqcrypto + qcrypto-openssl-3) are genuinely unused
  *in this configuration*. 75.25% dead / 60.79% saved are honest
  measurements of this diskless configuration — NOT a claim that a
  full production image saves 75%.
- **Generic timer: FIXED (10 Dec 2026).** `sleep` and
  `mount /dev/shmem` used to hang the boot script. Root cause was
  twofold: the GIC CPU interface was never enabled (startup now
  writes GICC_PMR=0xf0, GICC_CTLR=EnableGrp0 after gic_v2_init),
  and the tick IRQ is 27 — the virtual timer (proved by gdb:
  CNTV armed+asserting, only IRQ 27 pending in the distributor).
  The startup script now self-tests it: `sleep 2` returns and the
  `mount -uo noexec /dev/shmem` completes on every boot.
- **Static analysis alone is not a dead set.** The static candidate
  list (12 files / 1,574,104 B) wrongly includes the runtime linker
  ldqnx-64.so.2 and dlopen-loaded filesystem drivers. Only the live
  diff above counts as dead.
- Network stack (io-sock/vtnet + sshd) and a second aarch64 image are
  still to come.

## Reproduce

Prerequisites: QNX SDP 8.0, `qemu-system-aarch64` 8.2.2,
`qcc -Vgcc_ntoaarch64le`. Paths assume the SDP installed at `~/qnx800`
(adjust `QCC`/`AS`/`LD` in the scripts if yours differs).

```bash
source ~/qnx800/qnxsdp-env.sh
cd aarch64

# 1. Cross-compile the collector for aarch64le into this directory
#    (0 warnings; ELF 64-bit LSB ARM aarch64, 23,632 B in this run)
qcc -Vgcc_ntoaarch64le -O2 -Wall -Wextra -o imagelens-collector \
  ../src/collector/collector.c ../src/collector/main.c \
  ../src/collector/resmgr.c

# 2. Minimal image: startup + IFS + shim, then boot (30 s, serial stdio)
./startup/build.sh boot

# 3. Full stock image + optimized image
./build-full.sh
./build-opt.sh
# Boot them under QEMU the same way (see startup/build.sh step 5 for the
# qemu-system-aarch64 command line). The boot script runs the collector,
# so the snapshot lands in the serial log.

# 4. Reproduce the diffs from the committed evidence (no SDP needed):
#    stage the ELF dir first (as in the original run):
#    python3 ../tools/stage-elf-dir.py <parse-json> <elf-flat-dir> <mkqnximage-out>
node ../dist/src/cli.js diff full-aarch64.build \
  --runtime ../docs/evidence/aarch64/snapshot-aarch64-full2.json \
  --elf-dir <elf-flat-aarch64> --image-bytes 9588804
# -> Dead weight: 18 shared object(s), saving 7215768 bytes (75.3%)
node ../dist/src/cli.js diff full-aarch64-opt.build \
  --runtime ../docs/evidence/aarch64/snapshot-aarch64-opt.json \
  --elf-dir <elf-flat-aarch64> --image-bytes 3760196
# -> Dead weight: 3 shared object(s), saving 449752 bytes
#    (exactly the 3 latent libs — the re-diff 0 of this validation)
```

Evidence (verbatim tool output): `docs/evidence/aarch64/` — boot logs,
snapshots and diffs. `.ifs` binaries are NOT stored: reproducible with
`mkifs` from the `.build` files above.

Note: `startup-qemu-virt.c` compiles with `-Warray-bounds` warnings on
the deliberate `lsp` pointer arithmetic (accessing syspage section
entries by offset). These are known; the booted image proves the
accesses correct.

## Files

| File | What it is |
|---|---|
| `startup/startup-qemu-virt.c` | Board startup for QEMU virt, from scratch (~850 lines). |
| `startup/build.sh` | Build startup + minimal IFS + shim; optional `boot`. |
| `minimal.build` | Minimal RAM-only image (kernel + serial + ksh + collector). |
| `full-aarch64.build` | Full stock image (25 libs) for the live diff. |
| `full-aarch64-opt.build` | Full image minus the 15 safe libs. |
| `build-full.sh`, `build-opt.sh` | Build the full / optimized IFS + shim. |
| `aarch64.build` | Stock mkqnximage-generated buildfile (reference; its `[-autolink]` section is the source of the full image's library set). |

## Path adaptation note

The buildfiles in this directory were adapted from the working copy to
the repo layout: absolute search paths in the working copy became
relative `startup:` paths and the collector path became
`imagelens-collector` (built in step 1 above). Contents are otherwise
identical to the files that produced the measured evidence in
`docs/evidence/aarch64/`.
