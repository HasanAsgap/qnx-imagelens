# Evidence — complex application-heavy image, ronde A15 (Rank 1)

One realistic multi-service QNX 8.0 x86_64 image, built end-to-end:
boot → collect (2 workloads) → diff → optimize → re-boot → re-diff,
with the re-boot verification loop catching real regressions and fixing
them before shipping. Every number below is measured, not modeled.

## The headline (FINAL shipped variant)

| | Original image | Optimized image (FINAL) |
|---|---|---|
| IFS file | 40,089,740 B (`complex.ifs`, sha256 `8dbbc65f…240`) | **29,727,972 B** (`optimized-complex.ifs`, sha256 `2607b9ed…f7a8d`) |
| IFS file shrink | — | **−10,361,768 B (−25.8%)** |
| Dead shared objects (diff) | 87 / 13,314,640 B (33.2% of image) | 11 left, all guard-kept (see below) |
| Removed by optimizer | — | **76 shared objects, 11,654,352 B uncompressed (29.1% of image)** |
| Exported symbols removed | — | **8,933 (7,805 FUNC + 976 OBJECT + 152 NOTYPE)** |
| Processes (pidin snapshot) | 21 idle / 22 loaded | 21 idle / 22 loaded (same set) |
| Boot log `ldd:FATAL` | 0 | **0** |
| Re-diff | — | 11 dead = exactly the 11 guard-kept libs; **0 further removable, 0 new missing-library anomalies** |
| Workload on optimized image | — | `workload.py` exit 0, 20/20 HTTP GETs, sha256 digest identical to original run |

## What the image is

Base: the stock mkqnximage x86_64 `ifs.build` from Gate 1, verbatim
except the replacements listed in `gen-complex-build.py` (image size
20m → 128m, `LD_LIBRARY_PATH` gains `/proc/boot/usr/lib`, local copies
of `startup.sh` / `mount_fs.sh` / `start_net.sh` / `build/*` /
`qtd_public_key.pem`). Added, all from the SDP 8.0 sysroot:

- **Python 3.13 runtime**: binary + `libpython3.13.so.1.0` + 394 curated
  stdlib `.py` files + **all 75 `lib-dynload` extension `.so` files**.
- **Tooling**: `curl` (+`libcurl`/`libcares`), `openssl`, `iperf3`
  (+`libiperf`), `libssl.so.3`, `libbz2`, `liblzma`.
- **Shipped-but-unused stacks** (the dead-weight candidates, documented
  not hidden): GPU stack (`libEGL`, `libGLESv2`, `libvulkan`,
  `libscreen`, `libWFD`, `libswblit`), TPM2 stack (`libtss2-esys/-mu/-sys`),
  `libzstd`, `libexpat`, `libxml2`, `libncursesw`, `libc++`.
- **App** (`app/`): `httpd.py` (Python `http.server` on :8080, `/health`
  JSON + 1 MiB `testfile.bin`), `workload.py` (SHA-256 loop, TLS context,
  20× HTTP GET, bz2/lzma round-trips, csv/struct/array/math/datetime),
  `stdlib-smoke.py` (100-module stdlib import diagnostic).

Services at boot: stock networking + sshd (from the disk) + Python app
server + iperf3 server. Workloads: idle, then active (workload.py,
`openssl dgst`, target `curl`, iperf3 client 552–665 Mbits/s loopback,
host `curl` 1 MiB download byte-identical, `scp` upload byte-identical).

Deliberately NOT included (documented, not hidden):

- `libsqlite3.so.1`: does not exist anywhere in the SDP 8.0 target tree,
  so Python's `_sqlite3` extension can never load on target; the SQLite
  workload was dropped. Same for `libffi.so.8`/`libffi.so.6` (`ctypes`),
  `libpanelw.so.1`, `libtss2-tctildr.so.1`, `libedit.so.0`,
  `libncursesw.so.1` (sysroot ships `.so.6.4` only).
- `libicudata.so.67.1` (28 MB): nothing in the image links ICU;
  including it only to delete it would be padding.
- Python test suites / GUI / IDE extras (`test`, `tkinter`, `idlelib`,
  `lib2to3`, `asyncio`, `multiprocessing`, `unittest`, `xml`, `zoneinfo`,
  …): not part of the app server's import closure.
- `.sym` files: debug symbols, never shipped in the stock image.

## How it was built and run (reproduce)

