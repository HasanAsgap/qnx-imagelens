# QNX ImageLens — Static-vs-Runtime Dead-Weight & Attack-Surface Diff

Entry for the **QNX Global Hackathon 2026** — https://qnx.devpost.com/
($50,000 prize pool, submissions close **16 Dec 2026 02:00 WIB**).
Author: **Hasan Asgap** (aldyfitry67@gmail.com). Solo, Indonesia.
Tracks: Developer Tooling / Host Tools + Codelab (Best Codelab bonus).

## Concept

A native C collector runs on the QNX 8.0 target, snapshots the live
process / thread / library state (pidin-class data), and diffs it against
the static image (IFS / `.build` recipe / ELF dependencies). The Diff flags:

- **Dead weight** — binaries and libraries shipped in the image but never
  loaded at runtime.
- **Attack surface** — listening sockets, setuid binaries, services that run
  but are never used.

The host tool parses `.build` / IFS files, inspects ELF dependencies,
launches QNX 8.0 in QEMU with one click, and monitors the live target.

## Status — Gate 0: PASSED (3 Dec 2026)

QNX 8.0 boots in QEMU (banner in 10 s), SSH works, `pidin` captured.
Full evidence + verbatim logs: [docs/evidence/gate0.md](docs/evidence/gate0.md).

- Run `20261202-195936` — RESULT: GATE 0 PASSED
- IFS `output/ifs.bin`: 10,852,928 bytes,
  sha256 `811427522415186e41c6b4dd473a5e189b3af87a2ebb6a78e17f0f3ff093d076`
- Boot serial log: 736 bytes, `Process count:21`; pidin snapshot: 19 processes
- QEMU 8.2.2, TCG (no `/dev/kvm`), guest 512 MB / 2 vCPU, NIC virtio-net-pci

## Roadmap

- **Gate 1 — 10 Dec 2026:** native C collector + Diff end-to-end
  (static image vs live runtime on the same boot).
- Then: host tool + interactive Codelab, demo video, Devpost submit
  before 16 Dec 2026 02:00 WIB.

## Reproduce Gate 0

Requires QNX SDP 8.0 (QNX Everywhere licence, free non-commercial —
**not included in this repo**) and QEMU 8.2.2 on Ubuntu 24.04:

```bash
source ~/qnx800/qnxsdp-env.sh
bash tools/gate0-run.sh
```

No QNX binaries, licence keys, serial numbers, or boot images are
committed to this repo. The `tools/` scripts only ever read the licence
key from a local file at runtime and never print it.

## Layout

- `docs/evidence/` — Gate 0 evidence: verdict, root cause, verbatim logs
- `tools/` — `gate0-run.sh` (build + boot + SSH + pidin),
  `qemu-boot.sh` (manual QEMU launcher)
- `build/minimal.build` — DRAFT minimal image recipe, NOT yet validated
  (see the header warning inside the file)
