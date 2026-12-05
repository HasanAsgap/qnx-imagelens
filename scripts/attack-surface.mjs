#!/usr/bin/env node
/**
 * attack-surface.mjs — quantify the attack surface removed by ImageLens.
 *
 * Measures, from the REAL QNX SDP sysroot, how many exported dynamic
 * symbols disappear when the 12 dead shared objects (the designed
 * gate0-like dead set) are removed from the image — plus the same count
 * for every ELF in the image, as the denominator.
 *
 * METHOD: `readelf --dyn-syms -W <file>`; count symbols with Bind
 * GLOBAL or WEAK and Ndx != UND (defined, exported), grouped by Type
 * (FUNC / OBJECT / NOTYPE / other). One exported symbol = one callable
 * entry point (or exported datum) an attacker could reach.
 *
 * PROVENANCE — read the labels, they matter:
 * - The DEAD SET (which 12 libs) is DESIGNED (synthetic role map in
 *   scripts/generate-synthetic-runtime.mjs). It is NOT a live
 *   measurement; the real dead set comes from Gate 1 (10 Dec).
 * - The SYMBOL COUNTS are MEASURED from the real SDP sysroot files
 *   (~/qnx800/target/qnx/x86_64) with GNU readelf. Same files whose
 *   sizes the gate0-like fixture models (cross-checked below).
 * - The DENOMINATOR (all image ELFs) is measured the same way, from
 *   the file list of samples/gate0-like.build.
 *
 * Run: `node scripts/attack-surface.mjs [--sysroot DIR] [--out FILE]`
 * Requires: `npm run build` first (uses the compiled .build parser
 * from dist/) and the QNX SDP sysroot on this host. The committed
 * JSON (samples/synthetic-runtime/attack-surface.json) is the
 * reproducible artifact — tests assert its internal consistency
 * WITHOUT needing the sysroot or readelf, so `npm test` stays green
 * on a fresh clone.
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const require = createRequire(import.meta.url);

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i !== -1 && args[i + 1] ? args[i + 1] : def;
};
const sysroot = opt(
  "--sysroot",
  path.join(process.env.HOME ?? "~", "qnx800", "target", "qnx", "x86_64"),
);
const outPath = opt(
  "--out",
  path.join(root, "samples", "synthetic-runtime", "attack-surface.json"),
);
const readelfBin = opt("--readelf", "readelf");
// Gate 1 real-measurement mode: --dead-file <diff-real.json> reads the
// REMOVABLE set from a live Diff result instead of the synthetic
// expected-diff.json, and --build <ifs.build> uses the real buildfile
// as the denominator source. Default (no flags) keeps the synthetic
// M4 behavior exactly, so tests on attack-surface.json stay green.
const deadFile = opt("--dead-file", "");
const buildFileOpt = opt("--build", "");

/** Role of each dead lib, with the on-disk evidence for the label. */
const ROLES = {
  "fs-dos.so": {
    role: "filesystem-format parser (DOS/FAT)",
    evidence:
      "exported dos_lookup_codepage, dos_locale_to_utf, dos_utf_to_locale (FAT codepage / on-disk format handling)",
  },
  "fs-qtd.so": {
    role: "filesystem-format parser (QTD)",
    evidence:
      "exported qtd_verify_superblock, qtd_read_raw, qtd_vfs_io_read (superblock verification + raw on-disk reads)",
  },
  "libz.so.2": {
    role: "decompression parser (zlib inflate/deflate)",
    evidence:
      "exported deflateInit_, deflate, inflateInit_, inflate (untrusted-input decompression)",
  },
  "qcrypto-openssl-3.so": {
    role: "crypto provider (OpenSSL)",
    evidence:
      "exported OpenSSL_init_crypto, openssl_register_aes_ciphers, openssl_register_digests",
  },
  "libqcrypto.so.1.0": {
    role: "crypto provider (QNX qcrypto)",
    evidence:
      "exported qcrypto_* entry points (QNX crypto service library)",
  },
  "libsecpol.so.1": {
    role: "security-policy enforcement",
    evidence: "security policy library (secpol = security policy)",
  },
  "libjail.so.1": {
    role: "sandbox/jail enforcement",
    evidence: "jail library (process sandboxing)",
  },
  "libqh.so.1": { role: "general-purpose library", evidence: "" },
  "libjson.so.1": { role: "general-purpose library (JSON parsing)", evidence: "" },
  // Gate 1 real dead set (2026-12-05): PCI capability/hardware modules.
  // Loaded by pci-server only under their versioned SONAMEs; the
  // unversioned buildfile entries are never mapped (see diff rule 1).
  "pci_cap-0x01.so": { role: "general-purpose library (PCI capability module)", evidence: "pci-server capability module, never mapped" },
  "pci_cap-0x05.so": { role: "general-purpose library (PCI capability module)", evidence: "pci-server capability module, never mapped" },
  "pci_cap-0x10.so": { role: "general-purpose library (PCI capability module)", evidence: "pci-server capability module, never mapped" },
  "pci_strings.so": { role: "general-purpose library (PCI strings)", evidence: "pci-server strings table, never mapped" },
  "libpci_hw_common.so.3.0": { role: "general-purpose library (PCI hardware common)", evidence: "PCI hardware common library, never mapped" },
  "libregex.so.1": { role: "general-purpose library (regex)", evidence: "" },
  "libfsnotify.so.1": {
    role: "general-purpose library (filesystem notifications)",
    evidence: "",
  },
  "libgcc_s.so.1": {
    role: "general-purpose library (GCC runtime)",
    evidence: "",
  },
};

