# QNX ImageLens — Build Note

- **Date:** 1 Dec 2026
- **Author:** HASAN ASGAP (`aldyfitry67@gmail.com`)
- **Host Environment:** Ubuntu 24.04 Linux (`x86_64`), Node.js `v24.22.1`, npm `10.9.4`
- **Scope Completed:** Day 1–2 host build (React UI + real CLI data pipeline + README + Codelab outline + Devpost draft). No QNX SDP 8.0 or QEMU toolchain was installed or invoked on this host; nothing was pushed to GitHub.

---

## 1. What Was Built

1. **Deterministic Synthetic ELF64 Fixture & CLI-to-UI Data Pipeline**
   - `scripts/generate-sample-data.mjs` — generates minimal valid little-endian `x86_64` ELF64 binaries (`PT_LOAD`, `PT_DYNAMIC`, `.dynstr`, `DT_NEEDED`, `DT_SONAME`) into `samples/synthetic-elfs/{desktop,minimal-qemu,with-include}/`, then executes the compiled CLI (`dist/src/cli.js`) on all three sample `.build` files (`parse --json`, `analyze --json`, and `analyze --elf-dir ... --json`) to generate `web/src/data/sample-analysis.json`.
   - `samples/synthetic-elfs/` — deterministic synthetic ELF64 test fixtures clearly labelled as synthetic fixtures (NOT QNX SDP binaries), exercising:
     - `desktop.build`: 14 files/links, 11 `DT_NEEDED` edges, **2 missing libraries** (`libcrypto.so.3` and `libz.so.2` needed by `/usr/bin/ssh`), and 1 parser warning (duplicate `/bin/ls` at line 52).
     - `minimal-qemu.build`: 8 files/links, 6 `DT_NEEDED` edges, 0 missing libraries, 0 warnings.
     - `with-include.build`: recursive `include include/common.build`, 5 files/links, 4 `DT_NEEDED` edges, **1 missing library** (`libghost.so.9` needed by `/bin/app`).
2. **Vite + React 18 + TypeScript Web UI (`web/`)** — zero heavy UI or chart libraries (plain CSS + pure SVG):
   - `web/src/data/types.ts` & `web/src/data/loader.ts` — typed loader reading `sample-analysis.json` plus a browser-side JSON importer (`Load CLI JSON…`) so real Day 3–4 `imagelens analyze ... --json` outputs can be opened directly in the UI.
   - `web/src/App.tsx` & `web/src/styles.css` — coherent dark systems-console workbench with sample image selector, analysis mode toggle (`Synthetic ELF64 (--elf-dir)` vs `Buildfile Only (CLI raw)`), KPI strip, honest data-provenance banner, and synchronized node selection across all inspector views.
   - `web/src/components/ImageInspectorPanel.tsx` — searchable/filterable inventory of `.build` entries, attributes, sizes, closure sizes, parser warnings, `.bootstrap`/`.script`/`[search=]`/`include` viewer, and a collapsible raw CLI JSON verification drawer.
   - `web/src/components/SizeBreakdownPanel.tsx` — pure-SVG treemap (toggleable Closure Size vs Self Size) + plain-CSS self-vs-closure horizontal bar chart.
   - `web/src/components/DependencyGraphPanel.tsx` — pure-SVG layered dependency DAG (`Binaries / Roots` → `Shared Libraries` → `Base Runtime` → dedicated crimson `Missing Libraries` lane), duplicate-target chips (`×2`), click-to-highlight transitive closure, zoom controls, and suggested `.build` fixes.
   - `web/src/components/QemuLauncherPanel.tsx` — disabled QEMU target launcher shell with real fields (image path, arch, RAM `512 MB`, `2 vCPU`, TCG/KVM, SSH port `2222`, planned `mkqnximage` & `qemu-system-x86_64` commands), clearly labelled `"Requires SDP 8.0 + QEMU — connects on Day 3–4"` with zero fake boot output.
   - `web/src/components/LiveMonitorPanel.tsx` — disabled live monitor shell with SSH connection controls and real-schema QNX `pidin`, `pidin threads`, and `pidin mem` tables, clearly labelled `"Requires SDP 8.0 + QEMU — connects on Day 3–4"` with zero fake process rows.
3. **Documentation & Submission Prep**
   - `README.md` — differentiation pitch, both build commands (root CLI + `web/` UI), QNX 8.0 / QEMU `x86_64` / `qcc` instructions marked for Day 3–4, verified verbatim CLI outputs, project tree, and MIT licence.
   - `docs/codelab/CODELAB-OUTLINE.md` — full 10-step Codelab outline targeting Best Codelab ($3,500), with verified host outputs and `[VERIFY ON REAL RUN]` markers for all SDP 8.0 / QEMU / `pidin` steps.
   - `../DEVPOST-DRAFT.md` — complete English Devpost draft with QNX 8.0 evidence map, competitor differentiation, build/run steps, and Day 6/8 URL placeholders.
