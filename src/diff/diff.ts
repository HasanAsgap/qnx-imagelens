/**
 * Static-vs-Runtime Diff — the core of ImageLens.
 *
 * Reconciles the static image (Analysis: .build entries + ELF dependency
 * graph) against one live runtime snapshot (collector JSON): every running
 * process and every ELF object it has mapped, mapped back onto the image
 * graph.
 *
 * Rules (these are the product's claims — they must stay exact):
 *
 * 1. LOADED: an image file is loaded when its basename appears in any
 *    process's MAP_ELF mappings, or when it is a process's `exe` path.
 *    Matching is by BASENAME: the kernel's MAPDEBUG path may be a
 *    host-side build path (see src/collector/PORTING-NOTES.md §3) — and
 *    by DT_SONAME: MAPDEBUG reports a loaded library by its SONAME,
 *    which on QNX is usually versioned (pci_hw-Intel_x86.so.3.1) while
 *    the image file carries the short name (pci_hw-Intel_x86.so).
 *    A loaded name resolves to its image file by basename first,
 *    SONAME second; only a name matching neither is an anomaly.
 *    (Gate 1 run 4, 2026-12-05: basename-only matching verdict "dead"
 *    on 5 LIVE PCI drivers — and the optimizer then removed them, so
 *    the re-boot failed at PCI Services. The SONAME rule is what keeps
 *    the optimizer from deleting a running driver.)
 *    The "/dev/zero" pseudo-object is skipped outright: QNX backs
 *    MAP_ANON mappings with /dev/zero, so every process maps it, and
 *    it is not an image file.
 * 2. DEAD: an ELF shared object with zero mappings. A shared object is
 *    an ET_DYN file that presents as a library: it carries a DT_SONAME,
 *    or its filename is a `.so`. QNX ships nearly everything PIE, so
 *    e_type alone cannot tell a PIE executable (toybox, pidin, ksh —
 *    ET_DYN, no SONAME, no `.so` name) from a library: verified on the
 *    real Gate 1 image, all 50 ELFs split cleanly (SONAME ⟺ `.so`
 *    name ⟺ no PT_INTERP). Dead weight is measured, not guessed.
 * 3. COLD: an ELF executable with zero mappings — e_type ET_EXEC, or
 *    ET_DYN without library markers (a PIE executable). It is NOT dead
 *    weight: utilities run interactively and a single snapshot cannot
 *    prove they never run. Cold files are reported, never
 *    auto-removed. (A longer observation window / Snapshot-Replay is
 *    the honest way to promote a cold binary to dead — out of scope
 *    for this Diff; see the codelab.)
 * 4. REMOVABLE: a dead shared object is removable when no LIVE file
 *    (transitively) DT_NEEDEDs it. A dead lib that a LIVE file needs
 *    is not removable — it is an inconsistency (rule 5), never a
 *    saving. A COLD file that DT_NEEDEDs a dead lib does NOT keep it
 *    in THIS Diff (the lib stays `removable` here), but the OPTIMIZER
 *    applies the full closure guard on top: it keeps any removable lib
 *    that ANY image file — live or cold — DT_NEEDEDs (see
 *    `neededBy` and src/diff/optimizer.ts rule 1b). The old policy
 *    ("removable, but disclose the cold needer wherever the saving is
 *    quoted") is SUPERSEDED: the re-judge (A8, 10 Dec 2026) proved
 *    that removing a cold-needer lib is a real safety bug — the
 *    11-library Gate 1 image broke slog2info (libslog2parse.so.1)
 *    and printed ldd:FATAL for libjail.so.1 on re-boot. The
 *    headline variant is now the one the Optimizer actually ships:
 *    9 libraries, with both guards applied.
 *    (Gate 1, 2026-12-05: exactly one such case; the re-run Diff
 *    flags it as a `missing-library` anomaly when the lib is gone.)
 * 5. INCONSISTENCY: a live file DT_NEEDEDs a lib that the snapshot
 *    never saw mapped. A running process maps its NEEDED libraries at
 *    exec time (lazy binding defers symbol resolution, not mapping),
 *    so this means the snapshot is stale/incomplete — flag it, do not
 *    silently count the lib as dead.
 * 6. DISK-LOADED: a runtime object with no file in the image (e.g.
 *    /system/bin/* services that live on the disk image, not the IFS)
 *    is reported as an anomaly of kind "mapped-but-not-in-image". It
 *    is NOT dead weight and NOT removable via .build.
 * 7. ALIASES: [type=link] entries are aliases, not files — never
 *    counted as dead, never removed, never sized.
 * 8. DATA: non-ELF files (scripts, configs, data) are never counted.
 *
 * Savings = sum of sizes of `removable` files. The headline % uses the
 * real IFS size when the caller supplies it (imageBytes), otherwise the
 * sum of known file sizes.
 */