function readelfVersion() {
  try {
    return execFileSync(readelfBin, ["--version"], { encoding: "utf8" })
      .split("\n")[0]
      .trim();
  } catch {
    return "unknown";
  }
}

/** Count exported DEFINED GLOBAL/WEAK dynamic symbols, grouped by Type. */
function countExportedSymbols(file) {
  const out = execFileSync(readelfBin, ["--dyn-syms", "-W", file], {
    encoding: "utf8",
  });
  const counts = { func: 0, object: 0, notype: 0, other: 0, total: 0 };
  for (const line of out.split("\n")) {
    const m = line.match(/^\s*\d+:\s+[0-9a-f]+\s+\d+\s+(\S+)\s+(GLOBAL|WEAK)\s+\S+\s+(\S+)\s/);
    if (!m) continue;
    const [, type, , ndx] = m;
    if (ndx === "UND") continue; // undefined (imported) — not exported
    if (type === "FUNC") counts.func++;
    else if (type === "OBJECT") counts.object++;
    else if (type === "NOTYPE") counts.notype++;
    else counts.other++;
    counts.total++;
  }
  return counts;
}

function isElf(file) {
  const fd = fs.openSync(file, "r");
  const buf = Buffer.alloc(4);
  fs.readSync(fd, buf, 0, 4, 0);
  fs.closeSync(fd);
  return buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46;
}

/** Walk the sysroot once: basename -> full paths. */
function indexSysroot(dir) {
  const map = new Map();
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name === "node_modules") continue;
        walk(full);
      } else if (e.isFile() || e.isSymbolicLink()) {
        // Symlinked library names (e.g. pci_cap-0x01.so -> *.so.3.0)
        // must be indexed too: the Diff reports the buildfile name,
        // and the sysroot carries it only as a symlink. statSync
        // follows the link; a dangling link is skipped, not fatal.
        try {
          if (!fs.statSync(full).isFile()) continue;
        } catch {
          continue;
        }
        const list = map.get(e.name) ?? [];
        list.push(full);
        map.set(e.name, list);
      }
    }
  };
  walk(dir);
  return map;
}

