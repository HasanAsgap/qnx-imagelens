#!/usr/bin/env node
/**
 * ImageLens CLI (Day 1–2 scope; QEMU launch + live monitor land on Days 3–4
 * once the SDP is installed — see BUILD-PLAN.md).
 *
 *   imagelens parse    <file.build> [--json]
 *   imagelens analyze  <file.build> [--elf-dir <dir>] [--json | --format sarif] [--advise]
 *   imagelens diff     <file.build> --runtime <snapshot.json> [--runtime <snapshot.json> ...]
 *                      [--elf-dir <dir>] [--image-bytes N] [--json | --format sarif | --format cyclonedx]
 *                      [--transient-log <file> ...] [--disk-elf-dir <dir>] [--boot-log <file>] [--advise]
 *   imagelens optimize <file.build> --runtime <snapshot.json> [--runtime <snapshot.json> ...]
 *                      [--elf-dir <dir>] [--ifs <file.ifs>] --out <file>
 *                      [--image-bytes N] [--protect <lib> ...]
 *                      [--boot-log <file>] [--disk-elf-dir <dir>] [--transient-log <file> ...]
 *                      [--json | --format sarif | --format cyclonedx] [--advise]
 *   imagelens inspect-ifs <file.ifs> [--json]
 *   imagelens serve --ssh <user@host> [--ssh-port N] [--key <file>]
 *                      [--interval <seconds>] [--port <local>] [--once] [--json]
 *
 * --transient-log <file> (repeatable, diff/optimize, A16 Rank 5):
 * proactively protect libraries loaded only by short-lived boot
 * binaries. Each file is an LD_DEBUG=libs trace (stderr of ldqnx)
 * or traceprinter-decoded kernel-trace text (auto-detected by
 * content). LD_DEBUG lines (`libs: dlopen("...",N)` and
 * `libs: load_object: attempt load of ...`) name the loaded library;
 * the loader binary is recorded only when the trace itself names it
 * (`# loader: <binary>`, an `=== LD_DEBUG=libs <binary>:` header,
 * or an `=== TEST <n>: <binary>:` header) — otherwise the load is
 * still protected, with the trace file + line cited and the loader
 * reported as unknown. Traceprinter text names transient PROCESSES
 * (PROCCREATE_NAME) but no libraries, so it is reported as
 * processes only, never as library evidence. The guard needs no
 * --boot-log and no failed boot: on the real Gate 1 data the A15
 * `ifconfig` trace alone keeps libjail.so.1 and reproduces the
 * shipped 9-library variant (451,952 bytes). See
 * src/diff/transient.ts and docs/evidence/transient-load/.
 *
 * --format cyclonedx (diff/optimize, A16 Rank 6a): emit a CycloneDX
 * 1.6 SBOM (see src/sbom.ts) — one component per library, scope
 * "excluded" for removed libraries and "required" for kept ones,
 * SHA-256 hashes only when --elf-dir was given (no hash is ever
 * guessed), versions omitted (the image carries none). No CVE data
 * is included or claimed.
 *
 * --advise (analyze/diff/optimize, A16 Rank 6b): append the opt-in
 * heuristic advisor (see src/diff/advisor.ts) — one KEEP / REMOVE /
 * INVESTIGATE recommendation per library, each citing the evidence
 * it rests on (DT_NEEDED needer, dlopen string, boot-log FATAL,
 * transient trace, live mapping). Deterministic rules, offline, no
 * AI/LLM, no network. A REMOVE recommendation is scoped to the
 * evidence given; template-constructed dlopen names and untraced
 * loaders stay invisible, and --boot-log remains the safety net.
 *
 * --protect <lib> (repeatable, optimize only): a library basename that
 * must never be removed, even when the Diff says it is removable.
 * Covers runtime (dlopen) loads no static analysis can see — a library
 * loaded by a disk service or lazily at runtime has no DT_NEEDED edge
 * anywhere in the image (Gate 1: libjail.so.1 — the 11-library image
 * printed `ldd:FATAL: Could not load library libjail.so.1` during
 * Networking startup on re-boot). The DT_NEEDED closure guard (any
 * image file, live or cold) is automatic and needs no flag; --protect
 * is only for the dlopen case, and each entry must cite its runtime
 * evidence in the report.
 *
 * --boot-log <file> / --disk-elf-dir <dir> (optimize only): derive the
 * same protection AUTOMATICALLY, with no --protect flag (Rule 1d, see
 * src/diff/runtimeGuard.ts). --boot-log reads a re-boot serial log and
 * keeps every library named in an `ldd:FATAL` line (two-pass workflow:
 * optimize once, rebuild, re-boot, feed the log back). --disk-elf-dir
 * scans the ELFs of disk-loaded binaries (from the Diff's
 * mapped-but-not-in-image anomalies) for DT_NEEDED entries and
 * dlopen `.so` string references. Both sources cite their evidence
 * verbatim in the kept reason; when neither flag is given, behavior
 * is exactly as before.
 *
 * serve (see src/serve.ts): poll /dev/imagelens on a live QNX target
 * over SSH and expose the latest snapshot as local JSON
 * (http://127.0.0.1:<port>/snapshot) for the workbench Live Monitor,
 * or print one snapshot with --once. The target must run the
 * collector with --serve (src/collector/resmgr.c).
 *
 * --format sarif emits a SARIF 2.1.0 run (see src/sarif.ts) for GitHub
 * code scanning / CI gates instead of the human-readable text.
 *
 * --ifs: cross-check every removed file against the real IFS table and
 * use the IFS image_size as the headline % denominator (unless
 * --image-bytes is given explicitly).
 *
 * inspect-ifs reads the FILE TABLE of a real IFS image on the host
 * (startup header -> "imagefs" header -> dirents), verifies the
 * trailer SHA-512, and lists every file/dir/symlink with its stored
 * size. No SDP, no target, no mkifs log needed.
 *
 * --elf-dir: a directory of ELF binaries named like the image files; each
 * one is parsed for DT_NEEDED and used to build the dependency graph.
 * --runtime: an imagelens-runtime/v1 snapshot JSON from the native target
 * collector (src/collector/) or a synthetic fixture in
 * samples/synthetic-runtime/. Repeatable for `diff` / `optimize`: with
 * more than one snapshot the CLI merges them first (see
 * src/diff/merge.ts) and diffs the union, so a library counts as dead
 * only when no process mapped it in ANY snapshot. One snapshot behaves
 * exactly as before.
 * --image-bytes: the real IFS size in bytes; the headline saving % uses
 * it as the denominator (otherwise the sum of known file sizes).
 */
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseBuildFile, parseElf, parseIfs, summarizeIfs } from "./parser";
import { analyzeImage } from "./analyzer";
import { diffStaticVsRuntime, summarizeDiff, optimizeBuildfile, mergeRuntimeSnapshots, detectRuntimeLoads, parseBootLogFatals, scanDiskElfNeeds, parseTransientLog, buildAdvice, buildStaticAdvice, summarizeAdvice } from "./diff";
import {
  parseExportedSymbols,
  formatDeadExports,
  summarizeDeadExportTotals,
  formatDeadExportSummary,
} from "./diff/advisor";
import type { ExportedSymbol } from "./diff/advisor";
import type { RuntimeSnapshot, TransientLoad, TransientProcess, AdviceEntry } from "./diff";
import { analysisToSarif, diffToSarif } from "./sarif";
import { diffToCycloneDx } from "./sbom";
import { runServe } from "./serve";

