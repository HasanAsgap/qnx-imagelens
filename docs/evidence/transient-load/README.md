# Evidence — proactive transient-load capture (Rank 5, A16)

All commands were run from the repo root on 10 Dec 2026 against the
real Gate 1 data (build
`hidden_files/gate0-build-20261202-195936/output/build/ifs.build`,
runtime `hidden_files/gate1-20261205-003940/imagelens-runtime.json`,
ELF dir `hidden_files/gate1-20261205-003940/elf-flat`,
`--image-bytes 10852928`).

## Result — the transient trace alone reproduces the shipped 9-lib variant

| Run | Removed | Saving | libjail.so.1 |
|---|---|---|---|
| `diff` (no transient log) — `diff-gate1-before.json` | 11 dead / 11 removable | 518,160 B | dead, removable |
| `optimize --transient-log ifconfig-libjail.lddebug.txt` — `optimize-transient.log` / `optimize-transient.json` | **9** | **451,952 B (4.2%)** | **auto-protected (transient-log)** |
| Reference: `optimize --boot-log qemu-opt.log` — `optimize-bootlog.log` | 9 | 451,952 B | auto-protected (boot-log) |

`cmp optimized-transient.build optimized-bootlog.build` → **identical**:
the proactive trace produces byte-for-byte the same optimized
`.build` as the reactive boot-log guard — with no `--boot-log` and no
failed boot. The second kept library in both variants is
`libslog2parse.so.1` (DT_NEEDED by cold `bin/slog2info`, the
Optimizer's closure guard).

The guard evidence, verbatim from `optimize-transient.log`:

```text
+ lib/libjail.so.1: transient LD_DEBUG docs/evidence/live-bridge/libjail-loader-test3.txt:11: ifconfig loads libjail.so.1 (load (DT_NEEDED/dlopen), loaded): libs: load_object: attempt load of libjail.so.1
```

## Files

| File | Proves |
|---|---|
| `ifconfig-libjail.lddebug.txt` | Verbatim copy of the real A15 trace `docs/evidence/live-bridge/libjail-loader-test3.txt`: `LD_DEBUG=libs ifconfig` loads `libjail.so.1` (line 11, `load_object: attempt load`, `searchpath ... success`). The single input to the proof run. |
| `on-j-libjail.lddebug.txt` | Verbatim copy of `libjail-loader-test.txt`: `/proc/boot/on -j` dlopens `libjail.so.1` (line 3) + `libsocket.so.4`; the control run without `-j` loads no libjail. Reference only — the proof uses the ifconfig trace alone. |
| `diff-gate1-before.json` | Gate 1 diff with no transient log: 11 dead / 11 removable, 518,160 B. |
| `diff-gate1-transient-advise.json` | Gate 1 diff with `--transient-log` + `--advise`: `transientLoads` (1 load: ifconfig → libjail.so.1, line 11, loaded) and `advice` (KEEP libjail high-risk, KEEP libslog2parse medium-risk, REMOVE 9, KEEP 24 loaded libs). |
| `optimized-transient.build` | Optimized `.build` from the transient trace only (9 removed). |
| `optimized-bootlog.build` | Optimized `.build` from the boot-log guard (reference). Byte-identical to the transient one. |
| `optimize-transient.log` / `optimize-bootlog.log` | Human CLI output of both runs. |
| `optimize-transient.json` | Machine-readable optimize result (removed 9, savings 451,952, `autoProtected` with transient evidence). |
| `trace-a15-processes.json` | Tracelogger decode parsed by `parseTraceprinterText`: 23 PROCCREATE_NAME events / 21 unique processes from `docs/evidence/live-bridge/trace-a15.txt` (2,505 events, 3 s idle capture). Processes only — no library information exists in that trace class (see below). |

## Supported trace formats (parser: `src/diff/transient.ts`)

- **LD_DEBUG=libs** (stderr of `ldqnx`): `libs: dlopen("...",N)` and
  `libs: load_object: attempt load of ...` lines; success is marked
  by `object ... loaded` or `searchpath ... success`. The loader
  binary is recorded only when the trace names it (`# loader:`,
  `=== LD_DEBUG=libs <binary>:` or `=== TEST <n>: <binary>:`);
  otherwise it is `null` and the load is still protected.
- **traceprinter-decoded kernel text**: PROCCREATE_NAME events give
  transient process names only. The binary `.kev` file is not in the
  repo (git-excluded; decoding needs `traceprinter` on the target).

## Honest limits

- A trace covers only the processes it was run against. The A15
  idle capture (`trace-a15.txt`) contains no `ifconfig` / `on` — it
  cannot prove what it never saw. Capture the boot binaries you care
  about and feed every trace; `--boot-log` remains the safety net
  for a loader nobody traced.
- Template-constructed dlopen names (`lib%s.so`) are only visible
  when the load is actually attempted.
