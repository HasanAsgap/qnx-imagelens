# Evidence — aarch64 networked e2e via MMIO (A19, 10 Des 2026)

First working aarch64 network on ImageLens, folded into the repo from the
A18 probe (`hidden_files/aarch64-mmio-probe-a18/`). Rebuilt from repo HEAD
with `aarch64/net/` — the full and optimized images reproduce the probe
byte-for-byte in size (18,254,432 B / 17,581,256 B).

## What was fixed

Hand-written startup `aarch64/startup/startup-qemu-virt.c` (+74/−2):

1. `fdt_init()` is given the shim's own DTB copy at `0x4f000000`
   (`find_dtb_shim()`), not QEMU's DTB at `0x40000000` — `add_ram()` runs
   `reloc_syspage_memory` first, which overwrites QEMU's DTB at RAM base,
   so `fdt_init(0x40000000)` stored `fdt_size=0` (probe boot F2).
2. `fdt_asinfo()` (official `libstartup.a` helper) is called in the
   syspage finalisation block, before `alloc_syspage_memory()`, registering
   the DTB as asinfo `"fdt"` so `mods-fdt` can find it from userspace.

Boot path: `io-sock -m fdt -d vtnet_mmio` + QEMU
`-netdev user,id=n0 -device virtio-net-device,netdev=n0`
(`virt`, `cortex-a57`, 256 MB, serial stdio).

## Measured results (live, from the logs in this directory)

| | Full image | Optimized image |
|---|---|---|
| IFS (`net9-mmio.ifs` / `net9-mmio-opt.ifs`) | 18,254,432 B | **17,581,256 B (−673,176 B, −3.69%)** |
| `vtnet0` | `<VirtIO Networking Adapter>`, ether `52:54:00:12:34:56` | same |
| `ifconfig vtnet0 10.0.2.15 up` | exit 0 | exit 0 |
| `ping -c 2 10.0.2.2` | 2/2, 0% loss, RTT 3.337/14.317/25.297 ms | 2/2, 0% loss, RTT 19.073/84.214/149.356 ms |
| Processes / snapshot errors | 9 / 0 | 9 / 0 |
| LIVE libs | 19 / 8,542,904 B | 19 / 8,542,904 B |
| DEAD-SAFE libs | 8 / 803,408 B | **0** |
| DEAD-LATENT libs (kept) | 5 / 764,360 B | 5 / 764,360 B |
| `.so` files in image | 32 | 24 |

Re-diff after optimize: **0 DEAD-SAFE** (24 libs = 19 LIVE + 5 latent kept
by policy: `libexpat.so.2`, `libjail.so.1`, `libm.so.3`, `libpci.so.3.0`,
`libslog2parse.so.1`).

## A20 — storage RW fixed + NEON-free startup (11 Des 2026)

Two changes, both folded into the repo in this round:

1. **Storage RW FIXED — root cause + mount-flag fix.** `fs-qnx6` defaults
   to `sync=mandatory`, which demands the drive support synchronization;
   `devb-ram` (the RAM disk) does not, so every RW mount failed EROFS
   (`MOUNT-RW-EXIT:1`, `WRITE-EXIT:1`, RO mount still 0). Fix, folded
   into the new in-target workload `aarch64/net/a20-test-storage.sh`
   (runs after `a16-test9.sh`): `mount -t qnx6 -o sync=optional` —
   attempt sync, ignore the error when the drive does not support it.
   This is a mount-flag fix for media without sync support, NOT a
   `devb-ram` fix. Verified end-to-end in-repo, full AND optimized
   images: control default mount still exit 1 (EROFS reproduced),
   `MOUNT-RW-SYNCOPT-EXIT:0`, `WRITE-SYNCOPT-EXIT:0`,
   `MOUNT-RW-REMOUNT-EXIT:0`, `READBACK-EXIT:0` with content
   `imagelens-a20-syncopt` read back after remount. The `.build` files
   now reference the test scripts by repo-relative path
   (`a16-test9.sh=a16-test9.sh`, `a20-test-storage.sh=a20-test-storage.sh`)
   so the clone is self-contained — the old absolute path pointed at
   the original checkout outside the clone.
2. **Startup hardening — `-mgeneral-regs-only`.** All 5 startup build
   scripts (`aarch64/build-full.sh`, `aarch64/build-opt.sh`,
   `aarch64/startup/build.sh`, `aarch64/net/build-net9-mmio.sh`,
   `aarch64/net/build-net9-mmio-opt.sh`) now compile the board startup
   with `-mgeneral-regs-only`: `objdump` of `board.o` and of the linked
   `startup-qemu-virt` finds **0 NEON/FP register uses** (operand-column
   + mnemonic checks), so the startup cannot fault on a core without
   FP/SIMD enabled at that point.

### A20 measured results (live, from the logs in this directory)

| | Full image | Optimized image |
|---|---|---|
| IFS (`net9-mmio.ifs` / `net9-mmio-opt.ifs`) | 18,256,916 B | **17,583,592 B (−673,324 B, −3.69%)** |
| `vtnet0` | `<VirtIO Networking Adapter>`, ether `52:54:00:12:34:56` | same |
| `ifconfig vtnet0 10.0.2.15 up` | exit 0 | exit 0 |
| `ping -c 2 10.0.2.2` | 2/2, 0% loss | 2/2, 0% loss |
| Storage: control default mount | `MOUNT-RW-DEFAULT-EXIT:1` (EROFS reproduced) | same |
| Storage: `sync=optional` mount / write / remount / readback | `MOUNT-RW-SYNCOPT-EXIT:0`, `WRITE-SYNCOPT-EXIT:0`, `MOUNT-RW-REMOUNT-EXIT:0`, `READBACK-EXIT:0`, content `imagelens-a20-syncopt` | same |
| Processes / snapshot errors | 9 / 0 | 9 / 0 |
| LIVE libs | 19 / 8,542,904 B | 19 / 8,542,904 B |
| DEAD-SAFE libs | 8 / 803,408 B | **0** |
| DEAD-LATENT libs (kept) | 5 / 764,360 B | 5 / 764,360 B |
| `.so` files in image | 32 | 24 |