import type { Analysis } from "../analyzer";
import {
  MAP_ELF,
  type DiffAnomaly,
  type DiffFileRow,
  type DiffResult,
  type FileVerdict,
  type RuntimeSnapshot,
} from "./types";

function baseName(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? path : path.slice(i + 1);
}

export interface DiffOptions {
  /** Real IFS size in bytes (headline % denominator). */
  imageBytes?: number;
}

export function diffStaticVsRuntime(
  analysis: Analysis,
  buildFileName: string,
  runtime: RuntimeSnapshot,
  opts: DiffOptions = {},
): DiffResult {
  if (runtime.schemaVersion !== 1) {
    throw new Error(
      `unsupported runtime snapshot schemaVersion ${runtime.schemaVersion} (want 1)`,
    );
  }

  // ---- index the image -------------------------------------------------
  const byName = new Map<string, number>(); // basename -> node index
  analysis.nodes.forEach((n, i) => {
    if (!byName.has(n.name)) byName.set(n.name, i);
  });
  // SONAME index: DT_SONAME -> image basename. The kernel reports a
  // loaded library by its SONAME (usually versioned: *.so.3.1), while
  // the image file carries the short name (*.so). See rule 1.
  const bySoname = new Map<string, string>();
  for (const n of analysis.nodes) {
    const soname = n.elf?.soname;
    if (soname && soname !== n.name && !bySoname.has(soname)) {
      bySoname.set(soname, n.name);
    }
  }
  // reverse DT_NEEDED edges: lib basename -> set of needing node paths
  const neededBy = new Map<string, Set<string>>();
  for (const e of analysis.edges) {
    const to = baseName(e.to);
    const set = neededBy.get(to) ?? new Set<string>();
    set.add(e.from);
    neededBy.set(to, set);
  }

  // ---- index the runtime ----------------------------------------------
  // basename -> set of pids that mapped it (MAP_ELF maps + exe paths)
  const loadedBy = new Map<string, Set<number>>();
  const markLoaded = (name: string, pid: number) => {
    if (!name) return;
    const set = loadedBy.get(name) ?? new Set<number>();
    set.add(pid);
    loadedBy.set(name, set);
  };
  const mappedButNotInImage = new Map<string, Set<number>>(); // basename -> pids
  for (const proc of runtime.processes) {
    // The exe path counts as a mapping: a process whose main executable
    // is not in the image (a /system/bin disk service, or the kernel
    // itself — started from the .bootstrap block, not a buildfile entry)
    // is a mapped-but-not-in-image anomaly, even when its map entries
    // carry no MAP_ELF flag (the kernel's own mapping is not an ELF).
    const exeName = baseName(proc.exe);
    markLoaded(exeName, proc.pid);
    if (exeName && !byName.has(exeName)) {
      const set = mappedButNotInImage.get(exeName) ?? new Set<number>();
      set.add(proc.pid);
      mappedButNotInImage.set(exeName, set);
    }
    for (const m of proc.maps) {
      if (!(m.flags & MAP_ELF)) continue;
      if (!m.object) continue;
      const rawName = baseName(m.object);
      // "/dev/zero" is the anonymous-mapping pseudo-object (rule 1) —
      // not an image file, never an anomaly, never loaded.
      if (rawName === "zero") continue;
      // Resolve a versioned SONAME to the image file that carries it.
      const name = byName.has(rawName)
        ? rawName
        : (bySoname.get(rawName) ?? rawName);
      markLoaded(name, proc.pid);
      if (!byName.has(name)) {
        const set = mappedButNotInImage.get(name) ?? new Set<number>();
        set.add(proc.pid);
        mappedButNotInImage.set(name, set);
      }
    }
  }
  const loadedNames = new Set(loadedBy.keys());

  // ---- per-file verdicts ------------------------------------------------
  const rows: DiffFileRow[] = [];
  const warnings: string[] = [];
  // A shared object is an ET_DYN file that presents as a library
  // (DT_SONAME, or a `.so` filename). An ET_DYN file with neither is a
  // position-independent EXECUTABLE — QNX ships nearly everything PIE —
  // and must verdict "cold", never "dead": the Optimizer must not
  // delete toybox/pidin/ksh from an image (Gate 1, 2026-12-05: the
  // pre-fix rule verdict "dead" on all 30+ unmapped PIE utilities,
  // 8.27 MB of false dead weight on the real image).
  const isSharedObject = (node: (typeof analysis.nodes)[number]): boolean =>
    node.elf !== undefined &&
    node.elf.type === 3 &&
    (node.elf.soname !== undefined || /\.so(\.|$)/.test(node.name));
  for (const node of analysis.nodes) {
    const pids = [...(loadedBy.get(node.name) ?? [])].sort((a, b) => a - b);
    let verdict: FileVerdict;
    let reason: string;
    if (node.kind === "link") {
      verdict = "alias";
      reason = `alias of ${node.path} — not a file of its own`;
    } else if (!node.elf) {
      verdict = "data";
      reason = "not an ELF file (script, config or data) — never counted";
    } else if (pids.length > 0) {
      verdict = "loaded";
      reason = `mapped by ${pids.length} process(es): ${pids.join(", ")}`;
    } else if (node.elf.type === 2 || !isSharedObject(node)) {
      verdict = "cold";
      reason =
        "executable never mapped in this snapshot — may run interactively; " +
        "not auto-removable (needs a longer observation window)";
    } else {
      verdict = "dead";
      reason = "shared object never mapped by any process in this snapshot";
    }
    rows.push({
      path: node.path,
      name: node.name,
      size: node.size,
      verdict,
      loadedByPids: pids,
      removable: false, // computed below (rule 4)
      reason,
    });
  }

  // ---- anomalies --------------------------------------------------------
  const anomalies: DiffAnomaly[] = [];
  // (a) static missing libraries, carried through from the analysis.
  for (const m of analysis.missingLibraries) {
    anomalies.push({
      kind: "missing-library",
      subject: m.library,
      detail: `DT_NEEDED by ${m.neededBy} but no file of that name is in the image`,
    });
  }
  // (b) declared-but-not-mapped: a LIVE file needs a lib nobody mapped.
  for (const e of analysis.edges) {
    if (!loadedNames.has(baseName(e.from))) continue; // needer not live
    if (loadedNames.has(baseName(e.to))) continue; // lib is mapped
    anomalies.push({
      kind: "declared-but-not-mapped",
      subject: baseName(e.to),
      detail:
        `live ${e.from} DT_NEEDEDs ${e.to}, but no process mapped it in ` +
        `this snapshot — snapshot may be stale; do not count as dead weight`,
    });
  }
  // (c) mapped-but-not-in-image (disk-loaded objects).
  for (const [name, pids] of [...mappedButNotInImage.entries()].sort()) {
    anomalies.push({
      kind: "mapped-but-not-in-image",
      subject: name,
      detail:
        `mapped by pid(s) ${[...pids].sort((a, b) => a - b).join(", ")} but ` +
        `no file of that name is in the image (e.g. a /system/bin service ` +
        `on the disk image, not the IFS) — not removable via .build`,
    });
  }

  // ---- removable: live-reachability (rule 4) ---------------------------
  // A file is KEPT when it is live, or when a live file (transitively)
  // DT_NEEDEDs it. Everything dead and not kept is removable. This is
  // cycle-safe: a ring of dead libs with no live dependent is removable
  // as a group, while a dead lib a live file needs stays kept (rule 5).
  const rowByPath = new Map(rows.map((r) => [r.path, r]));
  const edgesByFrom = new Map<string, string[]>();
  for (const e of analysis.edges) {
    const list = edgesByFrom.get(e.from) ?? [];
    list.push(e.to);
    edgesByFrom.set(e.from, list);
  }
  const kept = new Set<string>();
  const queue: string[] = [];
  for (const r of rows) {
    if (r.verdict === "loaded") {
      kept.add(r.path);
      queue.push(r.path);
    }
  }
  while (queue.length > 0) {
    const cur = queue.pop()!;
    for (const to of edgesByFrom.get(cur) ?? []) {
      if (!kept.has(to)) {
        kept.add(to);
        queue.push(to);
      }
    }
  }
  const dead = rows.filter((r) => r.verdict === "dead");
  for (const d of dead) {
    if (kept.has(d.path)) {
      const needers = neededBy.get(d.name) ?? new Set<string>();
      const liveNeeders = [...needers].filter((n) => {
        const nr = rowByPath.get(n);
        return nr?.verdict === "loaded";
      });
      warnings.push(
        `${d.path} is dead in this snapshot but ` +
          (liveNeeders.length > 0
            ? `live ${liveNeeders.join(", ")} DT_NEEDEDs it`
            : `a live file transitively needs it`) +
          ` — snapshot may be stale; kept, not removed`,
      );
    }
  }
  for (const r of rows) {
    if (r.verdict === "dead" && !kept.has(r.path)) {
      r.removable = true;
      r.reason += "; removable — no live dependent";
    }
  }

  const deadWeight = rows.filter((r) => r.verdict === "dead");
  const coldBinaries = rows.filter((r) => r.verdict === "cold");
  const removableRows = rows.filter((r) => r.removable);
  const savingsBytes = removableRows.reduce((s, r) => s + r.size, 0);
  const denom = opts.imageBytes ?? analysis.totalSize;
  const savingsPct = denom > 0 ? (savingsBytes / denom) * 100 : 0;

  // Reverse DT_NEEDED index for the Optimizer's closure guard
  // (rule 4): every needer, live or cold, sorted, by lib basename.
  // The `neededBy` map above is keyed by basename already (it was
  // built from baseName(e.to)); sort each needer list for stable output.
  const neededByRecord: Record<string, string[]> = {};
  for (const [lib, needers] of [...neededBy.entries()].sort()) {
    neededByRecord[lib] = [...needers].sort();
  }

  if (runtime.errors && runtime.errors > 0) {
    warnings.push(
      `collector skipped ${runtime.errors} process(es) during the walk — ` +
        `the snapshot may be incomplete; re-run the collector if the ` +
        `dead-weight list looks wrong`,
    );
  }

  return {
    schemaVersion: 1,
    generator: "imagelens-diff 0.1.0",
    image: {
      buildFile: buildFileName,
      fileCount: analysis.fileCount,
      totalSizeBytes: analysis.totalSize,
      ...(opts.imageBytes ? { imageBytes: opts.imageBytes } : {}),
    },
    runtime: {
      snapshotTime: runtime.generatedIso,
      synthetic: runtime.synthetic,
      processes: runtime.processes.length,
      distinctLoadedObjects: loadedNames.size,
    },
    rows,
    deadWeight,
    coldBinaries,
    removable: removableRows,
    neededBy: neededByRecord,
    anomalies,
    savingsBytes,
    savingsPct,
    warnings,
  };
}

/** One-line human summary of a Diff result (CLI + logs). */
export function summarizeDiff(d: DiffResult): string {
  const lines: string[] = [];
  lines.push(
    `Diff: ${d.image.fileCount} image files, ${d.runtime.processes} live processes, ` +
      `${d.runtime.distinctLoadedObjects} distinct objects loaded`,
  );
  lines.push(
    `Dead weight: ${d.deadWeight.length} shared object(s), ` +
      `${d.removable.length} removable, saving ${d.savingsBytes} bytes ` +
      `(${d.savingsPct.toFixed(1)}% of image)`,
  );
  for (const r of d.removable) {
    lines.push(`  - ${r.path} (${r.size} bytes)`);
  }
  if (d.coldBinaries.length) {
    lines.push(
      `Cold executables (reported, NOT removed): ${d.coldBinaries.length}`,
    );
  }
  if (d.anomalies.length) {
    lines.push(`Anomalies: ${d.anomalies.length}`);
    for (const a of d.anomalies) lines.push(`  ! [${a.kind}] ${a.subject}: ${a.detail}`);
  }
  for (const w of d.warnings) lines.push(`WARN: ${w}`);
  return lines.join("\n");
}
