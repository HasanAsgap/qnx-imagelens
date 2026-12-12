# QNX ImageLens — Evidence & Verification Trail (12 Dec 2026)

Audit details moved out of the Devpost description so the submission reads as a
product story. Values below were recorded at code HEAD `1d8bce3` unless a section says
otherwise. The 12 Dec 2026 scrub commit `8b2f3e5` (public-surface round-code
removal + 467/458/441 symbol reconciliation, re-counted from `.dynsym`)
is green: CI run 48958689446, Test Action 48958689390, Pages deploy
48958689356 — bundle `index-D1F7JbwS.js` live. This evidence-sync commit
changes this file only.

## Release & CI

- Repo code HEAD: `8b2f3e5` (12 Dec 2026, scrub + symbol reconciliation);
  measured values below recorded at `1d8bce3` (11 Dec 2026) unless noted.
- Release tag [`v0.1.0`](https://github.com/HasanAsgap/qnx-imagelens/releases/tag/v0.1.0)
  still points at `f7d5316` (verified: `git rev-list -n1 v0.1.0` =
  `f7d53165a003068161eca42e74330ad3c8abf6de`) — the tag has NOT moved.
  Tag `v0.2.0` is cut on the evidence-sync commit (`7a1b040a`); tag
  `v0.3.0` is cut on the evidence-sync commit (`1c865a60`); tag
  `v0.4.0` is cut on the evidence-sync commit (`a6947fb`); tag
  `v0.5.0` is cut on the evidence-sync commit (`12456f0`) and has
  NOT moved since (verified: `git rev-list -n1 v0.5.0` =
  `12456f0504df100e053ecca7740fcc885cd92e42`) — no new tag since;
  verify at
  [`v0.5.0`](https://github.com/HasanAsgap/qnx-imagelens/releases/tag/v0.5.0).
- Tests: **214/214 passing** at `1d8bce3` (`npm test`, `node:test`;
  local + CI green). This update adds 5 tests on top of the previous 209: 5 net-mmio
  dataset tests (`tests/netMmioData.test.ts`, validating the 4th pill
  against the real CLI analyze output, the diff headline numbers
  (13 dead / 1,567,768 B), the dead rows with CLI node sizes, the
  optimize step (IFS 18,256,916 → 17,583,592 B, re-diff 0 DEAD-SAFE),
  and the network + storage + NEON-free startup proofs — vtnet0 +
  ping 2/2, storage RW readback `imagelens-a20-syncopt`).
- GitHub Actions, all green on `1d8bce3` (code HEAD):
  - CI (Node 20.x + 22.x): run
    [48613289348](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48613289348).
  - Test Action (7-job suite): run
    [48613289425](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48613289425).
  - Pages deploy: run
    [48613289360](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48613289360).
- The same code was already green one commit earlier (`12456f0`,
  the follow-up update): CI
  [48606435408](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48606435408),
  Test Action
  [48606435441](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48606435441).
  Its Pages deploy did not re-run (path filter — only docs changed);
  the bundle live then was `index-CgOyH1wJ.js` from `e4e303d`.
- The earlier code HEAD (`e4e303d`) was green: CI
  [48605666901](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48605666901),
  Test Action
  [48605666787](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48605666787),
  Pages deploy
  [48605667109](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48605667109).
- The earlier code (`26cdb06e`) was green on CI
  [48563321120](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48563321120)
  + Test Action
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

- URL: `https://hasanasgap.github.io/qnx-imagelens/` (deployed from `8b2f3e5`,
  12 Dec 2026; Pages run 48958689356 success).
- Bundle from `8b2f3e5`: `index-D1F7JbwS.js` (665,700 B, verified live
  12 Dec 2026; previous `index-C_DLa1kT.js` 665,762 B from `1d8bce3`).
  The follow-up commit (storage KPI wording) redeploys Pages from the
  same data; bundle hash changes with any web edit.
- Verified live via curl (11 Dec 2026): HTTP 200, `index.html` references
  `index-C_DLa1kT.js`; bundle contains `"v0.5.0"` 1× (version pill),
  `70.56` 1× (data `pctOfIfs:70.56`), `75.05` 0×, `IQR` 1× plus the IQR
  data values `26084` / `27918` (ms, rendered by the panel as 26.08 s /
  27.92 s), `complex-real` 1×, `net-mmio-real` 1×, `vtnet0` 2×,
  `NetMmio` 2×, `11654352` 1×, `11,654,352` 1×,
  `13314640` 1×, `Diff — 87 dead` 1×, `Python 3.13` 1×. The workbench
  carries the gate1 / aarch64 / complex-image / aarch64 net-mmio dataset
  switcher (4 pills, default gate1), the aarch64 Diff tab, the Boot
  Latency panel (explicit IQR row), the Live Monitor bridge tab, and the
  new NetMmioDiffPanel (4th pill: 19 live / 13 dead `.so`, 8 DEAD-SAFE,
  5 LATENT kept, vtnet0 + ping 2/2, storage RW via `sync=optional`,
  re-diff 0 DEAD-SAFE).
- Previous bundle `index-CgOyH1wJ.js` (620,246 B, deployed from
  `e4e303d`) is superseded (bundle grew +45,516 B — the net-mmio dataset
  JSON + the NetMmioDiffPanel).

## Demo video v6.2 (file verification)

- YouTube (public, 2:53): `https://www.youtube.com/watch?v=XTIHQa0Tv6Q`
  — "QNX ImageLens — live demo v6.2 for QNX Global Hackathon", live since
  11 Dec 2026 (re-render: CLI optimize/diff/transient re-captured
  from HEAD `1d8bce3`, 4-pill workbench incl. net-mmio, net-mmio stills
  labelled as stills, end card current).
- File: `~/workspace/goals/qnx-global-hackathon/files/qnx-imagelens-demo-v6.2.mp4`,
  1280×720 h264+AAC, 3,877,226 B, 173.093 s.
- sha256:
  `4cc294dfebbb723460532db1f960c89399b32fb6d3c51bb183aa6e1494a4b54b`
  (verified: `ffprobe` + `sha256sum` + end-card frame reading
  "214 tests pass · HEAD 1d8bce3 · CI green").
- "CI green" on the end card is the commit `1d8bce3` run: CI
  [48613289348](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48613289348)
  + Test Action
  [48613289425](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48613289425),
  both green.
- Frame verification (read directly from the rendered file): t=60
  optimize 4.16% HEAD `1d8bce3`; t=124 diff complex 33.21%; t=130
  33.21% + 29.07% together; t=150/158 transient 4.16% + CycloneDX 1.6
  valid; t=112/117 net-mmio stills labelled "stills, not live footage"
  (`vtnet0`, ping 2/2, 0.0% loss, `MOUNT/WRITE/READBACK-EXIT:0`,
  `imagelens-a20-syncopt`); t=41 pill 4 net-mmio LIVE; t=170 end card
  "214 tests pass · HEAD 1d8bce3 · CI green". No frame shows 4.2% /
  33.2% / 29.1% / 188 tests / `bab67c57` / `7a1b040a` / 209/209 /
  "diskless with no network stack" — the earlier contradictions are fixed.
  Honest deviations: the 33.21% line appears at ~t=122.4 (not t=120);
  narration s8 trimmed 95→81 words; "thirty-three point two one" is
  by construction from verbatim TTS text (no independent ASR in the
  VM); the net-mmio panel shows both 803,408 B (dead-safe sum) and
  673,324 B (IFS delta) with different roles.
- Note: this section replaces the v6.1 section. The earlier note
  that "the video is NOT re-rendered in the follow-up update" was written before the
  v6.2 render finished; v6.2 WAS rendered and uploaded in the follow-up update
  (11 Dec 2026, 02:13–02:15 WIB) and the live Devpost video URL was
  updated to it the same morning. CORRECTION (kept): an earlier
  draft of the v6.1 note wrongly said "the video shows storage RW
  failing EROFS" — that sentence was false; the v6.1 video shows no storage
  at all — RW failing EROFS was the earlier state, FIXED in the follow-up update via
  `sync=optional`, evidence in `docs/evidence/aarch64-net-mmio/`.
  (v6.2 DOES show storage: labelled stills at t=112/117 with
  MOUNT/WRITE/READBACK-EXIT:0 — see the frame list above.)
- Previous video v6.1: `https://www.youtube.com/watch?v=1MCdP1LEZEo`
  (superseded 11 Dec 2026; file sha256
  `b289f29d6068e62cfe93f7df92926fb119d930bb697ddac1d1cfc072fdfbc884`,
  end card "188 tests pass · HEAD 7a1b040a · CI green").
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
- aarch64 net-mmio image `net9-mmio.ifs` (18,254,432 B):
  `996810d38bb19e4ad07cbc66dec7bc022a7c373c2d41ac3eca99bdbbcc05c2a7`
  (rebuilt from the repo in the follow-up update; same size as the earlier probe image,
  sha256 differs in 117 bytes of the mkifs-patched startup area +
  trailer; startup binary byte-identical).
- aarch64 net-mmio optimized image `net9-mmio-opt.ifs` (17,581,256 B):
  `a2b9a89e11ca81da1b92c5d8f9536a7dc889549af8d01e65b73232796900f2ea`
- aarch64 net-mmio image, rebuilt `net9-mmio.ifs` (18,256,916 B):
  `c87f08c92140f1a46b72e3c3771b1ed111ce3a0979f4dbc27bc0f6285bd57ec2`
  (rebuilt from the repo in the follow-up update; +2,484 B vs the earlier image from the
  `a20-test-storage.sh` payload + `-mgeneral-regs-only` rebuild).
- aarch64 net-mmio optimized image, rebuilt `net9-mmio-opt.ifs`
  (17,583,592 B):
  `1636b9426b2e38d1687bbe78e3f408300f553d74109b004f79d70f50ac804493`
  (+2,336 B vs the previous build).
- Full per-file SHA-256 manifests live in each evidence directory
  (`docs/evidence/complex-image/SHA256SUMS`,
  `docs/evidence/live-bridge/SHA256SUMS`, `docs/evidence/aarch64/`,
  `docs/evidence/boot-latency-a13/SHA256SUMS`,
  `docs/evidence/transient-load/SHA256SUMS`,
  `docs/evidence/sbom/SHA256SUMS`,
  `docs/evidence/aarch64-net-attempt/SHA256SUMS`,
  `docs/evidence/aarch64-net-mmio/SHA256SUMS`,
  `docs/evidence/external-build/SHA256SUMS`).

## aarch64 validation

- Commit [`6c107a97`](https://github.com/HasanAsgap/qnx-imagelens/commit/6c107a97b7b31b2a81e43f7333cb2340ae1f3051),
  CI run [48420253484](https://github.com/HasanAsgap/qnx-imagelens/actions/runs/48420253484)
  green.

## aarch64 network/storage workload attempt (10 Dec 2026 — honest failure)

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
  change required) — **FIXED in the follow-up update, see § "aarch64 networked e2e via
  MMIO" below**; (2) PCI — `pci-server` dies silently (no `/dev/pci`,
  `pci-tool` exit 255, no slog2 lines), likely needs ECAM/PCI host-bridge
  registration in startup — **still open in the follow-up update** (cause narrowed: no
  `pci_hw-*.so` aarch64 module exists in SDP 8.0 at all); (3) qnx6 RW mount over
  `/dev/hd0` consistently read-only (RO mount works; RW fails `Read-only
  file system`) — **FIXED in the follow-up update, see § "aarch64 storage RW via
  sync=optional" below** (root cause: `fs-qnx6` default
  `sync=mandatory` demands sync support `devb-ram` does not have;
  `mount -o sync=optional` fixes it).
- Full reproduction boot log, buildfile, and test script are now IN the repo:
  `docs/evidence/aarch64-net-attempt/` (`BOOT-NET9-A16-20261210.log`,
  `NET9-A16-20261210.build`, `A16-TEST9-20261210.sh`, README, SHA256SUMS;
  73,723 B total). The log is the round-9 reproduction boot; the 9 earlier
  variants are summarized in the fix record, not logged here.

## aarch64 networked e2e via MMIO (10 Dec 2026 — FIXED, folded from the earlier probe)

- The earlier blocker (1) is fixed. The startup now gives `fdt_init()` the
  DTB shim copy at `0x4f000000` (the QEMU DTB at RAM base `0x40000000` is
  overwritten by `add_ram()` / `reloc_syspage_memory`) and registers it
  with the official `fdt_asinfo()` helper (`libstartup.a`) before
  `alloc_syspage_memory()`, so `mods-fdt` finds the `"fdt"` asinfo entry
  in userspace. Then `io-sock -m fdt -d vtnet_mmio` + QEMU
  `-device virtio-net-device` brings the interface up
  (`aarch64/startup/startup-qemu-virt.c`, +74/−2; build infrastructure
  committed under `aarch64/net/` — buildfiles, build/run scripts,
  `a16-test9.sh` byte-identical to the recorded evidence, `fdt-diff.py`,
  README; `.ifs`/`.elf`/`.dtb` are build outputs and are NOT committed).
- Verified from the repo (rebuild, not the probe): full image
  `net9-mmio.ifs` **18,254,432 B** (sha256 `996810d3…`, same size as the
  earlier probe image; the 117 differing bytes are in the mkifs-patched
  startup area + trailer; the startup binary is byte-identical).
  Boot log (`boot-net-mmio.log`, 906 lines): `fdt_asinfo done` (paddr
  `0x4f000000`, size `0x100000`), `virtio_mmio0: <VirtIO MMIO adapter>
  mem 0xa003e00-0xa003fff irq 79`, `vtnet0: <VirtIO Networking
  Adapter>`, ether `52:54:00:12:34:56`, `ifconfig vtnet0 10.0.2.15 up`
  exit 0, **`ping -c 2 10.0.2.2` → 2/2, 0.0% packet loss**
  (RTT 3.337/14.317/25.297 ms).
- Formal diff + optimize + re-boot + re-diff (Gate 2 methodology,
  `diff-net-mmio.json`): **LIVE 19 lib / 8,542,904 B; DEAD-SAFE 8 /
  803,408 B** (`devs-vtnet_pci.so`, `fs-dos.so`, `fs-qtd.so`,
  `libjson.so.1`, `libregex.so.1`, `libslog2shim.so.1`, `mods-pci.so`,
  `mods-phy.so`); **DEAD-LATENT 5 / 764,360 B** (`libexpat.so.2`,
  `libjail.so.1`, `libm.so.3`, `libpci.so.3.0`, `libslog2parse.so.1`);
  32 `.so` in image, 9 processes, 0 errors. Optimize removes the 8
  DEAD-SAFE libs: **IFS 18,254,432 → 17,581,256 B (saves 673,176 B,
  3.69%)**. Re-boot of the optimized image (`boot-net-mmio-opt.log`,
  904 lines): vtnet0 + ping **2/2, 0% loss** (RTT 19.073/84.214/
  149.356 ms), 9 processes, 0 skipped, no ELIBACC. **Re-diff:
  0 DEAD-SAFE** (24 lib = 19 LIVE + 5 latent). 5 regression tests in
  `tests/evidence-a19.test.ts` assert the diff set arithmetic, the
  0 DEAD-SAFE re-diff, the IFS savings, and vtnet0 + ping 2/2 in both
  logs.
- Trade-off, stated honestly: the optimized image is MMIO-only (the PCI
  modules are removed with the dead set, so there is no PCI fallback);
  the full image stays available.
- Still open (honest scope): storage RW was still EROFS on every boot
  in the follow-up update — **FIXED in the follow-up update, see § "aarch64 storage RW via sync=optional"
  below** — and `pci-server` is still dead (`pci-tool` 255, no
  `/dev/pci`) — neither was claimed fixed in the follow-up update. Stretch work on both
  continued separately and did not block that round.
- Proof: `docs/evidence/aarch64-net-mmio/` (README, both boot logs,
  both snapshots, both diff JSONs, SHA256SUMS verified 6/6 OK).

## aarch64 storage RW via sync=optional + NEON-free startup (11 Dec 2026 — FIXED)

- The earlier blocker (3) is fixed. `fs-qnx6` defaults to `sync=mandatory`,
  which demands the drive support synchronization; `devb-ram` (the RAM
  disk) does not, so every RW mount failed EROFS (`MOUNT-RW-EXIT:1`,
  `WRITE-EXIT:1`, RO mount still 0). The fix is folded into the new
  in-target workload `aarch64/net/a20-test-storage.sh` (runs after
  `a16-test9.sh`): `mount -t qnx6 -o sync=optional` — attempt sync,
  ignore the error when the drive does not support it. This is a
  mount-flag fix for media without sync support, NOT a `devb-ram` fix.
  The `.build` files now reference the test scripts by repo-relative
  path (`a16-test9.sh=a16-test9.sh`,
  `a20-test-storage.sh=a20-test-storage.sh`) so the clone is
  self-contained.
- Startup hardening in the same round: all 5 startup build scripts
  (`aarch64/build-full.sh`, `aarch64/build-opt.sh`,
  `aarch64/startup/build.sh`, `aarch64/net/build-net9-mmio.sh`,
  `aarch64/net/build-net9-mmio-opt.sh`) now compile the board startup
  with `-mgeneral-regs-only`. `objdump` of `board.o` and of the linked
  `startup-qemu-virt` finds **0 NEON/FP register uses** (operand-column
  + mnemonic checks), so the startup cannot fault on a core without
  FP/SIMD enabled at that point.
- Verified from the repo (rebuild + re-boot + re-diff, Gate 2
  methodology): full image `net9-mmio.ifs` **18,256,916 B** (sha256
  `c87f08c9…`), opt **17,583,592 B** (sha256 `1636b942…`).
  Both boots (`boot-net9-mmio-a20.log`,
  `boot-net9-mmio-opt-a20.log`, 934 lines each): `vtnet0: <VirtIO
  Networking Adapter>`, ether `52:54:00:12:34:56`, `ping -c 2 10.0.2.2`
  → **2/2, 0.0% packet loss**; storage control
  `MOUNT-RW-DEFAULT-EXIT:1` (EROFS reproduced), then
  `MOUNT-RW-SYNCOPT-EXIT:0`, `WRITE-SYNCOPT-EXIT:0`,
  `MOUNT-RW-REMOUNT-EXIT:0`, `READBACK-EXIT:0` with content
  `imagelens-a20-syncopt` read back after remount.
- Formal diff (`diff-full-a20.json`): **LIVE 19 lib / 8,542,904 B;
  DEAD-SAFE 8 / 803,408 B** (the same 8 libs as before — nothing new
  removed in this round); **DEAD-LATENT 5 / 764,360 B**; 32 `.so` in
  image, 9 processes, 0 errors. The storage libraries are all LIVE
  with the storage workload running at snapshot time (`fs-qnx6.so`,
  `io-blk.so`, `cam-disk.so`, `libcam.so.2`) — the optimizer never
  deletes them. Optimize: **IFS 18,256,916 → 17,583,592 B (saves
  673,324 B, 3.69%)**. Re-boot of the optimized image is clean
  (vtnet0 + ping 2/2 + the same storage exit markers). **Re-diff:
  0 DEAD-SAFE** (24 lib = 19 LIVE + 5 latent). 6 regression tests in
  `tests/evidence-a20.test.ts` assert the `-mgeneral-regs-only` flag
  in all 5 scripts, the `sync=optional` mount + script references in
  both buildfiles, the diff set arithmetic, the storage libs LIVE,
  the 0 DEAD-SAFE re-diff, the IFS savings, and vtnet0 + ping 2/2 +
  the storage exit markers in both logs.
- Still open (honest scope): `pci-server` is still dead (`pci-tool`
  255, no `/dev/pci`, both logs line 82). Cause narrowed in the follow-up update:
  **no `pci_hw-*.so` aarch64 module exists in SDP 8.0 at all** — the
  `hwibus_add_pci()`/ECAM path was not attempted because without a HW
  module `pci-server` still has nothing to load; writing an aarch64 HW
  module is a separate round.
- Proof: `docs/evidence/aarch64-net-mmio/` (README with the storage section, both boot logs, both snapshots, both diff
  JSONs, SHA256SUMS verified 12/12 OK).

## Transient-load guard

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

## CycloneDX SBOM + advisor

- `--format cyclonedx` (`diff`/`optimize`): CycloneDX 1.6, 1 component per
  library, scope `excluded` / `required`, real SHA-256 hashes only when
  `--elf-dir` is given, no invented versions, no CVE data claimed.
  Gate 1 diff: **35 components, 11 excluded (518,160 B), 24 required,
  35/35 hashed**; optimize+transient: 9 excluded (451,952 B).
- `--advise` (`analyze`/`diff`/`optimize`): deterministic offline
  heuristics, no AI/LLM. Gate 1: **KEEP libjail.so.1 (high, loader
  ifconfig cited), KEEP libslog2parse.so.1 (medium, cold `slog2info`
  needer), REMOVE 9, KEEP 24 loaded**.
- **Dead-export grouping (10 Dec 2026):** `--advise` now groups the
  exported symbols each removed library takes with it, by kind
  (FUNC → OBJECT → NOTYPE → OTHER, max 3 example names per group,
  alphabetical, deterministic). Pure-TypeScript `.dynsym` reader
  (ELF64 little-endian, section-header + PT_DYNAMIC fallback,
  bounds-checked; non-ELF / no-dynsym / truncated → `unknown`, never a
  partial zero). Gate 1 `diff --advise`: **458 dead exports removed —
  425 FUNC / 13 OBJECT / 20 NOTYPE (across 10 libraries)**; the shipped
  9-lib `optimize --transient-log --advise` variant: **441 total —
  411 FUNC / 12 OBJECT / 18 NOTYPE (across 9 libraries)**. The 467-symbol
  headline is the 11-library total; the CLI shows 458 by default
  because `libslog2parse.so.1` is cold-kept (9 FUNC symbols), and the
  shipped variant removes 441 because `libjail.so.1` is additionally
  guard-kept (17 symbols) — 467 − 9 = 458, 458 − 17 = 441. Re-counted
  12 Dec 2026 with `readelf --dyn-syms` on the sysroot files (GLOBAL/WEAK,
  defined): per-library counts match `attack-surface-gate1.json` exactly. No CVE/
  OSV mapping is claimed: no offline CVE data was available, so the
  symbol-level grouping was chosen instead (documented choice).

**Symbol scope table.** Symbol totals differ solely by library scope; every count below is reproducible from one command on HEAD.

| Scope | Libraries | Exported symbols removed | Breakdown (FUNC / OBJECT / NOTYPE) |
|---|---:|---:|---|
| Shipped image (both guard-kept libraries retained) | 9 | 441 | 411 / 12 / 18 |
| CLI `--advise` default (cold-kept `libslog2parse.so.1` retained) | 10 | 458 | 425 / 13 / 20 |
| Full dead-library corpus found in the stock image | 11 | 467 | 434 / 13 / 20 |

The differences are exactly the retained libraries: 467 − 9 (`libslog2parse.so.1`) = 458, and 458 − 17 (`libjail.so.1`) = 441. Counts are defined GLOBAL/WEAK `.dynsym` entries in the QNX SDP 8.0 sysroot files, re-counted 12 Dec 2026; see [`examples/sample-report.md`](../examples/sample-report.md) for the recount command and its output.
- Proof in `docs/evidence/sbom/` (3 SBOM JSON + README + SHA256SUMS OK).

## External buildfile validation (10 Dec 2026)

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
  clean image. The first run logged 5 parser warnings (unknown `[-optional]`
  attribute, 4 named script blocks treated generically) — nothing crashed
  or dropped. **The follow-up (10 Dec 2026, same day) fixes all 5 at the parser root:
  `[-optional]` is now a known mkifs attribute, the 4 named `.sh` blocks
  are parsed as `script` entries (with shebang + block lines), and only
  canonical `.script`/`startup-script` sets `build.script`. Re-run on the
  same file: exit 0, 310 files, 98 shared-object nodes, 0 missing,
  0 warnings** (`analyze-rpi4.json` byte-identical to the first run — only
  the 5 warning lines left the log). 3 regression tests in
  `tests/buildFile-rpi4.test.ts` (verbatim rpi4.build excerpts).
- Proof in `docs/evidence/external-build/` (source buildfile, `analyze`
  log + JSON, README, SHA256SUMS).

## CLI percent precision (10 Dec 2026)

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

## Boot Latency IQR row (10 Dec 2026)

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
  (`index-B-ceh76p.js`, live: `IQR` 1×, `26084` / `27918` present).

## Complex-image dataset live in the workbench (10 Dec 2026)

- The 40 MB complex image (Python 3.13 app server, recorded evidence) is now a
  third dataset in the live workbench switcher — **87 dead / 13,314,640 B
  (33.21%), 76 removed / 11,654,352 B (29.07%), 8,933 symbols,
  IFS 40,089,740 → 29,727,972 B (−25.85%)**, workload 20/20 HTTP GET,
  iperf3 629 Mbits/s, 0 `ldd:FATAL` on re-boot. All numbers copied verbatim
  from `docs/evidence/complex-image/` (diff/optimize/re-diff JSON), never
  re-measured in the follow-up update; coordinator cross-checked every figure against the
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
  all in the repo; live bundle `index-B-ceh76p.js` carries the markers
  (`"complex-real"`, `"11654352"`, `"Diff — 87 dead"` — see § Live workbench).

## Benchmark: 40 MB → 29.73 MB trim (10 Dec 2026)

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
- **Guest RSS: no measurable change.** From the existing snapshots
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

## Commit history (11 Dec 2026)

- Part 1 — `1d8bce3` (7 files): aarch64 net-mmio dataset as the 4th
  workbench pill (`web/src/data/net-mmio-analysis.json` +
  `net-mmio-diff.json`, generated from the committed evidence with the
  committed CLI — the CLI re-run reproduces the diff byte-for-byte;
  `web/src/components/NetMmioDiffPanel.tsx`, wiring in
  `web/src/App.tsx` + `web/src/data/loader.ts` + `web/src/data/types.ts`,
  5 dataset tests in `tests/netMmioData.test.ts`). Headline numbers:
  19 live / 13 dead `.so` (1,567,768 B, 8.59%), 8 DEAD-SAFE, 5 LATENT
  kept, vtnet0 + ping 2/2 (0% loss), storage RW via `sync=optional`
  (mount/write/remount/readback exit 0, readback
  `imagelens-a20-syncopt`), optimized IFS 18,256,916 → 17,583,592 B,
  re-diff 0 DEAD-SAFE. Version stays 0.5.0 (no bump), tag `v0.5.0`
  stays at `12456f0` (no new tag).
  CI 48613289348 + Test action 48613289425 + Pages 48613289360 green;
  live bundle `index-C_DLa1kT.js` (665,762 B). Tests 214/214.
- Part 2 — evidence-sync commit (this file only): corrects the earlier
  video-note slip (video v6.1 shows no storage at all; RW failing
  EROFS was the earlier state, FIXED in the follow-up update — see video note above) and
  fills this file with the part 1 HEAD + CI runs + Pages bundle
  verified live. The code tree is identical to `1d8bce3` except this
  file; tag `v0.5.0` is NOT moved (still `12456f0`).
- Hygiene v5.2: every new/changed file in parts 1–2 scanned with
  `jin_flag_ledger.py scan-file` — 0 findings (see coordinator report).
  No security notice execution-risk during this core work.
- Not done: pci-server (still dead — no `pci_hw-*.so` aarch64 module
  in SDP 8.0; the net-mmio dataset description confirms it), npm
  publish (blocked on NPM_TOKEN, carried over), PR #105
  follow-up (unposted). CORRECTION: the first draft of this
  history listed "video v6.2 re-render" as not done — wrong; v6.2
  WAS rendered + uploaded in the follow-up update (see video note above).

## Commit history (11 Dec 2026)

- Part 1 — `e4e303d` (22 files): storage RW fix folded into
  `aarch64/net/a20-test-storage.sh` + both `.build` files (repo-relative
  script paths) + `aarch64/net/README.md`, `-mgeneral-regs-only` in all
  5 startup build scripts, `docs/evidence/aarch64-net-mmio/` (boot
  logs, snapshots, diffs, SHA256SUMS 12/12 OK), 6 evidence regression
  tests (`tests/evidence-a20.test.ts`), version 0.4.0 → 0.5.0
  (package.json, web/package.json, workbench version pill, README).
  CI 48605666901 + Test action 48605666787 + Pages 48605667109 green;
  live bundle `index-CgOyH1wJ.js` (620,246 B). Tests 209/209.
- Part 2 — evidence-sync commit (this file only): fills this file with
  the part 1 HEAD + CI runs + Pages bundle verified live. The code tree
  is identical to `e4e303d` except this file; tag `v0.5.0` is cut on
  this commit.
- Hygiene v5.2: every new/changed file in parts 1–2 scanned with
  `jin_flag_ledger.py scan-file` — 0 findings (see coordinator report).
  No security notice execution-risk during this core work.
- Not done: pci-server (still dead — no `pci_hw-*.so` aarch64 module
  in SDP 8.0; writing one is a separate round), npm publish (blocked on
  NPM_TOKEN), PR #105 follow-up (unposted); the net-mmio dataset is
  NOT yet a pill in the workbench switcher (evidence is in the repo;
  a 4th pill is a candidate for a later round if the judge asks).

## Commit history (10 Dec 2026)

- Part 1 — `9e27a2ae` (23 files): aarch64 MMIO startup fix (+74/−2:
  DTB shim copy at `0x4f000000` + `fdt_asinfo()` before
  `alloc_syspage_memory()`), build infrastructure under `aarch64/net/`
  (buildfiles, build/run scripts, `a16-test9.sh`, `fdt-diff.py`),
  `docs/evidence/aarch64-net-mmio/` (boot logs, snapshots, diffs,
  SHA256SUMS 6/6 OK), 5 evidence regression tests
  (`tests/evidence-a19.test.ts`), version 0.3.0 → 0.4.0 (package.json,
  web/package.json, workbench version pill, README). CI 48593617587 +
  Test action 48593617690 + Pages 48593618042 green; live bundle
  `index-B-ceh76p.js` (620,246 B). Tests 203/203.
- Part 2 — evidence-sync commit (this file only): fills this file with
  the part 1 HEAD + CI runs + Pages bundle verified live. The code tree
  is identical to `9e27a2ae` except this file; tag `v0.4.0` is cut on
  this commit.
- Hygiene v5.2: every new/changed file in parts 1–2 scanned with
  `jin_flag_ledger.py scan-file` — 0 findings (see coordinator report).
  No security notice execution-risk during this core work.
- Not done: storage RW (still EROFS) and pci-server (still dead) —
  stretch work continues separately; npm publish (blocked on
  NPM_TOKEN), PR #105 follow-up (unposted); the net-mmio dataset is
  NOT yet a pill in the workbench switcher (evidence is in the repo;
  a 4th pill is a candidate for a later round if the judge asks).

## Commit history (10 Dec 2026)

- Part 1 — `bc2da9fd` (46 files): EVIDENCE.md video v6.1 sync (this file
  at its earlier state), README + package version 0.1.0 → 0.3.0 (package.json,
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
  No security notice execution-risk during this work.
- Not done: aarch64 networked/storage e2e (Rank 5 probe runs separately
  in /tmp and does not block this round), npm publish (blocked on
  NPM_TOKEN), PR #105 follow-up (unposted).

## Commit history (10 Dec 2026)

- Part 1 — `26cdb06e` (17 files): EVIDENCE.md rewrite to the true earlier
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
| `docs/evidence/aarch64-net-attempt/` | Network/storage attempt: round-9 reproduction boot log, buildfile, test script (verbatim), README, SHA-256 |
| `docs/evidence/aarch64-net-mmio/` | Networked e2e via MMIO: full + optimized boot logs (vtnet0 + ping 2/2), snapshots, diff/optimize/re-diff JSON, README, SHA-256 (6/6 OK); storage RW fix (`sync=optional`, mount/write/remount/readback 0 in both logs) + NEON-free startup (`-mgeneral-regs-only`, 0 NEON uses), logs/snapshots/diffs, README, SHA-256 (12/12 OK) |
| `docs/evidence/external-build/` | External validation: official QNX SDP 8.0 RPi 4 BSP `rpi4.build` + `analyze` log/JSON (310 files, 98 shared objects), README, SHA-256; parser fix → 0 warnings, 3 regression tests |
| `docs/evidence/benchmark-complex/` | Benchmark: 40 MB → 29.73 MB trim — gzip -9 sizes, OTA bytes, 10+10 QEMU boot batch (null result), guest RSS from recorded snapshots, `numbers.json`, `runs.jsonl`, SHA-256 (27/27 OK) |
