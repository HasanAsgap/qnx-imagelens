/**
 * Dependency analysis: given a parsed .build file, the ELF info of the
 * binaries it contains, and their sizes, build the dependency graph,
 * compute per-file closure sizes, and flag missing libraries
 * (a DT_NEEDED with no file of that name anywhere in the image —
 * a real, common QNX packaging bug).
 */

import type { BuildFile } from "./parser/buildFile";
import type { ElfInfo } from "./parser/elf";

export interface GraphNode {
  /** Path inside the image, e.g. `/proc/boot/libc.so.3`. */
  path: string;
  /** File name, e.g. `libc.so.3`. */
  name: string;
  /** Size in bytes (0 when unknown). */
  size: number;
  /** Size of this file plus its whole dependency closure. */
  closureSize: number;
  /** Entry kind from the .build file: links are aliases, not files. */
  kind: "file" | "link";
  /** ELF info when the file is a parsed ELF binary (absent otherwise). */
  elf?: {
    /** DT_NEEDED entries, in order. */
    needed: string[];
    /** DT_SONAME, if present. */
    soname?: string;
    /** e_type: 2 = EXEC, 3 = DYN (shared object). */
    type: number;
  };
}

export interface GraphEdge {
  from: string;
  to: string;
}

export interface Analysis {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** DT_NEEDED names that no image file provides. */
  missingLibraries: { neededBy: string; library: string }[];
  totalSize: number;
  fileCount: number;
}

export interface AnalyzerInput {
  build: BuildFile;
  /** ELF info keyed by image path (or by bare file name as fallback). */
  elfByPath: Map<string, ElfInfo>;
  /** File sizes in bytes, keyed the same way as elfByPath. */
  sizes?: Map<string, number>;
}

function baseName(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? path : path.slice(i + 1);
}

/**
 * Resolve a DT_NEEDED name to an image path: exact path match first,
 * then a file whose base name matches.
 */
function resolveNeeded(
  needed: string,
  byName: Map<string, string>,
  byPath: Map<string, string>,
): string | undefined {
  if (byPath.has(needed)) return needed;
  return byName.get(needed);
}

export function analyzeImage(input: AnalyzerInput): Analysis {
  const { build, elfByPath, sizes } = input;

  // Index the files the image contains.
  const files = build.entries.filter((e) => e.kind === "file" || e.kind === "link");
  const byName = new Map<string, string>(); // base name -> image path
  const byPath = new Map<string, string>(); // image path -> image path
  for (const f of files) {
    byPath.set(f.target, f.target);
    if (!byName.has(baseName(f.target))) byName.set(baseName(f.target), f.target);
  }

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const missingLibraries: { neededBy: string; library: string }[] = [];

  const lookupElf = (path: string): ElfInfo | undefined =>
    elfByPath.get(path) ?? elfByPath.get(baseName(path));
  const lookupSize = (path: string): number =>
    sizes?.get(path) ?? sizes?.get(baseName(path)) ?? 0;

  for (const f of files) {
    const elf = lookupElf(f.target);
    nodes.push({
      path: f.target,
      name: baseName(f.target),
      size: lookupSize(f.target),
      closureSize: 0,
      kind: f.kind === "link" ? "link" : "file",
      ...(elf
        ? { elf: { needed: elf.needed, soname: elf.soname, type: elf.type } }
        : {}),
    });
  }

  const nodeSet = new Set(nodes.map((n) => n.path));
  for (const f of files) {
    const elf = lookupElf(f.target);
    if (!elf) continue;
    for (const needed of elf.needed) {
      const resolved = resolveNeeded(needed, byName, byPath);
      if (resolved) {
        if (nodeSet.has(resolved)) edges.push({ from: f.target, to: resolved });
      } else {
        missingLibraries.push({ neededBy: f.target, library: needed });
      }
    }
  }

  // Closure sizes: DFS over edges, cycle-safe.
  const children = new Map<string, string[]>();
  for (const e of edges) {
    const list = children.get(e.from) ?? [];
    list.push(e.to);
    children.set(e.from, list);
  }
  const sizeByPath = new Map(nodes.map((n) => [n.path, n.size]));
  const closure = (path: string, seen: Set<string>): number => {
    if (seen.has(path)) return 0;
    seen.add(path);
    let total = sizeByPath.get(path) ?? 0;
    for (const child of children.get(path) ?? []) total += closure(child, seen);
    return total;
  };
  for (const n of nodes) n.closureSize = closure(n.path, new Set());

  return {
    nodes,
    edges,
    missingLibraries,
    totalSize: nodes.reduce((s, n) => s + n.size, 0),
    fileCount: nodes.length,
  };
}
