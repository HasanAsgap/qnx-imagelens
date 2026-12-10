export interface BuildAttribute {
  name: string;
  value: string | true;
  raw: string;
}

export type EntryKind = "file" | "link" | "dir" | "bootstrap" | "script" | "config" | "include";

export interface BuildEntry {
  kind: EntryKind;
  target: string;
  source?: string;
  attributes: BuildAttribute[];
  line: number;
  blockLines?: string[];
}

export interface BuildFile {
  sourceName: string;
  entries: BuildEntry[];
  searchPaths: string[];
  includes: string[];
  bootstrap?: BuildEntry;
  script?: BuildEntry;
  warnings: string[];
}

export interface GraphNode {
  path: string;
  name: string;
  size: number;
  closureSize: number;
  /** Entry kind from the .build file: links are aliases, not files. */
  kind: "file" | "link";
  /** ELF info when the file is a parsed ELF binary (absent otherwise). */
  elf?: {
    needed: string[];
    soname?: string;
    /** e_type: 2 = EXEC, 3 = DYN (shared object). */
    type: number;
  };
}

export interface GraphEdge {
  from: string;
  to: string;
}

export interface MissingLibrary {
  neededBy: string;
  library: string;
}

export interface Analysis {
  nodes: GraphNode[];
  edges: GraphEdge[];
  missingLibraries: MissingLibrary[];
  totalSize: number;
  fileCount: number;
}

export interface SampleImageDataset {
  id: string;
  label: string;
  title: string;
  buildFilePath: string;
  description: string;
  syntheticElfNotice: string;
  cliCommands: {
    parse: string;
    analyzeBuildOnly: string;
    analyzeWithElfs: string;
  };
  parsed: BuildFile;
  analysisBuildOnly: Analysis;
  analysisWithElfs: Analysis;
  /** True for user-imported CLI JSON files (non-sample). */
  isUserImported?: boolean;
  /** True for the x86_64 real-image dataset (measured QEMU boot, not a sample). */
  isGate1Real?: boolean;
  /** True for the aarch64 real-image dataset (measured QEMU virt boot, not a sample). */
  isAarch64Real?: boolean;
  /** True for the complex application-heavy real-image dataset (measured QEMU boot, 10 Dec 2026). */
  isComplexReal?: boolean;
  /** True for the aarch64 net-mmio real-image dataset (networked + storage, A19/A20, measured QEMU virt boots 10–11 Dec 2026). */
  isNetMmioReal?: boolean;
}

export interface Gate1DeadRow {
  path: string;
  name: string;
  size: number;
  reason: string;
}

export interface Gate1DiffData {
  schemaVersion: number;
  source: string;
  image: {
    bytes: number;
    sha256: string;
    fileCount: number;
    totalUncompressedBytes: number;
  };
  deadRows: Gate1DeadRow[];
  savings: { bytesUncompressed: number; pctOfIfs: number };
  coldBinaries: string[];
  /** 11-lib comparison variant (x86_64 validation, 5–6 Dec 2026) — kept for comparison only. */
  optimized: {
    ifsBytes: number;
    deltaCompressedBytes: number;
    rebootDead: number;
    rebootWarnings: string[];
    rebootMissingLibraryAnomalies: { kind: string; subject: string; detail: string }[];
    rebootMappedNotInImageCount: number;
  };
  /** 9-lib shipped variant (10 Dec 2026) — the headline result. */
  shipped: {
    removedLibs: number;
    bytesUncompressed: number;
    pctOfIfs: number;
    ifsBytes: number;
    deltaCompressedBytes: number;
    symbolsRemoved: number;
    symbolsFunc: number;
    symbolsObject: number;
    symbolsNotype: number;
    symbolsPct: number;
    rebootFatalLines: string[];
    rebootMissingLibraryAnomalies: { kind: string; subject: string; detail: string }[];
    rebootWarnings: string[];
    /** Dead verdicts in the shipped re-diff — exactly the guard-kept libs. */
    rebootDeadVerdicts: number;
    rebootDeadKept: string[];
    /** Re-running the Optimizer with the same guards removes 0 more. */
    fixpoint: boolean;
    kept: { name: string; size: number; reason: string }[];
    comparison10lib: {
      removedLibs: number;
      bytesUncompressed: number;
      pctOfIfs: number;
      ifsBytes: number;
      deltaCompressedBytes: number;
      symbolsRemoved: number;
      note: string;
    };
    secondImage: {
      buildFile: string;
      ifsBytes: number;
      rebootDead: number;
      rebootRemovable: number;
      rebootWarnings: string[];
      rebootMissingLibraryAnomalies: { kind: string; subject: string; detail: string }[];
      rebootFatalLines: string[];
    };
  };
  attackSurface: {
    removed: number;
    func: number;
    object: number;
    notype: number;
    denominator: number;
    pct: number;
  };
  snapshot: {
    processes: number;
    maps: number;
    errors: number;
    generatedIso: string;
    rebootMaps: number;
    rebootGeneratedIso: string;
  };
  disclosure: string;
  bootLogFinding: string;
}

