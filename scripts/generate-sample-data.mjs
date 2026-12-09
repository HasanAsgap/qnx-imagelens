#!/usr/bin/env node
/**
 * Generate deterministic synthetic ELF64 (little-endian, x86_64) test fixtures
 * and run the REAL compiled ImageLens CLI (`dist/src/cli.js`) on every sample
 * `.build` file to produce `web/src/data/sample-analysis.json`.
 *
 * IMPORTANT: The generated ELF binaries are synthetic test fixtures crafted to
 * exercise ImageLens's ELF64 DT_NEEDED parser without needing QNX SDP 8.0 on
 * this host. They are NOT real QNX SDP binaries and are explicitly labelled as
 * synthetic fixtures in the output JSON and UI.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const cliPath = path.join(rootDir, "dist", "src", "cli.js");
const samplesDir = path.join(rootDir, "samples");
const syntheticRoot = path.join(samplesDir, "synthetic-elfs");
const outJsonPath = path.join(rootDir, "web", "src", "data", "sample-analysis.json");

if (!fs.existsSync(cliPath)) {
  console.error(`Compiled CLI not found at ${cliPath}. Run 'npm run build' first.`);
  process.exit(1);
}

/**
 * Build a minimal, valid little-endian x86_64 ELF64 binary with PT_LOAD,
 * PT_DYNAMIC, .dynamic (DT_NEEDED, optional DT_SONAME, DT_STRTAB, DT_STRSZ),
 * and .dynstr, padded to `targetSize` bytes so per-file and closure sizes
 * exercise the size breakdown realistically while staying tiny in the repo.
 */
function buildSyntheticElf({ needed, soname, type = 3, targetSize = 4096 }) {
  const strings = [...needed];
  if (soname) strings.push(soname);

  const strOffsets = new Map();
  let dynstr = Buffer.from([0]);
  for (const s of strings) {
    strOffsets.set(s, dynstr.length);
    dynstr = Buffer.concat([dynstr, Buffer.from(s + "\0", "utf8")]);
  }

  const headerSize = 64;
  const phdrSize = 56;
  const phnum = 2;
  const dynOff = headerSize + phnum * phdrSize; // 176
  const dynEntries = needed.map((n) => [1, strOffsets.get(n)]);
  if (soname) dynEntries.push([14, strOffsets.get(soname)]);
  dynEntries.push([5, 0]); // DT_STRTAB (filled below)
  dynEntries.push([10, dynstr.length]); // DT_STRSZ
  dynEntries.push([0, 0]); // DT_NULL

  const dynSize = dynEntries.length * 16;
  const strtabOff = dynOff + dynSize;
  const strtabVaddr = 0x400000 + strtabOff;
  dynEntries[needed.length + (soname ? 1 : 0)][1] = strtabVaddr;

  const minSize = strtabOff + dynstr.length;
  const totalSize = Math.max(minSize, targetSize);

  const buf = Buffer.alloc(totalSize);
  // e_ident
  buf[0] = 0x7f;
  buf[1] = 0x45;
  buf[2] = 0x4c;
  buf[3] = 0x46;
  buf[4] = 2; // ELFCLASS64
  buf[5] = 1; // ELFDATA2LSB
  buf[6] = 1; // EV_CURRENT
  buf.writeUInt16LE(type, 16); // e_type: 2 = ET_EXEC, 3 = ET_DYN
  buf.writeUInt16LE(62, 18); // e_machine = EM_X86_64
  buf.writeUInt32LE(1, 20); // e_version
  buf.writeBigUInt64LE(0x400000n, 24); // e_entry
  buf.writeBigUInt64LE(BigInt(headerSize), 32); // e_phoff
  buf.writeBigUInt64LE(0n, 40); // e_shoff
  buf.writeUInt32LE(0, 48); // e_flags
  buf.writeUInt16LE(headerSize, 52); // e_ehsize
  buf.writeUInt16LE(phdrSize, 54); // e_phentsize
  buf.writeUInt16LE(phnum, 56); // e_phnum

  // PT_LOAD covering the whole file
  let o = headerSize;
  buf.writeUInt32LE(1, o); // PT_LOAD
  buf.writeUInt32LE(5, o + 4); // PF_R | PF_X
  buf.writeBigUInt64LE(0n, o + 8);
  buf.writeBigUInt64LE(0x400000n, o + 16);
  buf.writeBigUInt64LE(0x400000n, o + 24);
  buf.writeBigUInt64LE(BigInt(totalSize), o + 32);
  buf.writeBigUInt64LE(BigInt(totalSize), o + 40);
  buf.writeBigUInt64LE(0x1000n, o + 48);

  // PT_DYNAMIC
  o = headerSize + phdrSize;
  buf.writeUInt32LE(2, o); // PT_DYNAMIC
  buf.writeUInt32LE(6, o + 4); // PF_R | PF_W
  buf.writeBigUInt64LE(BigInt(dynOff), o + 8);
  buf.writeBigUInt64LE(0x400000n + BigInt(dynOff), o + 16);
  buf.writeBigUInt64LE(0x400000n + BigInt(dynOff), o + 24);
  buf.writeBigUInt64LE(BigInt(dynSize), o + 32);
  buf.writeBigUInt64LE(BigInt(dynSize), o + 40);
  buf.writeBigUInt64LE(8n, o + 48);

  dynEntries.forEach(([tag, val], i) => {
    buf.writeBigInt64LE(BigInt(tag), dynOff + i * 16);
    buf.writeBigUInt64LE(BigInt(val), dynOff + i * 16 + 8);
  });
  dynstr.copy(buf, strtabOff);
  return buf;
}