function usage(): never {
  console.error(
    "Usage:\n" +
      "  imagelens parse    <file.build> [--json]\n" +
      "  imagelens analyze  <file.build> [--elf-dir <dir>] [--json | --format sarif] [--advise]\n" +
      "  imagelens diff     <file.build> --runtime <snapshot.json> [--runtime <snapshot.json> ...] [--elf-dir <dir>] [--image-bytes N] [--json | --format sarif | --format cyclonedx] [--transient-log <file> ...] [--disk-elf-dir <dir>] [--boot-log <file>] [--advise]\n" +
      "  imagelens optimize <file.build> --runtime <snapshot.json> [--runtime <snapshot.json> ...] [--elf-dir <dir>] [--ifs <file.ifs>] --out <file> [--image-bytes N] [--protect <lib> ...] [--boot-log <file>] [--disk-elf-dir <dir>] [--transient-log <file> ...] [--json | --format sarif | --format cyclonedx] [--advise]\n" +
      "  imagelens inspect-ifs <file.ifs> [--json]\n" +
      "  imagelens serve --ssh <user@host> [--ssh-port N] [--key <file>] [--interval <seconds>] [--port <local>] [--once] [--json]",
  );
  process.exit(2);
}

function flagValue(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i !== -1 ? args[i + 1] : undefined;
}

