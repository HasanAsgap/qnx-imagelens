import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseBuildFile } from "../src/parser/buildFile";
import type { ElfInfo } from "../src/parser/elf";
import { analyzeImage } from "../src/analyzer";
import { diffStaticVsRuntime } from "../src/diff/diff";
import type { RuntimeSnapshot } from "../src/diff/types";
import { MAP_ELF } from "../src/diff/types";
import {
  loadGate0,
  IMAGE_BYTES,
  DEAD_WEIGHT,
  COLD_BINARIES,
  MAPPED_NOT_IN_IMAGE,
} from "./helpers";

const samplesDir = path.join(__dirname, "..", "..", "samples");

test("diff: gate0-like dead weight matches ground truth exactly", () => {
  const { diff } = loadGate0();
  const dead = diff.rows.filter((r) => r.verdict === "dead").map((r) => r.name).sort();
  assert.deepEqual(dead, DEAD_WEIGHT);
  // 1,328,544 bytes of real sysroot sizes — see GROUND-TRUTH.md.
  assert.equal(diff.savingsBytes, 1328544);
  assert.ok(Math.abs(diff.savingsPct - 12.24) < 0.01, `savingsPct ${diff.savingsPct}`);
  // Every dead file is removable (no live file needs any of them).
  const removable = diff.removable.map((r) => r.name).sort();
  assert.deepEqual(removable, DEAD_WEIGHT);
  for (const row of diff.rows.filter((r) => r.verdict === "dead")) {
    assert.deepEqual(row.loadedByPids, []);
    assert.equal(row.removable, true);
  }
});

test("diff: gate0-like cold binaries are reported, never removable", () => {
  const { diff } = loadGate0();
  const cold = diff.coldBinaries.map((r) => r.name).sort();
  assert.deepEqual(cold, COLD_BINARIES);
  for (const row of diff.coldBinaries) {
    assert.equal(row.removable, false);
  }
  assert.ok(!diff.removable.some((r) => COLD_BINARIES.includes(r.name)));
});

test("diff: gate0-like disk services + kernel are mapped-but-not-in-image, never dead", () => {
  const { diff } = loadGate0();
  const mbni = diff.anomalies
    .filter((a) => a.kind === "mapped-but-not-in-image")
    .map((a) => a.subject)
    .sort();
  assert.deepEqual(mbni, MAPPED_NOT_IN_IMAGE);
  // procnto is the kernel (flags 0, empty object): it must still be
  // flagged — its exe path is a mapping even without MAP_ELF.
  const procnto = diff.anomalies.find(
    (a) => a.kind === "mapped-but-not-in-image" && a.subject === "procnto-smp-instr",
  );
  assert.ok(procnto, "kernel exe must be a mapped-but-not-in-image anomaly");
  assert.ok(procnto.detail.includes("pid(s) 1"));
  // No disk service is counted as dead weight.
  const dead = diff.rows.filter((r) => r.verdict === "dead").map((r) => r.name);
  for (const name of MAPPED_NOT_IN_IMAGE) {
    assert.ok(!dead.includes(name), `${name} must not be dead`);
  }
  // No other anomaly kinds in the clean fixture.
  assert.equal(
    diff.anomalies.filter((a) => a.kind === "declared-but-not-mapped").length,
    0,
  );
  assert.equal(
    diff.anomalies.filter((a) => a.kind === "missing-library").length,
    0,
  );
  assert.equal(diff.runtime.distinctLoadedObjects, 41);
});

test("diff: gate0-like matches expected-diff.json (independent cross-check)", () => {
  const { diff } = loadGate0();
  const expected = JSON.parse(
    fs.readFileSync(
      path.join(samplesDir, "synthetic-runtime", "expected-diff.json"),
      "utf8",
    ),
  );
  assert.deepEqual(
    diff.rows.filter((r) => r.verdict === "dead").map((r) => r.name).sort(),
    expected.deadWeight.paths,
  );
  assert.equal(diff.savingsBytes, expected.deadWeight.totalBytes);
  assert.deepEqual(
    diff.coldBinaries.map((r) => r.name).sort(),
    expected.coldBinaries,
  );
  assert.deepEqual(
    diff.anomalies
      .filter((a) => a.kind === "mapped-but-not-in-image")
      .map((a) => a.subject)
      .sort(),
    expected.anomalies.mappedButNotInImage,
  );
});

