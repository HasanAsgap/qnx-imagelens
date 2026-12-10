# QNX ImageLens — Evidence & Verification Trail (A18, 10 Dec 2026)

Audit details moved out of the Devpost description so the submission reads as a
product story. Every value below was recorded at code HEAD `bc2da9fd` (A18
part 1) unless a section says otherwise. This file was synced in the A18
evidence-sync commit, which changes this file only — so the code HEAD it
audits is `bc2da9fd`, and the CI runs / Pages bundle cited below are that
commit's (the sync commit itself re-runs CI green on an identical code
tree; see § "A18 commit history").

## Release & CI

- Repo code HEAD: `bc2da9fd` (10 Dec 2026), 30 commits.
- Release tag [`v0.1.0`](https://github.com/HasanAsgap/qnx-imagelens/releases/tag/v0.1.0)
  still points at `f7d5316` (verified: `git rev-list -n1 v0.1.0` =
  `f7d53165a003068161eca42e74330ad3c8abf6de`) — the tag has NOT moved.
  Tag `v0.2.0` is cut on the A17 evidence-sync commit (`7a1b040a`); tag
  `v0.3.0` is cut on the A18 evidence-sync commit (this file's commit);
  verify at
  [`v0.3.0`](https://github.com/HasanAsgap/qnx-imagelens/releases/tag/v0.3.0).
- Tests: **198/198 passing** at `bc2da9fd` (`npm test`, `node:test`;
  local + CI green). A18 adds 10 tests on top of A17's 188: 3 parser
  regression tests (`tests/buildFile-rpi4.test.ts`, verbatim rpi4.build
  excerpts) + 7 advisor dead-export tests (`tests/advisor.test.ts`,
  8 → 15 tests).
- GitHub Actions, all green on `bc2da9fd` (code HEAD):
  - CI (Node 20.x + 22.x): run
    [48586432446](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48586432446).
  - Test Action (7-job suite): run
    [48586432259](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48586432259).
  - Pages deploy: run
    [48586431977](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48586431977).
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

- URL: `https://hasanasgap.github.io/qnx-imagelens/` (deployed from `bc2da9fd`).
- Bundle: `index-CuUcMLY5.js` (620,246 B).
- Verified live via curl (10 Dec 2026): HTTP 200, `index.html` references
  `index-CuUcMLY5.js`; bundle contains `"70.56"` 1× (data
  `pctOfIfs:70.56`), `"75.05"` 0×, `"IQR"` 1× plus the IQR data values `26084` / `27918` (ms,
  rendered by the panel as 26.08 s / 27.92 s), `"complex-real"` 1×,
  `"11654352"` 1×, `"11,654,352"` 1×, `"13314640"` 1×, `"Diff — 87 dead"` 1×,
  `"v0.3.0"` 1× (version pill), `"Python 3.13"` 1×. The workbench carries the
  gate1 / aarch64 / complex-image dataset switcher (3 pills, default gate1),
  the aarch64 Diff tab, the Boot Latency panel (explicit IQR row), and the
  Live Monitor bridge tab.
- Previous bundle `index-BKofaHlu.js` (379,338 B, deployed from
  `a13eb9b0`) is superseded.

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
- Note (A18): the video's end card reads "188 tests pass · HEAD 7a1b040a"
  — true when the video was rendered at A17, now one round behind the
  current code (198/198 at `bc2da9fd`). The video is NOT re-rendered in
  A18; whether a v6.2 re-render is needed is a parent decision (the
  workbench now shows the complex-image dataset, which the video's
  complex segment already describes).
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
- **A18 dead-export grouping (10 Dec 2026):** `--advise` now groups the
  exported symbols each removed library takes with it, by kind
  (FUNC → OBJECT → NOTYPE → OTHER, max 3 example names per group,
  alphabetical, deterministic). Pure-TypeScript `.dynsym` reader
  (ELF64 little-endian, section-header + PT_DYNAMIC fallback,
  bounds-checked; non-ELF / no-dynsym / truncated → `unknown`, never a
  partial zero). Gate 1 `diff --advise`: **458 dead exports removed —
  425 FUNC / 13 OBJECT / 20 NOTYPE (across 10 libraries)**; the shipped
  9-lib `optimize --transient-log --advise` variant: **441 total —
  411 FUNC / 12 OBJECT / 18 NOTYPE (across 9 libraries)**. The 467-symbol
  headline (A15) is the 11-library total; the CLI shows 458 by default
  because `libslog2parse.so.1` is cold-kept (9 symbols) and `libjail.so.1`
  is guard-kept (17 symbols) — the gap is explained, not hidden. No CVE/
  OSV mapping is claimed: no offline CVE data was available, so the
  symbol-level grouping was chosen instead (documented choice).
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
  clean image. The A17 run logged 5 parser warnings (unknown `[-optional]`
  attribute, 4 named script blocks treated generically) — nothing crashed
  or dropped. **A18 (10 Dec 2026, same day) fixes all 5 at the parser root:
  `[-optional]` is now a known mkifs attribute, the 4 named `.sh` blocks
  are parsed as `script` entries (with shebang + block lines), and only
  canonical `.script`/`startup-script` sets `build.script`. Re-run on the
  same file: exit 0, 310 files, 98 shared-object nodes, 0 missing,
  0 warnings** (`analyze-rpi4.json` byte-identical to the A17 run — only
  the 5 warning lines left the log). 3 regression tests in
  `tests/buildFile-rpi4.test.ts` (verbatim rpi4.build excerpts).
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
  (`index-CuUcMLY5.js`, live: `IQR` 1×, `26084` / `27918` present).

## Complex-image dataset live in the workbench (A18, 10 Dec 2026)

- The 40 MB complex image (Python 3.13 app server, A15 evidence) is now a
  third dataset in the live workbench switcher — **87 dead / 13,314,640 B
  (33.21%), 76 removed / 11,654,352 B (29.07%), 8,933 symbols,
  IFS 40,089,740 → 29,727,972 B (−25.85%)**, workload 20/20 HTTP GET,
  iperf3 629 Mbits/s, 0 `ldd:FATAL` on re-boot. All numbers copied verbatim
  from `docs/evidence/complex-image/` (diff/optimize/re-diff JSON), never
  re-measured in A18; coordinator cross-checked every figure against the
  evidence files (dead rows Σ 13,314,640 B; symbols 7,805 + 976 + 152 =
  8,933; maps 1,324/1,496; processes 21/22).
- Honest limits: no DT_NEEDED graph for this image (no `--elf-dir`
  analyze was captured, so closure size = node size; stated in the UI);
  the Missing Libraries KPI shows 9 rows for 7 distinct libraries
  (`libiconv`, `libncursesw` duplicated by 2 needers — verbatim from the
  evidence anomalies); the pre-existing inspector "0 B" quirk for
  multi-segment paths was not fixed (out of scope). One coordinator
  correction: `distinctObjects` 78 → 77 (the empty-string anonymous
  mapping is not an object; the union of both snapshot files is 77).
- Proof: `web/src/data/complex-analysis.json` (582 nodes) +
  `web/src/data/complex-diff.json` (87 dead rows) + `ComplexDiffPanel.tsx`,
  all in the repo; live bundle `index-CuUcMLY5.js` carries the markers
  (`"complex-real"`, `"11654352"`, `"Diff — 87 dead"` — see § Live workbench).

## Benchmark: 40 MB → 29.73 MB trim (A18, 10 Dec 2026)

- **OTA / transfer bytes (measured, file size only): −10,361,768 B raw
  (−25.85%) per IFS update; −3,819,332 B gzip -9 (−25.41%)**
  (stock gzip -9 15,031,110 B → optimized 11,211,778 B; mkifs does not
  compress this IFS, so gzip -9 is the transfer-compression proxy).
  This is a file-size saving, measured directly — NOT a boot or runtime
  speedup.
- **Boot latency: NULL RESULT — no measurable effect.** QEMU 8.2.2,
  10+10 interleaved runs, launch → first `Startup complete` line:
  stock median 9,540 ms (n=7 full boots, range 6,547–17,188 ms, IQR
  6,886–12,560 ms) vs optimized median 7,492 ms (n=6, range
  6,613–15,998 ms, IQR 6,712–11,177 ms); the −2,048 ms median delta is
  smaller than the noise and the ranges/IQRs overlap almost completely.
  7 runs were degraded (`No system file system, giving up`, mount
  `Invalid argument`, ~2.0–2.4 s) and are not comparable — same bimodal
  pattern as Round 2. Do NOT claim any boot speedup.
- **Guest RSS: no measurable change.** From the existing A15 snapshots
  (n=1 per variant/state, Σ `privateMemBytes`): idle 61,825,024 B →
  61,591,552 B (−0.38%), loaded 75,624,448 B → 75,235,328 B (−0.51%);
  the workload.py process is identical at 12,767,232 B in both variants
  (and opt-v1 idle was actually HIGHER than stock). The trim removes
  disk/flash bytes, not resident memory — the same processes run on both
  variants.
- Host-side proxy only: QEMU host process VmHWM at the boot marker,
  full-boot median 465,980 KiB stock vs 435,326 KiB optimized
  (−30,654 KiB, −6.58%, ranges non-overlapping) — plausibly fewer guest
  pages faulted in. This is NOT guest RSS and must not be quoted as
  "30 MB memory saved".
- Not measured: flash write time (no flash in the QEMU setup), OTA wall
  time (bandwidth-dependent; only bytes reported), decompression time
  (IFS is stored uncompressed — no decompression step exists).
- Proof: `docs/evidence/benchmark-complex/` (README, `numbers.json`,
  `runs.jsonl` — 20 rows, 20 raw serial logs, batch transcript, boot
  script, raw `.ifs.gz` files, SHA256SUMS verified 27/27 OK).

## A18 commit history (10 Dec 2026)

- Part 1 — `bc2da9fd` (46 files): EVIDENCE.md video v6.1 sync (this file
  at its A17 state), README + package version 0.1.0 → 0.3.0 (package.json,
  web/package.json, workbench version pill), parser fix for the 5
  rpi4.build warnings + 3 regression tests, complex-image dataset live
  in the Pages workbench, symbol-level dead-export grouping in `--advise`
  + 7 tests, `docs/evidence/benchmark-complex/` (10+10 QEMU boot batch,
  gzip -9 sizes, runs.jsonl, SHA256SUMS 27/27 OK). CI 48586432446 + Test
  action 48586432259 + Pages 48586431977 green; live bundle
  `index-CuUcMLY5.js` (620,246 B). Tests 198/198.
- Part 2 — evidence-sync commit (this file + external-build README
  wording fix): fills this file with the part 1 HEAD + CI runs + Pages
  bundle verified live. The code tree is identical to `bc2da9fd` except
  these two files; tag `v0.3.0` is cut on this commit.
- Hygiene v5.2: every new/changed file in parts 1–2 scanned with
  `jin_flag_ledger.py scan-file` — 0 findings (see coordinator report).
  No security notice execution-risk during A18.
- Not in A18: aarch64 networked/storage e2e (Rank 5 probe runs separately
  in /tmp and does not block this round), npm publish (blocked on
  NPM_TOKEN), PR #105 follow-up (unposted).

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
| `docs/evidence/external-build/` | A17 external validation: official QNX SDP 8.0 RPi 4 BSP `rpi4.build` + `analyze` log/JSON (310 files, 98 shared objects), README, SHA-256; A18 parser fix → 0 warnings, 3 regression tests |
| `docs/evidence/benchmark-complex/` | A18 benchmark: 40 MB → 29.73 MB trim — gzip -9 sizes, OTA bytes, 10+10 QEMU boot batch (null result), guest RSS from A15 snapshots, `numbers.json`, `runs.jsonl`, SHA-256 (27/27 OK) |
