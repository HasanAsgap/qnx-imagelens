/**
 * merge.test.ts — multi-snapshot merge (src/diff/merge.ts).
 *
 * The merge is the soundness fix for single-snapshot diffs: a library
 * is dead only when no process mapped it in ANY snapshot. These tests
 * prove the union semantics end-to-end through diffStaticVsRuntime on
 * the gate0-like fixture (designed dead set: 12 libs, DEAD_WEIGHT).
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { diffStaticVsRuntime } from "../src/diff/diff";
import { mergeRuntimeSnapshots, MERGE_GENERATOR } from "../src/diff/merge";
import { MAP_ELF, type RuntimeSnapshot } from "../src/diff/types";
import { loadGate0, DEAD_WEIGHT, IMAGE_BYTES } from "./helpers";

/** Deep copy of a snapshot with one extra process mapping `libs`. */
function withExtraProcess(
  base: RuntimeSnapshot,
  pid: number,
  libs: string[],
  duplicateFirstMap = false,
): RuntimeSnapshot {
  const copy = JSON.parse(JSON.stringify(base)) as RuntimeSnapshot;
  const maps = libs.map((lib, i) => ({
    vaddr: 0x500000 + i * 0x10000,
    size: 4096,
    flags: MAP_ELF,
    object: `/proc/boot/${lib}`,
  }));
  if (duplicateFirstMap && maps.length > 0) maps.push({ ...maps[0] });
  copy.processes.push({
    pid,
    parent: 1,
    exe: "/proc/boot/slogger2",
    threads: 1,
    privateMemBytes: 0,
    startTimeNs: 0,
    maps,
  });
  return copy;
}

const deadNames = (d: ReturnType<typeof diffStaticVsRuntime>) =>
  d.deadWeight.map((r) => r.name).sort();

test("merge: libs loaded in only one snapshot are loaded in the union, dead set shrinks", () => {
  const { analysis, runtime } = loadGate0();
  assert.deepEqual(deadNames(diffStaticVsRuntime(analysis, "gate0-like.build", runtime, { imageBytes: IMAGE_BYTES })), DEAD_WEIGHT);

  // Second snapshot: same boot, plus a late process that dlopen'd two
  // of the designed-dead libs (libz.so.2, libjail.so.1). Its first map
  // is listed twice on purpose — the merge must dedup it.
  const second = withExtraProcess(runtime, 900001, ["libz.so.2", "libjail.so.1"], true);
  const merged = mergeRuntimeSnapshots([runtime, second]);

  // Union: 19 + 20 processes; the duplicated map collapses to one.
  assert.equal(merged.processes.length, 39);
  assert.equal(merged.processes.at(-1)!.maps.length, 2);
  assert.equal(merged.generator, MERGE_GENERATOR);

  const diff = diffStaticVsRuntime(analysis, "gate0-like.build", merged, { imageBytes: IMAGE_BYTES });
  const dead = deadNames(diff);
  assert.equal(dead.length, DEAD_WEIGHT.length - 2);
  assert.ok(!dead.includes("libz.so.2"));
  assert.ok(!dead.includes("libjail.so.1"));
  for (const name of ["libz.so.2", "libjail.so.1"]) {
    const row = diff.rows.find((r) => r.name === name)!;
    assert.equal(row.verdict, "loaded");
    assert.deepEqual(row.loadedByPids, [900001]);
  }
});

test("merge: a lib loaded in both snapshots stays loaded exactly once", () => {
  const { analysis, runtime } = loadGate0();
  const first = withExtraProcess(runtime, 900001, ["libz.so.2"]);
  const second = withExtraProcess(runtime, 900002, ["libz.so.2"]);
  const merged = mergeRuntimeSnapshots([first, second]);
  const diff = diffStaticVsRuntime(analysis, "gate0-like.build", merged, { imageBytes: IMAGE_BYTES });

  const rows = diff.rows.filter((r) => r.name === "libz.so.2");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].verdict, "loaded");
  // Both pids recorded, one row — the lib is not counted twice.
  assert.deepEqual(rows[0].loadedByPids, [900001, 900002]);
  assert.ok(!deadNames(diff).includes("libz.so.2"));
});

