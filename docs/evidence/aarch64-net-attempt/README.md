# Evidence — aarch64 network/storage workload attempt (A16, 10 Dec 2026)

Honest failure: 10 QEMU boots (9 variants + 1 reproduction) tried to add a
network/storage workload to the hand-written aarch64 QEMU virt image
(`io-sock` + `vtnet` PCI/MMIO, `devb-ram` + qnx6). **No `vtnet0` interface
ever appeared, no ping ever answered, and no qnx6 read-write mount ever
succeeded — so no re-diff / re-optimize was run on this image.**

## What this directory holds

| File | Contents |
|---|---|
| `BOOT-NET9-A16-20261210.log` (64,459 B) | Verbatim serial console log of the round-9 reproduction boot: the decisive PCI probe + storage RW-mount probes. The 9 earlier variants are summarized in the A16 fix record, not logged here. |
| `NET9-A16-20261210.build` (4,713 B) | Verbatim buildfile of the round-9 image: full stock aarch64 library set + `io-sock` / `pci-server` / `ifconfig` / `ping` / `devb-ram` / `mkqnx6fs` workload, driven by `a16-test9.sh`. |
| `A16-TEST9-20261210.sh` (1,154 B) | Verbatim ksh test script run inside the target (round 9, FINAL): `pci-tool` enumeration probe + storage fsck / RW-mount / RO-mount / remount-RW probes. |

All three files are byte-identical copies of the A16 working files (see
`SHA256SUMS`); nothing here was hand-edited.

## What the reproduction log proves (line-verified)

- **Network never came up:** `ifconfig: interface vtnet0 does not exist`;
  `ping 10.0.2.2`: 2 transmitted, 0 received, 100.0% packet loss
  (`No route to host`).
- **Storage RW never worked:** qnx6 mount over `/dev/hd0` fails
  `Read-only file system` (`MOUNT-RW-EXIT:1`); the read-only mount works
  (`MOUNT-RO-EXIT:0`); remount-RW fails the same way (`REMOUNT-RW-EXIT:1`);
  writing `hello.txt` fails (`WRITE-EXIT:1`).
- **What did work:** full IP stack alive — `io-sock` up, `lo0`
  `127.0.0.1` `UP,LOOPBACK,RUNNING`; RAM disk formatted + verified
  (`MKQNX6FS-EXIT:0`, `CHKQNX6FS-PRE-EXIT:0`) and mounted read-only
  (`/dev/hd0`, `df` 32,736 blocks, 4% used); generic timer ticks
  (`TIMER-TEST-AFTER`, `TIMER-TEST-MOUNT-DONE`).
- **Blockers, precisely:** (1) MMIO — `mods-fdt` needs an FDT entry in the
  asinfo syspage, which the hand-written startup does not register
  (startup code change required); (2) PCI — `pci-server` dies silently
  (no `/dev/pci`, `pci-tool` exit 255, no slog2 lines), likely needs
  ECAM / PCI host-bridge registration in startup; (3) qnx6 RW mount over
  `/dev/hd0` consistently read-only (RO works; RW cause unidentified).
- **Live-set delta (measured, NOT a formal re-diff):** a collector
  snapshot of the richer round-9 boot (9 processes vs 5 in the minimal
  image) shows 10 formerly-"dead" libraries now live (`cam-disk.so`,
  `fs-qnx6.so`, `io-blk.so`, `libcam.so.2`, `libcrypto.so.3` 5,000,216 B,
  `libpci.so.3.0`, `libqcrypto.so.1.0`, `libsocket.so.4`, `libz.so.2`,
  `qcrypto-openssl-3.so`) — **6,543,888 B of the 7,215,768 B dead set
  (90.7%)**. This proves the aarch64 dead set is workload-dependent; it
  does not prove a new optimized image, because no re-diff was run.
