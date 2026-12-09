# Evidence — QNX ImageLens, Gate 1 + 9-lib shipped variant

Every number in the README's Gate 1 section can be checked here in under a
minute — no SDP, no target, no account. Files are verbatim tool output
unless noted. `.ifs` binaries are NOT stored here: they are reproducible
with `mkifs` from the `.build` files below (see "Reproducibility").

## The headline, in one table

| | 11-lib (Gate 1, comparison only) | **9-lib (shipped)** | 10-lib (comparison only) |
|---|---|---|---|
| Removed | 11 libs | **9 libs** | 10 libs |
| Kept (guard) | — | `libslog2parse.so.1` (closure) + `libjail.so.1` (protected) | `libslog2parse.so.1` (closure) |
| Uncompressed saving | 518,160 B (4.77%) | **451,952 B (4.16%)** | 477,232 B (4.40%) |
| IFS (mkifs, measured) | 10,392,388 B | **10,453,972 B** | 10,429,268 B |
| Compressed saving | 460,540 B | **398,956 B** | 423,660 B |
| `ldd:FATAL` in boot log | 1× (`libjail.so.1`) | **0** | expected 1× (removes `libjail.so.1`; no separate 10-lib boot log captured) |
| `[missing-lib]` in re-diff | 1× (`libslog2parse.so.1`) | **0** | 1× (`libslog2parse.so.1` — removed in this variant) |
| Exported symbols removed | 467 (434 FUNC + 13 OBJECT + 20 NOTYPE) | **441 (411 FUNC + 12 OBJECT + 18 NOTYPE)** | 458 (425 FUNC + 13 OBJECT + 20 NOTYPE) |

## File index

### Original image (Gate 1, 5 Dec 2026)

| File | Proves |
|---|---|
| `qemu-serial.log` | Original boot: banner, `Startup complete`, SSH up. |
| `diff-real.json` | Gate 1 Diff: 11 dead, 518,160 B, 9 cold binaries, 22 mapped-but-not-in-image anomalies. |
| `pidin-20261202-195936.txt`, `proc-boot-20261202-195936.txt`, `gate0.md`, `gate0-run-20261202-195936.log`, `boot-20261202-195936.log`, `ssh-20261202-195936.log` | Gate 0 records (2 Dec 2026) — the run before Gate 1. |

### 11-lib comparison variant (Gate 1, 5–6 Dec 2026)

| File | Proves |
|---|---|
| `qemu-opt.log` | Re-boot log: 1× `ldd:FATAL: Could not load library libjail.so.1` while `io-sock` starts; otherwise `Startup complete`, same 19 processes. |
| `diff-optimized.json` | Re-diff: 0 dead beyond the kept libs is NOT the story here — it flags 1 `[missing-lib]` anomaly (`libslog2parse.so.1`, needed by `slog2info`). |
| `optimized.build` | The 11-removal build (pre-guard Optimizer, 6 Dec 2026). Kept for comparison only. |

### 9-lib shipped variant (10 Dec 2026)

| File | Proves |
|---|---|
| `optimized-9lib.build` | The shipped build: exactly 9 lines commented out (`# IMAGELENS-REMOVE:`), nothing else changed. |
| `optimize-9lib.log` | Optimizer run (current HEAD): removed 9, kept 2 with reasons — `libjail.so.1` on `--protect` (runtime load, `ldd:FATAL` if removed), `libslog2parse.so.1` via the DT_NEEDED closure guard (cold `slog2info`). IFS cross-check 9/9 found, 0 missing. The two `WARN:` lines at the end ARE the guard keeps, not errors. |
| `mkifs-9lib.log` | `mkifs` rebuild: 0 warnings; reproduces the exact size 10,453,972 B (see "Reproducibility"). |
| `inspect-ifs-9lib.txt` | `inspect-ifs` on the shipped image: 10,453,972 bytes, 92 dirents (55 files, 8 dirs, 29 symlinks), SHA-512 OK. |
| `qemu-9lib.log` | Shipped re-boot log, verbatim: `Startup complete`, **0 `ldd:FATAL`**. |
| `imagelens-runtime-9lib.json` | Collector snapshot from the shipped re-boot: 19 processes, 53 objects. |
| `rediff-9lib.json` | Re-diff of the shipped image: only 2 dead verdicts — exactly the two guard-kept libraries; **0 `[missing-lib]` anomalies**; warnings `[]`. Re-running the Optimizer on this image with the same guards removes 0 more (fixpoint — verified 10 Dec 2026 with `--protect libjail.so.1`). |

### 10-lib comparison variant (10 Dec 2026)

