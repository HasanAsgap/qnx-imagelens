/**
 * SARIF 2.1.0 reporter — the machine-readable CI gate format.
 *
 * `imagelens analyze|diff|optimize --format sarif` emits one SARIF run
 * that GitHub code scanning (and any SARIF consumer) can ingest, so an
 * ImageLens check can fail a pull request the same way the rival QNX
 * tooling entries gate theirs. Every finding keeps the exact .build
 * source line it came from (BuildEntry.line); findings with no known
 * line still carry the artifact URI, never a fabricated line.
 *
 * Rules:
 *   IMAGELENS001  missing library (analyze) — error
 *   IMAGELENS002  .build parse warning — warning
 *   IMAGELENS101  dead shared object, never mapped at runtime — warning
 *   IMAGELENS102  missing-library anomaly (diff) — error
 *   IMAGELENS103  declared-but-not-mapped anomaly — warning
 *   IMAGELENS104  mapped-but-not-in-image anomaly — note
 *   IMAGELENS105  cold executable, never mapped (NOT auto-removable) — note
 *
 * Dead-weight findings are warnings, not errors, on purpose: removing a
 * library is a human decision (the Optimizer prints a verification
 * checklist for exactly this reason). A missing library is an error:
 * the image cannot run as built.
 */

import type { Analysis } from "./analyzer";
import type { BuildFile } from "./parser/buildFile";
import type { DiffResult } from "./diff/types";

export const SARIF_VERSION = "2.1.0";
export const SARIF_SCHEMA = "https://json.schemastore.org/sarif-2.1.0.json";
export const TOOL_NAME = "ImageLens";
export const TOOL_VERSION = "0.1.0";
export const TOOL_INFORMATION_URI = "https://github.com/HasanAsgap/qnx-imagelens";

interface SarifRule {
  id: string;
  name: string;
  shortDescription: { text: string };
  fullDescription: { text: string };
  helpUri: string;
  defaultConfiguration: { level: "error" | "warning" | "note" };
  properties: { tags: string[] };
}

interface SarifResult {
  ruleId: string;
  level: "error" | "warning" | "note";
  message: { text: string; markdown?: string };
  locations: {
    physicalLocation: {
      artifactLocation: { uri: string };
      region?: { startLine: number };
    };
  }[];
}

