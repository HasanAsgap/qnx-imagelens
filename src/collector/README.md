# ImageLens native collector (QNX 8.0 target, C)

Small C program that reads live process state through the native `/proc`
`devctl()` API and emits one JSON snapshot (`imagelens-runtime/v1`).
It is the **Tech tie-breaker** of the entry: the Static-vs-Runtime Diff
is only real if the runtime side comes from the target itself, not from
SSH `pidin` scraping.

## Files

| File | What it is |
|---|---|
| `collector.h` / `collector.c` | Snapshot engine: `/proc` walk + `DCMD_PROC_INFO` / `DCMD_PROC_MAPINFO` / `DCMD_PROC_MAPDEBUG*` + JSON emit. No resmgr, no networking. |
| `main.c` | CLI: `--once` (print JSON now) / `--out FILE` / `--serve` (resmgr). |
| `resmgr.h` / `resmgr.c` | `/dev/imagelens` resource manager: serves a fresh snapshot on every read. Day 3 stretch — `--once` is the Gate 1 path. |
| `PORTING-NOTES.md` | **Read before Gate 1.** Every assumption the compile + run must verify, plus the JSON schema. |

## Build (Gate 1 — needs SDP + D1 go-ahead, do NOT run before then)

```sh
source ~/qnx800/qnxsdp-env.sh
qcc -Vgcc_ntox86_64 -O2 -Wall -o imagelens-collector \
    src/collector/collector.c src/collector/main.c src/collector/resmgr.c
file imagelens-collector   # must say: ELF 64-bit LSB, x86-64
```

## Run on the target (Gate 1 primary path — no image rebuild needed)

```sh
# from the host, after the Gate 0 image has booted in QEMU and SSH is up:
scp -P 2222 imagelens-collector root@localhost:/tmp/
ssh -p 2222 root@localhost /tmp/imagelens-collector --once > snapshot.json
# then on the host:
node dist/src/cli.js diff samples/gate0-like.build \
    --runtime snapshot.json --elf-dir samples/synthetic-elfs/gate0-like --json
```

## Run on the target (stretch — resmgr)

```sh
ssh -p 2222 root@localhost /tmp/imagelens-collector --serve &
ssh -p 2222 root@localhost "cat /dev/imagelens" > snapshot.json
```

## What the snapshot contains

One JSON document: every process (`pid`, `parent`, `exe` path,
`threads`, `privateMemBytes`, `startTimeNs`) and every memory mapping
(`vaddr`, `size`, `flags`, `object` path for `MAP_ELF` mappings).
The host Diff matches objects to image files by **basename** (the
kernel's MAPDEBUG path may be a host-side build path — see
PORTING-NOTES.md §3).

## Status

- **Pre-build (5–7 Des):** source written against the real SDP 8.0
  headers. **Never compiled, never run.** That is Gate 1's job.
- **Gate 1 (10 Des):** compile with `qcc`, run `--once` over SSH,
  Diff end-to-end. `--serve` after `--once` is proven.
