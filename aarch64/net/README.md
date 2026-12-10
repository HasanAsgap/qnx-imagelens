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
| `a20-test-storage.sh` | A20 in-target ksh storage workload (NEW 11 Des 2026): control default mount (expect EROFS), `sync=optional` mount RW → write → umount → remount → readback. Runs after `a16-test9.sh`; leaves the qnx6 fs mounted so the workload is live at collector snapshot. |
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

A20 numbers (11 Des 2026, storage workload live at snapshot —
`fs-qnx6.so`, `io-blk.so`, `cam-disk.so`, `libcam.so.2` all LIVE, so
optimize never deletes them): full — LIVE 19 / 8,542,904 B,
DEAD-SAFE 8 / 803,408 B (same 8 libs as A19), DEAD-LATENT 5 /
764,360 B (32 `.so`); optimized — **DEAD-SAFE 0**, 24 `.so`
(19 LIVE + 5 latent kept by policy). IFS 18,256,916 →
17,583,592 B (**−673,324 B, −3.69%**). Evidence:
`hidden_files/aarch64-storage-a20/`.

## Storage RW — root cause + fix (A20, 11 Des 2026)

`fs-qnx6` default `sync=mandatory` demands the drive support
synchronization; `devb-ram` (RAM disk) does not, so every RW mount
failed EROFS (`MOUNT-RW-EXIT:1`, `WRITE-EXIT:1`, RO mount still 0).
Fix folded into `a20-test-storage.sh` (run in-image after
`a16-test9.sh`): `mount -t qnx6 -o sync=optional` — attempt sync,
ignore the error. Verified end-to-end in-repo, full AND optimized
images: control default mount still exit 1 (EROFS reproduced),
`MOUNT-RW-SYNCOPT-EXIT:0`, `WRITE-SYNCOPT-EXIT:0`,
`MOUNT-RW-REMOUNT-EXIT:0`, `READBACK-EXIT:0` with content
`imagelens-a20-syncopt` read back after remount. This is a mount-flag
fix for media without sync support, not a `devb-ram` fix.
`.build` files now reference the test scripts by repo-relative path
(`a16-test9.sh=a16-test9.sh`) so the clone is self-contained — the
old absolute path pointed at the original checkout outside the clone.

## Trade-off

The optimized image is **MMIO-only**: the removed DEAD-SAFE libs include
`mods-pci.so`, `mods-phy.so`, `devs-vtnet_pci.so`, so there is no PCI
network fallback in it. The full image stays available for that. PCI
itself is still dead in both images (`pci-tool` exit 255, no `/dev/pci`
— A20 re-confirmed: full log line 82, opt log line 82; cause: no
`pci_hw-*.so` aarch64 module in SDP 8.0, separate round, not attempted
here). Storage RW now works via `sync=optional` (A20, see above).