test("merge: identical snapshots keep the dead set (A13 correction regression)", () => {
  const { analysis, runtime } = loadGate0();
  // Merging a snapshot with an identical copy must not change the dead
  // set: both map the same objects, so the union is the same set.
  // (A12 wrongly reported 16 for the 9-lib + second-image merge; the
  // A13 CLI re-run gives 11 — the same 11 as each snapshot alone.)
  const merged = mergeRuntimeSnapshots([runtime, JSON.parse(JSON.stringify(runtime)) as RuntimeSnapshot]);
  const diff = diffStaticVsRuntime(analysis, "gate0-like.build", merged, { imageBytes: IMAGE_BYTES });
  assert.deepEqual(deadNames(diff), DEAD_WEIGHT);
  assert.equal(diff.deadWeight.length, 12);
});

test("merge: idle boot vs boot + slog2info saves libslog2parse.so.1 (A13 two-workload proof)", () => {
  const { analysis, runtime } = loadGate0();
  // Model the A13 live pair at the fixture level. In the gate0 fixture
  // pid 16387 (slogger2) maps libslog2parse.so.1, so strip that one map
  // to model workload A — the idle boot, where the cold slog2info
  // utility never ran and libslog2parse.so.1 is dead. Workload B is the
  // unmodified runtime (the lib is mapped). The merged union must
  // rescue exactly that one library.
  const stripLib = (snap: RuntimeSnapshot, lib: string): RuntimeSnapshot => {
    const copy = JSON.parse(JSON.stringify(snap)) as RuntimeSnapshot;
    for (const p of copy.processes) p.maps = p.maps.filter((m) => !m.object.endsWith(`/${lib}`));
    return copy;
  };
  const idle = stripLib(runtime, "libslog2parse.so.1");
  const idleDiff = diffStaticVsRuntime(analysis, "gate0-like.build", idle, { imageBytes: IMAGE_BYTES });
  assert.ok(deadNames(idleDiff).includes("libslog2parse.so.1"));
  assert.equal(idleDiff.deadWeight.length, DEAD_WEIGHT.length + 1);

  const merged = mergeRuntimeSnapshots([idle, runtime]);
  const diff = diffStaticVsRuntime(analysis, "gate0-like.build", merged, { imageBytes: IMAGE_BYTES });
  const dead = deadNames(diff);
  assert.deepEqual(dead, DEAD_WEIGHT);
  assert.ok(!dead.includes("libslog2parse.so.1"));
  const row = diff.rows.find((r) => r.name === "libslog2parse.so.1")!;
  assert.equal(row.verdict, "loaded");
  assert.deepEqual(row.loadedByPids, [16387]);
});

test("merge: schemaVersion other than 1 throws", () => {
  const { runtime } = loadGate0();
  const bad = JSON.parse(JSON.stringify(runtime)) as RuntimeSnapshot;
  (bad as { schemaVersion: number }).schemaVersion = 2;
  assert.throws(() => mergeRuntimeSnapshots([runtime, bad]), /schemaVersion 2/);
  assert.throws(() => mergeRuntimeSnapshots([bad]), /schemaVersion 2/);
  assert.throws(() => mergeRuntimeSnapshots([]), /at least one snapshot/);
});

test("merge: synthetic flag, errors and newest timestamp propagate", () => {
  const { runtime } = loadGate0();
  const older = JSON.parse(JSON.stringify(runtime)) as RuntimeSnapshot;
  older.generatedUnix = runtime.generatedUnix - 3600;
  older.generatedIso = "2026-12-02T11:59:36Z";
  older.errors = 2;
  const newer = JSON.parse(JSON.stringify(runtime)) as RuntimeSnapshot;
  newer.errors = 3;

  // All synthetic -> synthetic; timestamp of the newest input wins.
  const allSynthetic = mergeRuntimeSnapshots([older, newer]);
  assert.equal(allSynthetic.synthetic, true);
  assert.equal(allSynthetic.errors, 5);
  assert.equal(allSynthetic.generatedUnix, newer.generatedUnix);
  assert.equal(allSynthetic.generatedIso, newer.generatedIso);
  assert.equal(allSynthetic.target, runtime.target);

  // One real (non-synthetic) input -> merged is real.
  const real = JSON.parse(JSON.stringify(runtime)) as RuntimeSnapshot;
  real.synthetic = false;
  assert.equal(mergeRuntimeSnapshots([runtime, real]).synthetic, false);
  assert.equal(mergeRuntimeSnapshots([real, runtime]).synthetic, false);
});
