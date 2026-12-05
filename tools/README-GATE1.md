# Gate 1 scripts — tools/ (Gate 1, 10 Dec 2026)

## ⛔ DO NOT RUN BEFORE D1

**D1 = AL's explicit go-ahead to execute scripts under `tools/`.**
The `tools/` scripts were flagged by a security notice on 4 Dec 2026;
execution needs AL's word (the parent agent asks AL — re-ask by 9 Dec
at the latest). These three scripts were **written + reviewed during
pre-build (5 Dec 2026) and have NEVER been executed**.

This applies to the new scripts below exactly as it applies to the
Gate 0 evidence scripts (`tools/gate0-run.sh`, `tools/qemu-boot.sh`)
already in the repo: writing/reviewing is allowed, executing is not
until D1.

## Scripts (run in this order on Gate 1)

| Script | Purpose | Needs |
|---|---|---|
| `restore-qnx-env.sh [--yes]` | Restore licence + SDP + QEMU + SSH key after a VM replacement. Licence via `-addLicenseKey` (key read from `hidden_files/SETUP.md` at runtime, never printed). SDP install only if `~/qnx800` is missing. | D1. myQNX password ONLY if the SDP is missing (env `QNX_MYQNX_PASSWORD` or typed at the prompt — never written to a file). |
| `collector-build.sh` | Cross-compile `src/collector/` with `qcc -Vgcc_ntox86_64` → `$OUT_DIR/imagelens-collector` (QNX x86_64 ELF). Verifies the `-V` value first (PORTING-NOTES assumption A1). | D1. SDP present (run restore first). |
| `gate1-run.sh [--evidence-dir DIR] [--skip-reboot-proof]` | The full Gate 1 runner: restore env → host sanity Diff (synthetic) → build real image → boot → Hello World → collector `--once` → REAL Diff → optimize → rebuild with `mkifs` → RE-BOOT → re-diff → `GATE1-REPORT.md`. | D1. Everything above. ~30–60 min wall time (TCG boot is slow). |

## What Gate 1 must produce (evidence)

In `hidden_files/gate1-<YYYYMMDD-HHMMSS>/`:

- `imagelens-runtime.json` — the REAL `imagelens-runtime/v1` snapshot
  (replaces `samples/synthetic-runtime/gate0-like.snapshot.json`).
- `diff-real.json` — the REAL dead-weight numbers (the headline MB for
  the codelab + video + Devpost). Synthetic said 1,328,544 bytes
  (12.24%); the real number is what counts.
- `optimized.build` + `optimized.ifs` — the optimizer's output rebuilt.
- `pidin-before.txt` vs `pidin-after.txt` (+ `pidin-diff.txt`) — the
  re-boot proof: same process set after removing the dead libs.
- `diff-optimized.json` — re-diff on the optimized image (expect 0 dead).
- `hello-output.txt` — Hello World on target (Gate 1 item; Gate 0 never ran it).
- `GATE1-REPORT.md` — one-page summary with the real numbers.

## Secrets — never in scripts

- The SDP licence key is read from `hidden_files/SETUP.md` at runtime
  (grep, shell variable only, `unset` right after use). It is NEVER
  printed, echoed, or stored in any script.
- The myQNX password comes from env `QNX_MYQNX_PASSWORD` or an
  interactive prompt. It is NEVER written to a file.
- No script in this directory writes credentials anywhere.

## Known uncertainties (verify on the day, stop rather than guess)

1. **Re-booting a replaced `ifs.bin`**: `mkqnximage --run` boots the
   image it built; whether it boots a swapped-in `optimized.ifs` is
   unverified. `gate1-run.sh` step 7 attempts the swap in a COPY of
   the build output and stops with a clear message if SSH never comes
   up. Fallback: the manual QEMU command in the repo's `qemu-boot.sh`
   (also D1-gated).
2. **`qcc -V` value**: `gcc_ntox86_64` is locked in BUILD-PLAN.md, but
   `collector-build.sh` verifies it and stops if the SDP lists
   something else.
3. **SSH known_hosts location**: Gate 0 evidence shows
   `/root/.ssh/known_hosts`; the restore script clears both
   `$HOME/.ssh/known_hosts` and `/root/.ssh/known_hosts`.
4. **Host resources**: guest stays at 512 MB / 2 vCPU (host has ~1 GiB
   free, no KVM). TCG boot takes minutes; SSH wait is 10 min max.

## Push note (Day 1, 8 Dec)

These three scripts ship in the repo's `tools/` ALONGSIDE the Gate 0
evidence scripts — they do not replace them. Their headers all carry
the D1 banner. The licence key and the myQNX password appear nowhere
in them.
