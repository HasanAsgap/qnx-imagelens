/**
 * Shared types for the Static-vs-Runtime Diff and the Image Optimizer.
 *
 * The runtime side is the `imagelens-runtime/v1` JSON document produced by
 * the native target collector (src/collector/) — or a synthetic fixture
 * in samples/synthetic-runtime/ that uses the same schema with
 * `"synthetic": true`. The static side is the Analysis from src/analyzer.ts.
 */

export interface RuntimeMap {
  /** Start address of the mapping. */
  vaddr: number;
  /** Mapping size in bytes. */
  size: number;
  /** Raw MAP_* bitmask; MAP_ELF (0x20) marks an ELF object mapping. */
  flags: number;
  /** ELF object path as reported by the kernel ("" when none). */
  object: string;
}

export interface RuntimeProcess {
  pid: number;
  parent: number;
  /** Path of the initial executable (DCMD_PROC_MAPDEBUG_BASE). */
  exe: string;
  threads: number;
  privateMemBytes: number;
  startTimeNs: number;
  maps: RuntimeMap[];
}

export interface RuntimeSnapshot {
  schemaVersion: 1;
  generator: string;
  target: string;
  generatedUnix: number;
  generatedIso: string;
  /** true for host-generated fixtures; always false for collector output. */
  synthetic: boolean;
  /** Processes the collector had to skip (vanished mid-walk, ...). */
  errors?: number;
  processes: RuntimeProcess[];
}

/** MAP_ELF flag value (sys/mman.h, SDP 8.0). */
export const MAP_ELF = 0x20;

/** Verdict of one image file after the Diff. */
export type FileVerdict =
  | "loaded" // mapped by >= 1 process at snapshot time
  | "dead" // ELF shared object, never mapped by any process
  | "cold" // ELF executable, never mapped (may run interactively later)
  | "data" // not an ELF file (script, config, data) — never counted
  | "alias"; // [type=link] entry — not a file of its own

export interface DiffFileRow {
  path: string;
  name: string;
  size: number;
  verdict: FileVerdict;
  /** PIDs that mapped this file (empty unless loaded). */
  loadedByPids: number[];
  /** True when the Optimizer may remove it (dead DYN lib, see diff.ts). */
  removable: boolean;
  /** One-line human reason for the verdict. */
  reason: string;
}

export type AnomalyKind =
  | "declared-but-not-mapped" // live file DT_NEEDEDs a lib the snapshot never saw mapped
  | "mapped-but-not-in-image" // runtime object has no file in the image (e.g. /system/bin)
  | "missing-library"; // DT_NEEDED with no file in the image at all (static)

export interface DiffAnomaly {
  kind: AnomalyKind;
  /** Image path or runtime object the anomaly is about. */
  subject: string;
  /** Extra context (needing process, needing file, ...). */
  detail: string;
}

export interface DiffResult {
  schemaVersion: 1;
  generator: string;
  image: {
    buildFile: string;
    fileCount: number;
    /** Sum of known file sizes in the static analysis. */
    totalSizeBytes: number;
    /** Real IFS size in bytes when known (headline % uses this). */
    imageBytes?: number;
  };
  runtime: {
    snapshotTime: string;
    synthetic: boolean;
    processes: number;
    /** Distinct ELF objects observed mapped (by basename). */
    distinctLoadedObjects: number;
  };
  /** One row per image file (files + links), in image order. */
  rows: DiffFileRow[];
  /** Dead shared objects (verdict "dead"). */
  deadWeight: DiffFileRow[];
  /** Never-mapped executables (verdict "cold") — NOT auto-removable. */
  coldBinaries: DiffFileRow[];
  /** Dead files the Optimizer may remove (transitive closure, see diff.ts). */
  removable: DiffFileRow[];
  /**
   * Reverse DT_NEEDED index: library basename -> image paths that
   * DT_NEEDED it (live AND cold needers, sorted). The Optimizer uses
   * this for its closure guard: a removable lib with ANY needer in the
   * image is kept, because a cold binary may run later and break
   * (Gate 1: libslog2parse.so.1 is DT_NEEDED by cold bin/slog2info).
   * A lib with no entry here has no static needer at all — the only
   * remaining risk is a runtime (dlopen) load, which the Optimizer
   * covers with its explicit protected-libraries list.
   */
  neededBy: Record<string, string[]>;
  anomalies: DiffAnomaly[];
  /** Bytes the Optimizer would save by removing `removable`. */
  savingsBytes: number;
  /** savingsBytes as % of imageBytes (or totalSizeBytes when unknown). */
  savingsPct: number;
  warnings: string[];
}

export interface OptimizerRemoved {
  path: string;
  size: number;
  reason: string;
}
