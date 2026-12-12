# QNX ImageLens — sample report

Generated 12 Dec 2026 from HEAD `7ebe661` by running the commands below
verbatim; output is copied from the tool, not edited. The two CLI examples
use the repository's labelled synthetic sample fixtures, so their byte
counts demonstrate the report format — the measured stock-image results
(11 dead libraries, 518,160 bytes; shipped 9 libraries, 451,952 bytes,
re-boot clean, re-diff zero) are in the README validation section and
`docs/EVIDENCE.md`.

## 1. Static analysis with advisor

```bash
npm run build
node dist/src/cli.js analyze samples/desktop.build --elf-dir samples/synthetic-elfs/desktop --advise
```

```text
Image: samples/desktop.build
  files: 14, total size: 147456 bytes
  dependency edges: 11
    libm.so.2 -> libc.so.3
    libsocket.so.3 -> libc.so.3
    libcpp.so.1 -> libc.so.3
    libcpp.so.1 -> libm.so.2
    /usr/bin/ssh -> libc.so.3
    /usr/bin/ssh -> libsocket.so.3
    /bin/ksh -> libc.so.3
    /bin/ls -> libc.so.3
    /bin/pidin -> libc.so.3
    /bin/cat -> libc.so.3
    /bin/ls -> libc.so.3
  MISSING LIBRARIES (2):
    libcrypto.so.3 (needed by /usr/bin/ssh)
    libz.so.2 (needed by /usr/bin/ssh)
  largest by closure size:
    libcpp.so.1: 22528 bytes (closure 63488)
    /usr/bin/ssh: 19456 bytes (closure 62464)
    /bin/ksh: 16384 bytes (closure 45056)
    libsocket.so.3: 14336 bytes (closure 43008)
    libm.so.2: 12288 bytes (closure 40960)
Advisor (heuristic, offline — no AI/LLM, no network):
  KEEP libc.so.3 (28672 bytes, risk high): Image file(s) libm.so.2, libsocket.so.3, libcpp.so.1, /usr/bin/ssh, /bin/ksh, /bin/ls, /bin/pidin, /bin/cat, /bin/ls DT_NEEDED it — removing it breaks those binaries.
  KEEP libm.so.2 (12288 bytes, risk high): Image file(s) libcpp.so.1 DT_NEEDED it — removing it breaks those binaries.
  KEEP libsocket.so.3 (14336 bytes, risk high): Image file(s) /usr/bin/ssh DT_NEEDED it — removing it breaks those binaries.
  INVESTIGATE libcpp.so.1 (22528 bytes, risk medium): No image file DT_NEEDEDs it, but no runtime snapshot was given — static analysis alone cannot prove it is never loaded (dlopen / transient boot loads are invisible here). Run `diff` with a runtime snapshot before removing it.
  INVESTIGATE ldqnx-64.so.2 (10240 bytes, risk medium): No image file DT_NEEDEDs it, but no runtime snapshot was given — static analysis alone cannot prove it is never loaded (dlopen / transient boot loads are invisible here). Run `diff` with a runtime snapshot before removing it.
  Caveat: a REMOVE recommendation covers only the evidence given (DT_NEEDED graph, scanned disk binaries, transient traces, boot log). A template-constructed dlopen (e.g. lib%s.so) or a loader nobody traced stays invisible — the --boot-log guard remains the safety net.
WARN: line 52: duplicate target '/bin/ls' (first at line 48)
```

## 2. Static-vs-runtime diff with advisor

```bash
node dist/src/cli.js diff samples/gate0-like.build \
  --runtime samples/synthetic-runtime/gate0-like.snapshot.json \
  --elf-dir samples/synthetic-elfs/gate0-like --advise
```