test("diff: PIE executable (ET_DYN, no SONAME) is cold, never dead", () => {
  // Gate 1 (2026-12-05): QNX ships nearly everything PIE, so e_type
  // alone cannot tell an executable from a library. The pre-fix rule
  // verdict "dead" on all 30+ unmapped PIE utilities of the real image
  // (toybox, pidin, ksh — 8.27 MB of false dead weight) and the
  // Optimizer would have deleted them. A PIE executable must be cold.
  const build = parseBuildFile(
    "[data=copy]\nlibz.so.2\nlibplain.so.1\n/bin/toybox = /bin/toybox\n",
    "t.build",
  );
  const elfByPath = new Map<string, ElfInfo>([
    // Shared lib with SONAME (the normal case).
    ["libz.so.2", { needed: [], soname: "libz.so.2", type: 3, machine: 62, is64Bit: true, isLittleEndian: true }],
    // Shared lib WITHOUT SONAME: still dead — the `.so` name marks it.
    ["libplain.so.1", { needed: [], type: 3, machine: 62, is64Bit: true, isLittleEndian: true }],
    // PIE executable: ET_DYN, no SONAME, no `.so` name — must be cold.
    ["/bin/toybox", { needed: ["libz.so.2"], type: 3, machine: 62, is64Bit: true, isLittleEndian: true }],
  ]);
  const sizes = new Map<string, number>([
    ["libz.so.2", 1000],
    ["libplain.so.1", 2000],
    ["/bin/toybox", 3000],
  ]);
  const analysis = analyzeImage({ build, elfByPath, sizes });
  const runtime: RuntimeSnapshot = {
    schemaVersion: 1,
    generator: "test",
    target: "qnx8.0-x86_64-qemu",
    generatedUnix: 0,
    generatedIso: "2026-12-05T00:00:00Z",
    synthetic: true,
    errors: 0,
    processes: [],
  };
  const diff = diffStaticVsRuntime(analysis, "t.build", runtime);
  assert.equal(
    diff.rows.find((r) => r.name === "toybox")!.verdict, "cold",
    "PIE executable must be cold, never dead",
  );
  assert.equal(
    diff.rows.find((r) => r.name === "libz.so.2")!.verdict, "dead",
    "SONAME lib never mapped must be dead",
  );
  assert.equal(
    diff.rows.find((r) => r.name === "libplain.so.1")!.verdict, "dead",
    "soname-less .so never mapped must be dead (name marks it a lib)",
  );
  assert.ok(!diff.removable.some((r) => r.name === "toybox"));
  assert.equal(diff.savingsBytes, 3000, "only the two dead libs count");
});

