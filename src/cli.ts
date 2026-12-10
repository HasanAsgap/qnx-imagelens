#!/usr/bin/env node
/**
 * ImageLens CLI (Day 1–2 scope; QEMU launch + live monitor land on Days 3–4
 * once the SDP is installed — see BUILD-PLAN.md).
 *
 *   imagelens parse    <file.build> [--json]
 *   imagelens analyze  <file.build> [--elf-dir <dir>] [--json | --format sarif]
 *   imagelens diff     <file.build> --runtime <snapshot.json> [--runtime <snapshot.json> ...]
 *                      [--elf-dir <dir>] [--image-bytes N] [--json | --format sarif]
 *   imagelens optimize <file.build> --runtime <snapshot.json> [--runtime <snapshot.json> ...]
 *                      [--elf-dir <dir>] [--ifs <file.ifs>] --out <file>
 *                      [--image-bytes N] [--protect <lib> ...]
 *                      [--boot-log <file>] [--disk-elf-dir <dir>]
 *                      [--json | --format sarif]
 *   imagelens inspect-ifs <file.ifs> [--json]
 *   imagelens serve --ssh <user@host> [--ssh-port N] [--key <file>]
 *                      [--interval <seconds>] [--port <local>] [--once] [--json]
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
import * as fs from "node:fs";
import * as path from "node:path";
import { parseBuildFile, parseElf, parseIfs, summarizeIfs } from "./parser";
import { analyzeImage } from "./analyzer";
import { diffStaticVsRuntime, summarizeDiff, optimizeBuildfile, mergeRuntimeSnapshots, detectRuntimeLoads } from "./diff";
import { analysisToSarif, diffToSarif } from "./sarif";
import { runServe } from "./serve";
import type { RuntimeSnapshot } from "./diff";

function usage(): never {
  console.error(
    "Usage:\n" +
      "  imagelens parse    <file.build> [--json]\n" +
      "  imagelens analyze  <file.build> [--elf-dir <dir>] [--json | --format sarif]\n" +
      "  imagelens diff     <file.build> --runtime <snapshot.json> [--runtime <snapshot.json> ...] [--elf-dir <dir>] [--image-bytes N] [--json | --format sarif]\n" +
      "  imagelens optimize <file.build> --runtime <snapshot.json> [--runtime <snapshot.json> ...] [--elf-dir <dir>] [--ifs <file.ifs>] --out <file> [--image-bytes N] [--protect <lib> ...] [--boot-log <file>] [--disk-elf-dir <dir>] [--json | --format sarif]\n" +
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
  if (format !== undefined && format !== "sarif") {
    console.error(`imagelens: --format must be 'sarif' (got '${format}')`);
    process.exit(2);
  }
  const asSarif = format === "sarif";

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
    if (asSarif) {
      console.log(JSON.stringify(analysisToSarif(analysis, build, file), null, 2));
    } else if (asJson) {
      console.log(JSON.stringify(analysis, null, 2));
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

  if (cmd === "diff") {
    if (asSarif) {
      console.log(JSON.stringify(diffToSarif(diff, build, file), null, 2));
    } else if (asJson) {
      console.log(JSON.stringify(diff, null, 2));
    } else {
      console.log(summarizeDiff(diff));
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
  // load; disk-loaded binaries' ELFs name libraries they need at
  // runtime. Disk subjects come from the Diff's mapped-but-not-in-image
  // anomalies; candidates are the dead libraries. With neither flag,
  // autoProtected is [] and behavior is exactly as before.
  const bootLogPath = flagValue(args, "--boot-log");
  const diskElfDir = flagValue(args, "--disk-elf-dir");
  let autoProtected: { library: string; evidence: string }[] = [];
  if (bootLogPath !== undefined || diskElfDir !== undefined) {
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
    autoProtected = detectRuntimeLoads({
      ...(bootLogText !== undefined
        ? { bootLogText, bootLogLabel: bootLogPath }
        : {}),
      ...(diskElfDir !== undefined ? { diskElfDir } : {}),
      diskSubjects,
      candidates: diff.deadWeight.map((r) => r.path.split("/").pop()!),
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
  if (asSarif) {
    console.log(JSON.stringify(diffToSarif(diff, build, file), null, 2));
  } else if (asJson) {
    console.log(JSON.stringify({ ...result, optimizedText: undefined, out: outPath }, null, 2));
  } else {
    console.log(`Optimized ${file} -> ${outPath}`);
    console.log(
      `  removed ${result.removed.length} dead shared object(s), ` +
        `saving ${result.savingsBytes} bytes (${result.savingsPct.toFixed(1)}% of image)`,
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
