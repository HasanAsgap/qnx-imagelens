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

## Trade-off (documented)

The optimized image is **MMIO-only**: the 8 removed DEAD-SAFE libs include
`mods-pci.so`, `mods-phy.so`, `devs-vtnet_pci.so` (the PCI network path).
The full image (`net9-mmio.ifs`, 18,254,432 B) stays available as the
fallback that still carries the PCI modules. PCI itself remains dead in
both images (`pci-tool` exit 255, no `/dev/pci`) — see below.

## Still failing (honest)

- **Storage RW still EROFS** in both boots (`MOUNT-RW-EXIT:1`,
  remount-RW exit 1, RO exit 0). Mountpoint is not the cause (probe F6);
  the cause sits in the `fs-qnx6`/`devb-ram` layer. Next hypotheses:
  `devb-ram` options, other mount flags, or `devb-loopback`.
- **pci-server still dead** in both boots (no `/dev/pci`, `pci-tool`
  exit 255, 0 slog2 lines). Not tried yet: `PCI_HW_MODULE` (no
  `pci_hw-*.so` in the SDP) or `hwibus_add_pci()` + ECAM `pcie@10000000`
  from the DTB. QEMU proves the PCI devices exist
  (host bridge 1b36:0008 + virtio-net-pci 1af4:1000).

## Files

| File | Contents |
|---|---|
| `boot-net-mmio.log` (69,182 B) | Verbatim serial log, full-image boot (F4-equivalent). |
| `boot-net-mmio-opt.log` (69,066 B) | Verbatim serial log, optimized-image re-boot (F5-equivalent). |
| `snapshot-net-mmio.json` / `snapshot-net-mmio-opt.json` | Collector snapshot JSON extracted from each log. |
| `diff-net-mmio.json` / `diff-net-mmio-opt.json` | Live/dead diff (Gate 2 method, `aarch64/net/fdt-diff.py`). |
| `SHA256SUMS` | sha256 of the six files above (`sha256sum -c SHA256SUMS` → 6/6 OK). |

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
