# aarch64/net — networked aarch64 image (MMIO) — A19

Reproducible build + boot + diff infrastructure for the networked QEMU
`virt` image, folded into the repo from the A18 probe
(`hidden_files/aarch64-mmio-probe-a18/`). The startup fix that makes this
work lives in `../startup/startup-qemu-virt.c` (DTB shim copy at
`0x4f000000` + `fdt_asinfo()`, see `docs/evidence/aarch64-net-mmio/`).

## Layout

| File | Contents |
|---|---|
| `net9-mmio.build` | Full image: stock aarch64 lib set + `io-sock -m fdt -d vtnet_mmio`, `ifconfig`/`ping`, `devb-ram` + qnx6 workload. |
| `net9-mmio-opt.build` | Optimized image: the 8 DEAD-SAFE libs removed (MMIO-only — see trade-off below). |
| `build-net9-mmio.sh` / `build-net9-mmio-opt.sh` | Build startup → IFS (`mkifs`) → shim ELF (embeds IFS + DTB at `0x4f000000`). |
| `run-net9-mmio.sh` / `run-net9-mmio-opt.sh` | Boot the shim under QEMU (`virt`, `cortex-a57`, 256 MB, serial stdio). |
| `a16-test9.sh` | In-target ksh workload (pci-tool probe, ifconfig + ping, qnx6 fsck/mount probes). Byte-identical to `docs/evidence/aarch64-net-attempt/A16-TEST9-20261210.sh` (sha256 `22e29f1d…`). |
| `fdt-diff.py` | Gate-2-style live/dead diff: snapshot JSON from a boot log + `DT_NEEDED` safety check via `readelf -d`. |

The shim `.s`/`.ld`/`.o`/`.elf`, the `.ifs`, and `virt.dtb` are generated
by the build scripts (same pattern as `../build-full.sh` generating
`shim-full.*`) and are **NOT committed** — only the sources above are.

## Rebuild (from a repo checkout)

```sh
source /home/hatch/qnx800/qnxsdp-env.sh
./build-net9-mmio.sh        # -> net9-mmio.ifs (18,254,432 B), shim-net9-mmio.elf
./build-net9-mmio-opt.sh    # -> net9-mmio-opt.ifs (17,581,256 B), shim-net9-mmio-opt.elf
```

## Boot (MMIO networking — the virtio-net-device is required)

```sh
EXTRA_QEMU_ARGS='-netdev user,id=n0 -device virtio-net-device,netdev=n0' \
  ./run-net9-mmio.sh /path/to/boot.log
EXTRA_QEMU_ARGS='-netdev user,id=n0 -device virtio-net-device,netdev=n0' \
  ./run-net9-mmio-opt.sh /path/to/boot-opt.log
```

Expected (verified 10 Des 2026, see `docs/evidence/aarch64-net-mmio/`):
`vtnet0: <VirtIO Networking Adapter>`, ether `52:54:00:12:34:56`,
`ifconfig vtnet0 … up` exit 0, `ping -c 2 10.0.2.2` 2/2, 0% loss.

## Diff / optimize / re-diff

```sh
python3 fdt-diff.py <boot.log> net9-mmio.build snapshot.json diff.json
python3 fdt-diff.py <boot-opt.log> net9-mmio-opt.build snapshot-opt.json diff-opt.json
```

A19 numbers: full — LIVE 19 / 8,542,904 B, DEAD-SAFE 8 / 803,408 B,
DEAD-LATENT 5 / 764,360 B (32 `.so` in image); optimized —
**DEAD-SAFE 0**, 24 `.so` in image (19 LIVE + 5 latent kept by policy).
IFS 18,254,432 → 17,581,256 B (**−673,176 B, −3.69%**).

## Trade-off

The optimized image is **MMIO-only**: the removed DEAD-SAFE libs include
`mods-pci.so`, `mods-phy.so`, `devs-vtnet_pci.so`, so there is no PCI
network fallback in it. The full image stays available for that. PCI
itself is still dead in both images (`pci-tool` exit 255, no `/dev/pci`);
storage RW is still EROFS — both are open blockers, not claimed fixed.