```text
Diff: 85 image files, 19 live processes, 41 distinct objects loaded
Dead weight: 12 shared object(s), 12 removable, saving 1328544 bytes (11.47% of image)
  - /proc/boot/libgcc_s.so.1 (564832 bytes)
  - /proc/boot/fs-dos.so (111968 bytes)
  - /proc/boot/libz.so.2 (116320 bytes)
  - /proc/boot/libsecpol.so.1 (26952 bytes)
  - /proc/boot/libjson.so.1 (46912 bytes)
  - /proc/boot/libjail.so.1 (25280 bytes)
  - /proc/boot/libfsnotify.so.1 (55184 bytes)
  - /proc/boot/libqcrypto.so.1.0 (47696 bytes)
  - /proc/boot/qcrypto-openssl-3.so (101792 bytes)
  - /proc/boot/libqh.so.1 (96432 bytes)
  - /proc/boot/libregex.so.1 (77616 bytes)
  - /proc/boot/fs-qtd.so (57560 bytes)
Cold executables (reported, NOT removed): 8
Anomalies: 10
  ! [mapped-but-not-in-image] devc-pty: mapped by pid(s) 155659 but no file of that name is in the image (e.g. a /system/bin service on the disk image, not the IFS) — not removable via .build
  ! [mapped-but-not-in-image] dhcpcd: mapped by pid(s) 229392 but no file of that name is in the image (e.g. a /system/bin service on the disk image, not the IFS) — not removable via .build
  ! [mapped-but-not-in-image] io-sock: mapped by pid(s) 167948 but no file of that name is in the image (e.g. a /system/bin service on the disk image, not the IFS) — not removable via .build
  ! [mapped-but-not-in-image] io-usb-otg: mapped by pid(s) 286738 but no file of that name is in the image (e.g. a /system/bin service on the disk image, not the IFS) — not removable via .build
  ! [mapped-but-not-in-image] mqueue: mapped by pid(s) 262159 but no file of that name is in the image (e.g. a /system/bin service on the disk image, not the IFS) — not removable via .build
  ! [mapped-but-not-in-image] pipe: mapped by pid(s) 143370 but no file of that name is in the image (e.g. a /system/bin service on the disk image, not the IFS) — not removable via .build
  ! [mapped-but-not-in-image] procnto-smp-instr: mapped by pid(s) 1 but no file of that name is in the image (e.g. a /system/bin service on the disk image, not the IFS) — not removable via .build
  ! [mapped-but-not-in-image] qconn: mapped by pid(s) 258062 but no file of that name is in the image (e.g. a /system/bin service on the disk image, not the IFS) — not removable via .build
  ! [mapped-but-not-in-image] random: mapped by pid(s) 131081 but no file of that name is in the image (e.g. a /system/bin service on the disk image, not the IFS) — not removable via .build
  ! [mapped-but-not-in-image] sshd: mapped by pid(s) 253965, 651281 but no file of that name is in the image (e.g. a /system/bin service on the disk image, not the IFS) — not removable via .build
Advisor (heuristic, offline — no AI/LLM, no network):
  KEEP pci_hw-Intel_x86.so (4096 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP pci_slog2.so (4096 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP pci_cap-0x01.so (4096 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP pci_cap-0x05.so (4096 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP pci_cap-0x10.so (4096 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP pci_cap-0x11.so (4096 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP pci_strings.so (4096 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP pci_bkwd_compat.so (4096 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP pci_debug2.so (4096 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP libpci_hw_common.so.3.0 (94984 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP libc.so.6 (1044256 bytes, risk low): Mapped by 18 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP ldqnx-64.so.2 (306784 bytes, risk low): Mapped by 18 live process(es) in the runtime snapshot — removing it breaks running processes.
  REMOVE libgcc_s.so.1 (564832 bytes, risk low): No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it. dead exports: symbols unknown (no .dynsym in ELF file).
  KEEP libm.so.3 (243472 bytes, risk low): Mapped by 2 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP libcam.so.2 (118992 bytes, risk low): Mapped by 3 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP io-blk.so (347176 bytes, risk low): Mapped by 2 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP cam-disk.so (19536 bytes, risk low): Mapped by 2 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP fs-qnx6.so (247024 bytes, risk low): Mapped by 2 live process(es) in the runtime snapshot — removing it breaks running processes.
  REMOVE fs-dos.so (111968 bytes, risk low): No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it. dead exports: symbols unknown (no .dynsym in ELF file).
  KEEP libslog2.so.1 (26440 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP libcrypto.so.3 (5256752 bytes, risk low): Mapped by 2 live process(es) in the runtime snapshot — removing it breaks running processes.
  KEEP libsocket.so.4 (332680 bytes, risk low): Mapped by 5 live process(es) in the runtime snapshot — removing it breaks running processes.
  REMOVE libz.so.2 (116320 bytes, risk low): No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it. dead exports: symbols unknown (no .dynsym in ELF file).
  KEEP libslog2shim.so.1 (17352 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  REMOVE libsecpol.so.1 (26952 bytes, risk low): No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it. dead exports: symbols unknown (no .dynsym in ELF file).
  KEEP libpci.so.3.0 (199488 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  REMOVE libjson.so.1 (46912 bytes, risk low): No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it. dead exports: symbols unknown (no .dynsym in ELF file).
  KEEP libslog2parse.so.1 (40928 bytes, risk low): Mapped by 1 live process(es) in the runtime snapshot — removing it breaks running processes.
  REMOVE libjail.so.1 (25280 bytes, risk low): No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it. dead exports: symbols unknown (no .dynsym in ELF file).
  REMOVE libfsnotify.so.1 (55184 bytes, risk low): No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it. dead exports: symbols unknown (no .dynsym in ELF file).
  REMOVE libqcrypto.so.1.0 (47696 bytes, risk low): No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it. Its only needer(s), /proc/boot/qcrypto-openssl-3.so, is itself dead and removed with it (a chain of dead libraries goes as a group). dead exports: symbols unknown (no .dynsym in ELF file).
  REMOVE qcrypto-openssl-3.so (101792 bytes, risk low): No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it. dead exports: symbols unknown (no .dynsym in ELF file).
  REMOVE libqh.so.1 (96432 bytes, risk low): No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it. dead exports: symbols unknown (no .dynsym in ELF file).
  REMOVE libregex.so.1 (77616 bytes, risk low): No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it. dead exports: symbols unknown (no .dynsym in ELF file).
  REMOVE fs-qtd.so (57560 bytes, risk low): No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it. dead exports: symbols unknown (no .dynsym in ELF file).
  Caveat: a REMOVE recommendation covers only the evidence given (DT_NEEDED graph, scanned disk binaries, transient traces, boot log). A template-constructed dlopen (e.g. lib%s.so) or a loader nobody traced stays invisible — the --boot-log guard remains the safety net.
```