Re-diff after optimize: **0 DEAD-SAFE**. The storage libraries are all
LIVE with the storage workload running at snapshot time (`fs-qnx6.so`,
`io-blk.so`, `cam-disk.so`, `libcam.so.2`) — the optimizer never deletes
them. The DEAD-SAFE set is the same 8 libs as A19, so the optimize step
removes nothing new in this round; A20 re-verifies the same trim on the
rebuilt images (IFS grew +2,484 B full / +2,336 B opt vs A19 from the
`a20-test-storage.sh` payload + `-mgeneral-regs-only` rebuild).

### A20 still failing (honest)

- **pci-server still dead** in both boots (no `/dev/pci`,
  `PCI-TOOL-EXIT:255`, full log line 82, opt log line 82). Cause: no
  `pci_hw-*.so` aarch64 module exists in SDP 8.0 (pci-server has no HW
  driver to load) — a separate round (writing an aarch64 HW module),
  not attempted here. Storage RW is FIXED (see above); only PCI
  remains open from the A16 pair.

## Trade-off (documented)

The optimized image is **MMIO-only**: the 8 removed DEAD-SAFE libs include
`mods-pci.so`, `mods-phy.so`, `devs-vtnet_pci.so` (the PCI network path).
The full image (`net9-mmio.ifs`, 18,254,432 B) stays available as the
fallback that still carries the PCI modules. PCI itself remains dead in
both images (`pci-tool` exit 255, no `/dev/pci`) — see below.

## Still failing (honest)

- **Storage RW — FIXED in A20 (11 Des 2026), see § "A20" above.**
  Previously EROFS (`MOUNT-RW-EXIT:1`, remount-RW exit 1, RO exit 0)
  because `fs-qnx6` defaults to `sync=mandatory` and `devb-ram` has no
  sync support; `mount -o sync=optional` now mounts RW, writes, and
  reads back after remount (full + opt logs in this directory).
- **pci-server still dead** in both boots (no `/dev/pci`, `pci-tool`
  exit 255, 0 slog2 lines). Not tried yet: `PCI_HW_MODULE` (no
  `pci_hw-*.so` in the SDP) or `hwibus_add_pci()` + ECAM `pcie@10000000`
  from the DTB. QEMU proves the PCI devices exist
  (host bridge 1b36:0008 + virtio-net-pci 1af4:1000). **A20 re-confirmed
  (11 Des 2026, both A20 logs line 82) and narrowed the cause: no
  `pci_hw-*.so` aarch64 module exists in SDP 8.0 at all** — the
  `hwibus_add_pci()`/ECAM path was not attempted because without a HW
  module `pci-server` still has nothing to load; writing one is a
  separate round.

## Files

| File | Contents |
|---|---|
| `boot-net-mmio.log` (69,182 B) | Verbatim serial log, full-image boot (F4-equivalent). |
| `boot-net-mmio-opt.log` (69,066 B) | Verbatim serial log, optimized-image re-boot (F5-equivalent). |
| `snapshot-net-mmio.json` / `snapshot-net-mmio-opt.json` | Collector snapshot JSON extracted from each log. |
| `diff-net-mmio.json` / `diff-net-mmio-opt.json` | Live/dead diff (Gate 2 method, `aarch64/net/fdt-diff.py`). |
| `boot-net9-mmio-a20.log` (70,196 B) | A20 verbatim serial log, full-image boot (934 lines; storage workload live). |
| `boot-net9-mmio-opt-a20.log` (70,353 B) | A20 verbatim serial log, optimized-image re-boot (934 lines). |
| `snapshot-full-a20.json` / `snapshot-opt-a20.json` | A20 collector snapshot JSON extracted from each A20 log. |
| `diff-full-a20.json` / `diff-opt-a20.json` | A20 live/dead diff (Gate 2 method). The `log` field points at the repo path of the A20 log in this directory (A19 convention); the original files in `hidden_files/aarch64-storage-a20/` point at their own path — otherwise byte-identical. |
| `SHA256SUMS` | sha256 of all twelve files above (`sha256sum -c SHA256SUMS` → 12/12 OK). |

Build inputs live in `aarch64/net/` (buildfiles, build/run scripts,
`a16-test9.sh`, `fdt-diff.py`). The `.ifs`/`.elf`/`.dtb` build outputs are
NOT committed; rebuild with `aarch64/net/build-net9-mmio.sh` (full) and
`build-net9-mmio-opt.sh` (optimized) after sourcing
`/home/hatch/qnx800/qnxsdp-env.sh`. Rebuild note: the rebuilt full IFS is
18,254,432 B (same size as the probe) but sha256
`996810d3…` differs from the probe's `52a4e0b4…` — only 117 of 18,254,432
bytes differ (0.00064%), clustered in the mkifs-patched startup-image
area plus the image trailer; the startup binary itself is byte-identical
(sha256 `1669b4ad…`, 891,080 B). The rebuilt opt IFS sha256 is
`a2b9a89e…` (probe: `7ed267ce…`); same size, same cause.
