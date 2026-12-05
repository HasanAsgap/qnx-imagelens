#!/usr/bin/env node
/**
 * generate-synthetic-runtime.mjs — builds the SYNTHETIC runtime snapshot
 * for the gate0-like fixture, plus the expected Diff output and the
 * ground-truth document.
 *
 * Design intent (the numbers the test asserts against):
 *   - 19 processes, copied from the REAL Gate 0 pidin listing
 *     (hidden_files/evidence/pidin-20261202-195936.txt): same PIDs,
 *     same thread counts, same exe paths.
 *   - Map contents follow the ROLE MAP below: each process maps its own
 *     exe + the shared objects its role plausibly needs (DT_NEEDED edges
 *     in scripts/generate-sample-data.mjs are designed to be consistent
 *     with this map). ldqnx-64.so.2 is mapped by every process (RTLD).
 *   - DEAD (never mapped) by construction, 12 shared objects:
 *       libgcc_s.so.1, libz.so.2, fs-dos.so, fs-qtd.so,
 *       qcrypto-openssl-3.so, libjail.so.1, libsecpol.so.1, libqh.so.1,
 *       libregex.so.1, libjson.so.1, libfsnotify.so.1, libqcrypto.so.1.0
 *     All 12 are removable (no live file DT_NEEDEDs any of them).
 *     Total = 1,328,544 bytes = 12.24% of the real 10,852,928-byte IFS.
 *   - COLD (ET_EXEC, never mapped), 8 binaries:
 *       toybox, on, mount, umount, getconf, setfacl, rtc, slog2info.
 *     Cold is NOT auto-removable (still useful on demand).
 *   - Mapped-but-not-in-image, 10: the 9 /system/bin disk services
 *     (random, pipe, devc-pty, io-sock, dhcpcd, sshd, qconn, mqueue,
 *     io-usb-otg) plus the kernel procnto-smp-instr (not a buildfile
 *     entry — it is started from the .bootstrap block).
 *   - Declared-but-not-mapped: 0. Missing-library: 0.
 *
 * Sizes in the map entries are the REAL sysroot sizes (stat of
 * ~/qnx800/target/qnx/x86_64) where the object exists there; /system/bin
 * disk services get plausible stand-in sizes (they are not in the IFS).
 * vaddrs are synthetic but plausible (page-aligned, increasing).
 *
 * Outputs (written next to this script's parent samples/ tree):
 *   samples/synthetic-runtime/gate0-like.snapshot.json
 *   samples/synthetic-runtime/expected-diff.json
 *   samples/synthetic-runtime/GROUND-TRUTH.md
 *
 * Re-run: `node scripts/generate-synthetic-runtime.mjs`
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const OUT_DIR = path.join(ROOT, "samples", "synthetic-runtime");

const IMAGE_BYTES = 10852928; // real Gate 0 IFS size
const MAP_ELF = 0x20;

/** Real sysroot sizes (bytes), stat of ~/qnx800/target/qnx/x86_64. */
const SIZES = {
  "libc.so.6": 1044256,
  "ldqnx-64.so.2": 306784,
  "libgcc_s.so.1": 564832,
  "libm.so.3": 243472,
  "libcam.so.2": 118992,
  "libcrypto.so.3": 5256752,
  "libz.so.2": 116320,
  "libsocket.so.4": 332680,
  "libslog2.so.1": 26440,
  "libslog2shim.so.1": 17352,
  "libslog2parse.so.1": 40928,
  "libsecpol.so.1": 26952,
  "libpci.so.3.0": 199488,
  "libpci_hw_common.so.3.0": 94984,
  "libjson.so.1": 46912,
  "libjail.so.1": 25280,
  "libfsnotify.so.1": 55184,
  "libqcrypto.so.1.0": 47696,
  "libqh.so.1": 96432,
  "libregex.so.1": 77616,
  "io-blk.so": 347176,
  "cam-disk.so": 19536,
  "fs-qnx6.so": 247024,
  "fs-dos.so": 111968,
  "fs-qtd.so": 57560,
  "qcrypto-openssl-3.so": 101792,
  "pci_hw-Intel_x86.so": 4096,
  "pci_slog2.so": 4096,
  "pci_cap-0x01.so": 4096,
  "pci_cap-0x05.so": 4096,
  "pci_cap-0x10.so": 4096,
  "pci_cap-0x11.so": 4096,
  "pci_strings.so": 4096,
  "pci_bkwd_compat.so": 4096,
  "pci_debug2.so": 4096,
  slogger2: 91528,
  "pci-server": 209800,
  "devc-ser8250": 88344,
  ksh: 299984,
  fsevmgr: 35216,
  "devb-eide": 159208,
  pidin: 111928,
  toybox: 395208,
  on: 40760,
  mount: 23944,
  umount: 8256,
  getconf: 34736,
  setfacl: 18928,
  rtc: 68336,
  slog2info: 34336,
  // /system/bin disk services — plausible stand-in sizes (not in the IFS).
  random: 49152,
  pipe: 32768,
  "devc-pty": 65536,
  "io-sock": 524288,
  dhcpcd: 131072,
  sshd: 393216,
  qconn: 98304,
  mqueue: 65536,
  "io-usb-otg": 262144,
  "procnto-smp-instr": 2097152,
};