test("diff: versioned SONAME maps to the short-named image file (live driver, never dead)", () => {
  // Gate 1 run 4 (2026-12-05): the kernel reports a loaded library by
  // its DT_SONAME, which on QNX is versioned (pci_hw-Intel_x86.so.3.1)
  // while the image file carries the short name (pci_hw-Intel_x86.so).
  // Basename-only matching verdict "dead" on 5 LIVE PCI drivers and
  // the optimizer removed them — the re-boot then failed at PCI
  // Services (no /dev/pci, no disk, no filesystems). A library loaded
  // under its SONAME is LOADED; the versioned name is not an anomaly.
  // The /dev/zero pseudo-object (MAP_ANON, every process) is skipped.
  const build = parseBuildFile(
    "[data=copy]\nlib/dll/pci/pci_hw-Intel_x86.so\nlib/dll/pci/pci_cap-0x01.so\n",
    "t.build",
  );
  const elfByPath = new Map<string, ElfInfo>([
    ["lib/dll/pci/pci_hw-Intel_x86.so", { needed: [], soname: "pci_hw-Intel_x86.so.3.1", type: 3, machine: 62, is64Bit: true, isLittleEndian: true }],
    ["lib/dll/pci/pci_cap-0x01.so", { needed: [], soname: "pci_cap-0x01.so.3.0", type: 3, machine: 62, is64Bit: true, isLittleEndian: true }],
  ]);
  const sizes = new Map<string, number>([
    ["lib/dll/pci/pci_hw-Intel_x86.so", 133032],
    ["lib/dll/pci/pci_cap-0x01.so", 28216],
  ]);
  const analysis = analyzeImage({ build, elfByPath, sizes });
  const runtime: RuntimeSnapshot = {
    schemaVersion: 1,
    generator: "test",
    target: "qnx8.0-x86_64-qemu",
    generatedUnix: 0,
    generatedIso: "2026-12-05T00:00:00Z",
    synthetic: true,
    errors: 0,
    processes: [
      {
        pid: 28676,
        parent: 1,
        exe: "/proc/boot/pci-server",
        threads: 1,
        privateMemBytes: 0,
        startTimeNs: 0,
        maps: [
          { vaddr: 0x1000, size: 4096, flags: MAP_ELF, object: "/proc/boot/pci_hw-Intel_x86.so.3.1" },
          { vaddr: 0x2000, size: 4096, flags: MAP_ELF, object: "/dev/zero" },
        ],
      },
    ],
  };
  const diff = diffStaticVsRuntime(analysis, "t.build", runtime);
  assert.equal(
    diff.rows.find((r) => r.name === "pci_hw-Intel_x86.so")!.verdict, "loaded",
    "library loaded under its versioned SONAME is loaded, never dead",
  );
  assert.equal(
    diff.rows.find((r) => r.name === "pci_cap-0x01.so")!.verdict, "dead",
    "versioned SONAME never mapped anywhere is still dead (no over-correction)",
  );
  assert.ok(
    !diff.anomalies.some((a) => a.subject.includes("pci_hw-Intel_x86.so.3.1")),
    "the versioned SONAME must not appear as mapped-but-not-in-image",
  );
  assert.ok(
    !diff.anomalies.some((a) => a.subject === "zero"),
    "/dev/zero must never appear as an anomaly",
  );
  assert.equal(diff.savingsBytes, 28216, "only the truly dead lib counts");
});

test("diff: declared-but-not-mapped fires and keeps the lib (stale-snapshot guard)", () => {
  // A live executable DT_NEEDEDs a lib no process mapped: the lib is
  // dead by verdict, but the snapshot may be stale — it must be KEPT
  // (not removable) and flagged as an anomaly.
  const build = parseBuildFile(
    "[data=copy]\nlibc.so.3\nlibx.so.1\n/bin/app = /bin/app\n",
    "t.build",
  );
  const elfByPath = new Map<string, ElfInfo>([
    ["libc.so.3", { needed: [], type: 3, machine: 62, is64Bit: true, isLittleEndian: true }],
    ["libx.so.1", { needed: ["libc.so.3"], type: 3, machine: 62, is64Bit: true, isLittleEndian: true }],
    ["/bin/app", { needed: ["libc.so.3", "libx.so.1"], type: 2, machine: 62, is64Bit: true, isLittleEndian: true }],
  ]);
  const sizes = new Map<string, number>([
    ["libc.so.3", 1000],
    ["libx.so.1", 2000],
    ["/bin/app", 3000],
  ]);
  const analysis = analyzeImage({ build, elfByPath, sizes });
  const runtime: RuntimeSnapshot = {
    schemaVersion: 1,
    generator: "test",
    target: "qnx8.0-x86_64-qemu",
    generatedUnix: 0,
    generatedIso: "2026-12-05T00:00:00Z",
    synthetic: true,
    errors: 0,
    processes: [
      {
        pid: 1, parent: 0, exe: "/bin/app", threads: 1,
        privateMemBytes: 0, startTimeNs: 0,
        maps: [
          { vaddr: 0x400000, size: 3000, flags: 0x20, object: "/bin/app" },
          { vaddr: 0x500000, size: 1000, flags: 0x20, object: "/proc/boot/libc.so.3" },
        ],
      },
    ],
  };
  const diff = diffStaticVsRuntime(analysis, "t.build", runtime);
  const libx = diff.rows.find((r) => r.name === "libx.so.1")!;
  assert.equal(libx.verdict, "dead");
  assert.equal(libx.removable, false, "live app needs libx — must be kept");
  const anomaly = diff.anomalies.find(
    (a) => a.kind === "declared-but-not-mapped" && a.subject === "libx.so.1",
  );
  assert.ok(anomaly, "expected declared-but-not-mapped anomaly for libx.so.1");
  assert.ok(
    diff.warnings.some((w) => w.includes("snapshot may be stale")),
    "expected stale-snapshot warning",
  );
  assert.equal(diff.savingsBytes, 0, "nothing removable when the only dead lib is kept");
});