4. **Root Scripts Updated (`package.json`, `.gitignore`)**
   - Preserved `npm run build` (`tsc -p tsconfig.json`) and `npm test`; added `generate:samples` and `build:web`, and ignored `web/node_modules/` and `web/dist/`.

---

## 2. Verification Commands & Observed Results

| Command | Result |
|---|---|
| `cd scaffold && npm run build && npm test` | **PASS** — `tsc -p tsconfig.json` exited 0; `node --test dist/tests/*.test.js` passed **13/13** tests (334 ms). |
| `cd scaffold && node scripts/generate-sample-data.mjs` | **PASS** — generated synthetic ELF64 fixtures and `web/src/data/sample-analysis.json` from `dist/src/cli.js`. |
| `cd scaffold/web && npm install && npm run build` | **PASS** — `tsc --noEmit && vite build` exited 0 (38 modules; `dist/assets/index-*.js` 205.06 kB / 60.60 kB gzip; `dist/assets/index-*.css` 22.88 kB / 5.09 kB gzip). |
| `cd scaffold/web && npm run dev -- --port 5179 --strictPort` (curl smoke test) | **PASS** — HTTP 200 serving `<title>QNX ImageLens — See Inside Your QNX Image</title>`. |
| `node dist/src/cli.js analyze samples/desktop.build --json` parity check | **PASS** — exact JSON equality confirmed against `web/src/data/sample-analysis.json` for `desktop.build`, `minimal-qemu.build`, and `with-include.build` (both buildfile-only and `--elf-dir` modes). |
| Forbidden-string & secret grep across `scaffold/` and `DEVPOST-DRAFT.md` | **PASS** — **0 hits** for forbidden names/emails and private licence identifiers. |

---

## 3. Waiting on QNX SDP 8.0 (Day 3–6 Integration)

The following items cannot run until QNX SDP 8.0 is installed on AL's laptop (WSL2, planned 5–6 Dec):
- **Real `.build` & ELF64 verification (Day 3):** Build a real QNX 8.0 `x86_64` image with `mkqnximage --type=qemu --arch=x86_64`, run `imagelens parse` and `imagelens analyze --elf-dir` against real QNX SDP 8.0 target binaries, and fix any real-world `.build` syntax or ELF edge cases discovered.
- **QEMU boot & host backend wiring (Day 3–4):** Wire a small local Node HTTP/WebSocket backend so **2. QEMU Launcher** invokes `mkqnximage` + `qemu-system-x86_64` (`-m 512 -smp 2`) and streams live serial boot output to the React UI.
- **Live `pidin` SSH monitor (Day 4):** Poll `ssh -p 2222 root@localhost` (`pidin`, `pidin threads`, `pidin mem`), parse live tables into **3. Live Monitor**, and archive real evidence captures under `docs/evidence/`.
- **Optional target-side C probe (Day 5 stretch):** Cross-compile a minimal QNX resource manager (`/dev/imagelens`, `qcc -Vgcc_ntox86_64`, `ChannelCreate`/`MsgSend`) only if Days 3–4 finish on schedule.
- **Codelab verification, static site deploy & < 3 min demo video (Day 6):** Replace every `[VERIFY ON REAL RUN]` block in `docs/codelab/`, publish the static Codelab site, record and upload the public YouTube demo video, and create the public GitHub repo `HasanAsgap/qnx-imagelens`.

---

## 4. Honest Limitations

- **Synthetic ELF64 fixtures only (so far):** All non-zero file sizes, `DT_NEEDED` edges, and missing-library demonstrations in `sample-analysis.json` come from synthetic little-endian `x86_64` ELF64 binaries generated by `scripts/generate-sample-data.mjs`. Real QNX SDP 8.0 ELF binaries (which may include `DT_RUNPATH`/`DT_RPATH`, versioned SONAMEs, symlinks across `/lib` and `/usr/lib`, or multiple `PT_LOAD` segments) have not yet been tested against `src/parser/elf.ts`.
- **Single-directory `--elf-dir` lookup:** `src/cli.ts` currently scans one flat `--elf-dir` directory by basename; on Day 3 with a real `$QNX_TARGET/x86_64/` sysroot, `cli.ts` should be extended to resolve across multiple `[search=...]` sysroot directories (`lib`, `usr/lib`, `bin`, `usr/bin`, `sbin`).
- **Duplicate targets in `analyzer.ts`:** When a `.build` file contains a duplicate target (such as `/bin/ls` in `samples/desktop.build`), `analyzer.ts` keeps both nodes in `analysis.nodes` (and sums both into `totalSize`). The Web UI preserves exact CLI numbers in the KPI strip and raw JSON drawer while deduplicating nodes visually in the SVG graph with an explicit `×2` warning badge.
- **No live backend yet:** `web/` is currently a standalone static Vite/React app with no Node backend process; QEMU launch and SSH `pidin` polling remain locked until Day 3–4.
