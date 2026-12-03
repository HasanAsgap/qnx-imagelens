# Gate 0 Evidence — QNX ImageLens

**Verdict: GATE 0 PASSED.** Run `20261202-195936`,
2026-12-02 19:59:36 UTC (= 3 Dec 2026 02:59 WIB).
Full run log: `gate0-run-20261202-195936.log` (114 lines, in this folder).

## Pass criteria (all met except Hello World — see §5)

| # | Check | Result |
|---|-------|--------|
| 1 | SDP 8.0 installed, `qnxsdp-env.sh` sources cleanly | PASS — `~/qnx800`, `QNX_HOST` / `QNX_TARGET` set |
| 2 | Toolchain present (`mkqnximage`, `qcc`, `mkimage`, `mki`, `mkifs`) | PASS — all resolved after sourcing env |
| 3 | Minimal image built (`mkqnximage --type=qemu --arch=x86_64`) | PASS — IFS candidate `output/ifs.bin` |
| 4 | Boots in QEMU, banner within timeout | PASS — banner after **10 s** |
| 5 | SSH works, `pidin` captured | PASS — SSH localhost:2222, `pidin-20261202-195936.txt` |
| 6 | Hello World runs on target | **NOT demonstrated in this run** — see §5 |

## Numbers (verified against the files in this folder)

- IFS `output/ifs.bin`: **10,852,928 bytes**,
  sha256 `811427522415186e41c6b4dd473a5e189b3af87a2ebb6a78e17f0f3ff093d076`.
  (An earlier project note cited 10,853,080 bytes — that figure does NOT
  match the file on disk; the on-disk value above is the verified one.)
- Boot serial log `boot-20261202-195936.log`: **736 bytes**, 25 lines.
  Banner: `QNX noname 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64`.
  Also logged: `Process count:21`, `Startup complete`.
  Non-fatal warning in the log: `dumper: illegal option -- M`.
- `pidin` snapshot: **19 distinct PIDs** (the boot-time count of 21 and the
  later snapshot count of 19 are both reported as-is; the snapshot was taken
  after SSH, when some boot-time processes had already exited).
- QEMU: `qemu-system-x86_64` **8.2.2**, `-m 512 -smp 2 --cpu max`,
  `-display none`, pure TCG (`/dev/kvm` absent), NIC **virtio-net-pci**,
  disk `.vmdk` on `if=ide`. Host: Ubuntu 24.04.5 LTS, 4 CPU, 7.9 GiB RAM.
- SSH: first attempt timed out during banner exchange; the target regenerates
  host keys on every fresh image (expected host-key-changed warnings);
  retry succeeded and `pidin` was captured.
- Licence: SDP 8.0 Education (QNX Everywhere, non-commercial) — **Activated**
  (preflight check in the run log). No licence key or serial is stored in
  this repo.

## Root cause of the earlier failures (proven)

- `target.base.startup 0.2.0.00206` (Oct 2026) vs
  `target.microkernel.core 2.0.0.00141` (Build 141, Nov 2023):
  startup 2026 could parse the IFS, but procnto 2023 could not look up files
  in an IFS built by mkifs 1.3.0 — every spawn failed with ENOENT (2).
  (Run 185918: kernel booted, all spawns ENOENT.)
- The mkifs-version-skew hypothesis was DISPROVEN: mkifs 1.2.2 and 1.2.0
  failed identically.
- **Fix:** installed `microkernel.core 2.8.0.00047T202610300907L` (GA8.0.6),
  install exit 0. `procnto-smp-instr` grew 62,960,864 → 69,979,000 bytes.
  The next boot passed Gate 0. Build 141 is kept as a rollback candidate.

## Files in this folder

| File | Contents |
|------|----------|
| `gate0-run-20261202-195936.log` | Full Gate 0 run: preflight, toolchain check, image build, boot, SSH + pidin, RESULT |
| `boot-20261202-195936.log` | Serial console log, 736 bytes |
| `pidin-20261202-195936.txt` | `pidin` snapshot, 135 lines |
| `ssh-20261202-195936.log` | SSH attempts (timeout + host-key warnings, then success) |
| `proc-boot-20261202-195936.txt` | `/proc/boot` contents of the booted image |

The boot image (`ifs.bin`, disk image) and the SDP itself are NOT committed:
they are build artefacts / licensed software. The IFS sha256 above is the
fingerprint of the exact image that passed.

## §5 — What is NOT yet verified

- **Hello World on the target** was not executed in the passing run.
- The IFS size figure 10,853,080 from an earlier project note is superseded
  by the verified 10,852,928 bytes above.
- `build/minimal.build` is a DRAFT recipe, not yet validated against the
  SDP's sample buildfiles.