## 3. Exported-symbol recount (stock image dead-library corpus)

Symbol totals differ solely by library scope; every count below is
reproducible from one command on HEAD. The command reads the library list
and sysroot paths from `docs/evidence/attack-surface-gate1.json` and counts
defined GLOBAL/WEAK `.dynsym` entries with `readelf --dyn-syms -W` in the
QNX SDP 8.0 sysroot (`$QNX_SYSROOT`, here the `sysroot` path recorded in
that JSON file):

```bash
python3 - <<'EOF'
import json, os, subprocess
from collections import Counter
d = json.load(open('docs/evidence/attack-surface-gate1.json'))
sysroot = os.environ.get('QNX_SYSROOT', d['provenance']['sysroot'])
for lib in d['deadLibs']:
    out = subprocess.check_output(
        ['readelf', '--dyn-syms', '-W', os.path.join(sysroot, lib['sysrootPath'])],
        text=True)
    c = Counter(f[3] for line in out.splitlines()
                for f in [line.split()]
                if len(f) >= 8 and f[0].endswith(':')
                and f[4] in ('GLOBAL', 'WEAK') and f[6] != 'UND')
    print(lib['name'], dict(c), sum(c.values()))
EOF
```

Output on HEAD `7ebe661` (12 Dec 2026):

```text
fs-dos.so                    FUNC 103  OBJECT  3  NOTYPE  2  total 108
fs-qtd.so                    FUNC  63  OBJECT  4  NOTYPE  2  total  69
libjail.so.1                 FUNC  14  OBJECT  1  NOTYPE  2  total  17
libjson.so.1                 FUNC  95  OBJECT  0  NOTYPE  2  total  97
libpci_hw_common.so.3.0      FUNC 115  OBJECT  2  NOTYPE  2  total 119
libslog2parse.so.1           FUNC   9  OBJECT  0  NOTYPE  0  total   9
libslog2shim.so.1            FUNC  23  OBJECT  0  NOTYPE  2  total  25
pci_cap-0x01.so              FUNC   2  OBJECT  1  NOTYPE  2  total   5
pci_cap-0x05.so              FUNC   2  OBJECT  1  NOTYPE  2  total   5
pci_cap-0x10.so              FUNC   3  OBJECT  1  NOTYPE  2  total   6
pci_strings.so               FUNC   5  OBJECT  0  NOTYPE  2  total   7
TOTAL (11 libraries)         FUNC 434  OBJECT 13  NOTYPE 20  total 467
CLI --advise default (10 libraries, libslog2parse.so.1 retained): 467 - 9 = 458
Shipped image (9 libraries, libjail.so.1 also retained):          458 - 17 = 441
```

| Scope | Libraries | Exported symbols removed | Breakdown (FUNC / OBJECT / NOTYPE) |
|---|---:|---:|---|
| Shipped image (both guard-kept libraries retained) | 9 | 441 | 411 / 12 / 18 |
| CLI `--advise` default (cold-kept `libslog2parse.so.1` retained) | 10 | 458 | 425 / 13 / 20 |
| Full dead-library corpus found in the stock image | 11 | 467 | 434 / 13 / 20 |