```sh
cd docs/evidence/complex-image
python3 gen-complex-build.py            # -> complex.build (587 entries, 0 parse warnings)
node ../../dist/src/cli.js parse complex.build --json   # -> parse-complex.json
python3 ../../tools/stage-elf-dir.py parse-complex.json elf-flat   # 517 files, 151 ELF
source ~/qnx800/qnxsdp-env.sh
mkifs -v complex.build complex.ifs      # -> 40,089,740 B, SHA-512 OK (inspect-complex.txt)
./boot-complex.sh                       # QEMU 8.2.2, -m 512, -kernel complex.ifs, disk-qemu.vmdk, hostfwd 2222->22 + 8080->8080
# SSH: ssh -i ~/.ssh/id_ed25519 -p 2222 root@127.0.0.1
# snapshots: /tmp/imagelens-collector --once (idle, then loaded)
node ../../dist/src/cli.js diff complex.build --runtime snapshot-idle.json --runtime snapshot-loaded.json \
  --elf-dir elf-flat --disk-elf-dir disk-elf-dir --boot-log boot-complex.log --image-bytes 40089740 --json
node ../../dist/src/cli.js optimize complex.build --runtime snapshot-idle.json --runtime snapshot-loaded.json \
  --elf-dir elf-flat --ifs complex.ifs --boot-log <gate1 qemu-opt.log> --disk-elf-dir disk-elf-dir \
  --image-bytes 40089740 --protect <libs…> --out optimized-complex.build
mkifs -v optimized-complex.build optimized-complex.ifs
./boot-optimized-complex.sh             # re-boot, re-run workloads, re-collect, re-diff
```

Disk: `disk-qemu` + `disk-qemu.vmdk` are a working copy of the
regenerated disk from `hidden_files/boot-latency-a13/mkqnximage-regen/`
(the Gate 1 disk no longer mounts — its qnx6 filesystems refuse with
`Invalid argument` on all three partitions after an unclean kill; the
stock image + that disk fails identically, so the disk, not the complex
image, is at fault; see `boot-complex.log` first attempt vs the control
boot in `/tmp/ctrl-gate1`). The disk copy is local-only scratch, not
part of the commit set. QEMU note: `qemu-system-x86` was reinstalled
via apt after a VM replacement wiped it (same 8.2.2 build as Gate 1).

## The iteration the verification loop forced (read this before quoting)

Snapshot-based diff cannot see libraries that are loaded lazily by a
short-lived process and unloaded before the snapshot. Re-booting and
**re-running the workload** on each optimized image caught three
such chains; each was fixed with the optimizer's own `--protect`
mechanism (snapshot-invisible runtime load — the same class as
`libjail.so.1`):

| Variant | Removed | Saving | Regression caught by re-running the workload |
|---|---|---|---|
| v1 (files were `optimized-complex.build`/`.ifs`, overwritten by FINAL — see note) | 83 | 12,507,176 B (31.2%) | `workload.py` exit 1: `LookupError: unknown encoding: idna` — `socket.getaddrinfo` needs the `idna` codec, which needs `unicodedata.cpython-313.so` (704,152 B). Re-diff alone looked clean (only the 4 guard-kept libs dead) — the workload run, not the re-diff, caught it. |
| v2 (`optimized-complex-v2.build/.ifs`) | 82 | 11,803,024 B (29.4%) | `decimal` + `urllib.request` import failures: `decimal` → `_pydecimal` → `contextvars` → `_contextvars.so` (8,008 B); `urllib.request` → `tempfile` → `random` → `_random.so` (18,792 B). |
| v3 (`optimized-complex-v3.build/.ifs`) | 77 | 11,683,088 B (29.1%) | stdlib smoke found `cProfile` → `_lsprof.so` (28,736 B). |
| **FINAL (`optimized-complex.build/.ifs`)** | **76** | **11,654,352 B (29.1%)** | **No regression: workload exit 0, smoke 89/100 (see below).** |

Note on v1 artifacts: the v1 `.build`/`.ifs` and `optimize-complex.log`
were overwritten when FINAL was written to the same filenames. What
survives of v1: `boot-optimized-complex-v1.log`, `snapshot-opt-idle.json`,
`snapshot-opt-loaded.json`, `workload-run-opt.log` (the crash log),
`rediff-complex-v1.json`. The v1 numbers above (83 / 12,507,176 B) are
from the session transcript of that optimize run. Likewise the original
`workload-result.json` (10:29 run, pid 909334) was overwritten by the
final run's file; its numbers survive in the transcript and are quoted
below — the headline figures are identical in both runs (same sha256
digest `bb2657a2…`, 20/20 HTTP GETs).

