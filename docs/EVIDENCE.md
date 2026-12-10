# QNX ImageLens — Evidence & Verification Trail (HEAD `f7d5316`, 10 Dec 2026)

Audit details moved out of the Devpost description so the submission reads as a
product story. Every value below was recorded at HEAD `f7d5316`; the Devpost
draft keeps only the headline numbers and links here.

## Release & CI

- Repo HEAD: `f7d5316` (10 Dec 2026), 25 commits; tagged release
  [`v0.1.0`](https://github.com/HasanAsgap/qnx-imagelens/releases/tag/v0.1.0).
- Tests: **154/154 passing** (`npm test`, `node:test`).
- GitHub Actions, all green on `f7d5316`:
  - CI (Node 20.x + 22.x): run
    [48532746766](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48532746766).
  - Test Action (7-job suite): run
    [48532746750](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48532746750).
  - Pages deploy: run
    [48532746898](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48532746898).

## Live workbench (GitHub Pages)

- URL: `https://hasanasgap.github.io/qnx-imagelens/` (deployed from `f7d5316`).
- Bundle: `index-C_k1UPvQ.js`.
- Verified live via curl (10 Dec 2026): `"Diff — 18 dead"`, `"measured ELF64
  sizes"`, default-dataset `parsed.warnings []`, `"generic timer FIXED"` 1×,
  `"does not tick"` 0×. The workbench carries the aarch64 dataset switcher,
  aarch64 Diff tab, Boot Latency panel, and Live Monitor bridge tab.

## Demo video v5 (file verification)

- YouTube (public, 2:54): `https://www.youtube.com/watch?v=NpcJ5CGQqWM`.
- File: `~/workspace/goals/qnx-global-hackathon/files/qnx-imagelens-demo-v5.mp4`,
  1280×720 h264+AAC, 7,524,732 B, 174.331 s.
- sha256:
  `460e9cb516f980aeba7bf222df13107e0147b30f7f6233f3481182f7f3f5208c`
  (verified: `ffprobe` + `sha256sum` + end-card frame at t=172, reading
  "154 tests pass · HEAD f7d5316 · CI green").

## Image checksums (sha256)

- x86_64 validation IFS (10,852,928 B): `4a72434d…91d265` (abbreviated form as
  published in the README; full value in `docs/evidence/`).
- Complex image `complex.ifs` (40,089,740 B):
  `8dbbc65f3c51ec93766a303a06612255107dc3aa1abcd84b9a7eeae114dea240`
- Complex optimized image `optimized-complex.ifs` (29,727,972 B):
  `2607b9ed811db6792ccddea5de38b879b2f1cce2c321b0d78b03184e750f7a8d`
- Full per-file SHA-256 manifests live in each evidence directory
  (`docs/evidence/complex-image/SHA256SUMS`,
  `docs/evidence/live-bridge/SHA256SUMS`, `docs/evidence/aarch64/`,
  `docs/evidence/boot-latency-a13/`).

## aarch64 validation

- Commit [`6c107a97`](https://github.com/HasanAsgap/qnx-imagelens/commit/6c107a97b7b31b2a81e43f7333cb2340ae1f3051),
  CI run [48420253484](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48420253484)
  green.

## aarch64 network/storage workload attempt (A16, 10 Dec 2026 — honest failure)

- 10 QEMU boots (9 variants + 1 reproduction) tried to add a network/storage
  workload to the aarch64 image (io-sock + vtnet PCI/MMIO, devb-ram + qnx6).
  **No `vtnet0` interface ever appeared, no ping ever answered, and no qnx6
  read-write mount ever succeeded — so no re-diff/re-optimize was run.**
- What was proven: full IP stack alive (io-sock, `lo0` 127.0.0.1, AF_INET
  sockets); RAM disk formatted + verified + mounted read-only
  (`/dev/hd0`, `df` 32,736 blocks, 4% used); and a collector snapshot of the
  richer boot shows 10 formerly-"dead" libraries now live
  (`cam-disk.so`, `fs-qnx6.so`, `io-blk.so`, `libcam.so.2`,
  `libcrypto.so.3` 5,000,216 B, `libpci.so.3.0`, `libqcrypto.so.1.0`,
  `libsocket.so.4`, `libz.so.2`, `qcrypto-openssl-3.so`) — **6,543,888 B of
  the 7,215,768 B dead set (90.7%)**. This is a measured live-set delta from
  a collector snapshot, NOT a formal re-diff: it proves the aarch64 dead set
  is workload-dependent, as the honest-scope note already states.
- Precise blockers: (1) MMIO — `mods-fdt` needs an FDT entry in the asinfo
  syspage, which the hand-written startup does not register (startup code
  change required); (2) PCI — `pci-server` dies silently (no `/dev/pci`,
  `pci-tool` exit 255, no slog2 lines), likely needs ECAM/PCI host-bridge
  registration in startup; (3) qnx6 RW mount over `/dev/hd0` consistently
  EROFS (RO mount works; RW cause unidentified). Full boot log, buildfile,
  and test script are kept outside the repo (goals `hidden_files/`,
  `BOOT-NET9-A16-20261210.log`, `NET9-A16-20261210.build`,
  `A16-TEST9-20261210.sh`); no experiment files were committed.

## Codelab

- PR [`qnx/codelabs#105`](https://github.com/qnx/codelabs/pull/105) — "Add
  codelab: find dead weight in your QNX image with ImageLens (static vs
  runtime diff)", open, 3 commits (latest `476ee8ce`), mergeable, awaiting
  maintainer approval. In-repo mirror: `docs/codelab/`.

## Evidence directory index

| Evidence | Contents |
|---|---|
| `docs/evidence/` | x86_64 validation: boot logs, `pidin`, `proc-boot`, sha256 |
| `docs/evidence/complex-image/` | 40 MB Python 3.13 image: buildfile, boot logs, snapshots, diff/optimize/re-diff JSON, SHA-256 over 663 files |
| `docs/evidence/live-bridge/` | `serve --ssh` live run (15 polls, 0 failures), `LD_DEBUG=libs` libjail-loader proof, tracelogger capture |
| `docs/evidence/aarch64/` | aarch64 boot logs, snapshots, diff JSON, SHA-256 |
| `docs/evidence/boot-latency/` + `docs/evidence/boot-latency-a13/` | 20 + 20 raw serial boot logs, `results.json`, SHA-256 |
| `docs/evidence/resmgr-live/` | `/dev/imagelens` resmgr live reads (103,997 B / 104,379 B) |
| `docs/evidence/merge-a13/` | Two-workload merge proof (`libslog2parse.so.1` rescued, 11 → 10 dead) |