const RULES: SarifRule[] = [
  {
    id: "IMAGELENS001",
    name: "MissingLibrary",
    shortDescription: { text: "A DT_NEEDED library is not present in the image." },
    fullDescription: {
      text: "A binary in the image declares a DT_NEEDED dependency on a shared object that no image file provides. This is a QNX packaging bug: the program will fail to start on the target.",
    },
    helpUri: `${TOOL_INFORMATION_URI}#missing-libraries`,
    defaultConfiguration: { level: "error" },
    properties: { tags: ["reliability", "correctness"] },
  },
  {
    id: "IMAGELENS002",
    name: "BuildWarning",
    shortDescription: { text: "Non-fatal problem found while parsing the .build file." },
    fullDescription: {
      text: "The .build parser recovered from a problem (unknown attribute, unterminated attribute list, missing include). The finding points at the exact source line.",
    },
    helpUri: `${TOOL_INFORMATION_URI}#build-warnings`,
    defaultConfiguration: { level: "warning" },
    properties: { tags: ["correctness"] },
  },
  {
    id: "IMAGELENS101",
    name: "DeadSharedObject",
    shortDescription: { text: "Shared object is never mapped by any process at runtime." },
    fullDescription: {
      text: "A dead shared object: present in the image, but no process mapped it in the runtime snapshot, and no live file needs it. The Optimizer can remove it; the saving in bytes is in the message. Removal is a human decision — verify with the Optimizer checklist first.",
    },
    helpUri: `${TOOL_INFORMATION_URI}#dead-weight`,
    defaultConfiguration: { level: "warning" },
    properties: { tags: ["performance", "size", "security"] },
  },
  {
    id: "IMAGELENS102",
    name: "MissingLibraryAnomaly",
    shortDescription: { text: "Runtime diff found a DT_NEEDED library missing from the image." },
    fullDescription: {
      text: "Same as IMAGELENS001, surfaced by the static-vs-runtime diff: a live file needs a library the image does not contain.",
    },
    helpUri: `${TOOL_INFORMATION_URI}#missing-libraries`,
    defaultConfiguration: { level: "error" },
    properties: { tags: ["reliability", "correctness"] },
  },
  {
    id: "IMAGELENS103",
    name: "DeclaredButNotMapped",
    shortDescription: { text: "A live file needs a library the runtime snapshot never saw mapped." },
    fullDescription: {
      text: "A file that did run declares a dependency on a library that no process mapped during the snapshot window. It may load lazily (dlopen, cold path) or be genuinely unused — investigate before removing.",
    },
    helpUri: `${TOOL_INFORMATION_URI}#anomalies`,
    defaultConfiguration: { level: "warning" },
    properties: { tags: ["reliability"] },
  },
  {
    id: "IMAGELENS104",
    name: "MappedButNotInImage",
    shortDescription: { text: "The runtime mapped an object that is not a file in the image." },
    fullDescription: {
      text: "A process mapped an ELF object (for example the kernel procnto, a disk service, or /system/bin) that has no corresponding file in the .build image. Informational: it is never counted as dead weight.",
    },
    helpUri: `${TOOL_INFORMATION_URI}#anomalies`,
    defaultConfiguration: { level: "note" },
    properties: { tags: ["reliability"] },
  },
  {
    id: "IMAGELENS105",
    name: "ColdExecutable",
    shortDescription: { text: "Executable was never mapped; it may run interactively later." },
    fullDescription: {
      text: "An ELF executable that no process mapped during the snapshot window. Cold binaries are NOT auto-removable: they may be started interactively (shell, sshd, diagnostic tools) after boot. Reported for visibility only.",
    },
    helpUri: `${TOOL_INFORMATION_URI}#cold-binaries`,
    defaultConfiguration: { level: "note" },
    properties: { tags: ["reliability"] },
  },
];

function baseName(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? p : p.slice(i + 1);
}

/** Map image path (or bare file name) -> 1-based .build source line. */
function lineIndex(build: BuildFile): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of build.entries) {
    if (!m.has(e.target)) m.set(e.target, e.line);
    const b = baseName(e.target);
    if (!m.has(b)) m.set(b, e.line);
  }
  return m;
}

function location(uri: string, line?: number): SarifResult["locations"][number] {
  const physicalLocation: SarifResult["locations"][number]["physicalLocation"] = {
    artifactLocation: { uri },
  };
  if (line !== undefined && Number.isFinite(line) && line >= 1) {
    physicalLocation.region = { startLine: line };
  }
  return { physicalLocation };
}

function warningLine(warning: string): number | undefined {
  const m = /^line (\d+):/.exec(warning);
  return m ? Number(m[1]) : undefined;
}

function runShell(results: SarifResult[], properties: Record<string, unknown>): object {
  return {
    $schema: SARIF_SCHEMA,
    version: SARIF_VERSION,
    runs: [
      {
        tool: {
          driver: {
            name: TOOL_NAME,
            version: TOOL_VERSION,
            informationUri: TOOL_INFORMATION_URI,
            rules: RULES,
          },
        },
        results,
        properties,
      },
    ],
  };
}

/**
 * SARIF for `imagelens analyze`: missing libraries (error) + .build
 * parse warnings (warning). No dead-weight here — that needs a runtime
 * snapshot, see diffToSarif.
 */
