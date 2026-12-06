/**
 * Image Optimizer (rule-guided core) — turns a Diff into a minimal
 * `.build` diff with an exact byte saving.
 *
 * Rules (the Optimizer must never break a boot):
 *
 * 1. REMOVE ONLY what the Diff proved removable: dead shared objects
 *    (ET_DYN) with no live dependent. Never remove executables (cold),
 *    never remove data files, never remove links, never remove
 *    `.bootstrap` / `.script` blocks, never remove an entry carrying
 *    `[+keeplinked]` (the buildfile author explicitly asked to keep it).
 * 2. PRESERVE the original file byte-for-byte except for the removed
 *    lines: removed entries are commented out in place with a
 *    `# IMAGELENS-REMOVE:` marker (revert = uncomment). A header block
 *    at the top records the saving and the verification checklist.
 *    Nothing else is reformatted, reordered or reworded.
 * 3. NEVER remove a file with unknown size (size 0): the saving would
 *    be unmeasurable and the entry may be a placeholder for a file
 *    resolved at build time.
 * 4. The output is a DIFF CANDIDATE, not a proven image: the
 *    verification checklist (rebuild with mkifs, re-boot in QEMU,
 *    re-run collector + Diff, confirm zero regression) must run before
 *    the optimized image ships. The checklist is part of the result.
 */

import type { BuildFile } from "../parser/buildFile";
import type { DiffResult } from "./types";
import type { IfsImage } from "../parser/ifs";

export interface OptimizeOptions {
  /** Real IFS size in bytes (headline % denominator). */
  imageBytes?: number;
  /**
   * Parsed IFS image (from `imagelens inspect-ifs` / `--ifs`): its
   * image_size becomes the denominator when --image-bytes is absent,
   * and every removed file is cross-checked against the IFS table
   * (matched by basename — mkifs stores files under proc/boot/).
   */
  ifs?: IfsImage;
  /** IFS file path, for the report (CLI only). */
  ifsFile?: string;
  /** Output .build path, for the rebuild command (CLI only). */
  outFile?: string;
}

export interface IfsCrossCheck {
  /** IFS file the check ran against (CLI path, when known). */
  imageFile?: string;
  /** Real IFS file size in bytes (the denominator actually used). */
  imageSize: number;
  /** Removed files found in the IFS table, with their stored size. */
  matched: {
    path: string;
    ifsPath: string;
    storedSize: number;
    /** `exact`: same basename. `soname`: IFS stores the SONAME-versioned
     * name (e.g. .build `pci_cap-0x01.so` -> IFS `pci_cap-0x01.so.3.0`). */
    match: "exact" | "soname";
  }[];
  /** Removed files NOT found in the IFS table (stale .build? wrong IFS?). */
  missingInIfs: string[];
  /** Kept (dead but not removable) files found in the IFS table. */
  keptMatched: string[];
}

export interface OptimizerResult {
  schemaVersion: 1;
  generator: string;
  originalBuildFile: string;
  removed: { path: string; size: number; reason: string }[];
  kept: { path: string; reason: string }[];
  savingsBytes: number;
  savingsPct: number;
  optimizedText: string;
  verificationChecklist: string[];
  warnings: string[];
  /** Cross-check against the IFS table (only when --ifs was given). */
  ifsCheck?: IfsCrossCheck;
  /** Exact command that rebuilds the optimized IFS from the output. */
  rebuildCommand: string;
}

const MB = 1024 * 1024;

