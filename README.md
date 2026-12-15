# QNX ImageLens

[![CI](https://github.com/HasanAsgap/qnx-imagelens/actions/workflows/ci.yml/badge.svg)](https://github.com/HasanAsgap/qnx-imagelens/actions/workflows/ci.yml)

**"See inside your QNX image."**

QNX ImageLens is an open-source, host-based developer workbench (Node.js/TypeScript CLI + React Web UI) built for **QNX 8.0 (QNX Everywhere)**. It parses QNX `.build` / IFS (Image Filesystem) files, reads `x86_64` and `aarch64` ELF64 `DT_NEEDED` dependency headers, maps every binary and its transitive closure footprint, flags missing shared libraries before you flash or boot an image, and provides an integrated workbench with the recorded QEMU boot log and snapshot-replay views of the live `pidin` telemetry. The same Diff + Optimizer is validated on both architectures — x86_64 (5 Dec 2026) and aarch64 (10 Dec 2026, [aarch64 validation](#aarch64-validation-measured-results-live-qemu-boot-10-dec-2026)).

---

## For judges — 60-second path (no SDP, no target, no account)

1. **Try it now:** live workbench https://hasanasgap.github.io/qnx-imagelens/ — opens on the real x86_64 validation image (83 files, 128 `DT_NEEDED` edges, 0 missing libraries).
2. **Watch it:** demo video https://youtu.be/fQOB2A0OuLg
3. **The measured result:** on a complex multi-service QNX 8.0 image (40,089,740 B), ImageLens removed **76 dead libraries / 11,654,352 bytes**, re-booted with **0 `ldd:FATAL`**, re-verified the full workload, and re-diffed to a fixpoint (0 further removable). On the stock x86_64 image it shipped 9 libraries removed (451,952 B, 441 exported symbols) with the same re-boot + re-diff proof. Details and caveats: [Current Project Status](#current-project-status-honest-scope) below.
4. **Verify the code:** `npm install && npm run build && npm test` → **217/217 tests passing**. Full claim-by-claim evidence map: [For judges — claims, evidence, and how to verify](#for-judges--claims-evidence-and-how-to-verify-under-1-minute-each).

---

## Why ImageLens? (Differentiation)

In QNX Neutrino, deployment is image-centric: you assemble a bootable IFS via a `.build` file (`mkifs` / `mkqnximage`) and ship the whole image to the target. When an image bloats unexpectedly or a binary fails at runtime because a transitive `.so` dependency was omitted from the `.build` file, developers usually resort to manual `readelf` pipelines and trial-and-error boots.

Other QNX hackathon tools focus on orthogonal workflows — for example, **RT-Lab** focuses on one-command QEMU booting and running real-time scheduling experiments, while **TickWarden** and **Repair Receipt** focus on target-side real-time watchdogs and IPC/security policies.

**QNX ImageLens focuses on static image visibility and dependency analysis first:**
- **`.build` / IFS Parser (`src/parser/buildFile.ts`)** — Zero-dependency TypeScript parser supporting `.bootstrap` and `.script` blocks, `[search=...]`, recursive `include`, `[type=link|dir]`, `[perms/uid/gid/optional/filter/data]`, backslash continuations, comments, and non-fatal diagnostics (duplicate targets, unknown attributes, missing includes).
- **ELF64 `DT_NEEDED` Parser (`src/parser/elf.ts`)** — Pure TypeScript little-endian ELF64 reader that walks `PT_LOAD` and `PT_DYNAMIC` program headers to extract `DT_NEEDED` and `DT_SONAME` without requiring native bindings or external host tools.
- **IFS File-Table Reader (`src/parser/ifs.ts`, CLI `inspect-ifs`)** — Host-side reader for a real IFS image: startup header → `imagefs` header → directory of `image_dirent` entries, with trailer SHA-512 verification. Verified on the x86_64 validation images: original 10,852,928 bytes = 106 dirents (64 files, 8 dirs, 34 symlinks); shipped 9-library image 10,453,972 bytes = 92 dirents (55 files, 8 dirs, 29 symlinks); 11-library comparison image 10,392,388 bytes = 90 dirents (53 files, 8 dirs, 29 symlinks) — all 11 dead libraries present in the first, 9 absent in the shipped image, all 11 absent in the comparison image; SHA-512 OK on all three. Stored sizes are the sizes in the image (mkifs strips ELF section/symbol tables, so a stored ELF is smaller than its host file).
- **Dependency Graph, Closure Sizes & Missing-Library Detector (`src/analyzer.ts`)** — Computes cycle-safe transitive closure byte sizes per file and flags every `DT_NEEDED` shared library that no file in the `.build` provides.
- **Interactive React Workbench (`web/`)** — Single-page developer console featuring an interactive SVG layered dependency graph (highlighting missing libraries in red), pure-SVG treemap + self-vs-closure size bars, searchable file/directive inventory, local CLI JSON import, plus Recorded Boot (verbatim x86_64 validation serial logs: original, 11-library comparison, and shipped 9-library re-boot with 0 `ldd:FATAL`) and Snapshot Replay of the recorded `pidin` snapshots — and a Live Monitor tab that polls a live target over SSH via `imagelens serve --ssh` (see [Live bridge](#live-bridge-imagelens-serve--live-monitor)); with no bridge running the panel shows an honest empty state with the exact start command, never recorded data presented as live.

---

## Current Project Status (Honest Scope)

| Component | Status | Notes |
|---|---|---|
| `.build` / IFS parser (`src/parser/buildFile.ts`) | **Built & tested** | Tested against 4 sample `.build` files (28/28 parser unit tests green, incl. `boot = {` / `startup-script = {` from the real mkqnximage output; the real `ifs.build`, `second.build` and `optimized-9lib.build` all parse with 0 warnings) |
| ELF64 `DT_NEEDED` parser (`src/parser/elf.ts`) | **Built & tested** | Tested against synthetic little-endian `x86_64` ELF64 binaries |
| Dependency graph, closure sizes & missing-lib detector (`src/analyzer.ts`) | **Built & tested** | CLI `parse`, `analyze`, `diff`, `optimize` commands operational |
| Static-vs-Runtime Diff + Optimizer (`src/diff/`) | **Built & tested — x86_64 validation PASSED 5 Dec 2026** | Measured on live QEMU boots of the real QNX SDP 8.0 image (IFS 10,852,928 bytes, sha256-verified): **11 dead shared objects found, 518,160 bytes (4.77% of the IFS)**. **Shipped variant: 9 libraries removed, 451,952 bytes (4.16%), 441 exported symbols (3.5% of 12,734)** — IFS 10,453,972 bytes (398,956 bytes smaller compressed), re-boot 0 `ldd:FATAL`, re-diff 0 `[missing-lib]` anomalies, 0 parser warnings, and the Optimizer run again on the shipped image with the same guards removes 0 more (fixpoint). The other two dead libraries are kept by the Optimizer's safety guards: `libslog2parse.so.1` is `DT_NEEDED` by cold `slog2info`, and `libjail.so.1` has no static needer — the 11-lib re-boot log prints `ldd:FATAL` for it during Networking startup (no image ELF declares it as a `DT_NEEDED`; it is loaded at runtime by `/system/bin/ifconfig`, proven by `LD_DEBUG=libs` — `ifconfig` loads `libjail.so.1` on every invocation for the `-vnet jail` option, and `start_net.sh` runs `ifconfig vtnet0 up` during Networking startup, exactly where the `ldd:FATAL` appears; `/proc/boot/on -j` also dlopens it conditionally — evidence in [`docs/evidence/live-bridge/`](docs/evidence/live-bridge/); removing it prints `ldd:FATAL` at boot). 10-lib comparison variant measured too (477,232 bytes, 4.40%, IFS 10,429,268 bytes) — it still removes `libjail.so.1`, so the same `ldd:FATAL` is expected; no separate 10-lib boot log was captured. 9 cold binaries reported-not-removed, 22 mapped-but-not-in-image anomalies. The `gate0-like` fixture is a synthetic model only (see the CLI examples below). |
| aarch64 validation (`aarch64/`, `docs/evidence/aarch64/`) | **Built & tested — aarch64 validation PASSED 10 Dec 2026** | Same collector, parser, and Diff proven on aarch64 (`qnx8.0-aarch64le-qemu`) with a hand-written QEMU virt startup (7 fixes: syspage pointer, pagesize, startnext, linked-VA handoff, PL011 debug callout, GIC after MMU, IFS asinfo registration) — full boot to a ksh prompt. Full stock aarch64 image (25 libraries, 9,588,804 B): **7 LIVE, 18 dead / 7,215,768 B (75.25%)**; safety check **15 SAFE to remove, 3 LATENT kept** (`libm`, `libz` for toybox; `libslog2parse` for slog2info); optimize **IFS 9,588,804 → 3,760,196 B (saving 5,828,608 B, 60.79%)**; re-boot clean (5 processes, 0 errors, no ELIBACC), re-diff only the 3 latent libraries — **0 unexpected dead, 0 missing libraries**. Honest scope: diskless image with no network (no devb-virtio / io-sock), so 75.25% / 60.79% measure that configuration, not a full production image; generic timer FIXED 10 Dec 2026: sleep 2 returns, mount completes (tick IRQ 27 + GICC enable). Evidence: [`aarch64/README.md`](aarch64/README.md), [`docs/evidence/aarch64/`](docs/evidence/aarch64/) — commit [`6c107a97`](https://github.com/HasanAsgap/qnx-imagelens/commit/6c107a97b7b31b2a81e43f7333cb2340ae1f3051), CI run [48420253484](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48420253484) green. |
| Complex multi-service image (`docs/evidence/complex-image/`) | **Built & tested — validation PASSED 10 Dec 2026** | Python 3.13 app-server image (IFS 40,089,740 B): diff found **87 dead / 13,314,640 B (33.2%)**; optimizer removed **76 libraries, 11,654,352 B (29.1%), 8,933 exported symbols**; IFS **40,089,740 → 29,727,972 B (−25.8%)**; re-boot 0 `ldd:FATAL`, full workload suite re-verified (workload.py exit 0, 20/20 HTTP GETs, iperf3 629 Mbits/s), re-diff fixpoint (11 guard-kept libraries only, 0 further removable). Three intermediate variants that passed re-diff yet broke the workload were caught by the workload run, diagnosed, and kept. Evidence: [`docs/evidence/complex-image/`](docs/evidence/complex-image/). |
| Multi-snapshot merge (`src/diff/merge.ts`, CLI `--runtime` repeatable) | **Built & tested — 10 Dec 2026** | `mergeRuntimeSnapshots` unions loaded maps across snapshots (dedup, `synthetic` only if all inputs synthetic). A library counts as dead only if never mapped in ANY snapshot. Proven on real snapshots: merging the x86_64 validation snapshot + the second-image snapshot keeps the dead set at 11 (518,160 B — the same 11 as each snapshot alone; identical mapped sets); merging the synthetic gate0-like snapshot + the real 9-lib snapshot shrinks dead **12 → 4** (8 libraries saved by the union). **Live two-workload proof (10 Dec 2026): idle boot (11 dead / 518,160 B) vs boot + `slog2info -W` (10 dead / 477,232 B) — the merge rescues exactly `libslog2parse.so.1` (loaded by pid 856083), 11 → 10 dead, 40,928 B.** See [Diff with multiple runtime snapshots](#diff-with-multiple-runtime-snapshots-merge). |
| GitHub Action (`action.yml`) + npm package | **Built — 10 Dec 2026** | Reusable composite Action: `imagelens analyze`, `diff`, or `optimize` in CI, outputs `result-json` / `dead-count` / `savings-bytes`. Tested by [`.github/workflows/test-action.yml`](.github/workflows/test-action.yml) (`uses: ./` on the gate0-like fixture, asserted vs `expected-diff.json`: dead-count 12, savings-bytes 1,328,544). npm package `qnx-imagelens` v0.5.0 ready (`npx qnx-imagelens`) — publish pending an NPM_TOKEN. |
| Boot latency, measured (`docs/evidence/boot-latency/`, `docs/evidence/boot-latency-a13/`) | **Measured — 10 Dec 2026, 20 + 20 QEMU boots** | 10 boots per variant (stock IFS 10,852,928 B vs shipped 9-lib IFS 10,453,972 B), wall-clock launch → `Startup complete`, QEMU 8.2.2 TCG. First measurement (like-for-like full boots only): **stock median 8.44 s (n=7) vs optimized median 6.49 s (n=6) — delta −1.95 s (−23%)**; peak RSS (VmHWM) median 367,496 KB vs 365,074 KB (delta −2,422 KB). 7 of 20 runs in that first measurement took a degraded boot path (mount failures, ~2.1–2.7 s) and are excluded from the like-for-like median. **Re-run (QEMU `-snapshot`, regenerated pristine disk): 20/20 full boots, 0 degraded — stock median 17.57 s (n=10, IQR 26.08 s) vs optimized median 22.32 s (n=10, IQR 27.92 s), delta +4.75 s (+27%) — distributions overlap, so NO measurable effect; the earlier −23% delta does not replicate and is not quoted as a causal effect.** RSS medians differ by only −814 KB. All 20 + 20 raw serial logs + `results.json` + SHA-256 in [`docs/evidence/boot-latency-a13/`](docs/evidence/boot-latency-a13/). |
| Native target collector (`src/collector/`, C) | **Built & run live — x86_64 validation, 5 Dec 2026; resmgr live 10 Dec 2026** | `/proc` walk + `devctl()` snapshot, cross-compiled with `qcc -Vgcc_ntox86_64`; collected a live 19-process snapshot (1,055 maps) from the QEMU target. The x86_64 validation ran the collector with `--once` (snapshot mode, no daemon); the `/dev/imagelens` resmgr (`resmgr.c/.h`, `--serve` mode) went live 10 Dec 2026 — see the resmgr row below. |
| x86_64 validation scripts (`tools/`) | **Executed — x86_64 validation PASSED 5 Dec 2026, 07:45 WIB** | `restore-qnx-env.sh`, `collector-build.sh`, `gate1-run.sh` — full run: boot → collect → diff → optimize → re-boot proof (see `tools/README-GATE1.md`). |
| React Web UI (`web/`) | **Built & verified — x86_64 validation data live 6 Dec 2026** | Opens on the REAL x86_64 validation image by default (`web/src/data/gate1-analysis.json`: 83 files, 128 DT_NEEDED edges, 0 missing libs — CLI output on the real `.build` + sysroot ELFs). x86_64 Diff view (11 dead found, 518,160 B; shipped 9-lib: re-boot 0 `ldd:FATAL`, re-diff 0 `[missing-lib]`, both disclosures), Live Monitor with recorded-snapshot Replay (19 processes, 1,055 → 1,065 maps) + cross-link to the Inspector, QEMU Launcher with the verbatim recorded boot logs (incl. the `ldd:FATAL libjail.so.1` finding in the 11-lib comparison log). Sample datasets remain, still labelled synthetic. |
| Real QNX SDP 8.0 image parsing (`mkqnximage` + real ELFs) | **Done — x86_64 validation, 5 Dec 2026** | Real 10,852,928-byte IFS parsed; Diff + Optimizer run against the live runtime snapshot (see x86_64 validation results above). |
| One-click QEMU launcher & live `pidin` SSH monitor | **Recorded Boot + Snapshot Replay live in UI; Live Monitor tab connects to a live bridge** | Verbatim x86_64 validation boot logs (original, 11-lib comparison, shipped 9-lib) and recorded `pidin` snapshot replay (19 processes, 1,055 → 1,065 maps); the Live Monitor tab polls `/dev/imagelens` over SSH via `imagelens serve --ssh` (every 2 s) — with no bridge running it shows an honest empty state with the exact start command, and never presents recorded data as live. Bridge proven live end-to-end 10 Dec 2026: `imagelens serve --ssh` against a live QEMU target over real SSH — **15 polls, 0 failures, 2 fresh snapshots (23 → 24 processes)**. Evidence: [`docs/evidence/live-bridge/`](docs/evidence/live-bridge/). |
| Optional target-side C probe (`/dev/imagelens` resmgr) | **Run live — 10 Dec 2026** | `resmgr.c/.h` + `--serve` mode; verified live on the QEMU x86_64 target: the server attaches `/dev/imagelens`, and `cat /dev/imagelens` returns a full fresh snapshot JSON (read 1: 103,997 B / 20 procs; read 2: 104,379 B / 20 procs — different size, so each read re-collects). Two real bugs found and fixed: the OCB offset was never advanced (client never saw EOF), and the byte count was never set via `_IO_SET_READ_NBYTES` (clients read 0 bytes despite data in the reply) — diagnosed against the QNX docs with a minimal static resmgr. Evidence: [`docs/evidence/resmgr-live/`](docs/evidence/resmgr-live/). |


### What ImageLens proves — and what it does not

ImageLens audits the image against runtime reality. It does **not** audit the trusted computing base itself — the microkernel (`procnto-smp-instr`), `startup`, and the boot chain are trusted inputs, and ImageLens never claims they are safe. What it proves, on the real x86_64 validation image:

- **What ships vs what runs.** The static list (83 image files, 128 `DT_NEEDED` edges) is reconciled against a live snapshot (19 processes, 53 loaded objects, 1,055 maps) — the difference is the dead set, and the removal is proven safe by rebuilding, re-booting, and re-diffing to 0 removable beyond the two guard-kept libraries.
- **The image's own table.** `inspect-ifs` reads the IFS file table plus the SHA-512 trailer and cross-checks it against an independent Python parse (0 mismatch on both x86_64 validation images) — a consistency check on the image itself, not just on the `.build` recipe.
- **Measured attack surface, not a checklist.** The 441 removed symbols (shipped 9-lib variant) are counted from the real sysroot libraries with `readelf` and reconciled against the live snapshot — a runtime remainder, not a static list. The 11 found libraries carry 467 symbols; the other 26 belong to the two kept libraries.

What it does **not** do:

- **It does not verify the build tools.** `mkifs` / `mkqnximage`, `dumpifs`, and Momentics are trusted inputs. What ImageLens does instead is reconcile their outputs against each other — the `mkifs` build log and the CLI parser agree byte-for-byte on the file list. Those tools show you the image *or* the runtime; ImageLens is the reconciliation of the two.
- **It is not an SBOM, and does not replace one.** An SBOM says what is *inside* an image (components and known vulnerabilities); ImageLens says what can be *removed* (runtime-proven dead weight). Both matter: a peer SBOM audit of a default QNX 8.0 image reported 74 vulnerability matches inside it; ImageLens found 518,160 bytes that need not be in the image at all.
- **It does not shrink the kernel TCB.** The kernel TCB is unchanged by removing user-space libraries. The saving is real — fewer shipped bytes, fewer exported symbols an attacker could reach, less to flash, update, and audit — but it is a smaller *image*, not a smaller *kernel*.
- **One snapshot window, three images.** The dead set comes from a single snapshot window (cold binaries are reported, never auto-removed) — unless several snapshots are merged with `imagelens diff --runtime snap1.json --runtime snap2.json` (see [Multi-snapshot merge](#diff-with-multiple-runtime-snapshots-merge)), which counts a library as dead only if it is never mapped in ANY snapshot. Three images are validated end-to-end: the `mkqnximage` default x86_64 image, a second stock x86_64 image plus a custom hello app (0 dead / 0 removable / 0 warnings on re-diff — see the x86_64 validation section), and the aarch64 stock image (18 dead / 7,215,768 B, 15 SAFE / 3 LATENT — see the [aarch64 validation](#aarch64-validation-measured-results-live-qemu-boot-10-dec-2026)). A longer observation window (Snapshot-Replay / multi-snapshot merge) is still the honest way to grow the dead set beyond 11.
- **No LLM or AI inside the tool.** There are no model calls in `src/` or `web/src/`. The innovation is methodological: the static-vs-runtime diff, the rule-guided optimizer with fail-closed rules, and two publishable QNX 8.0 findings (MAPINFO refuted; the SONAME fix for the first optimized-image boot).

---

## x86_64 Validation: Measured Results (Live QEMU Boot, 5 Dec 2026)

All numbers below are **measured on the real QNX SDP 8.0 image booted in QEMU** (IFS 10,852,928 bytes, sha256 `4a72434d…91d265`), not from a fixture. The live run: 19 processes, 53 distinct objects loaded, 83 image files.

**Dead weight — 11 shared objects, 518,160 bytes (4.77% of the IFS):**

| Shared object | Bytes |
|---|---:|
| `fs-dos.so` | 111,968 |
| `libpci_hw_common.so.3.0` | 94,984 |
| `fs-qtd.so` | 57,560 |
| `libjson.so.1` | 46,912 |
| `libslog2parse.so.1` | 40,928 |
| `pci_cap-0x10.so` | 39,400 |
| `pci_cap-0x05.so` | 29,352 |
| `pci_cap-0x01.so` | 28,216 |
| `pci_strings.so` | 26,208 |
| `libjail.so.1` | 25,280 |
| `libslog2shim.so.1` | 17,352 |

**Attack surface:** the 11 found files carry **467 exported symbols (3.7% of the 12,734 exported symbols in the image's 50 ELF files)** — 434 FUNC + 13 OBJECT + 20 NOTYPE. The **shipped 9-library variant removes 441 of them (411 FUNC + 12 OBJECT + 18 NOTYPE, 3.5% of 12,734)** — the other 26 belong to the two kept libraries (`libjail.so.1` 17 + `libslog2parse.so.1` 9). The CLI `--advise` default shows **458** (425 FUNC + 13 OBJECT + 20 NOTYPE, 10 libraries): the 11-library total 467 minus cold-kept `libslog2parse.so.1`'s 9 FUNC symbols. All three figures (467 / 458 / 441) were re-counted from the sysroot `.dynsym` tables with `readelf` on 12 Dec 2026 and reconcile exactly — different denominators, not different measurements.

**Symbol scope table.** Symbol totals differ solely by library scope; every count below is reproducible from one command on HEAD.

| Scope | Libraries | Exported symbols removed | Breakdown (FUNC / OBJECT / NOTYPE) |
|---|---:|---:|---|
| Shipped image (both guard-kept libraries retained) | 9 | 441 | 411 / 12 / 18 |
| CLI `--advise` default (cold-kept `libslog2parse.so.1` retained) | 10 | 458 | 425 / 13 / 20 |
| Full dead-library corpus found in the stock image | 11 | 467 | 434 / 13 / 20 |

The differences are exactly the retained libraries: 467 − 9 (`libslog2parse.so.1`) = 458, and 458 − 17 (`libjail.so.1`) = 441. Counts are defined GLOBAL/WEAK `.dynsym` entries in the QNX SDP 8.0 sysroot files, re-counted 12 Dec 2026; see [`examples/sample-report.md`](examples/sample-report.md) for the recount command and its output.

**Shipped image (9-library variant):** 10,453,972 bytes — **398,956 bytes smaller** (compressed) than the original 10,852,928 bytes; 74 files (83 − 9), 92 dirents (55 files, 8 dirs, 29 symlinks), SHA-512 OK. **Re-boot proof:** the shipped image boots in QEMU (banner, `Startup complete`, PCI, mount, SSH all up, 0 `ldd:FATAL`), `pidin` shows the same 19 processes, and a re-run Diff reports **0 `[missing-lib]` anomalies and 0 parser warnings** — the only dead verdicts are the two kept libraries themselves, and re-running the Optimizer with the same guards removes **0 more** (fixpoint). **Comparison image (11-library variant):** 10,392,388 bytes — 460,540 bytes smaller compressed; 72 files (83 − 11). Its re-boot prints one `ldd:FATAL: Could not load library libjail.so.1` and its re-diff flags one `[missing-lib]` anomaly (`libslog2parse.so.1`, needed by `slog2info`) — that is why it is kept for comparison only and not shipped. **Second image validated:** a stock `mkqnximage` image plus a custom hello app was built, optimized the same way (all 11 dead removed), booted, and diffed end-to-end: parse 0 warnings, re-diff 0 dead / 0 removable / 0 warnings. It reproduces both known edges (1 `ldd:FATAL libjail.so.1` at boot, 1 `[missing-lib]` anomaly for `libslog2parse.so.1`) — independent confirmation that the two caveats are systematic, and that keeping those two libraries is the fix.

**⚠️ Two caveats, printed next to the headline numbers:** (1) removing all 11 at once breaks the cold utility `slog2info` — it `DT_NEEDED`s `libslog2parse.so.1` (a `missing-library` anomaly appears in the 11-lib re-run Diff). The **10-lib variant** (keep `libslog2parse.so.1` only) saves **477,232 bytes (4.40%)**, IFS 10,429,268 bytes measured — but it still removes `libjail.so.1`, so the same `ldd:FATAL` is expected (no separate 10-lib boot log was captured). (2) The 11-lib re-boot log prints `ldd:FATAL: Could not load library libjail.so.1` once during Networking startup — no image ELF declares it as a `DT_NEEDED`; it is loaded at runtime, and the loader is identified: `LD_DEBUG=libs` proves `/system/bin/ifconfig` loads `libjail.so.1` on every invocation (for the `-vnet jail` option), and `start_net.sh` runs `ifconfig vtnet0 up` during Networking startup, exactly where the `ldd:FATAL` appears; `/proc/boot/on -j` dlopens it conditionally (evidence: [`docs/evidence/live-bridge/`](docs/evidence/live-bridge/)). Networking still comes up and all 19 processes are present, but jail enforcement may be silently off (unmeasured). **The shipped 9-lib variant keeps both libraries and its re-boot log has 0 `ldd:FATAL`; its re-diff has 0 `[missing-lib]` anomalies.** 'Re-booted clean' means: banner, `Startup complete`, SSH, same 19 processes, 0 `ldd:FATAL`, re-diff 0 removable beyond the two kept libraries — measured on the shipped 9-lib image (10 Dec 2026).

## aarch64 Validation: Measured Results (Live QEMU Boot, 10 Dec 2026)

All numbers below are **measured on a real QNX SDP 8.0 aarch64 image booted in QEMU virt** (`qnx8.0-aarch64le-qemu`), not from a fixture. The startup is hand-written (the SDP ships no QEMU virt startup package): 7 fixes — syspage pointer, pagesize, startnext, linked-VA handoff, PL011 debug callout, GIC after MMU, IFS asinfo registration — full boot to a ksh prompt. Commit [`6c107a97`](https://github.com/HasanAsgap/qnx-imagelens/commit/6c107a97b7b31b2a81e43f7333cb2340ae1f3051), CI run [48420253484](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48420253484) green. Reproduction guide: [`aarch64/README.md`](aarch64/README.md); raw evidence: [`docs/evidence/aarch64/`](docs/evidence/aarch64/).

**Dead weight — 18 shared objects, 7,215,768 bytes (75.25% of the image's 9,588,804 bytes of libraries):** the full stock aarch64 image ships 25 libraries (9,588,804 B); **7 LIVE, 18 dead**. Largest dead item: `libcrypto.so.3`, 5,000,216 B. The dead set is consistent with the x86_64 validation (fs-dos, fs-qtd, libjson, libjail, libslog2shim, libslog2parse, libpci dead on both architectures); `libregex.so.1` and `qcrypto-openssl-3.so` are LIVE on x86_64 but dead here — an honest workload difference, not a method inconsistency.

**Safety check:** every dead library was cross-checked against the `DT_NEEDED` of all binaries in the image — **15 libraries SAFE to remove; 3 LATENT kept** (`libm.so.3` and `libz.so.2` for toybox; `libslog2parse.so.1` for slog2info) so on-demand binaries keep working (proven: `ls` still runs on the optimized image).

**Optimized image:** IFS **9,588,804 → 3,760,196 bytes — saving 5,828,608 bytes (60.79%)**. **Re-boot proof:** clean boot (5 processes, 0 errors, no ELIBACC, toybox works); re-diff finds only the 3 latent libraries — **0 unexpected dead, 0 missing libraries**. The Diff reproduced identically from the committed files (18 dead / 7,215,768 B; re-diff exactly the 3 latent).

**⚠️ Honest scope:** this aarch64 image is diskless with no network (no devb-virtio / io-sock), so 75.25% / 60.79% are measurements of that configuration — not a claim that a full production image saves 75%. The generic timer is FIXED (10 Dec 2026): `sleep 2` returns and `mount -uo noexec /dev/shmem` completes on every boot (tick IRQ 27 = virtual timer + GICC CPU-interface enable).

### A publishable QNX 8.0 finding: `DCMD_PROC_MAPINFO` ignores its input

While building the native collector (`src/collector/`), the code assumed the documented iteration convention for `DCMD_PROC_MAPINFO`: set `mi.vaddr` to the search start, each call returns the next mapping at or after it, advance with `vaddr + size`. **That assumption is refuted on QNX 8.0.0 — measured, not guessed.** A probe program (`/tmp/qnx-probe/probe.c`, x86_64 validation, 5 Dec 2026) issued **12 calls with advancing `vaddr`, including addresses inside `sshd`'s executable and `libsecpol`, and got the SAME first (lowest) mapping every time** (`vaddr=0x1148000000`, size 4096): MAPINFO ignores its input `vaddr` entirely and cannot iterate. The consequence was visible immediately — the first snapshot held exactly **1 map per process** and the Diff reported a false **0 dead**.

The fix, applied the same day: enumerate with **`DCMD_PROC_PAGEDATA`** — one call returns the process's whole page-table map list (`info` = total count; entries are segment chunks, `MAP_ELF`-flagged for ELF mappings); each ELF chunk's object is still resolved with `DCMD_PROC_MAPDEBUG`. Verified live: PAGEDATA returned **47 entries for `sshd`** (executable + 9 libraries + stack/heap), matching **`pidin -f O` exactly**. The full record is `src/collector/PORTING-NOTES.md` assumption 1 (marked REFUTED); the companion codelab (Step 6) and the Devpost draft carry the same finding.

---

## For judges — claims, evidence, and how to verify (under 1 minute each)

Every row below can be checked in under a minute with no SDP, no target, and no account — open the named file/section, run the named command, or open the workbench. Numbers are x86_64 validation measured results (5 Dec 2026) unless stated otherwise.

### Technological Implementation (25)

| Claim | Evidence | Verify in <1 min |
|---|---|---|
| Static-vs-runtime Diff on a live QEMU boot: 19 processes, 53 objects, 1,055 maps, 0 errors; 11 dead libs | x86_64 validation run `20261205-003940`; `docs/evidence/` (boot log, pidin); `src/collector/*.c`, `src/diff/*.ts` | README § x86_64 Validation — read the dead table |
| Shrink proven by re-boot: shipped 9-lib IFS 10,453,972 (−398,956 compressed), 0 `ldd:FATAL`; re-boot banner + SSH + same 19 processes; re-diff 0 `[missing-lib]`, 0 warnings; optimizer fixpoint (re-run with same guards removes 0). 11-lib comparison: 10,392,388 (−460,540), 1 `ldd:FATAL`, 1 `[missing-lib]` — kept in `docs/evidence/` only | `docs/evidence/qemu-9lib.log`, `rediff-9lib.json`, `optimized-9lib.build` | README § x86_64 Validation — "Shipped image" + "Re-boot proof" lines |
| IFS table verified host-side: `inspect-ifs`, 106 vs 92 dirents (shipped 9-lib) / 90 (11-lib comparison); SHA-512 OK on all three; 0 mismatch vs independent Python parse | `src/parser/ifs.ts`; CLI `inspect-ifs`; `docs/evidence/inspect-ifs-9lib.txt` | README § CLI Usage — "Inspect a real IFS image" |
| Tests 217/217, fresh-clone verified | `tests/`; `npm test` | README § Install — "Tests: 217/217 passing" + `tests/` tree |
| MAPINFO refuted (QNX 8.0.0): 12-call probe, same first mapping every time; fix PAGEDATA, 47 entries for sshd = `pidin -f O` | `src/collector/PORTING-NOTES.md` assumption 1 (REFUTED); README § MAPINFO | README § "A publishable QNX 8.0 finding" |

### Design (25)

| Claim | Evidence | Verify in <1 min |
|---|---|---|
| Try-out without SDP: workbench opens on the real x86_64 validation image by default (83 files, 128 edges, 0 missing); no SDP, no target, no account | `web/src/data/gate1-analysis.json` (default dataset) | `cd web && npm install && npm run dev` → http://127.0.0.1:5173 — opens on the x86_64 validation image |
| Honest UI, no fake live data: Recorded Boot + Snapshot Replay panels show verbatim x86_64 validation logs and snapshots (original / 11-lib / shipped 9-lib); live monitoring runs through the SSH bridge (`imagelens serve --ssh`) and the panel shows an honest empty state with the start command when no bridge is running; disclosures sit next to the numbers | `web/src/` panels; `web/src/data/gate1-bootlog.json` | Open the workbench — "X86_64 — REAL QNX 8.0 IMAGE" badge + "RECORDED BOOT" badge |
| Optimizer is reversible: `optimized-9lib.build` comments out exactly the 9 shipped lines (`# IMAGELENS-REMOVE:`); otherwise byte-identical. The 11-lib comparison build is in `docs/evidence/optimized.build` | `src/diff/optimizer.ts`; `docs/evidence/optimized-9lib.build` | README § CLI Usage — "Optimize" example |
| Evidence is verbatim: boot logs, pidin, sha256 in `docs/evidence/` — no mock logs | `docs/evidence/` | Open `docs/evidence/` and read any log |

### Potential Impact (25)

| Claim | Evidence | Verify in <1 min |
|---|---|---|
| Measured shrink: 11 dead libs found, 518,160 B (4.77%); shipped 9 libs, 451,952 B (4.16%), 441 symbols (3.5% of 12,734); IFS 10,852,928 → 10,453,972 | x86_64 validation `diff-real.json`, `attack-surface-gate1.json`; `docs/evidence/rediff-9lib.json` | README § x86_64 Validation — first table (10 seconds in) |
| Saving is real, not static: re-boot (0 `ldd:FATAL`) + re-diff 0 `[missing-lib]` + optimizer fixpoint prove the shipped image runs | `docs/evidence/qemu-9lib.log`, `rediff-9lib.json` | README § x86_64 Validation — "Re-boot proof" |
| General method, three images validated: static-vs-runtime diff applies to any QNX image (automotive, medical, robotics) — the `mkqnximage` default x86_64 image, a second stock x86_64 + custom-hello image (0 dead / 0 removable / 0 warnings on re-diff), and the aarch64 stock image (18 dead / 7,215,768 B, 15 SAFE / 3 LATENT) | README § x86_64 Validation — "Second image validated" + § aarch64 Validation; `docs/evidence/rediff-second.json` | Read the "What it does not do" box above |
| Caveats travel with the number: both kept libraries named with their reasons; 10-lib comparison 477,232 B (4.40%) still removes `libjail.so.1` (same `ldd:FATAL` expected); shipped 9-lib 451,952 B (4.16%) measured 10 Dec 2026 (re-boot 0 `ldd:FATAL`, re-diff 0 `[missing-lib]`) | README caveat + codelab Step 6 | Read the ⚠️ Caveat next to the headline number |

### Innovation & AI Creativity (25)

| Claim | Evidence | Verify in <1 min |
|---|---|---|
| Static-vs-runtime diff — no rival does it: Blueprint checks contracts against traces; QSP diffs SBOMs between builds; neither diffs shipped-vs-loaded | `src/diff/`; x86_64 validation | README § Why ImageLens? + § x86_64 Validation |
| Two publishable QNX 8.0 findings: MAPINFO refuted (12-call probe); SONAME fix (5 live PCI drivers removed → re-boot failed at PCI Services → fix) | `PORTING-NOTES.md`; README § MAPINFO; first optimized-image boot record | README § MAPINFO + x86_64 validation section |
| No LLM in the tool — stated honestly: zero model calls in `src/` or `web/src/`; innovation is methodological (diff method, fail-closed optimizer rules, SONAME matching) | grep -ri over `src/` + `web/src/` for model-vendor names (openai, anthropic, gemini, claude, llm) → no hits (checked 6 Dec 2026) | Run that grep — the tool's novelty is the method, not a model |
| Host-side IFS inspection: `inspect-ifs` + `optimize --ifs`, 11/11 removals found in the IFS table (7 exact, 4 SONAME), 0 missing | `src/parser/ifs.ts`; A5 verification | README § CLI Usage — `inspect-ifs` + `optimize --ifs` |

## Target & Host Environment

- **Host runtime (active now):** Node.js >= 20, npm, TypeScript 5.6 (tested on Ubuntu 24.04 Linux; zero runtime dependencies in the core CLI/parser).
- **Target OS (SDP 8.0 integration):** QNX Software Development Platform (**QNX SDP 8.0**, via free non-commercial [QNX Everywhere](https://qnx.software/en/developers/get-started/qnx-everywhere) licence).
- **Target platform (SDP 8.0 integration):** QEMU `x86_64` (`qemu-system-x86_64`, 512 MB RAM, 2 vCPU, TCG or KVM, SSH forwarded on `localhost:2222`).
- **Target toolchain (SDP 8.0 integration):** `mkqnximage` (SDP 8.0 IFS image builder) and `qcc -Vgcc_ntox86_64` (for compiling target binaries / optional `/dev/imagelens` C probe).

---

## Install, Build & Run

ImageLens has **two build commands** — one for the root parser/CLI package and one for the Vite + React web UI in `web/`.

### 1. Build and test the Parser & CLI (root)

```bash
npm install
npm run build
npm test
```

Tests: **217/217 passing** (verified 14 Dec 2026 at code HEAD `0bb3ece`; GitHub Actions CI green on Node 20.x + 22.x — CLI build + tests + web build, CI run [49265923526](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/49265923526) + Test Action run [49265923501](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/49265923501)).

Optional — regenerate `web/src/data/sample-analysis.json` and the synthetic ELF64 test fixtures by running the compiled CLI:

```bash
npm run generate:samples
```

Optional — regenerate the synthetic runtime snapshot + expected Diff + ground truth (`samples/synthetic-runtime/`):

```bash
npm run generate:runtime
```

### 2. Build and run the Web UI (`web/`)

**Live workbench (no install): https://hasanasgap.github.io/qnx-imagelens/ — deployed automatically from `main` via GitHub Pages; it opens on the real x86_64 validation image by default, so anyone can try the tool without SDP, target, or account.**

```bash
cd web
npm install
npm run build
npm run dev
```

Or build the web bundle from the repository root (after `web/node_modules` is installed):

```bash
npm run build:web
```

Open the local URL printed by Vite (default `http://127.0.0.1:5173`). Inside the UI you can:
- Switch between `desktop.build`, `minimal-qemu.build`, `with-include.build`, and `gate0-like.build`
- Toggle between **Synthetic ELF64 (`--elf-dir`)** mode and **Buildfile Only (CLI raw)** mode (which matches `node dist/src/cli.js analyze <file.build> --json` verbatim)
- Click **Load CLI JSON…** to inspect any real `imagelens analyze <real.build> --elf-dir <dir> --json` file produced on a host with QNX SDP 8.0 installed.

### 3. Build & boot a real QNX 8.0 QEMU image *(requires QNX SDP 8.0)*

Once QNX SDP 8.0 and `qemu-system-x86` are installed on the host:

```bash
# Source the QNX SDP 8.0 environment
source ~/qnx800/qnxsdp-env.sh

# Build a QEMU x86_64 image with SSH key injection
mkdir -p ~/qnx-vm && cd ~/qnx-vm
mkqnximage --type=qemu --arch=x86_64 --ssh-ident=$HOME/.ssh/id_ed25519.pub

# Inspect the generated buildfile & target ELF binaries with ImageLens
node /path/to/qnx-imagelens/dist/src/cli.js analyze output/ifs.build \
  --elf-dir "$QNX_TARGET/x86_64/lib" --json > real-image-analysis.json

# Boot QEMU (reduced host footprint: 512 MB RAM, 2 vCPU, SSH on localhost:2222)
# -kernel is REQUIRED: every verified boot (x86_64 validation, 2–5 Dec 2026) passed the IFS
# as the kernel; booting from the disk alone was never verified.
qemu-system-x86_64 -m 512 -smp 2 -machine q35 -accel tcg -nographic \
  -kernel output/ifs.bin \
  -drive file=output/disk-qemu.vmdk,if=ide,format=vmdk \
  -netdev user,id=net0,hostfwd=tcp::2222-:22 -device virtio-net-pci,netdev=net0

# Verify live target telemetry over SSH
ssh -p 2222 root@localhost pidin
ssh -p 2222 root@localhost pidin threads
ssh -p 2222 root@localhost pidin mem
```

*(The `mkqnximage` output paths and `qemu-system-x86_64` flags above are the verified x86_64 validation ones — see `tools/qemu-boot.sh`, which discovers the kernel/disk and waits for the boot banner.)*

---

## CLI Usage & Verified Examples

### Parse a `.build` file

```bash
node dist/src/cli.js parse samples/minimal-qemu.build
```

Actual output:

```text
Parsed samples/minimal-qemu.build: 10 entries, 0 search path(s), 0 warning(s)
  bootstrap .bootstrap [image=0x100000, virtual=x86_64,elf]
  script    .script [+script]
  link      /tmp = /dev/shmem [type=link]
  link      /dev/console = /dev/ser1 [type=link]
  file      libc.so.3 [data=copy]
  file      libm.so.2
  file      libcpp.so.1
  file      /bin/sh = /bin/ksh [perms=0755]
  file      /bin/ls
  file      /bin/pidin
```

### Analyze a `.build` file with ELF64 binaries (`--elf-dir`)

*(Sample below uses `samples/desktop.build` paired with synthetic ELF64 test fixtures in `samples/synthetic-elfs/desktop/` generated by `scripts/generate-sample-data.mjs` — not real QNX SDP binaries.)*

```bash
node dist/src/cli.js analyze samples/desktop.build --elf-dir samples/synthetic-elfs/desktop
```

Actual output:

```text
Image: samples/desktop.build
  files: 14, total size: 147456 bytes
  dependency edges: 11
    libm.so.2 -> libc.so.3
    libsocket.so.3 -> libc.so.3
    libcpp.so.1 -> libc.so.3
    libcpp.so.1 -> libm.so.2
    /usr/bin/ssh -> libc.so.3
    /usr/bin/ssh -> libsocket.so.3
    /bin/ksh -> libc.so.3
    /bin/ls -> libc.so.3
    /bin/pidin -> libc.so.3
    /bin/cat -> libc.so.3
    /bin/ls -> libc.so.3
  MISSING LIBRARIES (2):
    libcrypto.so.3 (needed by /usr/bin/ssh)
    libz.so.2 (needed by /usr/bin/ssh)
  largest by closure size:
    libcpp.so.1: 22528 bytes (closure 63488)
    /usr/bin/ssh: 19456 bytes (closure 62464)
    /bin/ksh: 16384 bytes (closure 45056)
    libsocket.so.3: 14336 bytes (closure 43008)
    libm.so.2: 12288 bytes (closure 40960)
WARN: line 52: duplicate target '/bin/ls' (first at line 48)
```

Pass `--json` to emit machine-readable JSON for CI checks or loading into the ImageLens Web UI:

```bash
node dist/src/cli.js analyze samples/desktop.build --json
```

### Diff static image vs live runtime snapshot

*(Uses `samples/gate0-like.build` — a synthetic model of the REAL Gate 0 image: same file list as the mkqnximage-generated `ifs.build`, same 19 processes as the real `pidin` listing, real sysroot sizes. Runtime snapshot in `samples/synthetic-runtime/gate0-like.snapshot.json`; ground truth in `samples/synthetic-runtime/GROUND-TRUTH.md`.)*

```bash
node dist/src/cli.js diff samples/gate0-like.build \
  --runtime samples/synthetic-runtime/gate0-like.snapshot.json \
  --elf-dir samples/synthetic-elfs/gate0-like \
  --image-bytes 10852928
```

Actual output — **SYNTHETIC fixture output, not a measured result.** The `gate0-like` fixture models the Gate 0 image with designed-in dead weight; the measured x86_64 validation result is in the [x86_64 validation section](#x86_64-validation-measured-results-live-qemu-boot-5-dec-2026) above (11 dead libs, 518,160 bytes, 4.77%).

```text
Diff: 85 image files, 19 live processes, 41 distinct objects loaded
Dead weight: 12 shared object(s), 12 removable, saving 1328544 bytes (12.2% of image)
  - /proc/boot/libgcc_s.so.1 (564832 bytes)
  - /proc/boot/fs-dos.so (111968 bytes)
  - /proc/boot/libz.so.2 (116320 bytes)
  - /proc/boot/libsecpol.so.1 (26952 bytes)
  - /proc/boot/libjson.so.1 (46912 bytes)
  - /proc/boot/libjail.so.1 (25280 bytes)
  - /proc/boot/libfsnotify.so.1 (55184 bytes)
  - /proc/boot/libqcrypto.so.1.0 (47696 bytes)
  - /proc/boot/qcrypto-openssl-3.so (101792 bytes)
  - /proc/boot/libqh.so.1 (96432 bytes)
  - /proc/boot/libregex.so.1 (77616 bytes)
  - /proc/boot/fs-qtd.so (57560 bytes)
Cold executables (reported, NOT removed): 8
Anomalies: 10
  ! [mapped-but-not-in-image] procnto-smp-instr: mapped by pid(s) 1 but no file of that name is in the image (e.g. a /system/bin service on the disk image, not the IFS) — not removable via .build
  ! [mapped-but-not-in-image] devc-pty: mapped by pid(s) 155659 but no file of that name is in the image (e.g. a /system/bin service on the disk image, not the IFS) — not removable via .build
  (... 8 more lines, one per disk service: dhcpcd, io-sock, io-usb-otg, mqueue, pipe, qconn, random, sshd — same wording)
```

Rules the Diff enforces: dead = shared object never mapped; cold = executable never mapped (reported, never auto-removed); a dead lib a live file `DT_NEEDED`s is KEPT with a stale-snapshot warning; disk services and the kernel are anomalies, never dead weight. Add `--json` for the machine-readable `DiffResult`.

### Diff with multiple runtime snapshots (merge)

One snapshot cannot prove a library never runs — a cold binary might load it on a different workload. Pass `--runtime` more than once and the CLI merges the snapshots first (union of loaded maps, deduplicated): a library counts as dead only if it is never mapped in **any** snapshot. One `--runtime` keeps the original single-snapshot behavior.

```bash
node dist/src/cli.js diff samples/gate0-like.build \
  --runtime samples/synthetic-runtime/gate0-like.snapshot.json \
  --runtime docs/evidence/imagelens-runtime-9lib.json \
  --elf-dir samples/synthetic-elfs/gate0-like \
  --image-bytes 10852928
```

Proven on real snapshots (10 Dec 2026): merging the synthetic gate0-like snapshot with the real 9-lib runtime snapshot shrinks the dead set **12 → 4** (8 libraries saved by the union — they are loaded in the real snapshot); merging the two real x86_64 snapshots (9-lib + second image) keeps dead at 11 (518,160 B) against the stock buildfile (`samples/mkqnximage-default.build`), because both snapshots map the identical object set. (The CLI re-run in `docs/evidence/merge-a13/` gives 11.) **Live two-workload proof (10 Dec 2026, `docs/evidence/merge-a13/` + `docs/evidence/resmgr-live/session-a13.sh`): idle boot A (19 procs, 1,044 maps) gives 11 dead / 518,160 B; boot + `slog2info -W` B (20 procs, 1,094 maps) gives 10 dead / 477,232 B; merged A+B gives 10 dead / 477,232 B — `libslog2parse.so.1` is dead in A, loaded in B and in the merge (`loadedByPids: [856083]`, the `slog2info -W` process).** Implementation: `src/diff/merge.ts` (`mergeRuntimeSnapshots`); tests: `tests/merge.test.ts` (6 tests). `optimize` accepts repeatable `--runtime` the same way.

### Optimize: comment out the dead weight (reversible, byte-identical otherwise)

```bash
node dist/src/cli.js optimize samples/gate0-like.build \
  --runtime samples/synthetic-runtime/gate0-like.snapshot.json \
  --elf-dir samples/synthetic-elfs/gate0-like \
  --image-bytes 10852928 \
  --out /tmp/gate0-like-optimized.build
```

Actual output — **SYNTHETIC fixture output, not a measured result** (same fixture as the Diff example above; the measured x86_64 validation optimize runs: 11 dead found, 518,160 bytes — the shipped 9-lib run removes 9, 451,952 bytes, with the closure guard + the automatic runtime-load guard (`--boot-log`, no `--protect` needed); see the [x86_64 validation section](#x86_64-validation-measured-results-live-qemu-boot-5-dec-2026)).

```text
Optimized samples/gate0-like.build -> /tmp/gate0-like-optimized.build
  removed 12 dead shared object(s), saving 1328544 bytes (12.2% of image)
  verification checklist (run before shipping this image):
    [ ] Rebuild the image: mkifs <optimized.build> <image>.ifs
    [ ] Re-boot in QEMU; confirm the same process set comes up (pidin).
    [ ] Re-run the collector (--once) and 'imagelens diff'; confirm zero regression.
    [ ] Confirm no new missing-library anomaly appears in the re-run Diff.
    [ ] Only then replace the original .build with the optimized file.
```

The optimized file re-parses with 0 warnings and re-diffs to **0 dead, 0 removable** (verified in `tests/optimizer.test.ts`). Each removed line is commented out with `# IMAGELENS-REMOVE:` — uncomment to revert. The Optimizer never touches entries from included files (line numbers belong to another file) or `[+keeplinked]` entries.

**Cross-check against the real IFS (`--ifs`):** pass the built image and the optimizer verifies every removed file against the real IFS table (same reader as `inspect-ifs`) and uses the IFS file size as the headline % denominator — explicit `--image-bytes` still wins if given. Four of the x86_64 validation removals match by SONAME versioned name (`.build` `pci_cap-0x01.so` is stored as `pci_cap-0x01.so.3.0`); a removed file the IFS never shipped is warned, not silently claimed. Verified on the real x86_64 validation data with the current HEAD: re-running `optimize` on the original `ifs.build` + live snapshot + `ifs.bin` reproduces the frozen builds — **9 removals, 451,952 bytes** with `--boot-log <re-boot log>` (the runtime-load guard keeps `libjail.so.1` automatically — identical to `docs/evidence/optimized-9lib.build` apart from the header's source path; `--protect libjail.so.1` gives the same result) and **10 removals, 477,232 bytes** with neither flag (identical to `docs/evidence/optimized-10lib.build` apart from the header). The pre-guard 11-removal run (`docs/evidence/optimized.build`, 6 Dec 2026) is kept for comparison only — the current Optimizer's closure guard keeps `libslog2parse.so.1` automatically and `--protect` keeps `libjail.so.1`, so 11 removals no longer reproduce. **IFS cross-check: 9/9 (or 10/10) removed files found in the IFS table (4 by SONAME versioned name in the 9-lib run), 0 missing**:

```bash
node dist/src/cli.js optimize <ifs.build> \
  --runtime <snapshot.json> --elf-dir <elf-flat-dir> \
  --ifs <ifs.bin> --out <optimized.build>
```

### Automatic runtime-load guard (`--boot-log` / `--disk-elf-dir`)

Some libraries have no static needer at all — they are loaded at runtime by a disk service or lazily, so no DT_NEEDED edge anywhere in the image can see them. Removing one breaks the boot, and the failure only shows up on re-boot. The Optimizer's Rule 1d guard detects these loads from machine evidence instead of a hand-typed list, so they are kept automatically (`src/diff/runtimeGuard.ts`):

- **Boot-log evidence (strongest):** `--boot-log <re-boot serial log>` keeps every library named in an `ldd:FATAL: Could not load library <name>` line, with the log line cited verbatim in the kept reason. Two-pass workflow: optimize once, rebuild, re-boot, feed the log back — the second optimize keeps the library on its own. On the real x86_64 validation data this keeps `libjail.so.1` automatically: the 11-lib re-boot log prints the FATAL once during Networking startup, and the guard reproduces the shipped 9-lib result (9 removals, 451,952 bytes) with no `--protect` flag.
- **Disk-ELF evidence:** `--disk-elf-dir <dir>` scans the ELFs of disk-loaded binaries (from the Diff's `mapped-but-not-in-image` anomalies) for DT_NEEDED entries and `.so` name strings (dlopen references) and keeps any dead library they reference. Verified on the validation data: disk-loaded `sshd` needs `libcrypto.so.3` and `libregex.so.1` — both already live in the snapshot — so the guard changes nothing there, which is the correct result.
- `--protect <lib>` stays as a manual override for a library you know is loaded at runtime before any boot log exists. The kept reason always cites the evidence; the guard never silently keeps a library.

Honesty note (superseded 10 Dec 2026 — see the live-bridge evidence): an earlier version of this README attributed the `libjail.so.1` load to disk-loaded `io-sock`. That claim was wrong — `io-sock` contains no `libjail` reference — and a later version left the loader unknown. Both are now superseded: `LD_DEBUG=libs` proves `/system/bin/ifconfig` loads `libjail.so.1` on every invocation (for the `-vnet jail` option), `start_net.sh` runs `ifconfig vtnet0 up` during Networking startup — exactly where the boot-log `ldd:FATAL` appears — and `/proc/boot/on -j` dlopens it conditionally (a control run without `-j` does not load it). What the evidence proves is the boot-log line itself plus this loader proof. The guard cites the log line, never a guessed loader. Evidence: [`docs/evidence/live-bridge/`](docs/evidence/live-bridge/) (`libjail-loader-test*.txt`).

```bash
# Two-pass workflow on the real validation data (from the repo root):
node dist/src/cli.js optimize <ifs.build> \
  --runtime <snapshot.json> --elf-dir <elf-flat-dir> \
  --boot-log <re-boot serial log> --out <optimized.build>
# -> auto-protected by runtime guard (Rule 1d, no --protect needed): 1
# -> + /proc/boot/libjail.so.1: boot log <log>:18: ldd:FATAL: Could not load library libjail.so.1
```

### Proactive transient-load capture (`--transient-log`)

The reactive `--boot-log` guard above only works after a boot has already failed. `--transient-log <file>` (repeatable, `diff` / `optimize`) closes that gap proactively: feed it an `LD_DEBUG=libs` trace of a short-lived boot binary and the guard protects the libraries it loads **before** the optimized image is built — no boot failure needed. Each trace is the stderr of one process invocation, so the loader binary is recorded only when the trace itself names it (`# loader: <binary>`, an `=== LD_DEBUG=libs <binary>:` header, or an `=== TEST <n>: <binary>:` header); otherwise the load is still protected, with the trace file + line cited and the loader reported as unknown — never guessed. The parser reads `libs: dlopen("...",N)` and `libs: load_object: attempt load of ...` lines (plus `object ... loaded` / `searchpath ... success` as the success signal); `find_file` / `searchpath` / `init` / `fini` lines are ignored as restatements. A traceprinter-decoded kernel trace is auto-detected by content and parsed the other way: it names transient *processes* (PROCCREATE_NAME, 23 events / 21 unique in the recorded capture) but no libraries, so it is reported as processes only, never as library evidence.

```bash
# Capture on the target (examples from the recorded evidence):
LD_DEBUG=libs /system/bin/ifconfig > /tmp/ifconfig.lddebug.txt 2>&1
tracelogger -n 2 -s 3 -f /tmp/trace.kev && traceprinter -f /tmp/trace.kev > /tmp/trace.txt
# Use on the host (Gate 1 data):
node dist/src/cli.js optimize <ifs.build> \
  --runtime <snapshot.json> --elf-dir <elf-flat-dir> \
  --transient-log docs/evidence/live-bridge/libjail-loader-test3.txt --out <optimized.build>
# -> auto-protected by runtime guard (Rule 1d, no --protect needed): 1
# -> + lib/libjail.so.1: transient LD_DEBUG ...:11: ifconfig loads libjail.so.1 ...
```

**Measured on the real Gate 1 data (10 Dec 2026):** the single real recorded `ifconfig` trace alone — no `--boot-log`, no failed boot — reproduces the shipped 9-library variant exactly: 9 removed, 451,952 bytes, and the optimized `.build` is byte-identical to the `--boot-log` variant. `diff --transient-log` shows the same loads and names which dead libraries they would protect. Honest limits: a trace only covers the processes it was run against (capture the boot binaries you care about and feed every trace); a library loaded by a binary nobody traced is still invisible, and `--boot-log` remains the safety net. Evidence + full before/after outputs: [`docs/evidence/transient-load/`](docs/evidence/transient-load/).

### CycloneDX SBOM diff export (`--format cyclonedx`) + heuristic advisor (`--advise`)

`diff` / `optimize` accept `--format cyclonedx` (alongside `--format sarif`): a CycloneDX 1.6 SBOM with one component per library — scope `excluded` for removed libraries, `required` for kept ones, SHA-256 hashes only when `--elf-dir` was given (never guessed), versions omitted (the image carries none), and size / verdict / kept reason as `imagelens:*` properties. No CVE data is included or claimed. `--advise` (on `analyze` / `diff` / `optimize`) appends the opt-in heuristic advisor: one KEEP / REMOVE / INVESTIGATE recommendation per library, each citing the evidence it rests on — boot-log FATAL, transient trace, live/cold DT_NEEDED needer, dlopen string, live mapping — in that priority order. It is deterministic rules only: offline, no AI/LLM, no network. A REMOVE recommendation covers only the evidence given (an untraced loader or a template-constructed `lib%s.so` dlopen stays invisible); `analyze --advise` is static-only and never says REMOVE without a runtime snapshot (it says INVESTIGATE instead).

```bash
node dist/src/cli.js diff <ifs.build> \
  --runtime <snapshot.json> --elf-dir <elf-flat-dir> \
  --image-bytes 10852928 --format cyclonedx > imagelens.cyclonedx.json
node dist/src/cli.js diff <ifs.build> \
  --runtime <snapshot.json> --elf-dir <elf-flat-dir> \
  --transient-log <trace> --advise
# -> Advisor (heuristic, offline — no AI/LLM, no network):
# -> KEEP libjail.so.1 (25280 bytes, risk high): Transient loader(s) ifconfig load(s) it ...
```

Verified on the Gate 0 fixture: 12 `excluded` + loaded `required` components, hashes SHA-256 of the staged ELF bytes; on Gate 1 with the `ifconfig` trace, the advisor says KEEP for `libjail.so.1` (high risk, loader cited) and `libslog2parse.so.1` (medium risk, cold `slog2info` needer) and REMOVE for the other 9 dead libraries. Examples: [`docs/evidence/sbom/`](docs/evidence/sbom/). The GitHub Action exposes both: `format: cyclonedx` (output `sbom-file`), `transient-log:` (one path per line), `advise: "true"`.

### Live bridge (`imagelens serve`) + Live Monitor

The workbench's Live Monitor tab can show a live feed instead of a recorded replay. The bridge is a local CLI — the static site has no backend of its own:

```bash
# On the host: poll /dev/imagelens on the target over SSH (every 2 s by default)
# and serve the latest snapshot as local JSON.
node dist/src/cli.js serve --ssh root@<target> [--ssh-port 2222] [--key ~/.ssh/id_ed25519] [--interval 2] [--port 8765]
# -> http://127.0.0.1:8765/snapshot   (latest snapshot JSON, verbatim)
# -> http://127.0.0.1:8765/health    (poll status)
# One-shot check without starting a server:
node dist/src/cli.js serve --ssh root@<target> --once
```

The target must run the collector with `--serve` (`src/collector/resmgr.c`), which serves a fresh snapshot JSON on every read of `/dev/imagelens`. The bridge only ever runs `cat /dev/imagelens` on the target — it never writes to the target and never fabricates rows: with no successful poll yet, `/snapshot` answers 503. In the workbench, open the Live Monitor tab, switch to **Live bridge**, keep the default bridge URL (`http://127.0.0.1:8765/snapshot`), and press **Connect live bridge**. The same process/thread/memory tables render the live snapshot (maps aggregated per process/object, same as the recorded replay); with no bridge running the panel says so and shows the command to start one. Recorded replay stays the default view.

### Inspect a real IFS image (`inspect-ifs`)

Reads the file table of a real IFS image on the host — no SDP, no target, no `mkifs` log needed. Pass `--json` for the machine-readable table.

```bash
node dist/src/cli.js inspect-ifs output/ifs.bin
```

Actual output — **measured on the real x86_64 validation 11-lib comparison image** (10,392,388 bytes):

```text
IFS image: 10392388 bytes (file), imagefs 10194940 bytes, 90 dirent(s) (53 files, 8 dirs, 29 symlinks, 0 devices), flags [INO_BITS, SORTED, TRAILER_V2]
  startup: version 1, machine 62, startup_size 196936, stored_size 10391876, imagefs at file offset 197448
  stored file bytes: 10189818 (mkifs strips ELF section/symbol tables — stored size < host ELF size)
  trailer v2: SHA-512 OK, cksum 0x1c63dd34
  dir     (root) dir
  file    proc/boot/procnto-smp-instr 983040 bytes @+7352 (processed ELF)
  symlink bin/cp -> /proc/boot/toybox
  ...
```

The original x86_64 validation image (10,852,928 bytes) reads as 106 dirents (64 files, 8 dirs, 34 symlinks), also SHA-512 OK — the 11 dead libraries are present there and absent here, which is exactly the optimizer's proof in the image itself. The shipped 9-lib image (10,453,972 bytes) reads as 92 dirents (55 files, 8 dirs, 29 symlinks), also SHA-512 OK — see `docs/evidence/inspect-ifs-9lib.txt`. Honest limits: stored sizes are image sizes (see the note above); the v1 trailer checksum is reported as-is, only the v2 SHA-512 is verified; big-endian images are rejected.

---

### SARIF 2.1.0 CI gate (`--format sarif`)

`analyze`, `diff`, and `optimize` all accept `--format sarif`, which emits a SARIF 2.1.0 run for GitHub code scanning (or any SARIF consumer) instead of human-readable text — so an ImageLens check can fail a pull request. Every finding points at the exact `.build` source line it came from; findings with no known line still carry the artifact URI, never a fabricated line.

```bash
node dist/src/cli.js diff <ifs.build> \
  --runtime <snapshot.json> --elf-dir <elf-flat-dir> \
  --image-bytes 10852928 --format sarif > imagelens.sarif
```

Rules (7): `IMAGELENS001` missing library — error; `IMAGELENS002` .build parse warning — warning; `IMAGELENS101` dead shared object — warning (dead weight is a human removal decision, so it never fails the gate by itself); `IMAGELENS102` missing-library anomaly — error; `IMAGELENS103` declared-but-not-mapped — warning; `IMAGELENS104` mapped-but-not-in-image — note; `IMAGELENS105` cold executable — note (never auto-removable). GitHub code scanning upload:

```yaml
- name: Upload ImageLens SARIF
  uses: github/codeql-action/upload-sarif@v3
  with:
    sarif_file: imagelens.sarif
```

Verified on the Gate 0 fixture: 30 results (12 × IMAGELENS101, 10 × IMAGELENS104, 8 × IMAGELENS105), zero errors, `deadWeightBytes` 1,328,544 in the run properties.

---

## Project Structure

```text
.
├── action.yml                       # Reusable GitHub Action (composite): imagelens analyze|diff|optimize in CI
├── LICENSE                          # MIT License (Copyright (c) 2026 HASAN ASGAP)
├── README.md                        # Project overview, build/run guide, verified CLI output
├── BUILD-NOTE.md                    # Honest build verification note & SDP-pending checklist
├── package.json                     # Root TypeScript CLI/library package (zero runtime deps)
├── tsconfig.json                    # Strict ES2022 CommonJS TypeScript configuration
├── .github/workflows/
│   ├── ci.yml                       # CI: Node 20.x + 22.x, build + tests + web build
│   └── test-action.yml              # Tests action.yml locally (uses: ./, gate0-like fixture)
├── src/
│   ├── index.ts                     # Public library exports
│   ├── cli.ts                       # `imagelens parse|analyze|diff|optimize|inspect-ifs` CLI entrypoint
│   ├── analyzer.ts                  # Dependency graph, closure sizes, missing-library detection
│   ├── diff/
│   │   ├── index.ts                 # Diff + Optimizer exports
│   │   ├── types.ts                 # RuntimeSnapshot / DiffResult / OptimizerResult
│   │   ├── diff.ts                  # Static-vs-Runtime Diff (dead / cold / anomalies / removable)
│   │   ├── merge.ts                 # Multi-snapshot merge (union of loaded maps across runs)
│   │   └── optimizer.ts             # Rule-guided Optimizer (comments out dead libs, reversible)
│   ├── collector/
│   │   ├── main.c                   # Collector CLI: --once / --serve
│   │   ├── collector.c / .h         # /proc walk + devctl() snapshot engine
│   │   ├── resmgr.c / .h            # /dev/imagelens resource manager
│   │   ├── README.md                # Collector build/run guide
│   │   └── PORTING-NOTES.md         # 8 assumptions the x86_64 validation must verify + JSON schema
│   └── parser/
│       ├── index.ts                 # Parser exports
│       ├── buildFile.ts             # QNX .build / IFS syntax parser
│       ├── elf.ts                   # Little-endian x86_64 ELF64 DT_NEEDED/DT_SONAME reader
│       └── ifs.ts                   # Host-side IFS file-table reader + trailer SHA-512 check
├── tools/
│   ├── README-GATE1.md              # x86_64 validation scripts: order, prerequisites, D1 banner
│   ├── restore-qnx-env.sh           # Restore licence + SDP + QEMU + SSH key (x86_64 validation, needs D1)
│   ├── collector-build.sh           # Cross-compile src/collector/ with qcc (x86_64 validation, needs D1)
│   └── gate1-run.sh                 # Full x86_64 validation runner: boot → collect → diff → re-boot proof (needs D1)
├── tests/
│   ├── helpers.ts                   # Shared builders/loaders (NOT a test file — avoids double-registered tests)
│   ├── analyzer.test.ts             # End-to-end dependency graph, closure, missing-lib tests
│   ├── attackSurface.test.ts        # Attack-surface symbol counting
│   ├── buildFile.test.ts            # Unit tests for .build parser (samples + edge cases)
│   ├── buildFile-boundary.test.ts   # Boundary cases for .build parser
│   ├── cli.test.ts                  # CLI smoke tests (diff/optimize end-to-end)
│   ├── diff.test.ts                 # Diff vs gate0-like ground truth (dead/cold/anomalies)
│   ├── diff-properties.test.ts      # Diff invariants (dead/cold/anomalies properties)
│   ├── elf.test.ts                  # Synthetic ELF64 builder + ELF parser unit tests
│   ├── elf-boundary.test.ts         # Boundary cases for ELF parser
│   ├── fuzz.test.ts                 # Fuzz tests for parser/CLI
│   ├── gate1Data.test.ts            # Real image dataset integrity
│   ├── ifs.test.ts                  # IFS table reader (synthetic images + trailer SHA-512)
│   ├── merge.test.ts                # Multi-snapshot merge (union semantics, dedup, synthetic flag)
│   ├── optimizer.test.ts            # Optimizer removal + round-trip + safety guards
│   └── snapshot.test.ts             # Snapshot round-trip + live-map deletion flips
├── samples/
│   ├── minimal-qemu.build           # Minimal QNX 8.0 QEMU x86_64 sample buildfile
│   ├── desktop.build                # Fuller sample exercising search/filter/optional/duplicate warn
│   ├── with-include.build           # Sample exercising recursive `include`
│   ├── gate0-like.build             # Synthetic model of the REAL Gate 0 image (file list + pidin + sizes)
│   ├── include/common.build         # Included buildfile fragment
│   ├── synthetic-elfs/              # Deterministic generated ELF64 fixtures (NOT QNX SDP binaries)
│   └── synthetic-runtime/           # Synthetic runtime snapshot + expected-diff.json + GROUND-TRUTH.md
├── scripts/
│   ├── generate-sample-data.mjs     # Generates ELF64 fixtures & runs CLI -> web JSON
│   └── generate-synthetic-runtime.mjs # Generates the gate0-like snapshot + expected Diff
├── docs/
│   ├── evidence/                    # Verbatim measured evidence: boot logs, pidin, snapshots, diffs
│   │   ├── aarch64/                 # aarch64 validation logs, snapshots, diff JSON (10 Dec 2026)
│   │   └── boot-latency/            # 10-boot timed comparison (stock vs shipped 9-lib) + SHA-256
│   └── codelab/
│       └── CODELAB-OUTLINE.md       # Companion Codelab outline (Best Codelab target)
└── web/                             # Vite + React 18 + TypeScript Web UI (plain CSS, no UI lib)
    ├── package.json
    ├── vite.config.ts
    ├── index.html
    └── src/
        ├── App.tsx                  # Workbench shell, dataset/mode switcher, KPI strip, JSON loader
        ├── styles.css               # Plain CSS dark systems-console theme
        ├── data/
        │   ├── types.ts             # Shared TypeScript data contracts
        │   ├── loader.ts            # Sample JSON loader + user CLI JSON validator
        │   └── sample-analysis.json # Generated directly from `dist/src/cli.js`
        └── components/
            ├── ImageInspectorPanel.tsx  # File table, filters, .bootstrap/.script, raw JSON drawer
            ├── SizeBreakdownPanel.tsx   # Pure-SVG treemap + CSS self-vs-closure bars
            ├── DependencyGraphPanel.tsx # Pure-SVG layered DAG + missing-library highlight lane
            ├── QemuLauncherPanel.tsx    # Recorded Boot: verbatim x86_64 validation serial logs (original / 11-lib / shipped 9-lib) + reproduce commands
            └── LiveMonitorPanel.tsx     # Snapshot Replay: recorded pidin snapshots (processes/threads/memory) + cross-link to Inspector
```

---

## License

MIT License — Copyright (c) 2026 **HASAN ASGAP** (`aldyfitry67@gmail.com`). See [LICENSE](LICENSE).