/** All values of a repeatable `--flag <value>` flag, in order. */
function flagValues(args: string[], flag: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length - 1; i++) {
    if (args[i] === flag) out.push(args[i + 1]);
  }
  return out;
}

function readElfDir(elfDir: string): {
  elfByPath: Map<string, ReturnType<typeof parseElf>>;
  sizes: Map<string, number>;
} {
  const elfByPath = new Map<string, ReturnType<typeof parseElf>>();
  const sizes = new Map<string, number>();
  for (const name of fs.readdirSync(elfDir)) {
    const full = path.join(elfDir, name);
    if (!fs.statSync(full).isFile()) continue;
    const buf = fs.readFileSync(full);
    try {
      elfByPath.set(name, parseElf(buf));
      sizes.set(name, buf.length);
    } catch {
      // Not an ELF (e.g. a script or data file) — skip silently.
    }
  }
  return { elfByPath, sizes };
}

/** SHA-256 hex digests of the raw files in an ELF directory, by basename. */
function hashElfDir(elfDir: string): Map<string, string> {
  const hashes = new Map<string, string>();
  for (const name of fs.readdirSync(elfDir)) {
    const full = path.join(elfDir, name);
    try {
      if (!fs.statSync(full).isFile()) continue;
      hashes.set(name, crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex"));
    } catch {
      // Unreadable — skip silently; the SBOM simply omits that hash.
    }
  }
  return hashes;
}

/**
 * Exported dynamic symbols for the advice rows' libraries (A18),
 * read from --elf-dir with the pure-TS .dynsym reader. Only files
 * whose basename is in `names` are parsed. A file that is not an ELF
 * or has no usable .dynsym is left out of the map — the advisor then
 * labels that library "symbols unknown", never zero. `elfDirFiles`
 * lists every file present, so the advisor can tell "not in
 * --elf-dir" apart from "no .dynsym in ELF file".
 */
function readElfDirExportedSymbols(
  elfDir: string,
  names: Set<string>,
): { exportedSymbols: Record<string, ExportedSymbol[]>; elfDirFiles: string[] } {
  const exportedSymbols: Record<string, ExportedSymbol[]> = {};
  const elfDirFiles: string[] = [];
  for (const name of fs.readdirSync(elfDir)) {
    const full = path.join(elfDir, name);
    try {
      if (!fs.statSync(full).isFile()) continue;
    } catch {
      continue;
    }
    elfDirFiles.push(name);
    if (!names.has(name)) continue;
    try {
      const symbols = parseExportedSymbols(fs.readFileSync(full));
      if (symbols !== null) exportedSymbols[name] = symbols;
    } catch {
      // Unreadable — stays unknown, honestly labelled by the advisor.
    }
  }
  return { exportedSymbols, elfDirFiles };
}

/** Read + parse every --transient-log file (LD_DEBUG or traceprinter text). */
function readTransientLogs(logPaths: string[]): {
  loads: TransientLoad[];
  processes: TransientProcess[];
} {
  const loads: TransientLoad[] = [];
  const processes: TransientProcess[] = [];
  for (const p of logPaths) {
    let text: string;
    try {
      text = fs.readFileSync(p, "utf8");
    } catch (err) {
      console.error(`imagelens: cannot read transient log '${p}': ${(err as Error).message}`);
      process.exit(1);
    }
    const parsed = parseTransientLog(text, p);
    loads.push(...parsed.loads);
    processes.push(...parsed.processes);
    for (const w of parsed.warnings) console.error(`WARN: transient log '${p}': ${w}`);
  }
  return { loads, processes };
}

/** Human-readable transient-load summary lines (diff/optimize output). */
function transientSummaryLines(
  loads: TransientLoad[],
  processes: TransientProcess[],
  deadNames: Set<string>,
): string[] {
  const lines: string[] = [];
  if (loads.length > 0) {
    lines.push(`Transient loads observed (LD_DEBUG, proactive — not in the /proc snapshot): ${loads.length}`);
    for (const load of loads) {
      const loader = load.loader !== null ? `${load.loader} loads ` : "";
      const wouldProtect = deadNames.has(load.library) ? " — would auto-protect this dead library" : "";
      lines.push(`  * ${loader}${load.library} (${load.kind}${load.loaded ? ", loaded" : ", load attempted"}, ${load.source}:${load.line})${wouldProtect}`);
    }
  }
  if (processes.length > 0) {
    const names = [...new Set(processes.map((p) => p.name))].sort();
    const events = processes.reduce((s, p) => s + p.occurrences, 0);
    lines.push(
      `Transient processes seen in tracelogger decode (${events} creation event(s), ${names.length} unique): ${names.join(", ")}`,
    );
    lines.push("  (kernel trace names processes only — no library evidence; use LD_DEBUG=libs traces for library loads)");
  }
  return lines;
}

/** Human-readable advisor section (printed when --advise is given). */
function adviceSectionLines(advice: AdviceEntry[]): string[] {
  const lines: string[] = [];
  lines.push("Advisor (heuristic, offline — no AI/LLM, no network):");
  for (const entry of advice) lines.push(`  ${summarizeAdvice(entry)}`);
  const deadExportTotals = summarizeDeadExportTotals(advice);
  if (deadExportTotals !== null) lines.push(`  ${formatDeadExportSummary(deadExportTotals)}`);
  lines.push(
    "  Caveat: a REMOVE recommendation covers only the evidence given (DT_NEEDED graph, scanned disk binaries, transient traces, boot log). " +
      "A template-constructed dlopen (e.g. lib%s.so) or a loader nobody traced stays invisible — the --boot-log guard remains the safety net.",
  );
  return lines;
}

/** Embed advisor entries into a CycloneDX document's properties array. */
function embedAdviceInCycloneDx(sbom: object, advice: AdviceEntry[]): object {
  const doc = sbom as { properties?: { name: string; value: string }[] };
  if (!Array.isArray(doc.properties)) doc.properties = [];
  for (const entry of advice) {
    const dead = entry.deadExports ? ` ${formatDeadExports(entry.deadExports)}.` : "";
    doc.properties.push({
      name: `imagelens:advice:${entry.library}`,
      value: `${entry.recommendation.toUpperCase()} (risk ${entry.risk}): ${entry.reasons[0]}${dead}`,
    });
  }
  return doc;
}

function main(): void {
  const args = process.argv.slice(2);
  const cmd = args[0];
  // serve takes no <file.build> — route it before the file-based parsing.
  if (cmd === "serve") {
    runServe(args.slice(1));
    return;
  }
  if (cmd !== "parse" && cmd !== "analyze" && cmd !== "diff" && cmd !== "optimize" && cmd !== "inspect-ifs") usage();
  const file = args[1];
  if (!file) usage();
  const asJson = args.includes("--json");
  const format = flagValue(args, "--format");
  if (format !== undefined && format !== "sarif" && format !== "cyclonedx") {
    console.error(`imagelens: --format must be 'sarif' or 'cyclonedx' (got '${format}')`);
    process.exit(2);
  }
  if (format === "cyclonedx" && cmd !== "diff" && cmd !== "optimize") {
    console.error("imagelens: --format cyclonedx is only supported for 'diff' and 'optimize'");
    process.exit(2);
  }
  const asSarif = format === "sarif";
  const asCycloneDx = format === "cyclonedx";
  const wantAdvice = args.includes("--advise");
  if (wantAdvice && cmd !== "analyze" && cmd !== "diff" && cmd !== "optimize") {
    console.error("imagelens: --advise is only supported for 'analyze', 'diff' and 'optimize'");
    process.exit(2);
  }

  // inspect-ifs takes a binary IFS image, not a .build file.
  if (cmd === "inspect-ifs") {
    let img;
    try {
      img = parseIfs(fs.readFileSync(file));
    } catch (err) {
      console.error(`imagelens: cannot inspect '${file}': ${(err as Error).message}`);
      process.exit(1);
    }
    if (asJson) {
      console.log(JSON.stringify(img, null, 2));
    } else {
      console.log(summarizeIfs(img));
    }
    return;
  }

  const elfDir = flagValue(args, "--elf-dir");
  const outPath = flagValue(args, "--out");
  const imageBytesRaw = flagValue(args, "--image-bytes");
  const imageBytes = imageBytesRaw !== undefined ? Number(imageBytesRaw) : undefined;
  if (imageBytesRaw !== undefined && (!Number.isFinite(imageBytes) || imageBytes! <= 0)) {
    console.error(`imagelens: --image-bytes must be a positive number (got '${imageBytesRaw}')`);
    process.exit(2);
  }

  const text = fs.readFileSync(file, "utf8");
  const dir = path.dirname(path.resolve(file));
  const build = parseBuildFile(text, file, (inc) => {
    const p = path.resolve(dir, inc);
    return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : undefined;
  });

  if (cmd === "parse") {
    if (asJson) {
      console.log(JSON.stringify(build, null, 2));
    } else {
      console.log(`Parsed ${file}: ${build.entries.length} entries, ` +
        `${build.searchPaths.length} search path(s), ${build.warnings.length} warning(s)`);
      for (const e of build.entries) {
        const src = e.source ? ` = ${e.source}` : "";
        const attrs = e.attributes.length
          ? ` [${e.attributes.map((a) => a.raw).join(", ")}]` : "";
        console.log(`  ${e.kind.padEnd(9)} ${e.target}${src}${attrs}`);
      }
      for (const w of build.warnings) console.log(`  WARN: ${w}`);
    }
    return;
  }

  // analyze / diff / optimize share the static analysis.
  const { elfByPath, sizes } = elfDir
    ? readElfDir(elfDir)
    : { elfByPath: new Map(), sizes: new Map() };
  const analysis = analyzeImage({ build, elfByPath, sizes });

  if (cmd === "analyze") {
    const advice = wantAdvice ? buildStaticAdvice(analysis) : undefined;
    if (asSarif) {
      console.log(JSON.stringify(analysisToSarif(analysis, build, file), null, 2));
      if (advice) {
        for (const line of adviceSectionLines(advice)) console.error(line);
      }
    } else if (asJson) {
      console.log(
        JSON.stringify(
          advice ? { ...analysis, advice } : analysis,
          null,
          2,
        ),
      );
    } else {
      console.log(`Image: ${file}`);
      console.log(`  files: ${analysis.fileCount}, total size: ${analysis.totalSize} bytes`);
      console.log(`  dependency edges: ${analysis.edges.length}`);
      for (const e of analysis.edges) console.log(`    ${e.from} -> ${e.to}`);
      if (analysis.missingLibraries.length) {
        console.log(`  MISSING LIBRARIES (${analysis.missingLibraries.length}):`);
        for (const m of analysis.missingLibraries) {
          console.log(`    ${m.library} (needed by ${m.neededBy})`);
        }
      } else {
        console.log("  missing libraries: none");
      }
      const top = [...analysis.nodes].sort((a, b) => b.closureSize - a.closureSize).slice(0, 5);
      console.log("  largest by closure size:");
      for (const n of top) console.log(`    ${n.path}: ${n.size} bytes (closure ${n.closureSize})`);
      if (advice) {
        for (const line of adviceSectionLines(advice)) console.log(line);
      }
    }
    if (build.warnings.length) {
      for (const w of build.warnings) console.error(`WARN: ${w}`);
    }
    return;
  }

  // diff / optimize need a runtime snapshot. --runtime is repeatable:
  // one file behaves exactly as before; several are merged into their
  // union first (src/diff/merge.ts) and the union is what gets diffed.
  const runtimePaths = flagValues(args, "--runtime");
  if (runtimePaths.length === 0) {
    console.error(`imagelens: '${cmd}' requires --runtime <snapshot.json>`);
    process.exit(2);
  }
  const snapshots: RuntimeSnapshot[] = [];
  for (const p of runtimePaths) {
    try {
      snapshots.push(JSON.parse(fs.readFileSync(p, "utf8")) as RuntimeSnapshot);
    } catch (err) {
      console.error(`imagelens: cannot read runtime snapshot '${p}': ${(err as Error).message}`);
      process.exit(1);
    }
  }
  let runtime: RuntimeSnapshot;
  if (snapshots.length === 1) {
    runtime = snapshots[0];
  } else {
    try {
      runtime = mergeRuntimeSnapshots(snapshots);
    } catch (err) {
      console.error(`imagelens: cannot merge runtime snapshots: ${(err as Error).message}`);
      process.exit(1);
    }
    if (!asJson && !asSarif) {
      console.error(
        `imagelens: merged ${snapshots.length} runtime snapshots ` +
          `(${runtime.processes.length} processes, ` +
          `${runtime.generatedIso})`,
      );
    }
  }
  const diff = diffStaticVsRuntime(analysis, file, runtime, { imageBytes });

  // Rank 5 (A16): proactive transient-load capture. --transient-log
  // is repeatable; each file is an LD_DEBUG=libs trace or
  // traceprinter-decoded kernel trace (auto-detected by content).
  // The parsed loads feed the optimize guard below (no --boot-log
  // and no failed boot needed) and the diff advisor.
  const transientLogPaths = flagValues(args, "--transient-log");
  const { loads: transientLoads, processes: transientProcesses } =
    readTransientLogs(transientLogPaths);
  // --boot-log / --disk-elf-dir evidence, shared by the diff advisor
  // and the optimize guard (Rule 1d). The boot log is read once here;
  // on diff it feeds the advisor only (a diff removes nothing).
  const bootLogPath = flagValue(args, "--boot-log");
  const diskElfDir = flagValue(args, "--disk-elf-dir");
  let bootLogText: string | undefined;
  if (bootLogPath !== undefined) {
    try {
      bootLogText = fs.readFileSync(bootLogPath, "utf8");
    } catch (err) {
      console.error(`imagelens: cannot read boot log '${bootLogPath}': ${(err as Error).message}`);
      process.exit(1);
    }
  }
  const diskSubjects = diff.anomalies
    .filter((a) => a.kind === "mapped-but-not-in-image")
    .map((a) => a.subject.split("/").pop()!)
    .filter((s, i, arr) => s && arr.indexOf(s) === i);
  const deadCandidates = diff.deadWeight.map((r) => r.path.split("/").pop()!);
  const diskElfRefs =
    diskElfDir !== undefined
      ? scanDiskElfNeeds(diskElfDir, diskSubjects, deadCandidates)
      : [];
  /** Advice entries for this diff (shared by the diff/optimize branches). */
  function buildDiffAdvice(): AdviceEntry[] {
    const rows = diff.rows
      .filter(
        (r) => r.verdict === "dead" || (r.verdict === "loaded" && /\.so(\.|$)/.test(r.name)),
      )
      .map((r) => ({
        path: r.path,
        name: r.name,
        size: r.size,
        verdict: r.verdict as "dead" | "loaded",
        removable: r.removable,
        loadedByPids: r.loadedByPids,
      }));
    // A18: symbol-level dead-export grouping from --elf-dir (when
    // given). Without --elf-dir every REMOVE entry is honestly
    // labelled "symbols unknown (no --elf-dir)".
    const { exportedSymbols, elfDirFiles } =
      elfDir !== undefined
        ? readElfDirExportedSymbols(elfDir, new Set(rows.map((r) => r.name)))
        : { exportedSymbols: {}, elfDirFiles: [] as string[] };
    return buildAdvice({
      rows,
      neededBy: diff.neededBy,
      verdictByPath: new Map(diff.rows.map((r) => [r.path, r.verdict])),
      ...(transientLoads.length > 0 ? { transientLoads } : {}),
      ...(bootLogText !== undefined
        ? { bootLogFatals: parseBootLogFatals(bootLogText) }
        : {}),
      ...(diskElfRefs.length > 0
        ? {
            dlopenRefs: diskElfRefs.map((e) => ({
              library: e.library,
              evidence: e.evidence,
            })),
          }
        : {}),
      ...(elfDir !== undefined ? { exportedSymbols, elfDirGiven: true, elfDirFiles } : {}),
    });
  }

  if (cmd === "diff") {
    const deadNames = new Set(diff.deadWeight.map((r) => r.name));
    const transientLines = transientSummaryLines(transientLoads, transientProcesses, deadNames);
    const advice = wantAdvice ? buildDiffAdvice() : undefined;
    if (asSarif) {
      console.log(JSON.stringify(diffToSarif(diff, build, file), null, 2));
      for (const line of transientLines) console.error(line);
      if (advice) {
        for (const line of adviceSectionLines(advice)) console.error(line);
      }
    } else if (asCycloneDx) {
      let sbom = diffToCycloneDx(diff, file, {
        ...(elfDir ? { hashes: hashElfDir(elfDir) } : {}),
        ...(transientLoads.length > 0 ? { transientLoads } : {}),
        command: "diff",
      });
      if (advice) sbom = embedAdviceInCycloneDx(sbom, advice);
      console.log(JSON.stringify(sbom, null, 2));
    } else if (asJson) {
      console.log(
        JSON.stringify(
          {
            ...diff,
            ...(transientLogPaths.length > 0 ? { transientLoads, transientProcesses } : {}),
            ...(advice ? { advice } : {}),
          },
          null,
          2,
        ),
      );
    } else {
      console.log(summarizeDiff(diff));
      for (const line of transientLines) console.log(line);
      if (advice) {
        for (const line of adviceSectionLines(advice)) console.log(line);
      }
    }
    if (build.warnings.length) {
      for (const w of build.warnings) console.error(`WARN: ${w}`);
    }
    return;
  }

  // optimize
  if (!outPath) {
    console.error("imagelens: 'optimize' requires --out <file>");
    process.exit(2);
  }
  const ifsPath = flagValue(args, "--ifs");
  let ifs;
  if (ifsPath) {
    try {
      ifs = parseIfs(fs.readFileSync(ifsPath));
    } catch (err) {
      console.error(`imagelens: cannot read IFS '${ifsPath}': ${(err as Error).message}`);
      process.exit(1);
    }
  }
  // Rule 1d (automatic runtime-load guard): derive protection from
  // machine evidence instead of a hand-typed --protect list. Boot-log
  // ldd:FATAL lines name libraries the re-boot actually failed to
  // load; transient LD_DEBUG traces name libraries a short-lived
  // boot binary loads (proactive — no failed boot needed);
  // disk-loaded binaries' ELFs name libraries they need at runtime.
  // --boot-log / --disk-elf-dir / --transient-log are read once
  // above (shared with the diff advisor); with none of them given,
  // autoProtected is [] and behavior is exactly as before.
  let autoProtected: { library: string; evidence: string }[] = [];
  if (
    bootLogPath !== undefined ||
    diskElfDir !== undefined ||
    transientLoads.length > 0
  ) {
    autoProtected = detectRuntimeLoads({
      ...(bootLogText !== undefined
        ? { bootLogText, bootLogLabel: bootLogPath }
        : {}),
      ...(transientLoads.length > 0 ? { transientLoads } : {}),
      ...(diskElfDir !== undefined ? { diskElfDir } : {}),
      diskSubjects,
      candidates: deadCandidates,
    });
  }
  const result = optimizeBuildfile(build, text, diff, {
    imageBytes,
    ...(ifs ? { ifs, ifsFile: ifsPath } : {}),
    ...(cmd === "optimize"
      ? { protectedLibraries: flagValues(args, "--protect") }
      : {}),
    ...(autoProtected.length > 0 ? { autoProtected } : {}),
    outFile: outPath,
  });
  fs.writeFileSync(outPath, result.optimizedText, "utf8");
  const deadNames = new Set(diff.deadWeight.map((r) => r.name));
  const transientLines = transientSummaryLines(transientLoads, transientProcesses, deadNames);
  const advice = wantAdvice ? buildDiffAdvice() : undefined;
  if (asSarif) {
    console.log(JSON.stringify(diffToSarif(diff, build, file), null, 2));
    for (const line of transientLines) console.error(line);
    if (advice) {
      for (const line of adviceSectionLines(advice)) console.error(line);
    }
  } else if (asCycloneDx) {
    let sbom = diffToCycloneDx(diff, file, {
      ...(elfDir ? { hashes: hashElfDir(elfDir) } : {}),
      ...(transientLoads.length > 0 ? { transientLoads } : {}),
      removedPaths: new Set(result.removed.map((r) => r.path)),
      command: "optimize",
    });
    if (advice) sbom = embedAdviceInCycloneDx(sbom, advice);
    console.log(JSON.stringify(sbom, null, 2));
  } else if (asJson) {
    console.log(
      JSON.stringify(
        {
          ...result,
          optimizedText: undefined,
          out: outPath,
          ...(transientLogPaths.length > 0 ? { transientLoads, transientProcesses } : {}),
          ...(advice ? { advice } : {}),
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`Optimized ${file} -> ${outPath}`);
    console.log(
      `  removed ${result.removed.length} dead shared object(s), ` +
        `saving ${result.savingsBytes} bytes (${result.savingsPct.toFixed(2)}% of image)`,
    );
    for (const r of result.removed) console.log(`  - ${r.path} (${r.size} bytes)`);
    if (result.kept.length) {
      console.log(`  kept (dead but not removable): ${result.kept.length}`);
      for (const k of result.kept) console.log(`  ! ${k.path}: ${k.reason}`);
    }
    if (result.autoProtected.length) {
      console.log(`  auto-protected by runtime guard (Rule 1d, no --protect needed): ${result.autoProtected.length}`);
      for (const a of result.autoProtected) console.log(`  + ${a.path}: ${a.evidence}`);
    }
    for (const line of transientLines) console.log(`  ${line}`);
    if (advice) {
      for (const line of adviceSectionLines(advice)) console.log(`  ${line}`);
    }
    if (result.ifsCheck) {
      const soname = result.ifsCheck.matched.filter((m) => m.match === "soname").length;
      console.log(
        `  IFS cross-check (${result.ifsCheck.imageFile}): ` +
          `${result.ifsCheck.matched.length}/${result.removed.length} removed files ` +
          `found in the IFS table` +
          (soname ? ` (${soname} by SONAME versioned name)` : "") +
          `, ${result.ifsCheck.missingInIfs.length} missing`,
      );
      for (const m of result.ifsCheck.missingInIfs) console.log(`  ! NOT in IFS: ${m}`);
    }
    console.log(`  rebuild: ${result.rebuildCommand}`);
    console.log("  verification checklist (run before shipping this image):");
    for (const c of result.verificationChecklist) console.log(`    [ ] ${c}`);
  }
  for (const w of result.warnings) console.error(`WARN: ${w}`);
  if (build.warnings.length) {
    for (const w of build.warnings) console.error(`WARN: ${w}`);
  }
}

main();
