import rawSampleData from "./sample-analysis.json";
import rawGate1Data from "./gate1-analysis.json";
import rawAarch64Data from "./aarch64-analysis.json";
import rawComplexData from "./complex-analysis.json";
import rawNetMmioData from "./net-mmio-analysis.json";
import rawGate1Diff from "./gate1-diff.json";
import rawAarch64Diff from "./aarch64-diff.json";
import rawComplexDiff from "./complex-diff.json";
import rawNetMmioDiff from "./net-mmio-diff.json";
import rawGate1Snapshots from "./gate1-snapshots.json";
import rawGate1BootLog from "./gate1-bootlog.json";
import type {
  Aarch64DiffData,
  Analysis,
  BuildFile,
  ComplexDiffData,
  Gate1BootLogData,
  Gate1DiffData,
  Gate1SnapshotsData,
  NetMmioDiffData,
  SampleBundle,
  SampleImageDataset,
} from "./types";

/**
 * Normalize an image path for display: `.build` targets are relative to
 * the image root, so a multi-segment relative target (`bin/ksh`,
 * `lib/libc.so.6`) denotes the same image location as its absolute
 * spelling (`/bin/ksh`, `/lib/libc.so.6`). Bare single-segment names
 * (`toybox`, `cat`) are left alone — they are not path spellings.
 * Applied to the bundled datasets only (never to the JSON files on
 * disk): it merges the duplicate `bin/ksh` file entry and `/bin/ksh`
 * symlink entry into one graph node without touching any analysis
 * number (totalSize / fileCount / edges are precomputed scalars).
 */
export function normalizeImagePath(path: string): string {
  return path.includes("/") && !path.startsWith("/") ? `/${path}` : path;
}

function normalizeAnalysis(analysis: Analysis): Analysis {
  return {
    ...analysis,
    nodes: analysis.nodes.map((n) => ({ ...n, path: normalizeImagePath(n.path) })),
    edges: analysis.edges.map((e) => ({
      from: normalizeImagePath(e.from),
      to: normalizeImagePath(e.to),
    })),
    missingLibraries: analysis.missingLibraries.map((m) => ({
      ...m,
      neededBy: normalizeImagePath(m.neededBy),
    })),
  };
}

function normalizeDataset(ds: SampleImageDataset): SampleImageDataset {
  return {
    ...ds,
    analysisBuildOnly: normalizeAnalysis(ds.analysisBuildOnly),
    analysisWithElfs: normalizeAnalysis(ds.analysisWithElfs),
  };
}

function normalizeBundle(bundle: SampleBundle): SampleBundle {
  return { ...bundle, images: bundle.images.map(normalizeDataset) };
}

const bundle = normalizeBundle(rawSampleData as unknown as SampleBundle);
const gate1Dataset = normalizeDataset(rawGate1Data as unknown as SampleImageDataset);
const aarch64Dataset = normalizeDataset(rawAarch64Data as unknown as SampleImageDataset);
const complexDataset = normalizeDataset(rawComplexData as unknown as SampleImageDataset);
const netMmioDataset = normalizeDataset(rawNetMmioData as unknown as SampleImageDataset);
const gate1Diff = rawGate1Diff as unknown as Gate1DiffData;
const aarch64Diff = rawAarch64Diff as unknown as Aarch64DiffData;
const complexDiff = rawComplexDiff as unknown as ComplexDiffData;
const netMmioDiff = rawNetMmioDiff as unknown as NetMmioDiffData;
const gate1Snapshots = rawGate1Snapshots as unknown as Gate1SnapshotsData;
const gate1BootLog = rawGate1BootLog as unknown as Gate1BootLogData;

export function getSampleBundle(): SampleBundle {
  return bundle;
}

/**
 * The x86_64 real-image dataset is FIRST (and therefore the default):
 * the workbench now opens on measured QEMU-boot data, not on synthetic
 * fixtures. The aarch64 real-image dataset is SECOND, the complex
 * application-heavy real-image dataset THIRD, the aarch64 net-mmio
 * (networked + storage, A19/A20) real-image dataset FOURTH. Sample
 * datasets follow, still clearly labelled as samples.
 */
export function getSampleImages(): SampleImageDataset[] {
  return [gate1Dataset, aarch64Dataset, complexDataset, netMmioDataset, ...bundle.images];
}

export function getGate1Dataset(): SampleImageDataset {
  return gate1Dataset;
}

export function getAarch64Dataset(): SampleImageDataset {
  return aarch64Dataset;
}

export function getComplexDataset(): SampleImageDataset {
  return complexDataset;
}

export function getNetMmioDataset(): SampleImageDataset {
  return netMmioDataset;
}

export function getGate1Diff(): Gate1DiffData {
  return gate1Diff;
}

export function getAarch64Diff(): Aarch64DiffData {
  // Percentages are DERIVED here from the byte counts and the full-IFS
  // denominator — never trusted from the hand-typed JSON fields. A stale or
  // mistyped pctOfIfs in aarch64-diff.json (as shown for the optimized
  // variant in video v5, where the correct value is 70.56%) can no longer
  // reach the UI: the stored value is recomputed on load.
  const ifsBytes = aarch64Diff.image.bytes;
  const pct = (bytes: number): number => Math.round((10000 * bytes) / ifsBytes) / 100;
  return {
    ...aarch64Diff,
    savings: { ...aarch64Diff.savings, pctOfIfs: pct(aarch64Diff.savings.bytesUncompressed) },
    safe: { ...aarch64Diff.safe, pctOfIfs: pct(aarch64Diff.safe.bytesUncompressed) },
    optimized: {
      ...aarch64Diff.optimized,
      pctSavedCompressed: pct(aarch64Diff.optimized.deltaCompressedBytes),
    },
  };
}

