import { test } from "node:test";
import * as assert from "node:assert/strict";
import { diffStaticVsRuntime } from "../src/diff/diff";
import type { RuntimeSnapshot } from "../src/diff/types";
import { loadGate0, IMAGE_BYTES } from "./helpers";

const { analysis, runtime } = loadGate0();
const diff = diffStaticVsRuntime(analysis, "gate0-like.build", runtime, {
  imageBytes: IMAGE_BYTES,
});

test("diff-properties: every dead file is an ET_DYN shared object", () => {
  const nodeByPath = new Map(analysis.nodes.map((n) => [n.path, n]));
  assert.ok(diff.deadWeight.length > 0);
  for (const row of diff.deadWeight) {
    const node = nodeByPath.get(row.path);
    assert.equal(node?.elf?.type, 3, `${row.path}: dead but not ET_DYN`);
  }
});

test("diff-properties: savings never exceed the image size", () => {
  assert.ok(diff.savingsBytes <= IMAGE_BYTES);
  assert.ok(diff.savingsBytes >= 0);
  assert.ok(diff.savingsPct >= 0 && diff.savingsPct <= 100);
  assert.equal(diff.savingsBytes, 1328544);
});

test("diff-properties: rows cover every analysis node exactly once", () => {
  assert.equal(diff.rows.length, analysis.nodes.length);
  const paths = diff.rows.map((r) => r.path);
  assert.equal(new Set(paths).size, paths.length);
  const nodePaths = new Set(analysis.nodes.map((n) => n.path));
  for (const p of paths) assert.ok(nodePaths.has(p));
});

test("diff-properties: removable is a subset of dead", () => {
  assert.ok(diff.removable.length > 0);
  for (const r of diff.removable) {
    assert.equal(r.verdict, "dead", `${r.path}: removable but not dead`);
  }
  assert.deepEqual(
    diff.removable.map((r) => r.path).sort(),
    diff.deadWeight.map((r) => r.path).sort(),
  );
});

test("diff-properties: empty runtime makes every ET_DYN dead and every ET_EXEC cold", () => {
  const empty: RuntimeSnapshot = { ...runtime, processes: [] };
  const d = diffStaticVsRuntime(analysis, "gate0-like.build", empty, {
    imageBytes: IMAGE_BYTES,
  });
  const dynCount = analysis.nodes.filter(
    (n) => n.elf?.type === 3 && n.kind !== "link",
  ).length;
  const execCount = analysis.nodes.filter(
    (n) => n.elf?.type === 2 && n.kind !== "link",
  ).length;
  assert.equal(d.deadWeight.length, dynCount);
  assert.equal(d.coldBinaries.length, execCount);
  assert.equal(d.removable.length, d.deadWeight.length);
  const deadSum = d.deadWeight.reduce((s, r) => s + r.size, 0);
  assert.equal(d.savingsBytes, deadSum);
  assert.equal(d.anomalies.length, 0);
});

test("diff-properties: unsupported snapshot schemaVersion throws", () => {
  const bad = { ...runtime, schemaVersion: 2 } as unknown as RuntimeSnapshot;
  assert.throws(
    () => diffStaticVsRuntime(analysis, "gate0-like.build", bad),
    /unsupported runtime snapshot schemaVersion 2/,
  );
});

test("diff-properties: collector errors produce a stale-snapshot warning", () => {
  const errs: RuntimeSnapshot = { ...runtime, errors: 3 };
  const d = diffStaticVsRuntime(analysis, "gate0-like.build", errs, {
    imageBytes: IMAGE_BYTES,
  });
  assert.ok(d.warnings.some((w) => /collector skipped 3 process/.test(w)));
});

test("diff-properties: cold binaries are never removable", () => {
  assert.ok(diff.coldBinaries.length > 0);
  for (const row of diff.coldBinaries) {
    assert.equal(row.verdict, "cold");
    assert.equal(row.removable, false, `${row.path}: cold but removable`);
  }
});

test("diff-properties: loaded files are never removable", () => {
  const loaded = diff.rows.filter((r) => r.verdict === "loaded");
  assert.ok(loaded.length > 0);
  for (const row of loaded) {
    assert.equal(row.removable, false, `${row.path}: loaded but removable`);
  }
});