## The 11 kept libraries (re-diff dead set = exactly this list)

| Library | Bytes | Why kept |
|---|---|---|
| `lib/libjail.so.1` | 25,280 | boot-log auto-protect (Rule 1d): Gate 1 `qemu-opt.log:18` `ldd:FATAL` — same `io-sock` + `start_net.sh` path. Loader now identified, see `../live-bridge/README.md` (`ifconfig` loads it on every run). |
| `lib/libslog2parse.so.1` | 40,928 | closure guard: DT_NEEDED by cold `bin/slog2info`. |
| `usr/lib/libcurl.so.12` | 638,544 | closure guard: DT_NEEDED by cold `usr/bin/curl` (curl ran and exited before snapshot 2 — the snapshot-timing gap the guard exists for). |
| `usr/lib/libcares.so.8` | 102,712 | closure guard: DT_NEEDED by cold `curl` + `libcurl`. |
| `unicodedata.cpython-313.so` | 704,152 | `--protect`: `idna` codec via `socket.getaddrinfo` (v1 regression). |
| `_contextvars.cpython-313.so` | 8,008 | `--protect`: `decimal` → `_pydecimal` → `contextvars` (v2 regression). |
| `_random.cpython-313.so` | 18,792 | `--protect`: `urllib.request` → `tempfile` → `random` (v2 regression). |
| `_posixsubprocess.cpython-313.so` | 22,872 | `--protect`: `subprocess` has no working fallback without it (smoke). |
| `_opcode.cpython-313.so` | 24,816 | `--protect`: `dataclasses` needs it (smoke). |
| `cmath.cpython-313.so` | 45,448 | `--protect`: C-only module, no pure-Python fallback (smoke). |
| `_lsprof.cpython-313.so` | 28,736 | `--protect`: `cProfile` needs it (smoke, v3 regression). |
| **Total kept** | **1,660,288** | matches `rediff-complex-final.json` `savingsBytes` exactly. |

## Verification on the FINAL image (all measured 10 Dec 2026)

- Boot: `boot-optimized-complex.log` — `Startup complete`, 0 `ldd:FATAL`,
  httpd listening (`[httpd] listening on 0.0.0.0:8080 pid=311313`).
- `workload.py` exit 0, 9.6 s: SHA-256 200×1 MiB digest `bb2657a2…`
  (identical to the original-image run), TLS context created, 20/20 HTTP
  GETs, bz2/lzma round-trips OK, csv/struct/array/math/datetime OK.
  Only failed import: `ctypes` (no `libffi` in the sysroot — genuinely
  unloadable, same as on the original image).
- `openssl dgst -sha256` same digest as original;
  target `curl` 200/407 B; iperf3 loopback 629 Mbits/s;
  host `curl` 1 MiB download byte-identical; `scp` upload byte-identical.
- stdlib smoke (`stdlib-smoke-final.json`): **89/100 OK**. The 11 failures
  are all accounted for: 7 excluded `.py` by design (`asyncio`,
  `concurrent.futures`, `multiprocessing`, `xml.etree.ElementTree`,
  `zoneinfo`, `doctest` → `unittest`, `pydoc` → `_pyrepl`) and 4
  never-loadable (`ctypes` no libffi, `curses` needs `libncursesw.so.1`,
  `readline` needs `libedit.so.0`, `sqlite3` needs `libsqlite3.so.1` —
  none of these four libraries exist in the SDP 8.0 sysroot).
- Snapshots: final idle 21 processes / final loaded 22 processes, 0 skipped.
- Re-diff (`rediff-complex-final.json`): 11 dead = the kept list above,
  0 further removable, 1 `missing-library` anomaly (`libiconv.so.1`,
  DT_NEEDED by `libintl.so.1` — resolved at runtime from the disk's
  `/system/lib`, mapped live by the Python processes; not an image gap).
- Attack surface (`attack-surface-complex.json`, readelf `--dyn-syms`,
  GLOBAL/WEAK defined, same method as Gate 1): **8,933 exported symbols
  removed** — 7,805 FUNC + 976 OBJECT + 152 NOTYPE. Largest contributors:
  `libc++.so.2.0` 3,033; `libxml2.so.2.10.3` 1,677; `libncursesw.so.6.4` 797.

