# Collector — Porting Notes (read before Gate 1)

The collector source in this directory was written on the host against the
**real SDP 8.0 headers** (`~/qnx800/target/qnx/usr/include/sys/procfs.h`,
`sys/debug.h`, `sys/mman.h`, `sys/resmgr.h`). It has **never been compiled**
— there is no cross-compile step in pre-build. Gate 1 (10 Dec) compiles it
with `qcc -Vgcc_ntox86_64` and fixes whatever the compiler rejects. This
file lists every assumption that compile + run must verify, so the Gate 1
session is debugging, not archaeology.

## Verified against real headers (no assumption)

- `DCMD_PROC_INFO` / `DCMD_PROC_PAGEDATA` / `DCMD_PROC_MAPDEBUG` /
  `DCMD_PROC_MAPDEBUG_BASE` exist in `sys/procfs.h` with exactly the
  signatures used here (`__DIOF` for INFO/PAGEDATA/MAPDEBUG_BASE,
  `__DIOTF` for MAPDEBUG). (`DCMD_PROC_MAPINFO` exists too but is NOT
  used: Gate 1 proved it cannot iterate — see assumption 1.)
- `procfs_info` is `debug_process_t` with fields `pid`, `parent`,
  `num_threads`, `private_mem`, `start_time`, `base_address`
  (`sys/debug.h`, `_debug_process_info`).
- `procfs_mapinfo` is `_procfs_map_info { vaddr, size, flags, dev,
  offset, ino, paddr }` (`sys/procfs.h`).
- `procfs_debuginfo` is `_procfs_debug_info { vaddr, char path[] }`
  (flex array — the code allocates `sizeof + PATH_MAX`).
- `MAP_ELF = 0x20`, `MAP_STACK = 0x1000`, `MAP_ANON = 0x80000`
  (`sys/mman.h`).
- `dispatch_create`, `dispatch_context_alloc`, `dispatch_block`,
  `dispatch_handler`, `resmgr_attach`, `iofunc_func_init`,
  `iofunc_attr_init`, `MsgReply`, `_RESMGR_NOREPLY` are the canonical
  resmgr API (`sys/dispatch.h`, `sys/resmgr.h`, `sys/iofunc.h`,
  `sys/neutrino.h`).

## Assumptions Gate 1 must verify (in order)

