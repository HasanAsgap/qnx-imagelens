/**
 * CycloneDX SBOM diff export (Rank 6a, A16) — `diff` / `optimize
 * --format cyclonedx` emits a CycloneDX 1.6 bill of materials for the
 * image's libraries, so QNX automotive / medical buyers can feed the
 * trim result into their ISO 21434 / ISO 26262 supply-chain
 * workflows instead of reading a symbol count.
 *
 * Mapping (deliberately conservative — nothing is invented):
 *   - one component per library (shared object) in the Diff:
 *     every dead library plus every loaded library (`.so` name).
 *     Executables, data files and links are NOT components: the SBOM
 *     is about the libraries the trim decision touches.
 *   - scope "excluded"  = the Optimizer removes it (diff.removable).
 *   - scope "required"  = kept (dead-but-not-removable, or loaded).
 *   - hashes: SHA-256 of the ELF bytes, ONLY when the caller passed
 *     `--elf-dir` (the CLI hashes the staged ELFs). Without an ELF
 *     directory no hash is emitted — a missing hash is honest, a
 *     guessed one is not.
 *   - version: OMITTED. The image carries no version metadata for
 *     these libraries, and CycloneDX does not require it.
 *   - size, verdict, status and the kept reason travel as
 *     `properties` (`imagelens:*`), because CycloneDX has no
 *     standard size field for a component.
 *   - bom-level `properties` carry the headline Diff numbers
 *     (dead weight, savings, snapshot identity) so the SBOM is
 *     self-describing without the JSON diff.
 *   - serialNumber is a fresh `urn:uuid:<random>` per emission
 *     (CycloneDX requires the URN form); it identifies the
 *     document, not the image.
 *
 * This is a CycloneDX *diff* SBOM, not a CVE feed: no
 * vulnerability data is included, and none is claimed. A consumer
 * that wants CVE impact should join `bom-ref` (the image path)
 * against its own vulnerability database.
 */

import * as crypto from "node:crypto";
import type { DiffResult } from "./diff/types";
import { TOOL_NAME, TOOL_VERSION, TOOL_INFORMATION_URI } from "./sarif";
import type { TransientLoad } from "./diff/transient";

export const CYCLONEDX_SPEC_VERSION = "1.6";
export const CYCLONEDX_BOM_FORMAT = "CycloneDX";

export interface CycloneDxOptions {
  /** SHA-256 hex digests by library basename (from --elf-dir), when available. */
  hashes?: Map<string, string>;
  /** Parsed transient LD_DEBUG loads, for the bom-level evidence note. */
  transientLoads?: TransientLoad[];
  /**
   * Image paths actually removed. Defaults to the Diff's removable
   * set; `optimize` passes its own removed paths so a library the
   * Optimizer kept (closure guard, protected list, runtime guard)
   * is reported "required", not "excluded".
   */
  removedPaths?: Set<string>;
  /** Command the SBOM was emitted for (`diff` or `optimize`). */
  command?: "diff" | "optimize";
}

function baseName(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? p : p.slice(i + 1);
}

function isLibraryRow(row: DiffResult["rows"][number]): boolean {
  if (row.verdict === "dead") return true; // dead rows are shared objects by construction
  if (row.verdict === "loaded") return /\.so(\.|$)/.test(row.name);
  return false;
}

/**
 * Build the CycloneDX 1.6 document for a Diff result.
 */
export function diffToCycloneDx(
  diff: DiffResult,
  buildFileUri: string,
  opts: CycloneDxOptions = {},
): object {
  const components: Record<string, unknown>[] = [];
  const removedPaths = opts.removedPaths ?? new Set(diff.removable.map((r) => r.path));
  for (const row of diff.rows) {
    if (!isLibraryRow(row)) continue;
    const removed = removedPaths.has(row.path);
    const component: Record<string, unknown> = {
      type: "library",
      "bom-ref": row.path,
      name: row.name,
      scope: removed ? "excluded" : "required",
      properties: [
        { name: "imagelens:verdict", value: row.verdict },
        { name: "imagelens:status", value: removed ? "removed" : "kept" },
        { name: "imagelens:size-bytes", value: String(row.size) },
        { name: "imagelens:reason", value: row.reason },
        { name: "imagelens:image-path", value: row.path },
      ],
    };
    const hash = opts.hashes?.get(row.name) ?? opts.hashes?.get(row.path);
    if (hash) {
      component.hashes = [{ alg: "SHA-256", content: hash }];
    }
    components.push(component);
  }
  const removedCount = components.filter((c) => c.scope === "excluded").length;
  const keptCount = components.length - removedCount;
  const transientNote =
    opts.transientLoads && opts.transientLoads.length > 0
      ? ` Transient LD_DEBUG evidence: ${opts.transientLoads.length} load(s) observed (${[...new Set(opts.transientLoads.map((t) => t.library))].join(", ")}).`
      : "";
  return {
    bomFormat: CYCLONEDX_BOM_FORMAT,
    specVersion: CYCLONEDX_SPEC_VERSION,
    serialNumber: `urn:uuid:${crypto.randomUUID()}`,
    version: 1,
    metadata: {
      timestamp: new Date().toISOString(),
      tools: [
        {
          vendor: "HASAN ASGAP",
          name: TOOL_NAME,
          version: TOOL_VERSION,
          externalReferences: [
            { type: "website", url: TOOL_INFORMATION_URI },
          ],
        },
      ],
      component: {
        type: "application",
        "bom-ref": buildFileUri,
        name: baseName(buildFileUri),
      },
      properties: [
        { name: "imagelens:command", value: opts.command ?? "diff" },
        { name: "imagelens:build-file", value: buildFileUri },
        { name: "imagelens:image-file-count", value: String(diff.image.fileCount) },
        { name: "imagelens:image-total-size-bytes", value: String(diff.image.totalSizeBytes) },
        {
          name: "imagelens:image-bytes",
          value: diff.image.imageBytes !== undefined ? String(diff.image.imageBytes) : "unknown",
        },
        { name: "imagelens:dead-weight-bytes", value: String(diff.savingsBytes) },
        { name: "imagelens:savings-pct", value: String(diff.savingsPct) },
        { name: "imagelens:snapshot-time", value: diff.runtime.snapshotTime },
        { name: "imagelens:snapshot-processes", value: String(diff.runtime.processes) },
        { name: "imagelens:removed-libraries", value: String(removedCount) },
        { name: "imagelens:kept-libraries", value: String(keptCount) },
      ],
    },
    components,
    properties: [
      {
        name: "imagelens:note",
        value:
          `CycloneDX diff SBOM for ${buildFileUri}: ${removedCount} librar(ies) removed, ${keptCount} kept. ` +
          `Hashes are SHA-256 of the staged ELF bytes when --elf-dir was given; versions are omitted (the image carries no version metadata).` +
          transientNote,
      },
    ],
  };
}
