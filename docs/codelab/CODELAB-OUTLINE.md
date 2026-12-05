# Codelab Outline — QNX ImageLens

> **Target Prize:** Best Codelab / Tutorial ($3,500) — QNX Global Hackathon 2026  
> **Author:** HASAN ASGAP (`aldyfitry67@gmail.com`)  
> **Status:** Complete structured outline (pre-SDP phase). Host-only CLI steps have verified outputs below; all real QNX SDP 8.0 / `mkqnximage` / QEMU / `pidin` outputs are explicitly marked **`[VERIFY ON REAL RUN]`** and will be replaced with verbatim terminal captures on **Day 6 (13 Dec 2026)**.

---

## Codelab Metadata

- **Title:** From a `.build` file to a running QNX system — inspect, launch, and monitor it with ImageLens
- **Short Summary:** Learn how a QNX 8.0 Image Filesystem (IFS) `.build` file defines everything that boots on a QNX target, how to audit ELF `DT_NEEDED` dependencies and catch missing shared libraries before flashing, how to build and boot a QNX 8.0 `x86_64` image in QEMU, and how to monitor live processes, threads, and memory with `pidin` and QNX ImageLens.
- **Format:** Google Codelabs-style step-by-step static tutorial (published to GitHub Pages or Cloudflare Pages + mirrored in `docs/codelab/` inside the public repo).
- **Target Audience:**
  - Embedded / Linux / C / TypeScript developers trying **QNX 8.0 (QNX Everywhere)** for the first time
  - QNX newcomers who want to understand what `mkifs` / `mkqnximage` actually packages into an IFS image
  - Developers debugging image bloat or runtime shared-library loading failures on QNX targets
- **Estimated Duration:** 45–60 minutes (excluding initial ~6.4 GB SDP 8.0 download time)
- **Difficulty:** Beginner–Intermediate (basic Linux shell familiarity assumed; no prior QNX experience required)

---

## Learning Goals

By the end of this codelab, the reader will be able to:
1. Read and explain every section of a QNX 8.0 `.build` file (`.bootstrap`, `.script`, `[search=...]`, `[data=copy]`, `[perms=...]`, `[type=link]`, and `include`).
2. Parse a QNX `.build` file into structured JSON using QNX ImageLens and diagnose buildfile warnings (such as duplicate target paths).
3. Inspect ELF64 `DT_NEEDED` dependency graphs and per-binary transitive closure sizes to answer *"why is this library in my image, and where are the bytes going?"*
4. Detect and fix a classic QNX packaging bug — an ELF binary referencing a `DT_NEEDED` shared library omitted from the `.build` file — **before** building or booting the image.
5. Build a bootable QNX 8.0 `x86_64` QEMU image with `mkqnximage` and boot it cleanly in `qemu-system-x86_64`.
6. Connect to the live QNX 8.0 guest over SSH and inspect real-time processes, thread scheduling, and memory usage (`pidin`, `pidin threads`, `pidin mem`) via the ImageLens Live Monitor.

---

## Prerequisites

### Hardware & Host OS
- **Host OS:** Ubuntu 24.04 LTS (`x86_64`) native Linux **or** Windows 10/11 with WSL2 (Ubuntu 24.04).
- **Disk Space:** At least 12 GB free (~6.4 GB for QNX SDP 8.0 + ~2–3 GB for QEMU images and Node dependencies).
- **RAM:** 4 GB+ host RAM recommended (the QEMU guest in this codelab is tuned to `512 MB` RAM and `2 vCPU` so it runs cleanly even on modest laptops or software TCG emulation without `/dev/kvm`).

