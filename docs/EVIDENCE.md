# QNX ImageLens — Evidence & Verification Trail (HEAD `bab67c57`, 10 Dec 2026)

Audit details moved out of the Devpost description so the submission reads as a
product story. Every value below was recorded at HEAD `bab67c57` (A16) unless
a section says otherwise. The A17 working tree (uncommitted, see § "A17
working tree") is listed separately and is NOT the committed state yet.

<!-- A17-FILL: HEAD baru / CI run / Pages bundle — diisi koordinator sesudah commit + CI hijau -->

## Release & CI

- Repo HEAD: `bab67c57` (10 Dec 2026), 26 commits.
- Release tag [`v0.1.0`](https://github.com/HasanAsgap/qnx-imagelens/releases/tag/v0.1.0)
  still points at `f7d5316` (verified: `git rev-list -n1 v0.1.0` =
  `f7d53165a003068161eca42e74330ad3c8abf6de`) — the tag has NOT moved to
  `bab67c57` yet. A `v0.2.0` cut on the A17 commit is pending (coordinator).
- Tests: **187/187 passing** at `bab67c57` (`npm test`, `node:test`).
  A17 adds 1 test (CLI 2-decimal percent, `tests/cli-a16.test.ts`):
  **188/188 passing locally** in the uncommitted working tree — to be
  confirmed by CI on the new HEAD.
- GitHub Actions, all green on `bab67c57`:
  - CI (Node 20.x + 22.x): run
    [48551752673](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48551752673).
  - Test Action (7-job suite): run
    [48551752431](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48551752431).
  - Pages deploy: run
    [48551752417](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48551752417).

## Live workbench (GitHub Pages)

- URL: `https://hasanasgap.github.io/qnx-imagelens/` (deployed from `bab67c57`).
- Bundle: `index-CkT_MFJZ.js` (378,543 B).
- Verified live via curl (10 Dec 2026): HTTP 200, `index.html` references
  `index-CkT_MFJZ.js`; bundle contains `"70.56"` 1× (data
  `pctOfIfs:70.56`), `"75.05"` 0×, `"75.25"` 4× (3× honest-scope copy +
  1× data `pctOfIfs:75.25` — dead-weight %, distinct from the 70.56%
  savings). The workbench carries the aarch64 dataset switcher, aarch64
  Diff tab, Boot Latency panel, and Live Monitor bridge tab.
- A17 working tree adds an explicit IQR row to the Boot Latency panel
  (median + IQR + range per variant); the local build bundle is
  `index-BKofaHlu.js` (379,338 B) — NOT deployed yet, see § "A17 working
  tree".

## Demo video v6 (file verification)

- YouTube (public, 2:55): `https://www.youtube.com/watch?v=imr-5OxbRnM`.
- File: `~/workspace/goals/qnx-global-hackathon/files/qnx-imagelens-demo-v6.mp4`,
  1280×720 h264+AAC, 7,081,235 B, 174.869 s.
- sha256:
  `c25dbf686a1718ec7aefc229d8e3f8b9922f08d8a5977599bbc7eae5f8c6cb9f`
  (verified: `ffprobe` + `sha256sum` + end-card frame at t=172, reading
  "187 tests pass · HEAD bab67c57 · CI green").

## Image checksums (sha256)

- x86_64 validation IFS (10,852,928 B):
  `4a72434d0a78597d274c2ba079e1e6ff18b61672b4a7aa961429b83d2c91d265`
  (full value; source `docs/evidence/boot-latency-a13/results.json`
  `stock_ifs.sha256`).
- Optimized 9-lib IFS (10,453,972 B):
  `8106c7c2a4a81626db1e91ba13e5c8debd42cc2e85318638e621cd368e6b343b`
  (source `docs/evidence/boot-latency-a13/results.json`
  `optimized_ifs.sha256`).
- Complex image `complex.ifs` (40,089,740 B):
  `8dbbc65f3c51ec93766a303a06612255107dc3aa1abcd84b9a7eeae114dea240`
- Complex optimized image `optimized-complex.ifs` (29,727,972 B):
  `2607b9ed811db6792ccddea5de38b879b2f1cce2c321b0d78b03184e750f7a8d`
- Full per-file SHA-256 manifests live in each evidence directory
  (`docs/evidence/complex-image/SHA256SUMS`,
  `docs/evidence/live-bridge/SHA256SUMS`, `docs/evidence/aarch64/`,
  `docs/evidence/boot-latency-a13/SHA256SUMS`,
  `docs/evidence/transient-load/SHA256SUMS`,
  `docs/evidence/sbom/SHA256SUMS`,
  `docs/evidence/aarch64-net-attempt/SHA256SUMS`,
  `docs/evidence/external-build/SHA256SUMS`).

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
  read-only (RO mount works; RW fails `Read-only file system`).
- Full reproduction boot log, buildfile, and test script are now IN the repo:
  `docs/evidence/aarch64-net-attempt/` (`BOOT-NET9-A16-20261210.log`,
  `NET9-A16-20261210.build`, `A16-TEST9-20261210.sh`, README, SHA256SUMS;
  73,723 B total). The log is the round-9 reproduction boot; the 9 earlier
  variants are summarized in the A16 fix record, not logged here.

## Transient-load guard (A16)

- `diff`/`optimize --transient-log <file>` (repeatable): the proactive
  `LD_DEBUG=libs` trace alone reproduces the shipped 9-lib variant —
  **9 removed, 451,952 B (4.16%)**, `libjail.so.1` auto-protected with
  evidence `transient LD_DEBUG ...libjail-loader-test3.txt:11: ifconfig
  loads libjail.so.1`; `cmp optimized-transient.build
  optimized-bootlog.build` → **byte-identical** to the `--boot-log`
  reference variant. Without the guard: 10 removed / 477,232 B (libjail
  wrongly removed).
- Proof in `docs/evidence/transient-load/` (diff before/after, optimize
  transient vs boot-log + logs, `trace-a15-processes.json`, README,
  SHA256SUMS verified OK).

## CycloneDX SBOM + advisor (A16)

- `--format cyclonedx` (`diff`/`optimize`): CycloneDX 1.6, 1 component per
  library, scope `excluded` / `required`, real SHA-256 hashes only when
  `--elf-dir` is given, no invented versions, no CVE data claimed.
  Gate 1 diff: **35 components, 11 excluded (518,160 B), 24 required,
  35/35 hashed**; optimize+transient: 9 excluded (451,952 B).
- `--advise` (`analyze`/`diff`/`optimize`): deterministic offline
  heuristics, no AI/LLM. Gate 1: **KEEP libjail.so.1 (high, loader
  ifconfig cited), KEEP libslog2parse.so.1 (medium, cold `slog2info`
  needer), REMOVE 9, KEEP 24 loaded**.
- Proof in `docs/evidence/sbom/` (3 SBOM JSON + README + SHA256SUMS OK).

## External buildfile validation (A17 working tree, 10 Dec 2026)

- First run against a buildfile the author did not write: the official
  QNX SDP 8.0 Raspberry Pi 4 BSP buildfile, `qnx/bsp_raspberrypi-bcm2711-rpi4`
  (`images/rpi4.build`, 30,404 B, sha256
  `933b999fcd8918defcadc4751cf8b18fc97b825774235a56501f260dbbff9c33`),
  fetched publicly with no account/NDA.
- `analyze` exits 0: **310 files parsed, 98 shared-object nodes**,
  0 dependency edges, 0 missing libraries, total size 0 bytes — the
  static-only limit, stated honestly: no `--elf-dir` (BSP ELFs are not
  public) and no runtime snapshot, so no `diff` was possible and
  `missingLibraries: []` means "nothing to check against", not a proven
  clean image. 5 parser warnings (unknown `[-optional]` attribute, 4
  named script blocks treated generically) — nothing crashed or dropped.
- Proof in `docs/evidence/external-build/` (source buildfile, `analyze`
  log + JSON, README, SHA256SUMS).

## CLI percent precision (A17 working tree, 10 Dec 2026)

- The CLI printed savings with 1 decimal (`4.2%`) while every
  doc/video headline says `4.16%`. Fixed to 2 decimals at all 3 sites:
  `src/diff/diff.ts:371`, `src/diff/optimizer.ts:432`, `src/cli.ts:608`
  (`toFixed(1)` → `toFixed(2)`); no other `toFixed(1)` percent site
  exists in `src/`. Headline figures in docs (29.1% complex trim,
  33.2% dead weight) are consistent 1-decimal roundings, not
  contradictions — only the CLI stdout must match the headline exactly.
- New test `cli-a17` (`tests/cli-a16.test.ts`): Gate 1
  `optimize --transient-log` prints `saving 451952 bytes (4.16% of
  image)` and never `4.2%`; synthetic gate0 diff prints `12.24%`.
  (Note: the bare Gate 1 `diff` without a guard reports 11 removable /
  518,160 B = 4.77% — the 4.16% figure belongs to the optimize-with-guard
  run, and the test asserts that run.)

## Boot Latency IQR row (A17 working tree, 10 Dec 2026)

- The workbench Boot Latency panel now renders an explicit IQR row
  (median + IQR + range per variant, Q1–Q3 in the cell) so a panel
  screenshot can replace the PIL latency card in the video.
- Round 2 (re-run, n=10 vs 10): median 17,567 vs 22,317 ms; **IQR 26,084
  ms (Q1 10,596 – Q3 36,680) stock vs 27,918 ms (Q1 9,156 – Q3 37,074)
  optimized**; range 7,640–38,207 / 7,744–38,300 ms — recorded in
  `docs/evidence/boot-latency-a13/results.json` `full_boot`. Round 1:
  IQR 5,720 ms stock / 526 ms optimized (Tukey hinges from the recorded
  full-boot `values_ms` in `docs/evidence/boot-latency/results.json`;
  method noted in `web/src/data/boot-latency.json` `iqrMethod`).
- Conclusion unchanged: no measurable effect — the distributions overlap
  almost completely. Verified in the local web build
  (`index-BKofaHlu.js` contains 26084 / 27918 / 10596 / 36680 + `IQR`).

## A17 working tree (uncommitted, 10 Dec 2026)

Changes on top of `bab67c57`, NOT committed (coordinator commits):

- `docs/EVIDENCE.md` — this rewrite (A16-correct numbers + A17 sections).
- `docs/evidence/aarch64-net-attempt/` — new (3 verbatim files + README +
  SHA256SUMS, 73,723 B total).
- `docs/evidence/external-build/` — new (official RPi 4 BSP `rpi4.build`
  + `analyze` log/JSON + README + SHA256SUMS, 77,673 B total).
- `src/diff/diff.ts`, `src/diff/optimizer.ts`, `src/cli.ts` — percent
  format 1 → 2 decimals (3 lines).
- `tests/cli-a16.test.ts` — 1 new test (`cli-a17`); **188/188 passing
  locally** (`npm run build && npm test`).
- `web/src/data/boot-latency.json`, `web/src/components/BootLatencyPanel.tsx`
  — IQR data + panel row; `npm run build:web` green, local bundle
  `index-BKofaHlu.js` (379,338 B).
- Hygiene v5.2: every new/changed file scanned with
  `jin_flag_ledger.py scan-file` — 0 findings (see coordinator report).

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
| `docs/evidence/transient-load/` | Proactive transient-load guard: Gate 1 diff before/after, optimize transient vs boot-log (byte-identical, 9 removed / 451,952 B), `trace-a15-processes.json`, SHA-256 |
| `docs/evidence/sbom/` | CycloneDX 1.6 SBOM export + advisor: Gate 1 diff (35 components, 11 excluded, 24 required, 35/35 hashed), optimize-transient SBOM, Gate 0 synthetic SBOM, SHA-256 |
| `docs/evidence/aarch64-net-attempt/` | A16 network/storage attempt: round-9 reproduction boot log, buildfile, test script (verbatim), README, SHA-256 |
| `docs/evidence/external-build/` | A17 external validation: official QNX SDP 8.0 RPi 4 BSP `rpi4.build` + `analyze` log/JSON (310 files, 98 shared objects), README, SHA-256 |
