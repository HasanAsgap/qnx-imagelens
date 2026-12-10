# QNX ImageLens — Evidence & Verification Trail (A18, 10 Dec 2026)

Audit details moved out of the Devpost description so the submission reads as a
product story. Every value below was recorded at code HEAD `a13eb9b0` (A17
part 2) unless a section says otherwise. This file was synced in the A17
evidence-sync commit, which changes this file only — so the code HEAD it
audits is `a13eb9b0`, and the CI runs / Pages bundle cited below are that
commit's (the sync commit itself re-runs CI green on an identical code
tree; see § "A17 commit history").

## Release & CI

- Repo code HEAD: `a13eb9b0` (10 Dec 2026), 28 commits.
- Release tag [`v0.1.0`](https://github.com/HasanAsgap/qnx-imagelens/releases/tag/v0.1.0)
  still points at `f7d5316` (verified: `git rev-list -n1 v0.1.0` =
  `f7d53165a003068161eca42e74330ad3c8abf6de`) — the tag has NOT moved.
  Tag `v0.2.0` is cut on the A17 evidence-sync commit (this file's
  commit); verify at
  [`v0.2.0`](https://github.com/HasanAsgap/qnx-imagelens/releases/tag/v0.2.0).
- Tests: **188/188 passing** at `a13eb9b0` (`npm test`, `node:test`;
  local + CI green). A17 adds 1 test (CLI 2-decimal percent,
  `tests/cli-a16.test.ts`, test `cli-a17`) on top of A16's 187 passing tests.
- GitHub Actions, all green on `a13eb9b0` (code HEAD):
  - CI (Node 20.x + 22.x): run
    [48564536212](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48564536212).
  - Test Action (7-job suite): run
    [48564536292](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48564536292).
  - Pages deploy: run
    [48564536970](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48564536970).
- The same code was already green one commit earlier (`26cdb06e`,
  A17 part 1): CI
  [48563321120](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48563321120),
  Test Action
  [48563321138](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48563321138).
  Its Pages deploy failed 3× (runs
  [48563321117](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48563321117)
  attempts 1–2 and dispatch run
  [48564038908](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48564038908)):
  `deploy-pages@v4` reported "Found 0 artifact(s)" although the upload
  had succeeded (artifact ID 16414840431, 91,057 B, visible via the API
  minutes later) — the deploy step queries the artifact list ~0.3 s
  after finalization and the listing API lags. A re-run of failed jobs
  uploads a second artifact and then fails with "Multiple artifacts
  ... count is 2". Fixed in `a13eb9b0` by a 60 s wait step between
  upload and deploy (`.github/workflows/pages.yml`); the deploy on
  `a13eb9b0` (run 48564536970) is green.

## Live workbench (GitHub Pages)

- URL: `https://hasanasgap.github.io/qnx-imagelens/` (deployed from `a13eb9b0`).
- Bundle: `index-BKofaHlu.js` (379,338 B).
- Verified live via curl (10 Dec 2026): HTTP 200, `index.html` references
  `index-BKofaHlu.js`; bundle contains `"70.56"` 1× (data
  `pctOfIfs:70.56`), `"75.05"` 0×, `"75.25"` 4× (3× honest-scope copy +
  1× data `pctOfIfs:75.25` — dead-weight %, distinct from the 70.56%
  savings), `"IQR"` 1× plus the IQR data values `26084` / `27918` (ms,
  rendered by the panel as 26.08 s / 27.92 s). The workbench carries the
  aarch64 dataset switcher, aarch64 Diff tab, Boot Latency panel (now
  with an explicit IQR row), and Live Monitor bridge tab.
- Previous bundle `index-CkT_MFJZ.js` (378,543 B, deployed from
  `bab67c57`) is superseded.

## Demo video v6.1 (file verification)

- YouTube (public, 2:55): `https://www.youtube.com/watch?v=1MCdP1LEZEo`
  — live since 10 Dec 2026 (A17 polish of v6: scrubbed Run 4 / Gate 1
  headers, valid CycloneDX JSON clip, real Boot Latency panel screenshot,
  uncropped Dependency Graph).
- File: `~/workspace/goals/qnx-global-hackathon/files/qnx-imagelens-demo-v6.1.mp4`,
  1280×720 h264+AAC, 6,627,561 B, 175.064 s.
- sha256:
  `b289f29d6068e62cfe93f7df92926fb119d930bb697ddac1d1cfc072fdfbc884`
  (verified: `ffprobe` + `sha256sum` + end-card frame reading
  "188 tests pass · HEAD 7a1b040a · CI green").
- "CI green" on the end card is the commit `7a1b040a` run: CI
  [48565290879](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48565290879)
  + Test Action
  [48565291645](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48565291645),
  both green.
- Previous video v6: `https://www.youtube.com/watch?v=imr-5OxbRnM`
  (superseded 10 Dec 2026; file sha256
  `c25dbf686a1718ec7aefc229d8e3f8b9922f08d8a5977599bbc7eae5f8c6cb9f`,
  end card "187 tests pass · HEAD bab67c57 · CI green").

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

## External buildfile validation (A17, 10 Dec 2026)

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

## CLI percent precision (A17, 10 Dec 2026)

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

## Boot Latency IQR row (A17, 10 Dec 2026)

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
  almost completely. Verified in the deployed web build
  (`index-BKofaHlu.js`, live: `IQR` 1×, `26084` / `27918` present).

## A17 commit history (10 Dec 2026)

- Part 1 — `26cdb06e` (17 files): EVIDENCE.md rewrite to true A16
  numbers, CLI 2-decimal percent + `cli-a17` test, Boot Latency IQR row,
  `docs/evidence/aarch64-net-attempt/` (verbatim logs), `docs/evidence/
  external-build/` (RPi 4 BSP validation). CI 48563321120 + Test action
  48563321138 green; Pages failed on the artifact race (see § Release &
  CI).
- Part 2 — `a13eb9b0` (1 file): `.github/workflows/pages.yml` — 60 s
  wait between artifact upload and deploy. CI 48564536212 + Test action
  48564536292 + Pages 48564536970 green; live bundle `index-BKofaHlu.js`.
- Part 3 — evidence-sync commit (this file only): fills this file with
  the part 2 HEAD + CI runs + Pages bundle verified live. The code tree
  is identical to `a13eb9b0` except this file; tag `v0.2.0` is cut on
  this commit.
- Hygiene v5.2: every new/changed file in parts 1–3 scanned with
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