export function optimizeBuildfile(
  build: BuildFile,
  originalText: string,
  diff: DiffResult,
  opts: OptimizeOptions = {},
): OptimizerResult {
  const warnings: string[] = [];
  const removed: OptimizerResult["removed"] = [];
  const kept: OptimizerResult["kept"] = [];

  // Entries the Diff proved removable, keyed by image path.
  const removableByPath = new Map(
    diff.removable.map((r) => [r.path, r]),
  );

  // Decide per entry. The parser records the 1-based start line of
  // every entry, so removal is a line operation on the original text.
  const removeLines = new Set<number>(); // 1-based physical lines to comment out
  const physical = originalText.split(/\r?\n/);

  for (const entry of build.entries) {
    if (entry.kind !== "file") continue; // links/dirs/blocks never removed
    const row = removableByPath.get(entry.target);
    if (!row) continue;
    // Only entries from the main file can be removed by line number:
    // an entry from an included file lives in a different file.
    if (entry.sourceFile && entry.sourceFile !== build.sourceName) {
      kept.push({
        path: entry.target,
        reason: `Diff says removable, but it lives in included file ${entry.sourceFile} — remove it there, not here`,
      });
      warnings.push(
        `${entry.target}: kept — lives in included file ${entry.sourceFile}`,
      );
      continue;
    }
    // Rule 1: never remove a [+keeplinked] entry.
    const keeplinked = entry.attributes.some(
      (a) => a.name === "+keeplinked" || a.name === "keeplinked",
    );
    if (keeplinked) {
      kept.push({
        path: entry.target,
        reason: "Diff says removable, but [+keeplinked] forbids removal",
      });
      warnings.push(`${entry.target}: kept — [+keeplinked] overrides the Diff`);
      continue;
    }
    // Rule 3: never remove a file with unknown size.
    if (row.size <= 0) {
      kept.push({
        path: entry.target,
        reason: "Diff says removable, but size is unknown (0) — saving unmeasurable",
      });
      warnings.push(`${entry.target}: kept — size unknown, cannot prove a saving`);
      continue;
    }
    removed.push({ path: entry.target, size: row.size, reason: row.reason });
    // Comment out the entry's physical lines: the start line, plus any
    // \-continued lines that belong to the same logical line.
    let ln = entry.line;
    removeLines.add(ln);
    while (ln <= physical.length && /\\\s*$/.test(physical[ln - 1])) {
      ln++;
      removeLines.add(ln);
    }
  }

  // Dead files the Diff did NOT prove removable (kept, with reasons).
  // Skip paths a guard above already explained, so each kept file
  // appears exactly once.
  for (const d of diff.deadWeight) {
    if (removed.some((r) => r.path === d.path)) continue;
    if (kept.some((k) => k.path === d.path)) continue;
    kept.push({ path: d.path, reason: d.reason });
  }

  const savingsBytes = removed.reduce((s, r) => s + r.size, 0);
  // Denominator precedence: explicit --image-bytes > --ifs total file
  // size > the Diff's summed file sizes. A mismatch between
  // --image-bytes and --ifs is warned — the IFS table is the ground
  // truth. NOTE: the denominator is totalFileSize (imagefs offset +
  // image_size = the .ifs file size), NOT imageSize alone — imageSize
  // excludes the 197,448-byte preboot+startup region on the Gate 1
  // images, and using it would inflate the headline % (4.86% vs the
  // published 4.77%).
  let ifsCheck: IfsCrossCheck | undefined;
  let denom = diff.image.totalSizeBytes;
  if (opts.ifs) {
    denom = opts.ifs.totalFileSize;
    if (opts.imageBytes !== undefined && opts.imageBytes !== opts.ifs.totalFileSize) {
      warnings.push(
        `--image-bytes ${opts.imageBytes} disagrees with the IFS file size ` +
          `${opts.ifs.totalFileSize} — using --image-bytes`,
      );
    }
  }
  if (opts.imageBytes !== undefined) denom = opts.imageBytes;
  const savingsPct = denom > 0 ? (savingsBytes / denom) * 100 : 0;

  // Cross-check every removed/kept file against the IFS table (by
  // basename: mkifs stores files under proc/boot/). A removed file the
  // IFS never shipped means the .build and the IFS disagree — flag it,
  // do not silently claim the saving. Stored sizes differ from ELF
  // sizes for processed ELFs (mkifs strips sections/symbols), so the
  // stored size is reported, never asserted equal.
  //
  // SONAME fallback: mkifs stores a library under its SONAME when the
  // SONAME is versioned, e.g. .build target `pci_cap-0x01.so` is stored
  // as `pci_cap-0x01.so.3.0`. An exact-basename miss therefore retries
  // with the version suffix stripped from BOTH sides (`.so.<digits...>`
  // -> `.so`). The match kind is recorded per file so the report can
  // tell an exact match from a SONAME match.
  if (opts.ifs) {
    const byBasename = new Map<string, { path: string; size: number }>();
    for (const e of opts.ifs.entries) {
      if (e.kind !== "file") continue;
      const base = e.path.slice(e.path.lastIndexOf("/") + 1);
      if (!byBasename.has(base)) byBasename.set(base, { path: e.path, size: e.size });
    }
    const stripSonameVersion = (name: string): string =>
      name.replace(/\.so(\.\d+)+$/, ".so");
    const matched: IfsCrossCheck["matched"] = [];
    const missingInIfs: string[] = [];
    for (const r of removed) {
      const base = r.path.slice(r.path.lastIndexOf("/") + 1);
      const exact = byBasename.get(base);
      if (exact) {
        matched.push({ path: r.path, ifsPath: exact.path, storedSize: exact.size, match: "exact" });
        continue;
      }
      const stripped = stripSonameVersion(base);
      // Either side may carry the version: .build `pci_cap-0x01.so`
      // vs IFS `pci_cap-0x01.so.3.0` (real Gate 1 case), or .build
      // `libjson.so.1` vs IFS `libjson.so.1.2`. Compare the stripped
      // stems, and require the raw names to differ (exact matches were
      // handled above). Residual risk: two same-stem different-version
      // files in one image would collide — none exist in the Gate 1
      // image, and a collision would surface as a wrong ifsPath, not
      // as a silent saving.
      const sonameHit = [...byBasename.entries()].find(
        ([k]) => k !== base && stripSonameVersion(k) === stripped,
      );
      if (sonameHit) {
        matched.push({
          path: r.path,
          ifsPath: sonameHit[1].path,
          storedSize: sonameHit[1].size,
          match: "soname",
        });
      } else {
        missingInIfs.push(r.path);
        warnings.push(
          `${r.path}: counted as removed but NOT in the IFS table — .build and IFS disagree`,
        );
      }
    }
    const keptMatched = kept
      .map((k) => k.path.slice(k.path.lastIndexOf("/") + 1))
      .filter((b) => byBasename.has(b));
    ifsCheck = {
      imageFile: opts.ifsFile,
      imageSize: opts.ifs.totalFileSize,
      matched,
      missingInIfs,
      keptMatched,
    };
  }

  const header = [
    `# Optimized by ImageLens (rule-guided Optimizer) — ${diff.image.buildFile}`,
    `#   Removed ${removed.length} dead shared object(s), ` +
      `saving ${savingsBytes} bytes (${(savingsBytes / MB).toFixed(2)} MB, ` +
      `${savingsPct.toFixed(1)}% of image).`,
    `#   Source: Static-vs-Runtime Diff against live snapshot ${diff.runtime.snapshotTime} ` +
      `(${diff.runtime.processes} processes, ${diff.runtime.distinctLoadedObjects} objects loaded).`,
    ...(ifsCheck
      ? [
          `#   IFS cross-check: ${ifsCheck.matched.length}/${removed.length} removed files ` +
            `found in the IFS table (${ifsCheck.imageFile ?? "image"}), ` +
            `${ifsCheck.missingInIfs.length} missing.`,
        ]
      : []),
    `#   Each removed line below is commented out with '# IMAGELENS-REMOVE:' —`,
    `#   revert by uncommenting. NOTHING else in this file was changed.`,
    `#   DO NOT SHIP this image before the verification checklist passes:`,
    `#     1. Rebuild: mkifs <this file> <image>.ifs`,
    `#     2. Re-boot in QEMU and confirm the same process set comes up.`,
    `#     3. Re-run the collector + 'imagelens diff' and confirm zero`,
    `#        regression (same live processes, no new missing library).`,
    `#     4. Only then replace the original .build with this file.`,
    ``,
  ];

  const outLines = physical.map((line, idx) => {
    const ln = idx + 1;
    if (!removeLines.has(ln)) return line;
    if (/^\s*#/.test(line)) return line; // already a comment — leave alone
    const removedEntry = removed.find((r) => {
      const e = build.entries.find((en) => en.target === r.path);
      return e?.line === ln;
    });
    const note = removedEntry
      ? ` # IMAGELENS-REMOVE: ${removedEntry.path} (${removedEntry.size} bytes, dead in live snapshot)`
      : ` # IMAGELENS-REMOVE (continuation)`;
    return `#${line}${note}`;
  });

  return {
    schemaVersion: 1,
    generator: "imagelens-optimizer 0.1.0",
    originalBuildFile: diff.image.buildFile,
    removed,
    kept,
    savingsBytes,
    savingsPct,
    optimizedText: [...header, ...outLines].join("\n"),
    verificationChecklist: [
      "Rebuild the image: mkifs <optimized.build> <image>.ifs",
      "Re-boot in QEMU; confirm the same process set comes up (pidin).",
      "Re-run the collector (--once) and 'imagelens diff'; confirm zero regression.",
      "Confirm no new missing-library anomaly appears in the re-run Diff.",
      "Only then replace the original .build with the optimized file.",
    ],
    warnings,
    ...(ifsCheck ? { ifsCheck } : {}),
    rebuildCommand: `mkifs ${opts.outFile ?? "<optimized.build>"} <image>.ifs`,
  };
}