| File | Proves |
|---|---|
| `optimized-10lib.build` | 10 removals (keeps only `libslog2parse.so.1` via the closure guard). |
| `optimize-10lib.log` | Optimizer run (current HEAD): removed 10, 477,232 B; IFS cross-check 10/10 found, 0 missing. |
| `mkifs-10lib.log` | `mkifs` rebuild: 0 warnings; reproduces the exact size 10,429,268 B. |
| `inspect-ifs-10lib.txt` | `inspect-ifs`: 10,429,268 bytes, 91 dirents (54 files, 8 dirs, 29 symlinks), SHA-512 OK. |

### Second image (stock mkqnximage + custom hello app, 9–10 Dec 2026)

| File | Proves |
|---|---|
| `second.build` | Second image buildfile (73 files): stock image + hello app, all 11 dead removed. |
| `mkifs-second.log` | `mkifs` rebuild: 0 warnings; reproduces the exact size 10,400,844 B. |
| `qemu-second.log` | Second boot log, verbatim: `Startup complete`, hello app printed — and 1× `ldd:FATAL libjail.so.1`, reproducing the known edge on a second image. |
| `imagelens-runtime-second.json` | Collector snapshot from the second boot: 19 processes, 53 objects. |
| `rediff-second.json` | Re-diff: **0 dead / 0 removable / 0 warnings**; 1 `[missing-lib]` anomaly (`libslog2parse.so.1`, needed by cold `slog2info`) — the same edge as the 11-lib case, reproduced independently. |

### Gate 2 — aarch64 validation (10 Dec 2026)

The same collector + the same static-vs-runtime method, on a second
architecture (QNX 8.0 aarch64le, QEMU `virt`, custom board startup —
`startup-qemu-virt` is missing from this SDP, so Gate 2 wrote it from
scratch). Full story and reproduction: `aarch64/README.md`. Raw
evidence: `docs/evidence/aarch64/`.

| | Full image | Optimized image |
|---|---|---|
| IFS (mkifs, measured) | 9,588,804 B | **3,760,196 B** |
| Saving | — | **5,828,608 B (60.79%)** |
| Dead libs (live diff) | 18 / 7,215,768 B (75.25%) | 3 latent only (kept: libm, libz, libslog2parse) |
| Snapshot | 5 processes, 0 errors | 5 processes, 0 errors |

Honest limit: diskless + no network stack, so the disk/network/crypto
stacks are dead *in this configuration* — 75.25% / 60.79% are not a
claim about a full production image. The generic timer (PPI 27/28)
appears not to tick (`sleep` / `mount /dev/shmem` hang).

## Reproducibility

From the repo root, with QNX SDP 8.0 sourced and the working directory set to
the mkqnximage output dir (so the `.build` file's relative paths resolve):

```bash
source ~/qnx800/qnxsdp-env.sh
cd hidden_files/gate1-20261205-003940/mkqnximage-out   # (private working copy, not in repo)
mkifs <repo>/docs/evidence/optimized-9lib.build /tmp/check-9lib.ifs
# -> 10,453,972 bytes, 0 warnings (verified 10 Dec 2026)
mkifs <repo>/docs/evidence/optimized-10lib.build /tmp/check-10lib.ifs
# -> 10,429,268 bytes, 0 warnings
mkifs <repo>/docs/evidence/second.build /tmp/check-second.ifs
# -> 10,400,844 bytes, 0 warnings
```

The rebuilt `.ifs` bytes differ from the frozen images only in the embedded
build-date payload (compressed region); sizes match exactly. The frozen
`.ifs` files themselves are not stored in the repo.

Parser check (no SDP needed, current HEAD):

```bash
npm run build && npm test   # 128/128
node dist/src/cli.js parse docs/evidence/optimized-9lib.build   # 0 warnings
node dist/src/cli.js parse docs/evidence/second.build           # 0 warnings
```

## What is NOT claimed here

- The 10-lib variant's `ldd:FATAL` is **expected, not boot-logged**: it removes
  `libjail.so.1`, the same mechanism that prints `ldd:FATAL` in the 11-lib
  boot log. No separate 10-lib boot log was captured.
- The re-diff of the shipped 9-lib image still lists the two kept libraries
  with verdict `dead` (never mapped in the snapshot). That is the Diff's
  verdict; the Optimizer's guards keep them anyway, and re-running the
  Optimizer removes 0 more. "0 removable" means 0 the Optimizer will remove.
- The resmgr (`/dev/imagelens`, `--serve` mode) is implemented in
  `src/collector/resmgr.c/.h` but was **not** running during Gate 1 — the
  collector ran with `--once`. No live `--serve` run is claimed.