const FIXTURE_SETS = [
  {
    id: "desktop",
    label: "desktop.build",
    title: "QNX 8.0 Desktop Sample",
    buildRelPath: "samples/desktop.build",
    description:
      "Fuller sample .build exercising [search=], [uid/gid], [optional], [type=dir], [filter=], line continuations, a duplicate /bin/ls warning, and synthetic missing-library detection on /usr/bin/ssh.",
    elfs: [
      { name: "libc.so.3", type: 3, soname: "libc.so.3", needed: [], targetSize: 28672 },
      { name: "ldqnx-64.so.2", type: 3, soname: "ldqnx-64.so.2", needed: [], targetSize: 10240 },
      { name: "libm.so.2", type: 3, soname: "libm.so.2", needed: ["libc.so.3"], targetSize: 12288 },
      { name: "libsocket.so.3", type: 3, soname: "libsocket.so.3", needed: ["libc.so.3"], targetSize: 14336 },
      { name: "libcpp.so.1", type: 3, soname: "libcpp.so.1", needed: ["libc.so.3", "libm.so.2"], targetSize: 22528 },
      { name: "ksh", type: 2, needed: ["libc.so.3"], targetSize: 16384 },
      { name: "pidin", type: 2, needed: ["libc.so.3"], targetSize: 9216 },
      { name: "ls", type: 2, needed: ["libc.so.3"], targetSize: 5120 },
      { name: "cat", type: 2, needed: ["libc.so.3"], targetSize: 4096 },
      {
        name: "ssh",
        type: 2,
        needed: ["libc.so.3", "libsocket.so.3", "libcrypto.so.3", "libz.so.2"],
        targetSize: 19456,
      },
    ],
  },
  {
    id: "minimal-qemu",
    label: "minimal-qemu.build",
    title: "Minimal QEMU x86_64 Sample",
    buildRelPath: "samples/minimal-qemu.build",
    description:
      "Minimal QNX 8.0 QEMU x86_64 sample .build with .bootstrap, .script, core shared libraries, and shell utilities. Clean dependency graph with zero missing libraries.",
    elfs: [
      { name: "libc.so.3", type: 3, soname: "libc.so.3", needed: [], targetSize: 28672 },
      { name: "libm.so.2", type: 3, soname: "libm.so.2", needed: ["libc.so.3"], targetSize: 12288 },
      { name: "libcpp.so.1", type: 3, soname: "libcpp.so.1", needed: ["libc.so.3", "libm.so.2"], targetSize: 22528 },
      { name: "sh", type: 2, needed: ["libc.so.3"], targetSize: 16384 },
      { name: "ls", type: 2, needed: ["libc.so.3"], targetSize: 5120 },
      { name: "pidin", type: 2, needed: ["libc.so.3"], targetSize: 9216 },
    ],
  },
  {
    id: "with-include",
    label: "with-include.build",
    title: "Modular Include + Missing Library Case",
    buildRelPath: "samples/with-include.build",
    description:
      "Demonstrates recursive `include include/common.build` resolution plus a synthetic broken-packaging case where `/bin/app` links against `libghost.so.9` (absent from the image).",
    elfs: [
      { name: "libc.so.3", type: 3, soname: "libc.so.3", needed: [], targetSize: 28672 },
      { name: "libm.so.2", type: 3, soname: "libm.so.2", needed: ["libc.so.3"], targetSize: 12288 },
      { name: "pidin", type: 2, needed: ["libc.so.3"], targetSize: 9216 },
      {
        name: "app",
        type: 2,
        needed: ["libc.so.3", "libm.so.2", "libghost.so.9"],
        targetSize: 7168,
      },
    ],
  },
  {
    id: "gate0-like",
    label: "gate0-like.build",
    title: "Gate 0 Image Model (synthetic)",
    buildRelPath: "samples/gate0-like.build",
    description:
      "Synthetic model of the REAL Gate 0 image (mkqnximage default QEMU image, IFS 10,852,928 bytes, run 195936): same file list as hidden_files/gate0-build-20261202-195936/output/build/ifs.build, same 19 processes as evidence/pidin-20261202-195936.txt. ELF sizes are the REAL sysroot sizes (stat of ~/qnx800/target/qnx/x86_64); DT_NEEDED edges are designed to be consistent with the runtime role map in scripts/generate-synthetic-runtime.mjs. The 8 PCI *.so stubs are 16-23 bytes in the real image and are emitted as minimal valid ELFs (~300 bytes) here — a valid ELF cannot be 23 bytes; they are all mapped by pci-server, so the difference does not affect the dead-weight total.",
    elfs: [
      { name: "libc.so.6", type: 3, soname: "libc.so.6", needed: [], targetSize: 1044256 },
      { name: "ldqnx-64.so.2", type: 3, soname: "ldqnx-64.so.2", needed: [], targetSize: 306784 },
      { name: "libgcc_s.so.1", type: 3, soname: "libgcc_s.so.1", needed: ["libc.so.6"], targetSize: 564832 },
      { name: "libm.so.3", type: 3, soname: "libm.so.3", needed: ["libc.so.6"], targetSize: 243472 },
      { name: "libcam.so.2", type: 3, soname: "libcam.so.2", needed: ["libc.so.6"], targetSize: 118992 },
      { name: "libcrypto.so.3", type: 3, soname: "libcrypto.so.3", needed: ["libc.so.6"], targetSize: 5256752 },
      { name: "libz.so.2", type: 3, soname: "libz.so.2", needed: ["libc.so.6"], targetSize: 116320 },
      { name: "libsocket.so.4", type: 3, soname: "libsocket.so.4", needed: ["libc.so.6"], targetSize: 332680 },
      { name: "libslog2.so.1", type: 3, soname: "libslog2.so.1", needed: ["libc.so.6"], targetSize: 26440 },
      { name: "libslog2shim.so.1", type: 3, soname: "libslog2shim.so.1", needed: ["libc.so.6", "libslog2.so.1"], targetSize: 17352 },
      { name: "libslog2parse.so.1", type: 3, soname: "libslog2parse.so.1", needed: ["libc.so.6", "libslog2.so.1"], targetSize: 40928 },
      { name: "libsecpol.so.1", type: 3, soname: "libsecpol.so.1", needed: ["libc.so.6"], targetSize: 26952 },
      { name: "libpci.so.3.0", type: 3, soname: "libpci.so.3.0", needed: ["libc.so.6", "libcam.so.2"], targetSize: 199488 },
      { name: "libpci_hw_common.so.3.0", type: 3, soname: "libpci_hw_common.so.3.0", needed: ["libc.so.6", "libpci.so.3.0"], targetSize: 94984 },
      { name: "libjson.so.1", type: 3, soname: "libjson.so.1", needed: ["libc.so.6"], targetSize: 46912 },
      { name: "libjail.so.1", type: 3, soname: "libjail.so.1", needed: ["libc.so.6"], targetSize: 25280 },
      { name: "libfsnotify.so.1", type: 3, soname: "libfsnotify.so.1", needed: ["libc.so.6"], targetSize: 55184 },
      { name: "libqcrypto.so.1.0", type: 3, soname: "libqcrypto.so.1.0", needed: ["libc.so.6", "libcrypto.so.3"], targetSize: 47696 },
      { name: "libqh.so.1", type: 3, soname: "libqh.so.1", needed: ["libc.so.6"], targetSize: 96432 },
      { name: "libregex.so.1", type: 3, soname: "libregex.so.1", needed: ["libc.so.6"], targetSize: 77616 },
      { name: "io-blk.so", type: 3, soname: "io-blk.so", needed: ["libc.so.6", "libcam.so.2"], targetSize: 347176 },
      { name: "cam-disk.so", type: 3, soname: "cam-disk.so", needed: ["libc.so.6", "libcam.so.2", "io-blk.so"], targetSize: 19536 },
      { name: "fs-qnx6.so", type: 3, soname: "fs-qnx6.so", needed: ["libc.so.6", "libcam.so.2", "io-blk.so"], targetSize: 247024 },
      { name: "fs-dos.so", type: 3, soname: "fs-dos.so", needed: ["libc.so.6", "libcam.so.2", "io-blk.so"], targetSize: 111968 },
      { name: "fs-qtd.so", type: 3, soname: "fs-qtd.so", needed: ["libc.so.6", "libcam.so.2", "io-blk.so"], targetSize: 57560 },
      { name: "qcrypto-openssl-3.so", type: 3, soname: "qcrypto-openssl-3.so", needed: ["libc.so.6", "libcrypto.so.3", "libqcrypto.so.1.0"], targetSize: 101792 },
      { name: "pci_hw-Intel_x86.so", type: 3, soname: "pci_hw-Intel_x86.so", needed: ["libc.so.6", "libpci.so.3.0"], targetSize: 4096 },
      { name: "pci_slog2.so", type: 3, soname: "pci_slog2.so", needed: ["libc.so.6", "libpci.so.3.0", "libslog2.so.1"], targetSize: 4096 },
      { name: "pci_cap-0x01.so", type: 3, soname: "pci_cap-0x01.so", needed: ["libc.so.6", "libpci.so.3.0"], targetSize: 4096 },
      { name: "pci_cap-0x05.so", type: 3, soname: "pci_cap-0x05.so", needed: ["libc.so.6", "libpci.so.3.0"], targetSize: 4096 },
      { name: "pci_cap-0x10.so", type: 3, soname: "pci_cap-0x10.so", needed: ["libc.so.6", "libpci.so.3.0"], targetSize: 4096 },
      { name: "pci_cap-0x11.so", type: 3, soname: "pci_cap-0x11.so", needed: ["libc.so.6", "libpci.so.3.0"], targetSize: 4096 },
      { name: "pci_strings.so", type: 3, soname: "pci_strings.so", needed: ["libc.so.6", "libpci.so.3.0"], targetSize: 4096 },
      { name: "pci_bkwd_compat.so", type: 3, soname: "pci_bkwd_compat.so", needed: ["libc.so.6", "libpci.so.3.0"], targetSize: 4096 },
      { name: "pci_debug2.so", type: 3, soname: "pci_debug2.so", needed: ["libc.so.6", "libpci.so.3.0"], targetSize: 4096 },
      { name: "slogger2", type: 2, needed: ["libc.so.6", "libslog2.so.1", "libslog2shim.so.1", "libslog2parse.so.1"], targetSize: 91528 },
      { name: "pci-server", type: 2, needed: ["libc.so.6", "libpci.so.3.0", "libcam.so.2"], targetSize: 209800 },
      { name: "devc-ser8250", type: 2, needed: ["libc.so.6"], targetSize: 88344 },
      { name: "ksh", type: 2, needed: ["libc.so.6", "libm.so.3"], targetSize: 299984 },
      { name: "fsevmgr", type: 2, needed: ["libc.so.6", "libcam.so.2", "io-blk.so"], targetSize: 35216 },
      { name: "devb-eide", type: 2, needed: ["libc.so.6", "libcam.so.2", "io-blk.so"], targetSize: 159208 },
      { name: "pidin", type: 2, needed: ["libc.so.6"], targetSize: 111928 },
      { name: "toybox", type: 2, needed: ["libc.so.6"], targetSize: 395208 },
      { name: "on", type: 2, needed: ["libc.so.6"], targetSize: 40760 },
      { name: "mount", type: 2, needed: ["libc.so.6"], targetSize: 23944 },
      { name: "umount", type: 2, needed: ["libc.so.6"], targetSize: 8256 },
      { name: "getconf", type: 2, needed: ["libc.so.6"], targetSize: 34736 },
      { name: "setfacl", type: 2, needed: ["libc.so.6"], targetSize: 18928 },
      { name: "rtc", type: 2, needed: ["libc.so.6"], targetSize: 68336 },
      { name: "slog2info", type: 2, needed: ["libc.so.6"], targetSize: 34336 },
    ],
  },
];