### Accounts & Software
1. **Free QNX Everywhere Licence:** Register for a free non-commercial QNX SDP 8.0 Developer License at [qnx.software/en/developers/get-started/qnx-everywhere](https://qnx.software/en/developers/get-started/qnx-everywhere) using a myQNX account.
2. **QNX Software Center (QSC) & QNX SDP 8.0:** Installed to `~/qnx800` (instructions included in Step 1). *Do not install the 20 GB Quick Start package; we build a minimal image directly with `mkqnximage`.*
3. **QEMU (`x86_64`):** `qemu-system-x86`, `qemu-utils`.
4. **Node.js >= 20 & npm:** Required to build and run QNX ImageLens.
5. **SSH Key Pair:** `~/.ssh/id_ed25519` + `~/.ssh/id_ed25519.pub` (created in Step 1 if absent).

---

## Section-by-Section Outline

### Step 0 — Overview: What Is Inside a QNX Image? (5 min)
- **Concepts:**
  - Microkernel architecture vs. monolithic Linux: on QNX Neutrino, drivers, filesystems, and networking live in user space (`procnto-smp-instr` + user-space resource managers).
  - What an Image Filesystem (IFS) is and how a `.build` file tells `mkifs` / `mkqnximage` which startup binary, kernel, boot script, executables, and shared libraries to bundle.
  - Visual architecture diagram of the QNX ImageLens workflow:
    `[.build file + ELF64 binaries] -> ImageLens Parser & Analyzer -> React Inspector UI -> mkqnximage -> QEMU x86_64 -> Live pidin Monitor`.
- **Check-in:** No command yet; reader understands what problem ImageLens solves.

---

### Step 1 — Set Up QNX SDP 8.0, QEMU, and SSH Keys (15 min)
- **Objective:** Prepare a reproducible Ubuntu 24.04 / WSL2 host capable of building and booting QNX 8.0 `x86_64` images.
- **Commands:**
  ```bash
  # 1. Install QEMU x86_64 and utilities
  sudo apt update
  sudo apt install -y qemu-system-x86 qemu-utils git curl

  # 2. Generate an SSH key if you do not already have one
  test -f ~/.ssh/id_ed25519 || ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519

  # 3. Install QNX Software Center (downloaded from your logged-in myQNX account)
  chmod +x ~/Downloads/qnx-setup-*-linux.run
  ~/Downloads/qnx-setup-*-linux.run

  # 4. Register your free QNX Everywhere licence & install SDP 8.0 (~6.4 GB)
  ~/qnx/qnxsoftwarecenter/qnxsoftwarecenter_clt \
    -myqnx.user "<YOUR_MYQNX_EMAIL>" \
    -myqnx.password "<YOUR_MYQNX_PASSWORD>" \
    -addLicenseKey "<YOUR_QNX_EVERYWHERE_LICENSE_KEY>"

  ~/qnx/qnxsoftwarecenter/qnxsoftwarecenter_clt \
    -myqnx.user "<YOUR_MYQNX_EMAIL>" \
    -myqnx.password "<YOUR_MYQNX_PASSWORD>" \
    -cleanInstall -mirrorBaseline qnx800 \
    -installBaseline com.qnx.qnx800 \
    -destination ~/qnx800

  # 5. Source the SDP 8.0 environment and verify toolchain binaries
  source ~/qnx800/qnxsdp-env.sh
  which mkqnximage qcc
  qcc -V
  qemu-system-x86_64 --version
  ```
- **Expected Output Template — `[VERIFY ON REAL RUN]`:**
  ```text
  [VERIFY ON REAL RUN]
  QNX_HOST=/home/<user>/qnx800/host/linux/x86_64
  QNX_TARGET=/home/<user>/qnx800/target/qnx
  /home/<user>/qnx800/host/common/bin/mkqnximage
  /home/<user>/qnx800/host/linux/x86_64/usr/bin/qcc
  cc: targets available in /home/<user>/qnx800/host/linux/x86_64/etc/qcc:
      12.2.0,gcc_ntox86_64   (default)
      ...
  QEMU emulator version 8.2.2 (...)
  ```
- **Troubleshooting box:** WSL2 disk/memory tips; note that `source ~/qnx800/qnxsdp-env.sh` must be run in each new terminal shell.

---

### Step 2 — Clone, Build, and Test QNX ImageLens (5 min)
- **Objective:** Build the zero-dependency TypeScript parser/CLI and the React Web UI, and confirm the test suite passes.
- **Commands:**
  ```bash
  git clone https://github.com/HasanAsgap/qnx-imagelens.git
  cd qnx-imagelens

  # Build and test the parser + ELF analyzer + CLI
  npm install
  npm run build
  npm test

  # Build the React Web UI
  cd web && npm install && npm run build && cd ..
  ```
- **Expected Output (verified on host Node 24.22.1 / npm 10.9.4; re-verify after final Day 6 commits):**
  ```text
  > qnx-imagelens@0.1.0 build
  > tsc -p tsconfig.json

  > qnx-imagelens@0.1.0 test
  > node --test dist/tests/*.test.js

  ...
  ℹ tests 13
  ℹ pass 13
  ℹ fail 0
  ```
  And for `web/`:
  ```text
  > qnx-imagelens-web@0.1.0 build
  > tsc --noEmit && vite build
  ✓ built in ~5s
  ```

---

### Step 3 — Anatomy of a QNX `.build` File & First Parse (8 min)
- **Objective:** Inspect `samples/minimal-qemu.build` and `samples/desktop.build` with `imagelens parse` to understand every buildfile directive.
- **Walkthrough of key QNX `.build` syntax:**
  - `[image=0x100000]` and `[virtual=x86_64,elf] .bootstrap = { startup-x86_64 ... procnto-smp-instr }`
  - `[+script] .script = { ... }` (startup commands run by `procnto`)
  - `[search=/lib:/usr/lib:/proc/boot]` and `include include/common.build`
  - `[type=link]`, `[type=dir]`, `[data=copy]`, `[perms=0755]`, `[optional]`, `[filter=...]`
- **Command:**
  ```bash
  node dist/src/cli.js parse samples/minimal-qemu.build
  ```
- **Expected Output (verified verbatim):**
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
- **Follow-up Command (catching a buildfile warning in `desktop.build`):**
  ```bash
  node dist/src/cli.js parse samples/desktop.build | tail -n 5
  ```
- **Expected Output (verified verbatim):**
  ```text
    file      /bin/ls
    file      /bin/pidin
    file      /bin/cat
    file      /bin/ls
    WARN: line 52: duplicate target '/bin/ls' (first at line 48)
  ```
- **Real SDP `.build` verification (Day 6):**
  ```bash
  node dist/src/cli.js parse ~/qnx-vm/output/ifs.build --json > /tmp/real-parse.json
  ```
  - **Expected Output:** `[VERIFY ON REAL RUN]` — verify entry count, `.bootstrap`, `.script`, and 0 unexpected parser errors on the real `mkqnximage`-generated `.build` file.

---

### Step 4 — Map ELF64 `DT_NEEDED` Dependencies & Size Closures (10 min)
- **Objective:** Understand how dynamic shared libraries chain together on QNX (`app -> libm.so.2 -> libc.so.3`), how transitive closure size reveals hidden image bloat, and how to visualize the graph in the ImageLens Web UI.
- **Command A — Run against bundled synthetic ELF64 fixtures (works without SDP):**
  ```bash
  node dist/src/cli.js analyze samples/minimal-qemu.build \
    --elf-dir samples/synthetic-elfs/minimal-qemu
  ```
- **Expected Output (verified verbatim on synthetic ELF64 fixtures):**
  ```text
  Image: samples/minimal-qemu.build
    files: 8, total size: 94208 bytes
    dependency edges: 6
      libm.so.2 -> libc.so.3
      libcpp.so.1 -> libc.so.3
      libcpp.so.1 -> libm.so.2
      /bin/sh -> libc.so.3
      /bin/ls -> libc.so.3
      /bin/pidin -> libc.so.3
    missing libraries: none
    largest by closure size:
      libcpp.so.1: 22528 bytes (closure 63488)
      /bin/sh: 16384 bytes (closure 45056)
      libm.so.2: 12288 bytes (closure 40960)
      /bin/pidin: 9216 bytes (closure 37888)
      /bin/ls: 5120 bytes (closure 33792)
  ```
- **Command B — Run against REAL QNX SDP 8.0 target ELFs (`[VERIFY ON REAL RUN]`):**
  ```bash
  source ~/qnx800/qnxsdp-env.sh
  node dist/src/cli.js analyze ~/qnx-vm/output/ifs.build \
    --elf-dir "$QNX_TARGET/x86_64/lib" --json > real-analysis.json
  ```
  - **Expected Output:** `[VERIFY ON REAL RUN]` — capture exact file count, real byte totals (MB), real `DT_NEEDED` edges (e.g., `libc.so.6` / `libm.so.3` / `libsocket.so.4` exact SONAMEs shipped in SDP 8.0), and top 5 binaries by closure size.
- **Launch the React Web UI:**
  ```bash
  cd web && npm run dev
  ```
  - Open `http://127.0.0.1:5173`, switch to `minimal-qemu.build`, click `/bin/pidin` in the Dependency Graph to highlight its closure, and inspect the Size Breakdown treemap + self-vs-closure bars.
  - *(On Day 6, also click **Load CLI JSON…** and load `real-analysis.json` to inspect the real SDP 8.0 image.)*

---

### Step 5 — Hands-On Exercise: Catch and Fix a Missing Shared Library Bug (8 min)
- **Objective:** Experience the exact QNX packaging bug ImageLens is built to prevent — shipping an executable whose `DT_NEEDED` shared object is missing from the `.build` file.
- **Command (inspecting `samples/desktop.build` with synthetic ELF64 fixtures):**
  ```bash
  node dist/src/cli.js analyze samples/desktop.build \
    --elf-dir samples/synthetic-elfs/desktop
  ```
- **Expected Output (verified verbatim on synthetic ELF64 fixtures):**
  ```text
  Image: samples/desktop.build
    files: 14, total size: 147456 bytes
    dependency edges: 11
      ...
    MISSING LIBRARIES (2):
      libcrypto.so.3 (needed by /usr/bin/ssh)
      libz.so.2 (needed by /usr/bin/ssh)
    largest by closure size:
      libcpp.so.1: 22528 bytes (closure 63488)
      /usr/bin/ssh: 19456 bytes (closure 62464)
      ...
  WARN: line 52: duplicate target '/bin/ls' (first at line 48)
  ```
- **In the Web UI:**
  1. Select `desktop.build` in the top toolbar.
  2. Notice the crimson **MISSING LIBRARIES DETECTED (2)** banner and the red dashed lane on the right side of the SVG Dependency Graph connecting `/usr/bin/ssh` → `libcrypto.so.3` and `libz.so.2`.
  3. Notice the amber **PARSER WARNING (1)** banner flagging the duplicate `/bin/ls` at line 52.
- **Exercise (Fix it!):**
  1. Copy `samples/desktop.build` to `/tmp/desktop-fixed.build`.
  2. Add `libcrypto.so.3` and `libz.so.2` under `[data=copy]`, and remove the duplicate `/bin/ls` on line 52.
  3. Re-run `node dist/src/cli.js analyze /tmp/desktop-fixed.build --elf-dir samples/synthetic-elfs/desktop`.
- **Expected Outcome:** `missing libraries: none` and zero parser warnings!
- **Real-image variant (Day 6 — `[VERIFY ON REAL RUN]`):** Cross-compile a tiny C program linking `-lm` with `qcc -Vgcc_ntox86_64`, intentionally omit `libm.so.*` from a copy of the `.build`, confirm ImageLens flags it, then restore `libm.so.*` and confirm the fix.

---

### Step 6 — Build a Real QNX 8.0 QEMU Image with `mkqnximage` (10 min)
- **Objective:** Generate a bootable QNX 8.0 `x86_64` disk/IFS image with SSH enabled.
- **Commands (`[VERIFY ON REAL RUN]`):**
  ```bash
  source ~/qnx800/qnxsdp-env.sh
  mkdir -p ~/qnx-vm && cd ~/qnx-vm
  mkqnximage --type=qemu --arch=x86_64 --ssh-ident=$HOME/.ssh/id_ed25519.pub
  ls -lh output/
  ```
- **Expected Output Template — `[VERIFY ON REAL RUN]`:**
  ```text
  [VERIFY ON REAL RUN]
  Building QNX 8.0 qemu x86_64 image...
  Created output/ifs.bin, output/disk-qemu.vmdk ...
  ```
- **Checkpoint:** Verify the generated `.build` file exists in `output/` and inspect it with `imagelens parse` to see the exact kernel, drivers, and shared objects QNX SDP 8.0 selected.

---

### Step 7 — Boot QNX 8.0 in QEMU & Stream the Boot Log (8 min)
- **Objective:** Boot the freshly built QNX 8.0 image using reduced guest resources (`512 MB` RAM, `2 vCPU`, TCG-safe) and verify SSH connectivity.
- **Commands (`[VERIFY ON REAL RUN]`):**
  ```bash
  cd ~/qnx-vm
  qemu-system-x86_64 \
    -m 512 -smp 2 -machine q35 -accel tcg -nographic \
    -drive file=output/disk-qemu.vmdk,if=ide,format=vmdk \
    -netdev user,id=net0,hostfwd=tcp::2222-:22 \
    -device e1000,netdev=net0
  ```
  *(Or launch directly from the **2. QEMU Launcher** tab inside the ImageLens Web UI once the Day 3–4 host backend is active.)*
- **Expected Output Template — `[VERIFY ON REAL RUN]`:**
  ```text
  [VERIFY ON REAL RUN]
  QNX noname 8.0.0 ... x86pc x86_64
  Starting sshd...
  login:
  ```
- **Verify SSH from a second terminal:**
  ```bash
  ssh -p 2222 root@localhost uname -a
  ```
  - **Expected Output:** `[VERIFY ON REAL RUN]` — `QNX localhost 8.0.0 ... x86pc x86_64`.

---

### Step 8 — Monitor the Live QNX 8.0 Target (`pidin`) (8 min)
- **Objective:** Connect static image inspection ("what did I put in my `.build`?") with live target reality ("what is actually running and consuming memory right now?").
- **CLI Commands (`[VERIFY ON REAL RUN]`):**
  ```bash
  ssh -p 2222 root@localhost pidin
  ssh -p 2222 root@localhost pidin threads
  ssh -p 2222 root@localhost pidin mem
  ```
- **Expected Output Template — `[VERIFY ON REAL RUN]`:**
  ```text
  [VERIFY ON REAL RUN]
       pid tid name                         prio STATE       Blocked
         1   1 procnto-smp-instr               0f READY
         ...
  ```
- **In the ImageLens Web UI (Day 4+):**
  1. Switch to **3. Live Monitor**.
  2. Click **Connect Monitor** (`localhost:2222`, `root`, poll interval `2.0 s`).
  3. Inspect live **Processes (`pidin`)**, **Threads (`pidin threads`)**, and **Memory (`pidin mem`)** tables, and cross-reference running binaries against the static file inventory from Step 4.
- **Optional Stretch Note (Day 5 — if implemented):** Show how the tiny QNX C resource manager probe (`qcc -Vgcc_ntox86_64`, `resmgr_attach` at `/dev/imagelens`, `ChannelCreate` / `MsgSend`) streams telemetry using native QNX IPC instead of spawning SSH `pidin` processes. *(Remove this subsection on Day 6 if the Day 5 stretch probe is cut.)*

---

### Step 9 — Wrap-Up & Final Outcome (3 min)
- **What You Accomplished:**
  - Parsed real QNX `.build` / IFS files into structured JSON and caught buildfile warnings statically.
  - Mapped ELF64 `DT_NEEDED` dependency graphs, measured transitive closure footprints, and resolved missing-library bugs before booting.
  - Built and booted a real QNX 8.0 `x86_64` image in QEMU and monitored its live processes, threads, and memory with `pidin` and ImageLens.
- **Clean Up:** Stop the QEMU guest cleanly (`shutdown` inside QNX or `Ctrl-A X` in `-nographic` mode) and stop Vite (`Ctrl-C`).
- **Next Steps & References:**
  - QNX ImageLens GitHub repository (`https://github.com/HasanAsgap/qnx-imagelens`)
  - QNX SDP 8.0 `mkifs` Buildfile Documentation
  - QNX Everywhere Getting Started Guide

---

## Day 6 Publishing & Quality Verification Plan (for Best Codelab $3,500)

To meet the bar set by top published entries (verbatim outputs, zero broken commands, polished static presentation):
1. **Replace every `[VERIFY ON REAL RUN]` block** with exact, unedited terminal outputs captured on a clean run against real QNX SDP 8.0 + QEMU `x86_64`.
2. **Add annotated screenshots** of the ImageLens Web UI (Dependency Graph highlighting missing libraries, Size Breakdown treemap, QEMU boot log, Live `pidin` Monitor).
3. **Render as a clean static Codelab site** (Google Codelabs format / stepped HTML+CSS with progress sidebar and copyable command blocks) hosted live on GitHub Pages or Cloudflare Pages **and** committed under `docs/codelab/`.
4. **Cold-run verification:** Re-execute every single command in Steps 2–8 from a fresh directory/clone and record the verification date and commit SHA at the bottom of the published Codelab.