## File index

| File | Proves |
|---|---|
| `gen-complex-build.py` | Generator: stock base + replacements + additions, deterministic. |
| `complex.build` / `parse-complex.json` | 587 entries, 0 parse warnings. |
| `complex.ifs` (+`.sha256`) | Original image, 40,089,740 B; `inspect-complex.txt` (566 dirents, SHA-512 OK). |
| `elf-flat/` | 517 staged files, 151 ELF (for `--elf-dir`); `disk-elf-dir/` = Gate 1 disk ELFs (for `--disk-elf-dir`). |
| `boot-complex.log` | Original boot: disk mounts, networking, sshd, workloads up, httpd listening. |
| `snapshot-idle.json` / `snapshot-loaded.json` | 21 / 22 processes, 78 distinct objects, 15 Python extensions live. |
| `diff-complex.json` | 87 dead / 13,314,640 B (33.2%), 32 anomalies. |
| `optimize-complex-v2.log`, `optimize-complex-v3.log`, `optimize-complex.log` (FINAL) | 82 / 77 / 76 removed; kept lists with reasons; IFS cross-check 82/82, 77/77, 76/76. |
| `optimized-complex.ifs` (+`.sha256`) | FINAL image, 29,727,972 B; `inspect-optimized-complex.txt`. |
| `optimized-complex-v2.ifs`, `optimized-complex-v3.ifs` | Superseded intermediates (regressions documented above). |
| `boot-optimized-complex-v1.log`, `boot-optimized-complex-v2.log`, `boot-optimized-complex-v3.log`, `boot-optimized-complex.log` (FINAL) | Re-boot logs; FINAL: 0 FATAL, httpd listening. |
| `workload-run-opt.log` | v1 crash (`LookupError: unknown encoding: idna`). |
| `workload-result-v2.json`, `workload-result-v3.json`, `workload-result-final.json` | Per-variant workload results. |
| `stdlib-smoke-v2.json`, `stdlib-smoke-v3.json`, `stdlib-smoke-final.json` | 100-module import diagnostic per variant. |
| `snapshot-opt-idle.json`, `snapshot-opt-loaded.json`, `snapshot-v2-*.json`, `snapshot-v3-*.json`, `snapshot-final-idle.json`, `snapshot-final-loaded.json` | Re-boot snapshots per variant. |
| `rediff-complex-v1.json`, `rediff-complex-final.json` | v1 (4 dead, clean-looking despite the regression) and FINAL (11 dead = kept set, fixpoint). |
| `attack-surface-complex.json` | 8,933 exported symbols removed, per-library breakdown. |
| `app/httpd.py`, `app/workload.py`, `app/stdlib-smoke.py`, `app/www/*` | The workloads (sources; also inside the image at `/proc/boot/app/`). |
| `local-startup.sh`, `local-mount-fs.sh`, `local-start-net.sh`, `local-options*`, `local-*.build`, `local-qtd-key.pem` | Local copies of the mkqnximage inputs the build references. |
| `disk-qemu`, `disk-qemu.vmdk` | Working disk copy (local-only scratch, see above). |
| `boot-*.sh` | Exact QEMU invocations used. |

## Honest limits

- The image is built from SDP sysroot contents, not a third-party
  project image; the "application-heavy" workloads are real (Python app
  server + crypto + HTTP + iperf + sshd + disk), but the Python/GPU/TPM
  stacks were assembled for this experiment, not taken from a shipped
  product.
- The re-diff cannot see lazy codec loads — that is why the workload
  re-run (not the re-diff) is the shipping gate, and why 7 extension
  modules ended up on `--protect`.
- Collector snapshots occasionally report 1 skipped process (final
  runs: 0 skipped); the dead set is the union of 2 snapshots per image.

## Note on git-excluded artifacts

The following build outputs are NOT committed to git (same policy as Gate 2): `complex.ifs`, `optimized-complex*.ifs`, `disk-qemu`, `disk-elf-dir/`, `elf-flat/`, `*.sym`. They are reproducible from the committed inputs: `gen-complex-build.py` + `complex.build` + `mkifs` (SDP 8.0). `SHA256SUMS` lists hashes of all 663 evidence files including the excluded binaries, so a local copy can be verified against it.
