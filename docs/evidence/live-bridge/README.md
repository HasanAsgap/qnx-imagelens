# Evidence — live SSH bridge + proactive dynamic-load discovery, ronde A15

Two tasks in this directory: **Rank 4** (serve `--ssh` live end-to-end)
and **Rank 5** (proactive dynamic-load discovery, incl. the libjail
loader identification). All commands below were run against the A15
complex image (`../complex-image/optimized-complex.ifs`, FINAL) booted
in QEMU 8.2.2, 10 Dec 2026.

## Rank 4 — serve --ssh live: SELESAI (proven end-to-end)

Exact commands (also for the video worker — these are the real ones):

```sh
# on the target, over SSH (collector binary rebuilt from repo HEAD — see note):
/tmp/imagelens-collector --serve &
# on the host:
node dist/src/cli.js serve --ssh root@127.0.0.1 --ssh-port 2222 \
  --key /home/hatch/.ssh/id_ed25519 --port 8765 --interval 2
curl http://127.0.0.1:8765/health
curl http://127.0.0.1:8765/snapshot
```

Results (`health-final.json`):

- `GET /health` → `{"status": "ok", "target": "root@127.0.0.1",
  "lastPollIso": "2026-12-10T11:02:56.000Z", "lastError": null,
  "polls": 15, "failures": 0}`.
- `GET /snapshot` poll 1 → HTTP 200, 142,835 B, 23 processes,
  `generatedIso: 2026-12-10T11:02:32Z` (`snapshot-live-1.json`).
- Target state changed between polls (a marker `sleep 120` process
  started on the target), then poll 2 → HTTP 200, 146,299 B,
  24 processes, `generatedIso: 2026-12-10T11:02:46Z`
  (`snapshot-live-2.json`). The live snapshot shows the new process
  (`nohup`) and a fresh `generatedUnix` (1796900552 → 1796900566):
  the bridge serves genuinely fresh snapshots, not a replay.
- The bridge polled every 2 s over real SSH (`BatchMode=yes`,
  `ConnectTimeout=10`, `StrictHostKeyChecking=accept-new`) against
  `/dev/imagelens` on the QEMU target; the resmgr log
  (`serve-resmgr.log`) shows 16 successful refreshes.