function runCli(args) {
  const stdout = execFileSync(process.execPath, [cliPath, ...args], {
    cwd: rootDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return JSON.parse(stdout);
}

const images = [];

for (const set of FIXTURE_SETS) {
  const elfDir = path.join(syntheticRoot, set.id);
  fs.mkdirSync(elfDir, { recursive: true });

  // Clean old files in this fixture dir before writing
  for (const existing of fs.readdirSync(elfDir)) {
    fs.unlinkSync(path.join(elfDir, existing));
  }

  for (const spec of set.elfs) {
    const buf = buildSyntheticElf(spec);
    fs.writeFileSync(path.join(elfDir, spec.name), buf);
  }

  const elfDirRel = path.posix.join("samples", "synthetic-elfs", set.id);
  const parseArgs = ["parse", set.buildRelPath, "--json"];
  const analyzeBuildOnlyArgs = ["analyze", set.buildRelPath, "--json"];
  const analyzeWithElfsArgs = ["analyze", set.buildRelPath, "--elf-dir", elfDirRel, "--json"];

  const parsed = runCli(parseArgs);
  const analysisBuildOnly = runCli(analyzeBuildOnlyArgs);
  const analysisWithElfs = runCli(analyzeWithElfsArgs);

  images.push({
    id: set.id,
    label: set.label,
    title: set.title,
    buildFilePath: set.buildRelPath,
    description: set.description,
    syntheticElfNotice:
      "Sizes and ELF DT_NEEDED edges in '--elf-dir' mode come from synthetic x86_64 ELF64 test fixtures generated by scripts/generate-sample-data.mjs, not from real QNX SDP 8.0 binaries (real-image verification runs against the Gate 1 QNX 8.0 image).",
    cliCommands: {
      parse: `node dist/src/cli.js ${parseArgs.join(" ")}`,
      analyzeBuildOnly: `node dist/src/cli.js ${analyzeBuildOnlyArgs.join(" ")}`,
      analyzeWithElfs: `node dist/src/cli.js ${analyzeWithElfsArgs.join(" ")}`,
    },
    parsed,
    analysisBuildOnly,
    analysisWithElfs,
  });
}

const payload = {
  schemaVersion: 1,
  generator: "scripts/generate-sample-data.mjs",
  cliBinary: "dist/src/cli.js",
  note:
    "Generated by running the compiled ImageLens CLI against sample .build files in samples/ and synthetic ELF64 fixtures in samples/synthetic-elfs/. No real QNX SDP 8.0 binaries are bundled.",
  images,
};

fs.mkdirSync(path.dirname(outJsonPath), { recursive: true });
fs.writeFileSync(outJsonPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
console.log(
  `Wrote ${path.relative(rootDir, outJsonPath)} (${images.length} images, generated via dist/src/cli.js)`,
);
for (const img of images) {
  console.log(
    `  - ${img.label}: ${img.analysisBuildOnly.fileCount} files, ` +
      `${img.analysisWithElfs.edges.length} ELF edges, ` +
      `${img.analysisWithElfs.missingLibraries.length} missing lib(s), ` +
      `${img.parsed.warnings.length} parser warning(s), ` +
      `${img.analysisWithElfs.totalSize} B synthetic ELF total`,
  );
}