1. **MAPINFO iteration convention — REFUTED by live probe, Gate 1
   (2026-12-05).** The code assumed: set `mi.vaddr` to the search start;
   each `DCMD_PROC_MAPINFO` call returns the next mapping at or after
   it; advance with `vaddr + size`. **Wrong on QNX 8.0.0:** a probe
   program (`/tmp/qnx-probe/probe.c`, 12 calls with advancing vaddr,
   incl. addresses inside sshd's exe and libsecpol) got the SAME first
   (lowest) mapping every time (`vaddr=0x1148000000`, size 4096) —
   MAPINFO ignores its input vaddr entirely and cannot iterate. The
   run-3 snapshot therefore held exactly 1 map per process and the
   real Diff reported a false 0 dead. **Fix (same day): enumerate with
   `DCMD_PROC_PAGEDATA` — one call returns the process's whole
   page-table map list (`info` = total count; entries are segment
   chunks, MAP_ELF-flagged for ELF mappings); each ELF chunk's object
   is resolved with `DCMD_PROC_MAPDEBUG` as before. Verified live:
   PAGEDATA returned 47 entries for sshd (exe + 9 libs + stack/heap),
   matching `pidin -f O` exactly.**
2. **devctl target fd.** `DCMD_PROC_INFO` / `DCMD_PROC_PAGEDATA` /
   `DCMD_PROC_MAPDEBUG*` are issued against the fd from
   `open("/proc/<pid>/as", O_RDONLY)`. This is the standard `pidin`
   pattern. If 8.0 wants the `/proc/<pid>` directory fd or the `ctl`
   fd instead, the calls fail with `EINVAL`/`ENOSYS` and the process is
   skipped (counted in `errors`) — again visible immediately.
3. **MAPDEBUG path semantics.** `DCMD_PROC_MAPDEBUG` returns "the best
   guess to the ELF object on the host machine" (header comment). The
   returned path may be a **host-side build path**, not the target path
   (e.g. `/home/hatch/qnx800/.../libc.so.6` instead of
   `/proc/boot/libc.so.6`). The host Diff therefore matches objects by
   **basename only**. If the returned path is ever empty for a MAP_ELF
   mapping, the map is still recorded (vaddr/size/flags) with an empty
   `object` string.
4. **Privilege.** The collector must run as **root** on the target:
   `devctl()` on another process's `/proc/<pid>/as` requires it. The
   Gate 0 image boots to a root shell over SSH, so this is expected to
   hold; if it does not, every process is skipped and `errors` equals
   the process count — visible immediately.
5. **`open_memstream` in resmgr.c — TERVERIFIKASI TIDAK ADA (Gate 1,
   5 Des 2026).** Neither `open_memstream` nor `fmemopen` exists in
   the QNX 8.0 libc headers; `qcc` rejects the call. Replaced with
   `tmpfile()` (render JSON to a temp file, then read it back into
   the growing snapshot buffer — no size cap). `RESMGR_OCB_T`
   defaults to `void` in `<sys/resmgr.h>`; the handler casts the
   void* ocb to `iofunc_ocb_t *` (a `#define RESMGR_OCB_T
   iofunc_ocb_t` does not work — resmgr.h is pulled in by
   `<sys/iofunc.h>`/`<sys/dispatch.h>` before iofunc_ocb_t is
   declared).
6. **resmgr read path is the least-verified code.** The `io_read`
   handler replies with `MsgReply()` directly and returns
   `_RESMGR_NOREPLY`; offset handling is manual against the snapshot
   buffer. This follows the documented pattern, but it has never run.
   Gate 1 order: prove `--once` over SSH first (the Diff's data path),
   then try `--serve`. If `--serve` misbehaves, `--once` remains the
   working path — the Diff does not depend on the resmgr.
7. **qcc invocation.** `qcc -Vgcc_ntox86_64` is the documented
   cross-compile driver for SDP 8.0 x86_64 targets (BUILD-PLAN §5).
   If the SDP on the laptop is a different point release, the `-V`
   argument may differ — check `qcc -V` output on Gate 1.
8. **`/proc` numeric entries.** The walk assumes every all-digit entry
   under `/proc` is a PID. True on QNX 8.0 (`/proc/<pid>`); if a future
   release adds numeric non-PID entries, `open(.../as)` fails and the
   entry is skipped harmlessly.

## JSON schema — `imagelens-runtime/v1`

```json
{
  "schemaVersion": 1,
  "generator": "imagelens-collector 0.1.0",
  "target": "qnx8.0-x86_64-qemu",
  "generatedUnix": 1764800000,
  "generatedIso": "2026-12-10T12:00:00Z",
  "synthetic": false,
  "errors": 0,
  "processes": [
    {
      "pid": 1, "parent": 0,
      "exe": "/proc/boot/procnto-smp-instr",
      "threads": 16, "privateMemBytes": 0, "startTimeNs": 123,
      "maps": [
        { "vaddr": 4194304, "size": 4096, "flags": 32,
          "object": "/proc/boot/libc.so.6" }
      ]
    }
  ]
}
```

- `flags` is the raw `MAP_*` bitmask; `MAP_ELF (0x20)` marks a mapping
  that belongs to an ELF object. Non-ELF mappings (stack, anon, shared
  memory) carry `object: ""`.
- `vaddr`/`size` are JSON numbers (exact to 2^53 — QNX addresses fit).
- The host Diff (`src/diff/`) parses exactly this shape; the synthetic
  fixtures (`samples/synthetic-runtime/`) use the same schema with
  `"synthetic": true`.