export function getGate1Snapshots(): Gate1SnapshotsData {
  return gate1Snapshots;
}

export function getNetMmioDiff(): NetMmioDiffData {
  // Percentages are DERIVED here from the byte counts and the full-IFS
  // denominator — never trusted from the hand-typed JSON fields (same
  // pattern as getAarch64Diff).
  const ifsBytes = netMmioDiff.image.bytes;
  const pct = (bytes: number): number => Math.round((10000 * bytes) / ifsBytes) / 100;
  return {
    ...netMmioDiff,
    savings: { ...netMmioDiff.savings, pctOfIfs: pct(netMmioDiff.savings.bytesUncompressed) },
    safe: { ...netMmioDiff.safe, pctOfIfs: pct(netMmioDiff.safe.bytesUncompressed) },
    optimized: {
      ...netMmioDiff.optimized,
      pctSavedCompressed: pct(netMmioDiff.optimized.deltaCompressedBytes),
    },
  };
}

export function getComplexDiff(): ComplexDiffData {
  // Percentages are DERIVED here from the byte counts and the full-IFS
  // denominator — never trusted from the hand-typed JSON fields (same
  // pattern as getAarch64Diff). Formulas (see complex-diff.json
  // `derivation`): savings = dead bytes / original IFS bytes;
  // optimized = removed uncompressed bytes / original IFS bytes;
  // shrink = (original IFS - optimized IFS) / original IFS.
  const ifsBytes = complexDiff.image.bytes;
  const pct = (bytes: number): number => Math.round((10000 * bytes) / ifsBytes) / 100;
  return {
    ...complexDiff,
    savings: { ...complexDiff.savings, pctOfIfs: pct(complexDiff.savings.bytesUncompressed) },
    optimized: {
      ...complexDiff.optimized,
      pctOfIfs: pct(complexDiff.optimized.bytesUncompressed),
      pctShrinkCompressed: pct(complexDiff.optimized.deltaCompressedBytes),
    },
  };
}

export function getGate1BootLog(): Gate1BootLogData {
  return gate1BootLog;
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function isAnalysisLike(value: unknown): value is Analysis {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    Array.isArray(v.nodes) &&
    Array.isArray(v.edges) &&
    Array.isArray(v.missingLibraries) &&
    typeof v.totalSize === "number" &&
    typeof v.fileCount === "number"
  );
}

function isBuildFileLike(value: unknown): value is BuildFile {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.sourceName === "string" &&
    Array.isArray(v.entries) &&
    Array.isArray(v.searchPaths) &&
    Array.isArray(v.warnings)
  );
}

/**
 * Parse a user-supplied JSON file produced by `imagelens analyze <file> --json`
 * (or a combined `{ parsed, analysis }` object) into a SampleImageDataset so the
 * Web UI can inspect real QNX 8.0 images as soon as SDP binaries are available.
 */
export function parseImportedCliJson(rawText: string, fileName: string): SampleImageDataset {
  let obj: unknown;
  try {
    obj = JSON.parse(rawText);
  } catch (err) {
    throw new Error(`Invalid JSON in ${fileName}: ${err instanceof Error ? err.message : String(err)}`);
  }

  let analysis: Analysis | undefined;
  let parsed: BuildFile | undefined;

  if (isAnalysisLike(obj)) {
    analysis = obj;
    parsed = {
      sourceName: fileName,
      entries: obj.nodes.map((n, idx) => ({
        kind: "file",
        target: n.path,
        attributes: [],
        line: idx + 1,
      })),
      searchPaths: [],
      includes: [],
      warnings: [],
    };
  } else if (obj && typeof obj === "object") {
    const rec = obj as Record<string, unknown>;
    if (isAnalysisLike(rec.analysis) && isBuildFileLike(rec.parsed)) {
      analysis = rec.analysis;
      parsed = rec.parsed;
    }
  }

  if (!analysis || !parsed) {
    throw new Error(
      "Expected JSON output from `imagelens analyze <file.build> --json` (fields: nodes, edges, missingLibraries, totalSize, fileCount).",
    );
  }

  const id = `imported-${Date.now()}`;
  return {
    id,
    label: fileName,
    title: `Imported CLI Output (${fileName})`,
    buildFilePath: parsed.sourceName,
    description: `Loaded locally from ${fileName}. Inspecting user-supplied CLI output directly in the browser.`,
    syntheticElfNotice: "Loaded from user-imported JSON file.",
    cliCommands: {
      parse: `imagelens parse ${parsed.sourceName} --json`,
      analyzeBuildOnly: `imagelens analyze ${parsed.sourceName} --json`,
      analyzeWithElfs: `imagelens analyze ${parsed.sourceName} --elf-dir <dir> --json`,
    },
    parsed,
    analysisBuildOnly: analysis,
    analysisWithElfs: analysis,
    isUserImported: true,
  };
}
