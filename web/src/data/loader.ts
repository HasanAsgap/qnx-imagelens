import rawSampleData from "./sample-analysis.json";
import type { Analysis, BuildFile, SampleBundle, SampleImageDataset } from "./types";

const bundle = rawSampleData as unknown as SampleBundle;

export function getSampleBundle(): SampleBundle {
  return bundle;
}

export function getSampleImages(): SampleImageDataset[] {
  return bundle.images;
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