export interface Aarch64DeadRow {
  path: string;
  name: string;
  size: number;
  /** "safe" = removable; "latent" = kept by a safety guard (see reason). */
  verdict: "safe" | "latent";
  reason: string;
}

/** Static-vs-runtime diff for the aarch64 full stock image (QEMU virt boot, 10 Dec 2026). */
export interface Aarch64DiffData {
  schemaVersion: number;
  source: string;
  image: {
    bytes: number;
    fileCount: number;
    totalUncompressedBytes: number;
  };
  snapshot: {
    processes: number;
    maps: number;
    distinctObjects: number;
    errors: number;
  };
  deadRows: Aarch64DeadRow[];
  savings: { bytesUncompressed: number; pctOfIfs: number };
  safe: { count: number; bytesUncompressed: number; pctOfIfs: number };
  latent: { count: number; bytesUncompressed: number };
  /** Optimized image (full image minus the 15 safe libs) + its re-diff. */
  optimized: {
    ifsBytes: number;
    deltaCompressedBytes: number;
    pctSavedCompressed: number;
    rebootProcesses: number;
    rebootMaps: number;
    rebootErrors: number;
    /** Dead verdicts in the optimized re-diff — exactly the 3 latent libs. */
    rebootDead: number;
    rebootDeadNames: string[];
    rebootMissingLibraryAnomalies: number;
  };
  disclosure: string;
}

export interface ComplexDeadRow {
  path: string;
  name: string;
  size: number;
  reason: string;
  /** "removed" = shipped out by the optimizer; "kept" = guard-kept (see keptReason). */
  disposition: "removed" | "kept";
  /** Why a kept row stays in the optimized image (README "The 11 kept libraries" table). */
  keptReason?: string;
}

/** Static-vs-runtime diff for the complex application-heavy image
 * (Python 3.13 app server, QEMU boot, 10 Dec 2026). Percentages are
 * DERIVED by loader.ts from the byte counts, never trusted from the
 * stored fields (same pattern as getAarch64Diff). */