export function analysisToSarif(
  analysis: Analysis,
  build: BuildFile,
  buildFileUri: string,
): object {
  const lines = lineIndex(build);
  const results: SarifResult[] = [];
  for (const m of analysis.missingLibraries) {
    results.push({
      ruleId: "IMAGELENS001",
      level: "error",
      message: {
        text: `Missing library '${m.library}' needed by '${m.neededBy}' — no file in the image provides it.`,
      },
      locations: [location(buildFileUri, lines.get(m.neededBy) ?? lines.get(baseName(m.neededBy)))],
    });
  }
  for (const w of build.warnings) {
    results.push({
      ruleId: "IMAGELENS002",
      level: "warning",
      message: { text: `Build file warning: ${w}` },
      locations: [location(buildFileUri, warningLine(w))],
    });
  }
  return runShell(results, {
    command: "analyze",
    image: { fileCount: analysis.fileCount, totalSizeBytes: analysis.totalSize },
    missingLibraries: analysis.missingLibraries.length,
  });
}

/**
 * SARIF for `imagelens diff` / `optimize`: dead shared objects,
 * cold executables, and every diff anomaly. The diff warnings
 * (parse-time) are reported as IMAGELENS002 as well.
 */
export function diffToSarif(
  diff: DiffResult,
  build: BuildFile,
  buildFileUri: string,
): object {
  const lines = lineIndex(build);
  const results: SarifResult[] = [];
  for (const row of diff.deadWeight) {
    results.push({
      ruleId: "IMAGELENS101",
      level: "warning",
      message: {
        text:
          `Dead shared object '${row.path}' (${row.size} bytes) was never mapped by any ` +
          `process at runtime${row.removable ? "; removable, saving " + row.size + " bytes" : "; not removable: " + row.reason}.`,
        markdown:
          `**Dead shared object** \`${row.path}\` (${row.size} bytes) was never mapped by any process at runtime. ${row.reason}`,
      },
      locations: [location(buildFileUri, lines.get(row.path) ?? lines.get(row.name))],
    });
  }
  for (const row of diff.coldBinaries) {
    results.push({
      ruleId: "IMAGELENS105",
      level: "note",
      message: {
        text: `Cold executable '${row.path}' was never mapped at runtime; it may run interactively later — not auto-removable.`,
      },
      locations: [location(buildFileUri, lines.get(row.path) ?? lines.get(row.name))],
    });
  }
  for (const a of diff.anomalies) {
    if (a.kind === "missing-library") {
      results.push({
        ruleId: "IMAGELENS102",
        level: "error",
        message: { text: `Missing library: ${a.subject} — ${a.detail}` },
        locations: [location(buildFileUri, lines.get(a.subject) ?? lines.get(baseName(a.subject)))],
      });
    } else if (a.kind === "declared-but-not-mapped") {
      results.push({
        ruleId: "IMAGELENS103",
        level: "warning",
        message: { text: `Declared but not mapped: ${a.subject} — ${a.detail}` },
        locations: [location(buildFileUri, lines.get(a.subject) ?? lines.get(baseName(a.subject)))],
      });
    } else {
      results.push({
        ruleId: "IMAGELENS104",
        level: "note",
        message: { text: `Mapped but not in image: ${a.subject} — ${a.detail}` },
        locations: [location(buildFileUri)],
      });
    }
  }
  for (const w of diff.warnings) {
    results.push({
      ruleId: "IMAGELENS002",
      level: "warning",
      message: { text: `Diff warning: ${w}` },
      locations: [location(buildFileUri, warningLine(w))],
    });
  }
  return runShell(results, {
    command: "diff",
    image: {
      buildFile: diff.image.buildFile,
      fileCount: diff.image.fileCount,
      totalSizeBytes: diff.image.totalSizeBytes,
      imageBytes: diff.image.imageBytes ?? null,
    },
    runtime: {
      snapshotTime: diff.runtime.snapshotTime,
      processes: diff.runtime.processes,
      distinctLoadedObjects: diff.runtime.distinctLoadedObjects,
    },
    deadWeightBytes: diff.savingsBytes,
    savingsPct: diff.savingsPct,
    deadFiles: diff.deadWeight.length,
    removableFiles: diff.removable.length,
    coldBinaries: diff.coldBinaries.length,
  });
}