**Stale-binary trap (found and fixed during this task, honest record):**
the first bridge run failed every poll (`"empty snapshot output"`,
4 polls / 4 failures — see `serve-bridge.log`) because the collector
binary scp'd to the target was the Gate 1 build (5 Dec 2026), which
predates the A13 `_IO_SET_READ_NBYTES` fix in `resmgr.c`: without that
call the client's `read()` returns 0 bytes (EOF) even though the data
is in the reply. Rebuilding the collector from repo HEAD with
`-DIL_RESMGR_DEBUG` fixed it (`imagelens-collector-x86_64`, 23,176 B —
exactly the size of A13's proven debug binary):

```sh
source ~/qnx800/qnxsdp-env.sh
qcc -Vgcc_ntox86_64 -O2 -Wall -DIL_RESMGR_DEBUG -o imagelens-collector-x86_64 \
  src/collector/collector.c src/collector/main.c src/collector/resmgr.c
```

Lesson for the repo: the `--once` path never exercises the resmgr read
path, so a stale collector binary can pass every snapshot test and
still serve empty reads. The resmgr binary now lives in this evidence
directory so the proven build is not lost again to `/tmp`.

## Rank 5 — proactive dynamic-load discovery: SELESAI (loader identified)

### (a) LD_DEBUG=libs — WORKS, and it logs dlopen() explicitly

`LD_DEBUG=libs` is honored by QNX 8.0's `ldqnx`. Proof
(`lddebug-ssl.err`, 254 lines): running Python with
`LD_DEBUG=libs` and `import ssl` produced:

```
libs: dlopen("/proc/boot/usr/lib/python3.13/lib-dynload/_ssl.cpython-313.so",2)
libs: load_object: attempt load of libssl.so.3
...
libs: libssl.so.3: found; real path:/proc/boot/libssl.so.3
```

The loader logs every `dlopen()` call with its exact path, plus the
full search-path trace for each DT_NEEDED load. Side finding: `libssl`
carries a build-time RUNPATH (`/builds/workspace/build/qnx_sdp/...`)
that fails first on target before falling back to `LD_LIBRARY_PATH` —
the same host-build-path behavior the collector's PORTING-NOTES §3
documents for MAPDEBUG paths.

### (b) tracelogger — WORKS end to end

`/system/bin/tracelogger` exists on the disk image. A 3-second capture
(`tracelogger -n 2 -s 3 -f /tmp/trace-a15.kev`, exit 0) produced a
43,333-byte `.kev` file (`trace-a15.kev`); decoding it with the
sysroot `traceprinter` (scp'd to the target, needs only `libc` +
`libgcc_s`) yielded 2,505 decoded events in `trace-a15.txt`
(THREAD/PROCESS/INTERRUPT/SYSTEM classes; header confirms QNX 8.0.0,
2 CPUs, boot 10:57:32). `traceprinter` takes `-f <file>` (a bare
filename argument is ignored — it opens the default
`/dev/shmem/tracebuffer.kev` instead).

### (c) .rodata dlopen scan — 202 ELFs, libjail loader IDENTIFIED

`dlopen-scan.py` scanned every ELF in the complex image (151 IFS ELFs)
plus the disk ELFs (51 more, 202 total): DT_NEEDED, `.so` strings,
`dlopen` imports. Full results in `dlopen-scan.json` (+ `dlopen-scan.txt`).

**The libjail.so.1 loader is identified — A14's "TIDAK TERBUKTI" is
closed.** Two loaders, both proven live with `LD_DEBUG=libs`:

1. **`/system/bin/ifconfig` — the boot-time loader (the `ldd:FATAL`
   trigger).** `ifconfig` loads `libjail.so.1` on *every* invocation
   (for its `-vnet jail` option: "Move the interface to the jail(8)").
   Proven: `LD_DEBUG=libs /system/bin/ifconfig` shows the load attempt
   and success from `/proc/boot/libjail.so.1` (`libjail-loader-test3.txt`).
   `start_net.sh` runs `ifconfig vtnet0 up` during Networking startup —
   exactly where Gate 1's `qemu-opt.log:18` `ldd:FATAL` appears. This
   is the complete causal chain for the boot-time failure.
2. **`/proc/boot/on -j <jail>` — conditional loader.** `on` dlopens
   `libjail.so.1` only with `-j` (`libs: dlopen("libjail.so.1",0)`,
   `libjail-loader-test.txt`); the control run without `-j` loads no
   libjail. `on` does NOT list libjail in DT_NEEDED (only `libc` +
   `libgcc_s`) — pure conditional dlopen.
3. `/system/bin/sockstat` also contains a `libjail.so.1` string (third
   candidate loader, same pattern; not LD_DEBUG-tested).

**Ruled out:** `io-sock` itself (0 `libjail` strings), its `devs-*` /
`mods-*` plugin modules (no references), `dhcpcd`, and every boot
script / `/system/etc` file (no `on -j`, no `jail` references at all).

**Gap in mechanism B (static scan) that LD_DEBUG closes:** the scan
found template-constructed dynamic loads a DT_NEEDED/`.rodata` scan
cannot resolve statically — `libcrypto.so.3` → `lib%s.so` (OpenSSL
provider template) and `libqcrypto.so.1.0` → `qcrypto-%s.so` (QNX
crypto provider template, satisfied at runtime by
`qcrypto-openssl-3.so`). 37 binaries import `dlopen` (22 unique).
The boot-log guard (mechanism A) remains the right safety net for
these, and `LD_DEBUG=libs` is the proactive observation tool for them.

## File index

| File | Proves |
|---|---|
| `snapshot-live-1.json` / `snapshot-live-2.json` | Two consecutive live bridge snapshots: 23 → 24 procs, fresh `generatedIso`/`generatedUnix`, 142,835 → 146,299 B. |
| `health-final.json` | Final bridge health: ok, 15 polls, 0 failures. |
| `serve-bridge.log` | First bridge run failing (stale collector binary) — the trap, kept honestly. |
| `serve-bridge2.log` | Successful bridge run log. |
| `serve-start-transcript.txt`, `serve-start2-transcript.txt` | Resmgr start transcripts (old binary, then rebuilt binary). |
| `serve-resmgr.log` | Resmgr debug log: 16 successful refreshes. |
| `imagelens-collector-x86_64` | Rebuilt collector (repo HEAD + `-DIL_RESMGR_DEBUG`, 23,176 B). |
| `lddebug-ssl.err` (254 lines), `lddebug-python.err` (109 lines) | `LD_DEBUG=libs` traces: dlopen of `_ssl`, full search-path trace. |
| `lddebug-ssl-transcript.txt`, `lddebug-tracelogger-transcript.txt` | SSH session transcripts for (a) + (b). |
| `tracelogger-use.txt` | `tracelogger` usage text. |
| `trace-a15.kev` (43,333 B), `trace-a15.txt` (2,505 lines) | Kernel trace capture + decoded events. |
| `tracelogger-run-transcript.txt`, `traceprinter-transcript.txt`, `traceprinter-transcript2.txt` | Capture + decode session transcripts. |
| `dlopen-scan.py`, `dlopen-scan.json`, `dlopen-scan.txt` | .rodata dlopen scan of 202 ELFs. |
| `libjail-loader-test.txt`, `libjail-loader-test2.txt`, `libjail-loader-test3.txt` | The libjail loader proof: `on -j` dlopen + control, ruled-out candidates, `ifconfig` live load. |

## Note on git-excluded artifacts

`imagelens-collector-x86_64` (the proven collector binary, rebuilt from repo HEAD) and `trace-a15.kev` are NOT committed to git; the collector is reproducible from `src/collector/` with `qcc -Vgcc_ntox86_64 -O2 -Wall -DIL_RESMGR_DEBUG`, and the decoded trace is committed as `trace-a15.txt`.