export interface ComplexDiffData {
  schemaVersion: number;
  source: string;
  image: {
    bytes: number;
    sha256: string;
    fileCount: number;
    totalUncompressedBytes: number;
  };
  snapshot: {
    processesIdle: number;
    processesLoaded: number;
    mapsIdle: number;
    mapsLoaded: number;
    distinctObjects: number;
    errors: number;
  };
  deadRows: ComplexDeadRow[];
  savings: { bytesUncompressed: number; pctOfIfs: number };
  coldBinaries: { path: string; name: string; size: number }[];
  missingLibraries: MissingLibrary[];
  /** FINAL shipped optimized variant (76 removed; 11 guard-kept). */
  optimized: {
    removedLibs: number;
    bytesUncompressed: number;
    pctOfIfs: number;
    ifsBytes: number;
    ifsSha256: string;
    deltaCompressedBytes: number;
    pctShrinkCompressed: number;
    symbolsRemoved: number;
    symbolsFunc: number;
    symbolsObject: number;
    symbolsNotype: number;
    rebootDead: number;
    rebootDeadNames: string[];
    rebootFatalLines: string[];
    rebootMissingLibraryAnomalies: { kind: string; subject: string; detail: string }[];
    rebootMappedNotInImageCount: number;
    /** Re-running the Optimizer with the same guards removes 0 more. */
    fixpoint: boolean;
  };
  workload: {
    python: string;
    httpGetOk: number;
    httpGetBytes: number;
    sha256Digest: string;
    iperfMbits: number;
    stdlibOk: number;
    stdlibFailed: number;
    stdlibFailedModules: string[];
  };
  derivation: string;
  disclosure: string;
}

/** Static-vs-runtime diff for the aarch64 net-mmio image (networked + storage,
 * A19/A20, QEMU virt boots 10–11 Dec 2026). Same shape as Aarch64DiffData plus
 * the A19 network proof, the A20 storage proof and the NEON-free startup proof.
 * Percentages are DERIVED by loader.ts from the byte counts, never trusted
 * from the stored fields (same pattern as getAarch64Diff). */
export interface NetMmioDiffData extends Aarch64DiffData {
  network: {
    interface: string;
    driver: string;
    ether: string;
    address: string;
    pingTarget: string;
    pingTransmitted: number;
    pingReceived: number;
    pingLossPct: number;
  };
  storage: {
    method: string;
    controlDefaultMountExit: number;
    mountRwSyncOptExit: number;
    writeSyncOptExit: number;
    remountExit: number;
    readbackExit: number;
    readbackContent: string;
  };
  startup: {
    neonFree: boolean;
    neonUsesInBoardO: number;
    flag: string;
  };
}

export interface Gate1SnapshotObject {
  name: string;
  size: number;
  count: number;
  /** Image node path for cross-linking into the Inspector, or null when the
   * object is not part of this IFS image (disk service, /dev/zero, ...). */
  imagePath: string | null;
}

export interface Gate1SnapshotProcess {
  pid: number;
  exe: string;
  exeImagePath: string | null;
  threads: number;
  privateMemBytes: number;
  mapCount: number;
  objects: Gate1SnapshotObject[];
}

export interface Gate1Snapshot {
  id: string;
  label: string;
  generatedIso: string;
  errors: number;
  processes: Gate1SnapshotProcess[];
  totalMaps: number;
  distinctObjects: number;
}

export interface Gate1SnapshotsData {
  schemaVersion: number;
  source: string;
  snapshots: Gate1Snapshot[];
}

export interface Gate1BootLogData {
  schemaVersion: number;
  source: string;
  banner: string;
  bootSecondsToBanner: number;
  sshUp: boolean;
  original: {
    label: string;
    processCountAtBanner: number;
    fatalLines: string[];
    lines: string[];
  };
  optimized: {
    label: string;
    processCountAtBanner: number;
    fatalLines: string[];
    lines: string[];
  };
  /** Shipped 9-lib re-boot (10 Dec 2026) — 0 ldd:FATAL. */
  shipped: {
    label: string;
    processCountAtBanner: number;
    fatalLines: string[];
    lines: string[];
  };
  phaseNote: string;
}

export interface SampleBundle {
  schemaVersion: number;
  generator: string;
  cliBinary: string;
  note: string;
  images: SampleImageDataset[];
}

export type AnalysisMode = "withElfs" | "buildOnly";

export type WorkspaceTab = "inspector" | "launcher" | "monitor";
export type InspectorSubView = "overview" | "files" | "sizes" | "graph" | "diff" | "latency";