/** Designed dead set: ET_DYN objects never mapped by any process. */
const DEAD_WEIGHT = [
  "libgcc_s.so.1",
  "libz.so.2",
  "fs-dos.so",
  "fs-qtd.so",
  "qcrypto-openssl-3.so",
  "libjail.so.1",
  "libsecpol.so.1",
  "libqh.so.1",
  "libregex.so.1",
  "libjson.so.1",
  "libfsnotify.so.1",
  "libqcrypto.so.1.0",
];

/** Designed cold set: ET_EXEC binaries never mapped. */
const COLD_BINARIES = [
  "toybox",
  "on",
  "mount",
  "umount",
  "getconf",
  "setfacl",
  "rtc",
  "slog2info",
];

/**
 * Role map: [pid, exe, threads, privateMemBytes, mapped basenames].
 * PIDs / thread counts / exe paths are the REAL Gate 0 pidin values.
 * The exe itself is always the first map entry (as the kernel reports it).
 * The sh process (663554) resolves its /proc/boot/sh link to ksh.
 */
const ROLES = [
  [1, "/proc/boot/procnto-smp-instr", 16, 2097152, ["procnto-smp-instr"]],
  [16387, "/proc/boot/slogger2", 1, 524288, ["slogger2", "libc.so.6", "libslog2.so.1", "libslog2shim.so.1", "libslog2parse.so.1", "ldqnx-64.so.2"]],
  [28676, "/proc/boot/pci-server", 3, 1048576, ["pci-server", "libc.so.6", "libpci.so.3.0", "libcam.so.2", "ldqnx-64.so.2", "pci_hw-Intel_x86.so", "pci_slog2.so", "pci_cap-0x01.so", "pci_cap-0x05.so", "pci_cap-0x10.so", "pci_cap-0x11.so", "pci_strings.so", "pci_bkwd_compat.so", "pci_debug2.so", "libpci_hw_common.so.3.0"]],
  [49157, "/proc/boot/devc-ser8250", 3, 262144, ["devc-ser8250", "libc.so.6", "ldqnx-64.so.2"]],
  [57351, "/proc/boot/ksh", 1, 1048576, ["ksh", "libc.so.6", "libm.so.3", "ldqnx-64.so.2"]],
  [61446, "/proc/boot/fsevmgr", 4, 786432, ["fsevmgr", "libc.so.6", "libcam.so.2", "io-blk.so", "fs-qnx6.so", "cam-disk.so", "ldqnx-64.so.2"]],
  [65544, "/proc/boot/devb-eide", 16, 1048576, ["devb-eide", "libc.so.6", "libcam.so.2", "io-blk.so", "fs-qnx6.so", "cam-disk.so", "ldqnx-64.so.2"]],
  [131081, "/system/bin/random", 4, 393216, ["random", "libc.so.6", "ldqnx-64.so.2"]],
  [143370, "/system/bin/pipe", 5, 327680, ["pipe", "libc.so.6", "ldqnx-64.so.2"]],
  [155659, "/system/bin/devc-pty", 1, 262144, ["devc-pty", "libc.so.6", "ldqnx-64.so.2"]],
  [167948, "/system/bin/io-sock", 50, 8388608, ["io-sock", "libc.so.6", "libsocket.so.4", "ldqnx-64.so.2"]],
  [229392, "/system/bin/dhcpcd", 1, 524288, ["dhcpcd", "libc.so.6", "libsocket.so.4", "ldqnx-64.so.2"]],
  [253965, "/system/bin/sshd", 1, 1572864, ["sshd", "libc.so.6", "libsocket.so.4", "libcrypto.so.3", "ldqnx-64.so.2"]],
  [258062, "/system/bin/qconn", 2, 393216, ["qconn", "libc.so.6", "libsocket.so.4", "ldqnx-64.so.2"]],
  [262159, "/system/bin/mqueue", 1, 262144, ["mqueue", "libc.so.6", "ldqnx-64.so.2"]],
  [286738, "/system/bin/io-usb-otg", 7, 1048576, ["io-usb-otg", "libc.so.6", "ldqnx-64.so.2"]],
  [651281, "/system/bin/sshd", 1, 1572864, ["sshd", "libc.so.6", "libsocket.so.4", "libcrypto.so.3", "ldqnx-64.so.2"]],
  [663554, "/proc/boot/sh", 1, 1048576, ["ksh", "libc.so.6", "libm.so.3", "ldqnx-64.so.2"]],
  [667667, "/proc/boot/pidin", 1, 393216, ["pidin", "libc.so.6", "ldqnx-64.so.2"]],
];

