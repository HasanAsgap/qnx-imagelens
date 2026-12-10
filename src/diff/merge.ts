/**
 * Multi-snapshot merge — union of several runtime snapshots into one.
 *
 * A single snapshot can only prove a library was never mapped *at that
 * moment*; a library counts as dead only when no process mapped it in
 * ANY snapshot. Merging first, then diffing, is exactly that union:
 * the merged snapshot keeps every process of every input, so `diff.ts`
 * (unchanged) verdicts "loaded" on a library mapped in any snapshot
 * and "dead" only on one mapped in none of them.
 *
 * Processes are concatenated, never merged by pid: pids are reused
 * across boots, and the Diff keys `loadedBy` by basename -> set of
 * pids, so a duplicated pid is harmless. Identical maps inside one
 * process are deduplicated (same pid, exe, vaddr, size, object,
 * flags) so a re-collected process does not inflate the map list.
 */

import type { RuntimeMap, RuntimeProcess, RuntimeSnapshot } from "./types";

/** Generator string stamped on every merged snapshot. */
export const MERGE_GENERATOR = "imagelens-merge 0.1.0";

function dedupMaps(proc: RuntimeProcess): RuntimeMap[] {
  const seen = new Set<string>();
  const out: RuntimeMap[] = [];
  for (const m of proc.maps) {
    // Keyed by the full identity the spec names; pid/exe are constant
    // within one process, so they need no separate slot in the key.
    const key = `${m.vaddr}|${m.size}|${m.object}|${m.flags}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out;
}

/**
 * Merge several `imagelens-runtime/v1` snapshots into one union snapshot.
 *
 * - Throws when any input has `schemaVersion !== 1`, or when given no
 *   snapshots at all.
 * - `generatedIso` / `generatedUnix` come from the newest input.
 * - `synthetic` is true only when EVERY input is synthetic.
 * - `errors` is the sum of the inputs' collector skips.
 * - `generator` is `"imagelens-merge 0.1.0"`.
 * - `target` is the first snapshot's target; a differing target in a
 *   later snapshot warns (the union may still be meaningful — e.g. the
 *   same image booted on two targets — but the caller should know).
 */
export function mergeRuntimeSnapshots(
  snapshots: RuntimeSnapshot[],
): RuntimeSnapshot {
  if (snapshots.length === 0) {
    throw new Error("mergeRuntimeSnapshots: need at least one snapshot");
  }
  for (const s of snapshots) {
    if (s.schemaVersion !== 1) {
      throw new Error(
        `unsupported runtime snapshot schemaVersion ${s.schemaVersion} (want 1)`,
      );
    }
  }

  const first = snapshots[0];
  for (const s of snapshots.slice(1)) {
    if (s.target !== first.target) {
      console.warn(
        `imagelens-merge: target differs between snapshots ` +
          `('${first.target}' vs '${s.target}') — merging anyway`,
      );
    }
  }

  // Newest snapshot wins the timestamp (later input wins a tie, so the
  // order of --runtime flags is the tie-breaker).
  let newest = first;
  for (const s of snapshots.slice(1)) {
    if (s.generatedUnix >= newest.generatedUnix) newest = s;
  }

  const processes: RuntimeProcess[] = [];
  for (const s of snapshots) {
    for (const proc of s.processes) {
      processes.push({ ...proc, maps: dedupMaps(proc) });
    }
  }

  return {
    schemaVersion: 1,
    generator: MERGE_GENERATOR,
    target: first.target,
    generatedUnix: newest.generatedUnix,
    generatedIso: newest.generatedIso,
    synthetic: snapshots.every((s) => s.synthetic),
    errors: snapshots.reduce((sum, s) => sum + (s.errors ?? 0), 0),
    processes,
  };
}