function addCounts(a, b) {
  return {
    func: a.func + b.func,
    object: a.object + b.object,
    notype: a.notype + b.notype,
    other: a.other + b.other,
    total: a.total + b.total,
  };
}
const ZERO = { func: 0, object: 0, notype: 0, other: 0, total: 0 };

function main() {
  if (!fs.existsSync(sysroot)) {
    console.error(`sysroot not found: ${sysroot} (pass --sysroot DIR)`);
    process.exit(1);
  }
  const distParser = path.join(root, "dist", "src", "parser", "buildFile.js");
  if (!fs.existsSync(distParser)) {
    console.error("dist/ not built — run `npm run build` first");
    process.exit(1);
  }
  const { parseBuildFile } = require(distParser);

  const expected = deadFile
    ? JSON.parse(fs.readFileSync(deadFile, "utf8"))
    : JSON.parse(
        fs.readFileSync(
          path.join(root, "samples", "synthetic-runtime", "expected-diff.json"),
          "utf8",
        ),
      );
  // Synthetic mode: dead set = designed fixture (expected-diff.json).
  // Gate 1 mode: dead set = the live Diff's removable rows.
  const deadNames = deadFile
    ? [...expected.removable.map((r) => r.name)].sort()
    : [...expected.deadWeight.paths].sort();
  const imageBytes = deadFile
    ? (expected.image?.imageBytes ?? expected.imageBytes)
    : expected.imageBytes;
  const buildFilePath = buildFileOpt
    ? buildFileOpt
    : deadFile
      ? (expected.image?.buildFile ?? "")
      : path.join(root, "samples", "gate0-like.build");
  const fixtureElfDir = path.join(root, "samples", "synthetic-elfs", "gate0-like");

  const buildText = fs.readFileSync(buildFilePath, "utf8");
  const build = parseBuildFile(buildText, path.basename(buildFilePath));
  const fileEntries = build.entries.filter((e) => e.kind === "file");

  const index = indexSysroot(sysroot);
  const findInSysroot = (name) => {
    const hits = index.get(name) ?? [];
    // Prefer the canonical lib dirs; any hit is the same file content.
    const pref = ["lib/dll/", "lib/", "usr/lib/", "bin/", "sbin/", "usr/bin/"];
    hits.sort((a, b) => {
      const ra = pref.findIndex((p) => a.includes(p));
      const rb = pref.findIndex((p) => b.includes(p));
      return (ra === -1 ? 99 : ra) - (rb === -1 ? 99 : rb);
    });
    return hits[0];
  };

  // ---- dead libs: measured counts + size cross-check vs fixture ----
  const deadLibs = [];
  for (const name of deadNames) {
    const sysPath = findInSysroot(name);
    if (!sysPath) throw new Error(`dead lib not found in sysroot: ${name}`);
    const sizeBytes = fs.statSync(sysPath).size;
    const fixturePath = path.join(fixtureElfDir, name);
    const fixtureSizeBytes = fs.existsSync(fixturePath)
      ? fs.statSync(fixturePath).size
      : null;
    const exported = countExportedSymbols(sysPath);
    deadLibs.push({
      name,
      sysrootPath: path.relative(sysroot, sysPath),
      sizeBytes,
      fixtureSizeBytes,
      sizeMatchesFixture: fixtureSizeBytes === sizeBytes,
      exported,
      role: ROLES[name]?.role ?? "general-purpose library",
      roleEvidence: ROLES[name]?.evidence ?? "",
    });
  }

  // ---- denominator: every ELF file entry in the image ----
  const denomLibs = [];
  const notFoundOrNonElf = [];
  for (const e of fileEntries) {
    const name = e.target.split("/").pop();
    const sysPath = findInSysroot(name);
    if (!sysPath) {
      notFoundOrNonElf.push({ name, reason: "not in sysroot" });
      continue;
    }
    if (!isElf(sysPath)) {
      notFoundOrNonElf.push({ name, reason: "not an ELF file" });
      continue;
    }
    denomLibs.push({ name, path: sysPath, exported: countExportedSymbols(sysPath) });
  }

  const sum = (rows) => rows.reduce((a, r) => addCounts(a, r.exported), { ...ZERO });
  const removed = sum(deadLibs);
  const imageTotal = sum(denomLibs);
  const group = (pred) => sum(deadLibs.filter((d) => pred(d)));
  const parsers = group((d) => d.role.includes("parser"));
  const crypto = group((d) => d.role.includes("crypto"));
  const security = group(
    (d) => d.role.includes("security-policy") || d.role.includes("sandbox"),
  );
  const general = group((d) => d.role.startsWith("general-purpose"));

  const removedBytes = deadLibs.reduce((s, d) => s + d.sizeBytes, 0);
  const result = {
    schemaVersion: 1,
    generator: "imagelens-attack-surface 0.1.0",
    generatedAtIso: new Date().toISOString(),
    synthetic: !deadFile,
    provenance: {
      deadSet: deadFile
        ? `MEASURED (Gate 1, live QEMU snapshot + Diff, ${deadFile}): the ${deadNames.length} removable libs from the real Diff result — NOT a designed fixture.`
        : "DESIGNED (synthetic role map, scripts/generate-synthetic-runtime.mjs): which 12 libs are dead is a designed fixture, NOT a live measurement. The real dead set comes from Gate 1 (10 Dec).",
      symbolCounts:
        "MEASURED from the real QNX SDP sysroot files with GNU readelf (same files whose sizes the gate0-like fixture models).",
      sysroot,
      readelf: readelfVersion(),
      buildFile: deadFile
        ? path.relative(root, buildFilePath)
        : "samples/gate0-like.build",
      expectedDiff: deadFile
        ? path.relative(root, deadFile)
        : "samples/synthetic-runtime/expected-diff.json",
    },
    method:
      "readelf --dyn-syms -W; count symbols with Bind GLOBAL or WEAK and Ndx != UND (defined, exported), grouped by Type (FUNC/OBJECT/NOTYPE/other). One exported symbol = one callable entry point or exported datum an attacker could reach.",
    imageBytes,
    deadLibs,
    totals: {
      removed,
      parsers,
      crypto,
      security,
      general,
    },
    denominator: {
      imageFileEntries: fileEntries.length,
      imageElfFilesFoundInSysroot: denomLibs.length,
      notFoundOrNonElf,
      totalExported: imageTotal,
    },
    headline: {
      removedExportedSymbols: removed.total,
      imageExportedSymbols: imageTotal.total,
      removedPctOfImageExported:
        imageTotal.total > 0
          ? +((removed.total / imageTotal.total) * 100).toFixed(1)
          : 0,
      removedParserSymbols: parsers.total,
      removedFiles: deadLibs.length,
      removedBytes,
      removedBytesPctOfImage:
        +((removedBytes / imageBytes) * 100).toFixed(2),
    },
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2) + "\n");
  console.log(`wrote ${outPath}`);
  console.log(
    `removed ${removed.total} exported symbols ` +
      `(${removed.func} FUNC, ${removed.object} OBJECT, ${removed.notype} NOTYPE, ${removed.other} other) ` +
      `in ${deadLibs.length} libs, ${removedBytes} bytes`,
  );
  console.log(
    `denominator: ${imageTotal.total} exported symbols in ${denomLibs.length} image ELFs ` +
      `(${notFoundOrNonElf.length} entries not found / non-ELF)`,
  );
  console.log(
    `headline: ${result.headline.removedExportedSymbols} of ${result.headline.imageExportedSymbols} ` +
      `(${result.headline.removedPctOfImageExported}%) exported symbols removed; ` +
      `parsers ${parsers.total}, crypto ${crypto.total}, security ${security.total}`,
  );
}

main();