const PAGE = 0x1000;
const alignUp = (n, a) => Math.ceil(n / a) * a;

function buildSnapshot() {
  const processes = [];
  let addr = 0x400000;
  let t = 1764675576; // 2026-12-02T12:59:36Z (real Gate 0 run, UTC)
  for (const [pid, exe, threads, privateMem, maps] of ROLES) {
    const mapList = maps.map((name, i) => {
      const size = SIZES[name] ?? 4096;
      const vaddr = addr;
      addr += alignUp(size, PAGE);
      const isKernel = name === "procnto-smp-instr";
      // procfs reports the real path of each mapping: the exe itself
      // (first entry), /proc/boot for shared objects. The sh process
      // resolves its /proc/boot/sh link to /proc/boot/ksh.
      const object = isKernel
        ? ""
        : i === 0
          ? (exe === "/proc/boot/sh" ? "/proc/boot/ksh" : exe)
          : `/proc/boot/${name}`;
      return {
        vaddr,
        size,
        flags: isKernel ? 0 : MAP_ELF,
        object,
      };
    });
    processes.push({
      pid,
      // Parent is a stand-in: the real pidin listing does not show
      // parents; every process is parented to procnto (pid 1) here.
      // The Diff does not use `parent`.
      parent: pid === 1 ? 0 : 1,
      exe,
      threads,
      privateMemBytes: privateMem,
      startTimeNs: t * 1_000_000_000 + pid * 1_000_000,
      maps: mapList,
    });
    t += 1;
  }
  return {
    // Field names follow the REAL collector schema exactly
    // (src/collector/collector.c + src/diff/types.ts):
    // schemaVersion/generator/target/generatedUnix/generatedIso/
    // synthetic/errors/processes. No extra fields.
    schemaVersion: 1,
    generator: "imagelens-collector 0.1.0 (synthetic fixture)",
    target: "qnx8.0-x86_64-qemu",
    generatedUnix: 1764675576,
    generatedIso: "2026-12-02T12:59:36Z",
    synthetic: true,
    errors: 0,
    processes,
  };
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const snapshot = buildSnapshot();
  fs.writeFileSync(
    path.join(OUT_DIR, "gate0-like.snapshot.json"),
    JSON.stringify(snapshot, null, 2) + "\n",
  );

  // Expected Diff, computed from the DESIGN (not from the Diff code):
  // dead set is the designed list; savings sum the real sysroot sizes.
  const deadBytes = DEAD_WEIGHT.reduce((s, n) => s + (SIZES[n] ?? 0), 0);
  const expected = {
    schemaVersion: 1,
    imageId: "gate0-like",
    imageBytes: IMAGE_BYTES,
    deadWeight: { paths: [...DEAD_WEIGHT].sort(), totalBytes: deadBytes },
    removable: { paths: [...DEAD_WEIGHT].sort(), totalBytes: deadBytes },
    savingsPct: +(deadBytes / IMAGE_BYTES * 100).toFixed(2),
    coldBinaries: [...COLD_BINARIES].sort(),
    anomalies: {
      mappedButNotInImage: [
        "random", "pipe", "devc-pty", "io-sock", "dhcpcd", "sshd",
        "qconn", "mqueue", "io-usb-otg", "procnto-smp-instr",
      ].sort(),
      declaredButNotMapped: [],
      missingLibrary: [],
    },
    notes: [
      "procnto-smp-instr is the kernel: it is started from the .bootstrap block, not a buildfile file entry, so the Diff flags it as mapped-but-not-in-image. That is correct behaviour, not a bug.",
      "The 9 /system/bin services live on the DISK image (system.build), not the IFS — the Diff must class them mapped-but-not-in-image, never dead weight.",
      "Cold binaries are NOT auto-removable: they are useful on demand (toybox, on, mount, umount, getconf, setfacl, rtc, slog2info).",
    ],
  };
  fs.writeFileSync(
    path.join(OUT_DIR, "expected-diff.json"),
    JSON.stringify(expected, null, 2) + "\n",
  );

  const gt = `# Ground Truth — gate0-like (synthetic runtime)

Source of truth for the end-to-end host test of \`imagelens diff\` /
\`imagelens optimize\` on \`samples/gate0-like.build\`.

## Provenance

- File list: the REAL Gate 0 buildfile
  \`hidden_files/gate0-build-20261202-195936/output/build/ifs.build\`
  (mkqnximage default QEMU image, IFS **10,852,928 bytes**, sha256
  \`81142752…\`, run 195936, 2 Dec 2026).
- Process list: the REAL Gate 0 pidin listing
  \`hidden_files/evidence/pidin-20261202-195936.txt\` — 19 PIDs, same
  thread counts, same exe paths. The snapshot's \`collectedAtUtc\`
  (2026-12-02T12:59:36Z) is the real run time.
- ELF sizes: REAL sysroot sizes, \`stat\` of
  \`~/qnx800/target/qnx/x86_64\` (measured 4–5 Dec 2026). The 8 PCI
  \`*.so\` stubs are 16–23 bytes in the real image; the synthetic ELFs
  are minimal valid ELFs (~4,096 bytes) because a valid ELF cannot be
  23 bytes. They are all mapped by pci-server, so the difference does
  not affect the dead-weight total.
- Map contents: DESIGNED role map (this script). Each process maps its
  exe + the objects its role needs; \`ldqnx-64.so.2\` is mapped by every
  process (RTLD). \`DT_NEEDED\` edges in
  \`scripts/generate-sample-data.mjs\` (gate0-like set) are consistent
  with this map: no live file needs a dead library.

## Expected Diff (asserted by tests/diff.test.ts)

| Quantity | Value |
|---|---|
| Dead weight (never mapped, ET_DYN) | 12 files, **${deadBytes.toLocaleString("en-US")} bytes** |
| Removable (dead + not live-reachable) | same 12 files, **${deadBytes.toLocaleString("en-US")} bytes** |
| Saving vs real IFS (10,852,928 B) | **${expected.savingsPct}%** |
| Cold binaries (ET_EXEC, never mapped) | 8 — NOT auto-removable |
| Mapped-but-not-in-image | 10 (9 /system/bin disk services + procnto kernel) |
| Declared-but-not-mapped | 0 |
| Missing library | 0 |

### Dead weight (12)

${DEAD_WEIGHT.map((n) => `- \`${n}\` — ${(SIZES[n] ?? 0).toLocaleString("en-US")} bytes`).join("\n")}

