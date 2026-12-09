# Evidence — Gate 2 aarch64 (10 Dec 2026)

Live aarch64 validation of ImageLens: custom board startup, QEMU virt
boot, runtime snapshot, diff, optimize, re-boot, re-diff 0. Every number
in `aarch64/README.md` can be checked here — no SDP, no target, no
account. Files are verbatim tool output unless noted. `.ifs` binaries
are NOT stored here: reproducible with `mkifs` from the `.build` files
in `aarch64/` (see that README).

## The headline, in one table

| | Full image | Optimized image |
|---|---|---|
| IFS (mkifs, measured) | 9,588,804 B | **3,760,196 B** |
| Saving | — | **5,828,608 B (60.79%)** |
| Libs in image | 25 | 10 |
| Live libs | 7 | 7 |
| Dead libs | 18 / 7,215,768 B (75.25%) | 3 latent only |
| Snapshot | 5 processes, 0 errors | 5 processes, 0 errors |
| Re-boot | — | clean, no ELIBACC |

## File index

| File | Proves |
|---|---|
| `boot-minimal27.log` | First userspace: kernel banner, serial console up, ksh prompt `#`. |
| `boot-minimal28.log` | Minimal collector run: 3 processes, 0 errors, target `qnx8.0-aarch64le-qemu`. |
| `boot-full2.log` | Timer evidence: boot script hangs at `mount /dev/shmem` / `sleep 2` (generic timer PPI 27/28 appears not to tick). |
| `boot-full3.log` | Full workload boot: 5 processes, 0 errors, ksh prompt. |
| `boot-full-opt2.log` | Clean re-boot of the optimized image: 5 processes, no ELIBACC / "Unable to start". |
| `snapshot-aarch64-minimal.json` | Minimal snapshot: 3 processes. |
| `snapshot-aarch64-full2.json` | Full snapshot: 5 processes, target `qnx8.0-aarch64le-qemu`. |
| `snapshot-aarch64-opt.json` | Optimized snapshot: 5 processes. |
| `diff-aarch64-full2.json` | Live diff: 18 dead / 7,215,768 B, 7 live. |
| `diff-aarch64-safe.json` | Safety check: 15 safe to remove (6,766,016 B), 3 latent kept (449,752 B). |
| `diff-aarch64-opt2.json` | Re-diff: only the 3 latent libs not-loaded; 0 unexpected dead. |
| `analyze-aarch64.json` | Static analysis of the aarch64 image (38 ELF, 96 DT_NEEDED edges, 0 missing libraries). |
| `parse-aarch64.json` | Parser output for the stock aarch64 buildfile. |

## What is NOT claimed here

- 75.25% dead / 60.79% saved are measurements of a **diskless image
  with no network stack** — not a claim about a full production image.
- The static candidate list (12 files / 1,574,104 B) is NOT the dead
  set: it wrongly includes the runtime linker `ldqnx-64.so.2` and
  dlopen-loaded filesystem drivers. Only the live diff counts.
- The re-diff still lists the 3 latent libs with verdict `dead` (never
  mapped in the snapshot). That is the Diff's verdict; the safety check
  keeps them because toybox/slog2info need them on demand.
