# QNX ImageLens

[![CI](https://github.com/HasanAsgap/qnx-imagelens/actions/workflows/ci.yml/badge.svg)](https://github.com/HasanAsgap/qnx-imagelens/actions/workflows/ci.yml)

**"See inside your QNX image."**

QNX ImageLens is an open-source, host-based developer workbench (Node.js/TypeScript CLI + React Web UI) built for **QNX 8.0 (QNX Everywhere)**. It parses QNX `.build` / IFS (Image Filesystem) files, reads `x86_64` ELF64 `DT_NEEDED` dependency headers, maps every binary and its transitive closure footprint, flags missing shared libraries before you flash or boot an image, and provides an integrated workbench for launching QNX 8.0 in QEMU and monitoring live `pidin` telemetry.

---

## Why ImageLens? (Differentiation)

In QNX Neutrino, deployment is image-centric: you assemble a bootable IFS via a `.build` file (`mkifs` / `mkqnximage`) and ship the whole image to the target. When an image bloats unexpectedly or a binary fails at runtime because a transitive `.so` dependency was omitted from the `.build` file, developers usually resort to manual `readelf` pipelines and trial-and-error boots.

Other QNX hackathon tools focus on orthogonal workflows — for example, **RT-Lab** focuses on one-command QEMU booting and running real-time scheduling experiments, while **TickWarden** and **Repair Receipt** focus on target-side real-time watchdogs and IPC/security policies.

**QNX ImageLens focuses on static image visibility and dependency analysis first:**
- **`.build` / IFS Parser (`src/parser/buildFile.ts`)** — Zero-dependency TypeScript parser supporting `.bootstrap` and `.script` blocks, `[search=...]`, recursive `include`, `[type=link|dir]`, `[perms/uid/gid/optional/filter/data]`, backslash continuations, comments, and non-fatal diagnostics (duplicate targets, unknown attributes, missing includes).
- **ELF64 `DT_NEEDED` Parser (`src/parser/elf.ts`)** — Pure TypeScript little-endian ELF64 reader that walks `PT_LOAD` and `PT_DYNAMIC` program headers to extract `DT_NEEDED` and `DT_SONAME` without requiring native bindings or external host tools.
- **IFS File-Table Reader (`src/parser/ifs.ts`, CLI `inspect-ifs`)** — Host-side reader for a real IFS image: startup header → `imagefs` header → directory of `image_dirent` entries, with trailer SHA-512 verification. Verified on both Gate 1 images: original 10,852,928 bytes = 106 dirents (64 files, 8 dirs, 34 symlinks), optimized 10,392,388 bytes = 90 dirents (53 files, 8 dirs, 29 symlinks) — all 11 dead libraries present in the first, absent in the second; SHA-512 OK on both. Stored sizes are the sizes in the image (mkifs strips ELF section/symbol tables, so a stored ELF is smaller than its host file).
- **Dependency Graph, Closure Sizes & Missing-Library Detector (`src/analyzer.ts`)** — Computes cycle-safe transitive closure byte sizes per file and flags every `DT_NEEDED` shared library that no file in the `.build` provides.
- **Interactive React Workbench (`web/`)** — Single-page developer console featuring an interactive SVG layered dependency graph (highlighting missing libraries in red), pure-SVG treemap + self-vs-closure size bars, searchable file/directive inventory, local CLI JSON import, and disabled QEMU Launcher + Live `pidin` Monitor shells ready for SDP 8.0 integration.

---

## Current Project Status (Honest Scope)

| Component | Status | Notes |
|---|---|---|
| `.build` / IFS parser (`src/parser/buildFile.ts`) | **Built & tested** | Tested against 4 sample `.build` files (24/24 unit tests green, incl. `boot = {` / `startup-script = {` from the real mkqnximage output) |
| ELF64 `DT_NEEDED` parser (`src/parser/elf.ts`) | **Built & tested** | Tested against synthetic little-endian `x86_64` ELF64 binaries |
| Dependency graph, closure sizes & missing-lib detector (`src/analyzer.ts`) | **Built & tested** | CLI `parse`, `analyze`, `diff`, `optimize` commands operational |
| Static-vs-Runtime Diff + Optimizer (`src/diff/`) | **Built & tested — Gate 1 PASSED 5 Dec 2026** | Measured on a live QEMU boot of the real QNX SDP 8.0 image (IFS 10,852,928 bytes, sha256-verified): **11 dead shared objects, 518,160 bytes (4.77% of the IFS)**, 467 exported symbols removed (3.7% of 12,734), optimized IFS 10,392,388 bytes (460,540 bytes smaller compressed), 9 cold binaries reported-not-removed, 22 mapped-but-not-in-image anomalies, re-boot verified and re-diff 0 dead. Caveat: removing all 11 breaks the cold utility `slog2info` (it `DT_NEEDED`s `libslog2parse.so.1`); a safe 10-lib variant saves 477,232 bytes (4.40%) — the headline choice was decided 6 Dec 2026: **11-lib + disclosure** (the 10-lib fallback still awaits a measured rebuild/re-boot, planned 11 Dec). Second finding (6 Dec): the optimized boot log shows one `ldd:FATAL: Could not load library libjail.so.1` (io-sock loads it at startup; networking still works, impact unmeasured). The `gate0-like` fixture is a synthetic model only (see the CLI examples below). |
| Native target collector (`src/collector/`, C) | **Built & run live — Gate 1, 5 Dec 2026** | `/proc` walk + `devctl()` snapshot + `/dev/imagelens` resmgr, cross-compiled with `qcc -Vgcc_ntox86_64`; collected a live 19-process snapshot (1,055 maps) from the QEMU target. |
| Gate 1 scripts (`tools/`) | **Executed — Gate 1 PASSED 5 Dec 2026, 07:45 WIB** | `restore-qnx-env.sh`, `collector-build.sh`, `gate1-run.sh` — full run: boot → collect → diff → optimize → re-boot proof (see `tools/README-GATE1.md`). |
| React Web UI (`web/`) | **Built & verified — Gate 1 data live 6 Dec 2026** | Opens on the REAL Gate 1 image by default (`web/src/data/gate1-analysis.json`: 83 files, 128 DT_NEEDED edges, 0 missing libs — CLI output on the real `.build` + sysroot ELFs). Gate 1 Diff view (11 dead, 518,160 B, re-boot 0 dead, both disclosures), Live Monitor with recorded-snapshot Replay (19 processes, 1,055 → 1,065 maps) + cross-link to the Inspector, QEMU Launcher with the verbatim recorded boot logs (incl. the `ldd:FATAL libjail.so.1` finding). Sample datasets remain, still labelled synthetic. |
| Real QNX SDP 8.0 image parsing (`mkqnximage` + real ELFs) | **Done — Gate 1, 5 Dec 2026** | Real 10,852,928-byte IFS parsed; Diff + Optimizer run against the live runtime snapshot (see Gate 1 results above). |
| One-click QEMU launcher & live `pidin` SSH monitor | **UI shell ready — SDP 8.0 integration pending** | Explicitly disabled in UI with zero fake live data |
| Optional target-side C probe (`/dev/imagelens` resmgr) | **Stretch — future work** | Native `qcc` cross-compile (`ChannelCreate` / `MsgSend`) if MVP is ahead of schedule |


### What ImageLens proves — and what it does not

ImageLens audits the image against runtime reality. It does **not** audit the trusted computing base itself — the microkernel (`procnto-smp-instr`), `startup`, and the boot chain are trusted inputs, and ImageLens never claims they are safe. What it proves, on the real Gate 1 image:

- **What ships vs what runs.** The static list (83 image files, 128 `DT_NEEDED` edges) is reconciled against a live snapshot (19 processes, 53 loaded objects, 1,055 maps) — the difference is the dead set, and the removal is proven safe by rebuilding, re-booting, and re-diffing to 0 dead.
- **The image's own table.** `inspect-ifs` reads the IFS file table plus the SHA-512 trailer and cross-checks it against an independent Python parse (0 mismatch on both Gate 1 images) — a consistency check on the image itself, not just on the `.build` recipe.
- **Measured attack surface, not a checklist.** The 467 removed symbols are counted from the real sysroot libraries with `readelf` and reconciled against the live snapshot — a runtime remainder, not a static list.

What it does **not** do:

- **It does not verify the build tools.** `mkifs` / `mkqnximage`, `dumpifs`, and Momentics are trusted inputs. What ImageLens does instead is reconcile their outputs against each other — the `mkifs` build log and the CLI parser agree byte-for-byte on the file list. Those tools show you the image *or* the runtime; ImageLens is the reconciliation of the two.
- **It is not an SBOM, and does not replace one.** An SBOM says what is *inside* an image (components and known vulnerabilities); ImageLens says what can be *removed* (runtime-proven dead weight). Both matter: a peer SBOM audit of a default QNX 8.0 image reported 74 vulnerability matches inside it; ImageLens found 518,160 bytes that need not be in the image at all.
- **It does not shrink the kernel TCB.** The kernel TCB is unchanged by removing user-space libraries. The saving is real — fewer shipped bytes, fewer exported symbols an attacker could reach, less to flash, update, and audit — but it is a smaller *image*, not a smaller *kernel*.
- **One snapshot window, one image.** The dead set comes from a single snapshot window (cold binaries are reported, never auto-removed) and a single validated image (the `mkqnximage` default). A second-image validation is listed under What's next.
- **No LLM or AI inside the tool.** There are no model calls in `src/` or `web/src/`. The innovation is methodological: the static-vs-runtime diff, the rule-guided optimizer with fail-closed rules, and two publishable QNX 8.0 findings (MAPINFO refuted; the SONAME run-4 fix).

---

## Gate 1 Measured Results (Live QEMU Boot, 5 Dec 2026)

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

**Attack surface:** removing those 11 files removes **467 exported symbols (3.7% of the 12,734 exported symbols in the image's 50 ELF files)** — 434 FUNC + 13 OBJECT + 20 NOTYPE.

**Optimized image:** 10,392,388 bytes — **460,540 bytes smaller** (compressed) than the original 10,852,928 bytes; 72 files (83 − 11). **Re-boot proof:** the optimized image boots in QEMU (banner, PCI, mount, SSH all up), `pidin` shows the same process set, and a re-run Diff reports **0 dead, 0 inconsistencies**.

**⚠️ Caveat (decided 6 Dec 2026 — headline is 11-lib + disclosure):** removing all 11 at once breaks the cold utility `slog2info` — it `DT_NEEDED`s `libslog2parse.so.1` (a `missing-library` anomaly appears in the re-run Diff). The safe **10-lib variant** (keep `libslog2parse.so.1`) saves **477,232 bytes (4.40%)**; its measured rebuild/re-boot evidence is still pending (planned 11 Dec). **Second finding (6 Dec, from the re-boot log):** the optimized image prints `ldd:FATAL: Could not load library libjail.so.1` once at startup — `io-sock` loads `libjail.so.1` at boot. Networking still comes up and all 19 processes are present, but jail enforcement inside `io-sock` may be silently off (unmeasured). Keeping `libjail.so.1` too (a 9-library variant) has no measured rebuild/re-boot evidence yet.

### A publishable QNX 8.0 finding: `DCMD_PROC_MAPINFO` ignores its input

While building the native collector (`src/collector/`), the code assumed the documented iteration convention for `DCMD_PROC_MAPINFO`: set `mi.vaddr` to the search start, each call returns the next mapping at or after it, advance with `vaddr + size`. **That assumption is refuted on QNX 8.0.0 — measured, not guessed.** A probe program (`/tmp/qnx-probe/probe.c`, Gate 1, 5 Dec 2026) issued **12 calls with advancing `vaddr`, including addresses inside `sshd`'s executable and `libsecpol`, and got the SAME first (lowest) mapping every time** (`vaddr=0x1148000000`, size 4096): MAPINFO ignores its input `vaddr` entirely and cannot iterate. The consequence was visible immediately — the run-3 snapshot held exactly **1 map per process** and the Diff reported a false **0 dead**.

The fix, applied the same day: enumerate with **`DCMD_PROC_PAGEDATA`** — one call returns the process's whole page-table map list (`info` = total count; entries are segment chunks, `MAP_ELF`-flagged for ELF mappings); each ELF chunk's object is still resolved with `DCMD_PROC_MAPDEBUG`. Verified live: PAGEDATA returned **47 entries for `sshd`** (executable + 9 libraries + stack/heap), matching **`pidin -f O` exactly**. The full record is `src/collector/PORTING-NOTES.md` assumption 1 (marked REFUTED); the companion codelab (Step 6) and the Devpost draft carry the same finding.

---

## For judges — claims, evidence, and how to verify (under 1 minute each)

Every row below can be checked in under a minute with no SDP, no target, and no account — open the named file/section, run the named command, or open the workbench. Numbers are Gate 1 measured results (5 Dec 2026) unless stated otherwise.

### Technological Implementation (25)

| Claim | Evidence | Verify in <1 min |
|---|---|---|
| Static-vs-runtime Diff on a live QEMU boot: 19 processes, 53 objects, 1,055 maps, 0 errors; 11 dead libs | Gate 1 run `20261205-003940`; `docs/evidence/` (boot log, pidin); `src/collector/*.c`, `src/diff/*.ts` | README § Gate 1 Measured Results — read the dead table |
| Shrink proven by re-boot: optimized IFS 10,392,388 (−460,540 compressed); re-boot banner + SSH + same 19 processes; re-diff 0 dead | `docs/evidence/qemu-opt.log`, `diff-optimized.json` | README § Gate 1 — "Optimized image" + "Re-boot proof" lines |
| IFS table verified host-side: `inspect-ifs`, 106 vs 90 dirents; SHA-512 OK on both; 0 mismatch vs independent Python parse | `src/parser/ifs.ts`; CLI `inspect-ifs` | README § CLI Usage — "Inspect a real IFS image" |
| Tests 119/119, fresh-clone verified | `tests/` (15 files); `npm test` | README § Install — "Tests: 119/119 passing" + `tests/` tree |
| MAPINFO refuted (QNX 8.0.0): 12-call probe, same first mapping every time; fix PAGEDATA, 47 entries for sshd = `pidin -f O` | `src/collector/PORTING-NOTES.md` assumption 1 (REFUTED); README § MAPINFO | README § "A publishable QNX 8.0 finding" |

### Design (25)

| Claim | Evidence | Verify in <1 min |
|---|---|---|
| Try-out without SDP: workbench opens on the real Gate 1 image by default (83 files, 128 edges, 0 missing); no SDP, no target, no account | `web/src/data/gate1-analysis.json` (default dataset) | `cd web && npm install && npm run dev` → http://127.0.0.1:5173 — opens on Gate 1 |
| Honest UI, no fake live data: QEMU Launcher + Live Monitor are disabled shells; boot logs are verbatim recordings; disclosures sit next to the numbers | `web/src/` panels; `web/src/data/gate1-bootlog.json` | Open the workbench — "GATE 1 — REAL QNX 8.0 IMAGE" badge + disabled live buttons |
| Optimizer is reversible: `optimized.build` comments out exactly 11 lines (`# IMAGELENS-REMOVE:`); otherwise byte-identical | `src/diff/optimizer.ts`; `docs/evidence/optimized.build` | README § CLI Usage — "Optimize" example |
| Evidence is verbatim: boot logs, pidin, sha256 in `docs/evidence/` — no mock logs | `docs/evidence/` | Open `docs/evidence/` and read any log |

### Potential Impact (25)

| Claim | Evidence | Verify in <1 min |
|---|---|---|
| Measured shrink: 11 dead libs, 518,160 B (4.77%); 467 symbols (3.7% of 12,734); IFS 10,852,928 → 10,392,388 | Gate 1 `diff-real.json`, `attack-surface-gate1.json` | README § Gate 1 — first table (10 seconds in) |
| Saving is real, not static: re-boot + re-diff 0 dead prove the optimized image runs | `qemu-opt.log`, `diff-optimized.json` | README § Gate 1 — "Re-boot proof" |
| General method, one image validated: static-vs-runtime diff applies to any QNX image (automotive, medical, robotics) — but only the `mkqnximage` default image is validated so far; a second image is What's next | README § What's next / codelab Known limits | Read the "What it does not do" box above |
| Caveats travel with the number: 10-lib safe variant 477,232 B (4.40%); 9-lib 451,952 B (4.16%) is arithmetic, NOT measured | README caveat + codelab Step 6 | Read the ⚠️ Caveat next to the headline number |

### Innovation & AI Creativity (25)

| Claim | Evidence | Verify in <1 min |
|---|---|---|
| Static-vs-runtime diff — no rival does it: Blueprint checks contracts against traces; QSP diffs SBOMs between builds; neither diffs shipped-vs-loaded | `src/diff/`; Gate 1 | README § Why ImageLens? + § Gate 1 |
| Two publishable QNX 8.0 findings: MAPINFO refuted (12-call probe); SONAME run-4 (5 live PCI drivers removed → re-boot failed at PCI Services → fix) | `PORTING-NOTES.md`; README § MAPINFO; Gate 1 run-4 record | README § MAPINFO + Gate 1 section |
| No LLM in the tool — stated honestly: zero model calls in `src/` or `web/src/`; innovation is methodological (diff method, fail-closed optimizer rules, SONAME matching) | `grep -ri "openai|anthropic|gemini|claude|llm" src/ web/src/` → no hits (checked 6 Dec 2026) | Run that grep — the tool's novelty is the method, not a model |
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

Tests: **119/119 passing** (verified 8 Dec 2026, HEAD `b278d09`; GitHub Actions CI green on Node 20.x + 22.x — CLI build + tests + web build, run 47894994103).

Optional — regenerate `web/src/data/sample-analysis.json` and the synthetic ELF64 test fixtures by running the compiled CLI:

```bash
npm run generate:samples
```

Optional — regenerate the synthetic runtime snapshot + expected Diff + ground truth (`samples/synthetic-runtime/`):

```bash
npm run generate:runtime
```

### 2. Build and run the Web UI (`web/`)

**Live workbench (no install): https://hasanasgap.github.io/qnx-imagelens/ — deployed automatically from `main` via GitHub Pages; it opens on the real Gate 1 image by default, so anyone can try the tool without SDP, target, or account.**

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
# -kernel is REQUIRED: every verified boot (Gate 0 + Gate 1) passed the IFS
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

*(The `mkqnximage` output paths and `qemu-system-x86_64` flags above are the verified Gate 0 / Gate 1 ones — see `tools/qemu-boot.sh`, which discovers the kernel/disk and waits for the boot banner.)*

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

Actual output — **SYNTHETIC fixture output, not a measured result.** The `gate0-like` fixture models the Gate 0 image with designed-in dead weight; the measured Gate 1 result is in the [Gate 1 section](#gate-1-measured-results-live-qemu-boot-5-dec-2026) above (11 dead libs, 518,160 bytes, 4.77%).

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

### Optimize: comment out the dead weight (reversible, byte-identical otherwise)

```bash
node dist/src/cli.js optimize samples/gate0-like.build \
  --runtime samples/synthetic-runtime/gate0-like.snapshot.json \
  --elf-dir samples/synthetic-elfs/gate0-like \
  --image-bytes 10852928 \
  --out /tmp/gate0-like-optimized.build
```

Actual output — **SYNTHETIC fixture output, not a measured result** (same fixture as the Diff example above; the measured Gate 1 optimize run removed 11 dead shared objects, saving 518,160 bytes — see the [Gate 1 section](#gate-1-measured-results-live-qemu-boot-5-dec-2026)).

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

**Cross-check against the real IFS (`--ifs`):** pass the built image and the optimizer verifies every removed file against the real IFS table (same reader as `inspect-ifs`) and uses the IFS file size as the headline % denominator — explicit `--image-bytes` still wins if given. Four of the Gate 1 removals match by SONAME versioned name (`.build` `pci_cap-0x01.so` is stored as `pci_cap-0x01.so.3.0`); a removed file the IFS never shipped is warned, not silently claimed. Verified on the real Gate 1 data (6 Dec 2026): re-running `optimize` on the original `ifs.build` + live snapshot + `ifs.bin` reproduces the frozen `optimized.build` byte-identically (same 11 removals, 518,160 bytes, 4.8%) plus one added header line — **11/11 removed files found in the IFS table (7 exact, 4 by SONAME), 0 missing**:

```bash
node dist/src/cli.js optimize <ifs.build> \
  --runtime <snapshot.json> --elf-dir <elf-flat-dir> \
  --ifs <ifs.bin> --out <optimized.build>
```

### Inspect a real IFS image (`inspect-ifs`)

Reads the file table of a real IFS image on the host — no SDP, no target, no `mkifs` log needed. Pass `--json` for the machine-readable table.

```bash
node dist/src/cli.js inspect-ifs output/ifs.bin
```

Actual output — **measured on the real Gate 1 optimized image** (10,392,388 bytes):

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

The original Gate 1 image (10,852,928 bytes) reads as 106 dirents (64 files, 8 dirs, 34 symlinks), also SHA-512 OK — the 11 dead libraries are present there and absent here, which is exactly the optimizer's proof in the image itself. Honest limits: stored sizes are image sizes (see the note above); the v1 trailer checksum is reported as-is, only the v2 SHA-512 is verified; big-endian images are rejected.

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
├── LICENSE                          # MIT License (Copyright (c) 2026 HASAN ASGAP)
├── README.md                        # Project overview, build/run guide, verified CLI output
├── BUILD-NOTE.md                    # Honest build verification note & SDP-pending checklist
├── package.json                     # Root TypeScript CLI/library package (zero runtime deps)
├── tsconfig.json                    # Strict ES2022 CommonJS TypeScript configuration
├── src/
│   ├── index.ts                     # Public library exports
│   ├── cli.ts                       # `imagelens parse|analyze|diff|optimize|inspect-ifs` CLI entrypoint
│   ├── analyzer.ts                  # Dependency graph, closure sizes, missing-library detection
│   ├── diff/
│   │   ├── index.ts                 # Diff + Optimizer exports
│   │   ├── types.ts                 # RuntimeSnapshot / DiffResult / OptimizerResult
│   │   ├── diff.ts                  # Static-vs-Runtime Diff (dead / cold / anomalies / removable)
│   │   └── optimizer.ts             # Rule-guided Optimizer (comments out dead libs, reversible)
│   ├── collector/
│   │   ├── main.c                   # Collector CLI: --once / --serve
│   │   ├── collector.c / .h         # /proc walk + devctl() snapshot engine
│   │   ├── resmgr.c / .h            # /dev/imagelens resource manager
│   │   ├── README.md                # Collector build/run guide
│   │   └── PORTING-NOTES.md         # 8 assumptions Gate 1 must verify + JSON schema
│   └── parser/
│       ├── index.ts                 # Parser exports
│       ├── buildFile.ts             # QNX .build / IFS syntax parser
│       ├── elf.ts                   # Little-endian x86_64 ELF64 DT_NEEDED/DT_SONAME reader
│       └── ifs.ts                   # Host-side IFS file-table reader + trailer SHA-512 check
├── tools/
│   ├── README-GATE1.md              # Gate 1 scripts: order, prerequisites, D1 banner
│   ├── restore-qnx-env.sh           # Restore licence + SDP + QEMU + SSH key (Gate 1, needs D1)
│   ├── collector-build.sh           # Cross-compile src/collector/ with qcc (Gate 1, needs D1)
│   └── gate1-run.sh                 # Full Gate 1 runner: boot → collect → diff → re-boot proof (needs D1)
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
│   ├── gate1Data.test.ts            # Real Gate 1 dataset integrity (A2)
│   ├── ifs.test.ts                  # IFS table reader (synthetic images + trailer SHA-512)
│   ├── optimizer.test.ts            # Optimizer removal + round-trip + safety guards
│   └── snapshot.test.ts             # Snapshot round-trip + live-map deletion flips (A2)
├── samples/
│   ├── minimal-qemu.build           # Minimal QNX 8.0 QEMU x86_64 sample buildfile
│   ├── desktop.build                # Fuller sample exercising search/filter/optional/duplicate warn
│   ├── with-include.build           # Sample exercising recursive `include`
│   ├── gate0-like.build             # Synthetic model of the REAL Gate 0 image (file list + pidin + sizes)
│   ├── include/common.build         # Included buildfile fragment
│   ├── synthetic-elfs/              # Deterministic synthetic ELF64 fixtures (NOT QNX SDP binaries)
│   └── synthetic-runtime/           # Synthetic runtime snapshot + expected-diff.json + GROUND-TRUTH.md
├── scripts/
│   ├── generate-sample-data.mjs     # Generates synthetic ELF64 fixtures & runs CLI -> web JSON
│   └── generate-synthetic-runtime.mjs # Generates the gate0-like snapshot + expected Diff
├── docs/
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
            ├── QemuLauncherPanel.tsx    # Disabled QEMU launcher shell (connects to the SDP 8.0 host backend)
            └── LiveMonitorPanel.tsx     # Disabled pidin process/thread/memory shell (connects to the SDP 8.0 host backend)
```

---

## License

MIT License — Copyright (c) 2026 **HASAN ASGAP** (`aldyfitry67@gmail.com`). See [LICENSE](LICENSE).