Total: **${deadBytes.toLocaleString("en-US")} bytes ≈ ${(deadBytes / 1048576).toFixed(2)} MiB**.

### Cold binaries (8)

${COLD_BINARIES.map((n) => `- \`${n}\``).join("\n")}

### Mapped-but-not-in-image (10)

- 9 disk services from \`system.build\`: \`random\`, \`pipe\`,
  \`devc-pty\`, \`io-sock\`, \`dhcpcd\`, \`sshd\`, \`qconn\`, \`mqueue\`,
  \`io-usb-otg\`.
- \`procnto-smp-instr\` — the kernel, started from the \`.bootstrap\`
  block, not a buildfile file entry. Correctly flagged; not a bug.

## Regeneration

\`\`\`bash
node scripts/generate-synthetic-runtime.mjs
node scripts/generate-sample-data.mjs   # rebuilds the gate0-like ELFs
\`\`\`

## What Gate 1 (10 Dec) must replace

The snapshot is SYNTHETIC. Gate 1 runs the real collector
(\`src/collector/\`) on the live QEMU target and replaces this file
with a real \`imagelens-runtime/v1\` snapshot. The Diff logic is
identical for both; only the data source changes.
`;
  fs.writeFileSync(path.join(OUT_DIR, "GROUND-TRUTH.md"), gt);

  console.log(`Wrote ${OUT_DIR}/gate0-like.snapshot.json (${snapshot.processes.length} processes)`);
  console.log(`Wrote ${OUT_DIR}/expected-diff.json (dead ${deadBytes} bytes, ${expected.savingsPct}% of IFS)`);
  console.log(`Wrote ${OUT_DIR}/GROUND-TRUTH.md`);
}

main();
