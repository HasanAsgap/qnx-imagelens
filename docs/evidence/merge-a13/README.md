# Merge re-run — ronde A13 (10 Dec 2026)

Re-run of the A12 merge claim with the committed CLI (`HEAD 7883c499`).

## Command (all three)

```bash
node dist/src/cli.js diff <stock-ifs.build> \
  --runtime docs/evidence/imagelens-runtime-9lib.json \
  [--runtime docs/evidence/imagelens-runtime-second.json] \
  --elf-dir <gate1-elf-flat> --image-bytes 10852928 --json
```

Buildfile: the stock x86_64 buildfile
`mkqnximage-out/output/build/ifs.build` (identical content to the shipped
`samples/mkqnximage-default.build`).

## Results

| Run | Dead rows | Savings (B) |
|---|---|---|
| Merged: 9-lib + second-image snapshots (38 procs, 2,112 maps) | **11** | 518,160 |
| Single: 9-lib snapshot only (19 procs, 1,057 maps) | 11 | 518,160 |
| Single: second-image snapshot only (19 procs, 1,055 maps) | 11 | 518,160 |

## Correction of the A12 "keeps dead at 16" claim

The A12 report said merging the two real x86_64 snapshots "keeps dead at
16". That number could NOT be reproduced in A13. Eight buildfile /
snapshot combinations were tried against the same CLI — stock
`ifs.build`, `samples/mkqnximage-default.build`,
`docs/evidence/optimized-9lib.build`, `docs/evidence/second.build`,
`system.build`, `samples/minimal-qemu.build`,
`samples/with-include.build`, `samples/desktop.build` — and every run
gives 0, 1, 2, or 11 dead rows; none gives 16. The Gate 1 original
snapshots merged give 11 as well.

The honest number is **11** (518,160 B): the merged dead set equals each
snapshot's dead set, because both snapshots map the identical object
set. `README.md` (§ status table + § merge) and `DEVPOST-DRAFT.md`
(§ multi-snapshot merge) were corrected 16 → 11 in A13, naming the
stock buildfile.

## Files

| File | What it is |
|---|---|
| `diff-merged-9lib-second.json` | Merged diff vs stock buildfile (dead 11). |
| `diff-single-9lib.json` | Single-snapshot diff, 9-lib only (dead 11). |
| `diff-single-second.json` | Single-snapshot diff, second image only (dead 11). |
| `snapshot-a13-idle.json` | Live snapshot A — idle boot, 19 procs, 1,044 maps (QEMU 10 Dec 2026). |
| `snapshot-a13-slog2info.json` | Live snapshot B — boot + `slog2info -W` live, 20 procs, 1,094 maps. |
| `diff-single-a13-idle.json` | Single-snapshot diff, idle only (dead 11, 518,160 B). |
| `diff-single-a13-slog2info.json` | Single-snapshot diff, slog2info live only (dead 10, 477,232 B). |
| `diff-merged-a13.json` | Merged diff, idle + slog2info (dead 10, 477,232 B). |
| `SHA256SUMS` | SHA-256 of the JSON files. |

## Two real workloads — live proof (session-a13, 10 Dec 2026)

Same stock buildfile, same CLI, but the two snapshots are two REAL
different workloads captured live in one QEMU session
(`docs/evidence/resmgr-live/session-a13.sh`):

| Run | Dead rows | Savings (B) |
|---|---|---|
| Single: idle boot A (19 procs, 1,044 maps) | **11** | 518,160 |
| Single: boot + `slog2info -W` B (20 procs, 1,094 maps) | **10** | 477,232 |
| Merged: A + B | **10** | 477,232 |

`libslog2parse.so.1` is **dead** in the idle diff and **loaded** in B and
in the merged diff, `loadedByPids: [856083]` — the `slog2info -W`
process (pid 856083, NANOSLEEP wait mode). The merge rescues exactly
that one library: **11 -> 10 dead, 518,160 -> 477,232 B (40,928 B)**.
The idle diff reproduces Gate 1 exactly (11 dead / 518,160 B).

Why `-W` and not a re-run loop: `slog2info` without `-W` exits in ~3 s,
and the collector scans /proc sequentially over ~10 s, so a short-lived
instance is dead before its turn — re-run loops missed 3/3 attempts in
runs 2 and 3. `slog2info -W` listens for new prints until killed, so it
is a stable long-lived process mapping the library.
