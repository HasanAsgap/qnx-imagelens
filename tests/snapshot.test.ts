/**
 * snapshot.test.ts — snapshot-replay round-trip (A2, 6 Dec 2026).
 *
 * The Diff's runtime input is a JSON document (the collector's
 * `imagelens-runtime/v1` output). These tests pin that the document
 * survives a serialize/deserialize round-trip without changing any
 * verdict, that the Diff actually reads the snapshot (removing one
 * live mapping flips that library to dead), and that the Diff is
 * deterministic. The schemaVersion guard and the collector-errors
 * warning are covered in tests/diff-properties.test.ts, not repeated
 * here. The Gate 1 boot/re-boot comparison uses the bundled web data
 * (web/src/data/gate1-snapshots.json), which is the frozen Gate 1
 * measurement — see tests/gate1Data.test.ts for the headline pins.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { diffStaticVsRuntime } from "../src/diff/diff";
import type { RuntimeSnapshot } from "../src/diff/types";
import { loadGate0, IMAGE_BYTES } from "./helpers";

const dataDir = path.join(__dirname, "..", "..", "web", "src", "data");

function totalMaps(snapshot: RuntimeSnapshot): number {
  return snapshot.processes.reduce((s, p) => s + p.maps.length, 0);
}

test("snapshot: JSON round-trip is lossless", () => {
  const { runtime } = loadGate0();
  const reparsed = JSON.parse(JSON.stringify(runtime)) as RuntimeSnapshot;
  assert.deepEqual(reparsed, runtime);
  assert.equal(reparsed.schemaVersion, 1);
  assert.equal(reparsed.generatedIso, "2026-12-02T12:59:36Z");
  assert.equal(reparsed.processes.length, 19);
  assert.equal(totalMaps(reparsed), totalMaps(runtime));
  assert.equal(reparsed.errors, 0);
});

test("snapshot: round-tripped snapshot diffs identically", () => {
  const { analysis, runtime, diff } = loadGate0();
  const reparsed = JSON.parse(JSON.stringify(runtime)) as RuntimeSnapshot;
  const rediff = diffStaticVsRuntime(analysis, "gate0-like.build", reparsed, {
    imageBytes: IMAGE_BYTES,
  });
  assert.equal(rediff.savingsBytes, diff.savingsBytes);
  assert.deepEqual(
    rediff.rows.filter((r) => r.verdict === "dead").map((r) => r.path).sort(),
    diff.rows.filter((r) => r.verdict === "dead").map((r) => r.path).sort(),
  );
  assert.equal(rediff.rows.length, diff.rows.length);
  assert.equal(rediff.anomalies.length, diff.anomalies.length);
  assert.equal(rediff.savingsPct, diff.savingsPct);
});

test("snapshot: removing one live mapping flips that lib to dead", () => {
  // pci_cap-0x01.so is mapped exactly once in the fixture (pci-server).
  // Deleting that single map must flip it loaded -> dead + removable,
  // and add exactly its size to the saving — proof the Diff reads the
  // snapshot instead of a baked-in verdict.
  const { analysis, runtime, diff } = loadGate0();
  const before = diff.rows.find((r) => r.name === "pci_cap-0x01.so")!;
  assert.equal(before.verdict, "loaded");
  const stripped: RuntimeSnapshot = JSON.parse(JSON.stringify(runtime)) as RuntimeSnapshot;
  let removed = 0;
  for (const p of stripped.processes) {
    const n = p.maps.length;
    p.maps = p.maps.filter((m) => m.object !== "/proc/boot/pci_cap-0x01.so");
    removed += n - p.maps.length;
  }
  assert.equal(removed, 1, "the fixture maps pci_cap-0x01.so exactly once");
  const rediff = diffStaticVsRuntime(analysis, "gate0-like.build", stripped, {
    imageBytes: IMAGE_BYTES,
  });
  const after = rediff.rows.find((r) => r.name === "pci_cap-0x01.so")!;
  assert.equal(after.verdict, "dead");
  assert.equal(after.removable, true);
  // The saving grows by exactly the removed file's size (4,096 bytes in
  // the synthetic fixture — the real Gate 1 size is 28,216, pinned in
  // gate1Data.test.ts, not here).
  assert.equal(rediff.savingsBytes, diff.savingsBytes + after.size);
  assert.deepEqual(
    rediff.rows.filter((r) => r.verdict === "dead").map((r) => r.path).sort(),
    [...diff.rows.filter((r) => r.verdict === "dead").map((r) => r.path), "/proc/boot/pci_cap-0x01.so"].sort(),
  );
});

test("snapshot: diff is deterministic — two runs are byte-identical", () => {
  const { analysis, runtime } = loadGate0();
  const a = diffStaticVsRuntime(analysis, "gate0-like.build", runtime, {
    imageBytes: IMAGE_BYTES,
  });
  const b = diffStaticVsRuntime(analysis, "gate0-like.build", runtime, {
    imageBytes: IMAGE_BYTES,
  });
  assert.equal(JSON.stringify(b), JSON.stringify(a));
});

test("snapshot: Gate 1 boot vs re-boot have the same 19-process exe set", () => {
  const data = JSON.parse(
    fs.readFileSync(path.join(dataDir, "gate1-snapshots.json"), "utf8"),
  ) as {
    snapshots: {
      id: string;
      processes: { pid: number; exe: string }[];
      totalMaps: number;
    }[];
  };
  const boot = data.snapshots.find((s) => s.id === "gate1-boot")!;
  const reboot = data.snapshots.find((s) => s.id === "gate1-reboot")!;
  assert.equal(boot.processes.length, 19);
  assert.equal(reboot.processes.length, 19);
  assert.equal(boot.totalMaps, 1055);
  assert.equal(reboot.totalMaps, 1065);
  assert.deepEqual(
    reboot.processes.map((p) => p.exe).sort(),
    boot.processes.map((p) => p.exe).sort(),
    "same process set across the re-boot — the extra 10 maps are new mappings, not new processes",
  );
});
