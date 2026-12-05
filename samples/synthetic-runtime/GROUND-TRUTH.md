# Ground Truth — gate0-like (synthetic runtime)

Source of truth for the end-to-end host test of `imagelens diff` /
`imagelens optimize` on `samples/gate0-like.build`.

## Provenance

- File list: the REAL Gate 0 buildfile
  `hidden_files/gate0-build-20261202-195936/output/build/ifs.build`
  (mkqnximage default QEMU image, IFS **10,852,928 bytes**, sha256
  `81142752…`, run 195936, 2 Dec 2026).
- Process list: the REAL Gate 0 pidin listing
  `hidden_files/evidence/pidin-20261202-195936.txt` — 19 PIDs, same
  thread counts, same exe paths. The snapshot's `collectedAtUtc`
  (2026-12-02T12:59:36Z) is the real run time.
- ELF sizes: REAL sysroot sizes, `stat` of
  `~/qnx800/target/qnx/x86_64` (measured 4–5 Dec 2026). The 8 PCI
  `*.so` stubs are 16–23 bytes in the real image; the synthetic ELFs
  are minimal valid ELFs (~4,096 bytes) because a valid ELF cannot be
  23 bytes. They are all mapped by pci-server, so the difference does
  not affect the dead-weight total.
- Map contents: DESIGNED role map (this script). Each process maps its
  exe + the objects its role needs; `ldqnx-64.so.2` is mapped by every
  process (RTLD). `DT_NEEDED` edges in
  `scripts/generate-sample-data.mjs` (gate0-like set) are consistent
  with this map: no live file needs a dead library.

## Expected Diff (asserted by tests/diff.test.ts)

| Quantity | Value |
|---|---|
| Dead weight (never mapped, ET_DYN) | 12 files, **1,328,544 bytes** |
| Removable (dead + not live-reachable) | same 12 files, **1,328,544 bytes** |
| Saving vs real IFS (10,852,928 B) | **12.24%** |
| Cold binaries (ET_EXEC, never mapped) | 8 — NOT auto-removable |
| Mapped-but-not-in-image | 10 (9 /system/bin disk services + procnto kernel) |
| Declared-but-not-mapped | 0 |
| Missing library | 0 |

### Dead weight (12)

- `libgcc_s.so.1` — 564,832 bytes
- `libz.so.2` — 116,320 bytes
- `fs-dos.so` — 111,968 bytes
- `fs-qtd.so` — 57,560 bytes
- `qcrypto-openssl-3.so` — 101,792 bytes
- `libjail.so.1` — 25,280 bytes
- `libsecpol.so.1` — 26,952 bytes
- `libqh.so.1` — 96,432 bytes
- `libregex.so.1` — 77,616 bytes
- `libjson.so.1` — 46,912 bytes
- `libfsnotify.so.1` — 55,184 bytes
- `libqcrypto.so.1.0` — 47,696 bytes

Total: **1,328,544 bytes ≈ 1.27 MiB**.

### Cold binaries (8)

- `toybox`
- `on`
- `mount`
- `umount`
- `getconf`
- `setfacl`
- `rtc`
- `slog2info`

### Mapped-but-not-in-image (10)

- 9 disk services from `system.build`: `random`, `pipe`,
  `devc-pty`, `io-sock`, `dhcpcd`, `sshd`, `qconn`, `mqueue`,
  `io-usb-otg`.
- `procnto-smp-instr` — the kernel, started from the `.bootstrap`
  block, not a buildfile file entry. Correctly flagged; not a bug.

## Regeneration

```bash
node scripts/generate-synthetic-runtime.mjs
node scripts/generate-sample-data.mjs   # rebuilds the gate0-like ELFs
```

## What Gate 1 (10 Dec) must replace

The snapshot is SYNTHETIC. Gate 1 runs the real collector
(`src/collector/`) on the live QEMU target and replaces this file
with a real `imagelens-runtime/v1` snapshot. The Diff logic is
identical for both; only the data source changes.

## Attack surface removed (SYNTHETIC dead set, MEASURED symbols)

Generator: `scripts/attack-surface.mjs` →
`samples/synthetic-runtime/attack-surface.json` (5 Des 2026).
Method: `readelf --dyn-syms -W` on the REAL SDP sysroot files
(`~/qnx800/target/qnx/x86_64`); count DEFINED (Ndx != UND)
GLOBAL/WEAK symbols by Type. All 12 dead-lib sizes match the
fixture byte-for-byte (removed bytes 1,328,544 = ground truth).

**Headline (synthetic dead set, measured symbols): removing the 12
dead libs removes 993 exported symbols (941 FUNC + 28 OBJECT +
24 NOTYPE) — 7.8% of the 12,673 exported symbols in the image's
41 ELF files — plus 1,328,544 bytes (12.24% of the IFS).**

| Group | Libs | Exported symbols removed |
|---|---|---|
| Format parsers | `fs-dos.so` (108), `fs-qtd.so` (69), `libz.so.2` (95) | **272** |
| Crypto providers | `qcrypto-openssl-3.so` (53), `libqcrypto.so.1.0` (115) | **168** |
| Security enforcement | `libsecpol.so.1` (24), `libjail.so.1` (17) | **41** |
| General-purpose | `libgcc_s.so.1` (163), `libqh.so.1` (127), `libjson.so.1` (97), `libfsnotify.so.1` (65), `libregex.so.1` (60) | **512** |
| **Total** | **12 libs** | **993** |

Parser evidence (from the real binaries): `fs-dos.so` exports
`dos_lookup_codepage` / `dos_locale_to_utf` (FAT on-disk format);
`fs-qtd.so` exports `qtd_verify_superblock` / `qtd_read_raw`
(superblock verification + raw reads); `libz.so.2` exports
`deflateInit_` / `deflate` / `inflateInit2_` / `inflate*`
(untrusted-input decompression).

Denominator note: 61 file entries in `gate0-like.build`, 41 ELF
files found in the sysroot; the other 20 are scripts, configs,
build files, keys, and pci stubs not present as sysroot files
(listed in `attack-surface.json`). The pci stubs are 16–23 byte
stubs in the real image and cannot hold a symbol table of any
size, so the denominator is not materially understated.

**Honest label:** the dead SET is synthetic (designed role map);
the symbol COUNTS are measured from real sysroot files. Gate 1
must re-run this measurement against the REAL dead set.
