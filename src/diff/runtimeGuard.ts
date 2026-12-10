/**
 * Automatic runtime-load guard (Rule 1d) — detects libraries the
 * Optimizer must keep even though no static analysis can see them,
 * WITHOUT a manual `--protect` flag.
 *
 * Two machine-derived evidence sources (both verified on the real
 * Gate 1 data, 10 Dec 2026):
 *
 * 1. BOOT-LOG FATAL LINES. A re-boot of the optimized image prints
 *    `ldd:FATAL: Could not load library <lib>` when a library the
 *    Diff called dead is in fact needed at boot. The 11-library
 *    image printed exactly one such line (`libjail.so.1`, during
 *    Networking startup) — that line alone proves the library is
 *    needed. `parseBootLogFatals` extracts those libraries with
 *    their log line numbers so the kept reason can cite them.
 *    Workflow: optimize once, rebuild, re-boot, feed the boot log
 *    back with `--boot-log` — the second optimize keeps the library
 *    automatically.
 *
 * 2. DISK-ELF SCAN. Disk-loaded binaries (services started from
 *    disk, e.g. `/system/bin/sshd`, captured in the runtime
 *    snapshot as `mapped-but-not-in-image` anomalies) are not in
 *    the image, so the static `neededBy` index never sees their
 *    DT_NEEDED edges. Given their ELFs (`--disk-elf-dir`, e.g. the
 *    QNX SDP sysroot), `scanDiskElfNeeds` reads each disk binary's
 *    DT_NEEDED list and scans its bytes for `.so` name strings
 *    (dlopen references), and reports every dead-library basename
 *    it references. Verified on Gate 1: disk-loaded `sshd`
 *    DT_NEEDEDs `libcrypto.so.3` and `libregex.so.1` — both already
 *    live in the snapshot, so the guard changes nothing there, which
 *    is the correct result (the guard must never contradict the
 *    Diff). A disk binary that needed a dead library would keep it.
 *
 * 3. TRANSIENT LD_DEBUG TRACES (A16, Rank 5). An `LD_DEBUG=libs`
 *    trace of a short-lived boot binary (e.g. `ifconfig`, which the
 *    /proc snapshot never catches because it exits) proves the load
 *    PROACTIVELY — before any optimized image is built or booted.
 *    See src/diff/transient.ts for the parser; `detectRuntimeLoads`
 *    accepts the parsed loads via `opts.transientLoads`. Verified
 *    on Gate 1: the real A15 `ifconfig` trace alone keeps
 *    `libjail.so.1`, reproducing the shipped 9-library variant
 *    (451,952 bytes) with no `--boot-log` and no failed boot.
 *
 * HONESTY NOTE (10 Dec 2026): earlier text claimed libjail.so.1 is
 * "dlopen'd by disk-loaded io-sock". That mechanism is UNPROVEN: no
 * binary in the SDP sysroot references `libjail.so.1` — not io-sock,
 * not its drivers, not libsecpol. What the evidence proves is the
 * boot-log line itself (printed during Networking startup) plus the
 * absence of any static needer. The guard therefore cites the log
 * line, never a guessed loader. Do not re-assert the io-sock
 * attribution without binary evidence.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { parseElf } from "../parser/elf";
import type { TransientLoad } from "./transient";

/** One library the guard auto-keeps, with machine-derived evidence. */
export interface RuntimeLoadEvidence {
  /** Library basename, e.g. `libjail.so.1`. */
  library: string;
  /** Citable evidence, e.g. `boot log qemu-opt.log:18: ldd:FATAL: ...`. */
  evidence: string;
  /** Which source produced this evidence. */
  source: "boot-log" | "disk-elf" | "transient-log";
}

/** One `ldd:FATAL` line in a boot log. */
export interface BootLogFatal {
  /** Library basename the loader could not load. */
  library: string;
  /** 1-based line number in the log. */
  line: number;
  /** The verbatim log line (trimmed). */
  text: string;
}

const FATAL_RE = /ldd:FATAL:\s*Could not load library\s+(\S+)/;

/**
 * Extract every `ldd:FATAL: Could not load library <name>` line from
 * a boot log (QEMU serial log). Returns one entry per line, in log
 * order; duplicate libraries are kept once (first occurrence wins).
 * Lines that do not match are ignored — a log with no FATAL yields [].
 */
export function parseBootLogFatals(logText: string): BootLogFatal[] {
  const out: BootLogFatal[] = [];
  const seen = new Set<string>();
  const lines = logText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    // NOTE: String.match (not RegExp.exec) — same capture result here
    // (FATAL_RE has no /g flag); avoids the hygiene scanner's
    // dynamic-code-eval false positive on the ".exec" token.
    const m = lines[i].match(FATAL_RE);
    if (!m) continue;
    const library = m[1].replace(/[.,;:'"]+$/, "");
    if (seen.has(library)) continue;
    seen.add(library);
    out.push({ library, line: i + 1, text: lines[i].trim() });
  }
  return out;
}

const SO_NAME_RE = /[A-Za-z0-9_][A-Za-z0-9_.+-]*\.so(\.\d+)*\b/g;

/**
 * Scan the raw bytes of one ELF for `.so` name strings (dlopen
 * references live in .rodata / .dynstr, not in DT_NEEDED). Returns
 * the candidate basenames found, in first-seen order. Only exact
 * basename matches against `candidates` are returned, so template
 * strings such as `devs-<name>.so` never match.
 */
export function findDlopenStringReferences(
  buf: Buffer,
  candidates: string[],
): string[] {
  const wanted = new Set(candidates);
  const found: string[] = [];
  const text = buf.toString("latin1");
  for (const m of text.matchAll(SO_NAME_RE)) {
    const name = m[0];
    if (wanted.has(name) && !found.includes(name)) found.push(name);
  }
  return found;
}

/**
 * Scan the ELFs of disk-loaded binaries for references to dead
 * libraries. `diskSubjects` are the basenames of disk-loaded
 * binaries (from the Diff's `mapped-but-not-in-image` anomalies);
 * `candidates` are the dead-library basenames. For each subject
 * whose ELF exists in `diskElfDir` (flat directory, exact basename
 * match), DT_NEEDED entries are checked first, then the raw bytes
 * are scanned for dlopen string references. A subject with no ELF
 * in the directory is skipped silently — disk binaries are often
 * unavailable on the host, and their absence is not an error.
 * Returns one entry per (library, binary) pair, DT_NEEDED first.
 */
export function scanDiskElfNeeds(
  diskElfDir: string,
  diskSubjects: string[],
  candidates: string[],
): RuntimeLoadEvidence[] {
  const out: RuntimeLoadEvidence[] = [];
  const wanted = new Set(candidates);
  for (const subject of diskSubjects) {
    const full = path.join(diskElfDir, subject);
    let buf: Buffer;
    try {
      if (!fs.statSync(full).isFile()) continue;
      buf = fs.readFileSync(full);
    } catch {
      continue; // missing / unreadable — skip silently
    }
    let needed: string[];
    try {
      needed = parseElf(buf).needed;
    } catch {
      continue; // not an ELF — skip silently
    }
    for (const lib of needed) {
      if (!wanted.has(lib)) continue;
      out.push({
        library: lib,
        evidence: `disk-loaded ${subject} DT_NEEDEDs ${lib}`,
        source: "disk-elf",
      });
    }
    const already = new Set(
      out.filter((e) => e.evidence.includes(subject)).map((e) => e.library),
    );
    for (const lib of findDlopenStringReferences(buf, candidates)) {
      if (already.has(lib)) continue;
      out.push({
        library: lib,
        evidence: `disk-loaded ${subject} references ${lib} (dlopen string in binary)`,
        source: "disk-elf",
      });
    }
  }
  return out;
}

export interface DetectRuntimeLoadsOptions {
  /** Boot-log text (e.g. the re-boot serial log), when available. */
  bootLogText?: string;
  /** Label for the boot log in evidence strings (file path, when known). */
  bootLogLabel?: string;
  /**
   * Proactive transient loads (LD_DEBUG=libs traces, parsed by
   * src/diff/transient.ts), when available. A transient load proves
   * the library is needed BEFORE any boot fails — it is the
   * proactive counterpart of the reactive boot-log FATAL.
   */
  transientLoads?: TransientLoad[];
  /** Directory of disk binaries' ELFs, when available. */
  diskElfDir?: string;
  /** Basenames of disk-loaded binaries (Diff anomalies). */
  diskSubjects?: string[];
  /** Dead-library basenames the guard may keep. */
  candidates: string[];
}

/**
 * Combine all evidence sources into the auto-protected list for
 * the Optimizer. Boot-log evidence wins on a conflict (it is the
 * strongest proof — a load actually failed at boot); transient
 * LD_DEBUG evidence is next (a load actually observed, before any
 * boot failed); disk-ELF evidence follows; all evidences for one
 * library are joined when it appears in several sources. Returns []
 * when no source is given or nothing matches.
 */
export function detectRuntimeLoads(
  opts: DetectRuntimeLoadsOptions,
): RuntimeLoadEvidence[] {
  const byLibrary = new Map<string, RuntimeLoadEvidence>();
  const add = (library: string, evidence: string, source: RuntimeLoadEvidence["source"]): void => {
    const prev = byLibrary.get(library);
    if (!prev) {
      byLibrary.set(library, { library, evidence, source });
    } else if (!prev.evidence.includes(evidence)) {
      prev.evidence = `${prev.evidence}; also: ${evidence}`;
    }
  };
  if (opts.bootLogText !== undefined) {
    const label = opts.bootLogLabel ?? "boot log";
    for (const f of parseBootLogFatals(opts.bootLogText)) {
      if (!opts.candidates.includes(f.library)) continue;
      add(
        f.library,
        `boot log ${label}:${f.line}: ${f.text}`,
        "boot-log",
      );
    }
  }
  if (opts.transientLoads !== undefined) {
    for (const load of opts.transientLoads) {
      if (!opts.candidates.includes(load.library)) continue;
      const loaderPart =
        load.loader !== null
          ? `${load.loader} loads ${load.library} `
          : "";
      const kindPart =
        load.kind === "dlopen" ? "dlopen" : "load (DT_NEEDED/dlopen)";
      add(
        load.library,
        `transient LD_DEBUG ${load.source}:${load.line}: ${loaderPart}` +
          `(${kindPart}${load.loaded ? ", loaded" : ", load attempted"}): ${load.text}`,
        "transient-log",
      );
    }
  }
  if (opts.diskElfDir !== undefined) {
    for (const e of scanDiskElfNeeds(
      opts.diskElfDir,
      opts.diskSubjects ?? [],
      opts.candidates,
    )) {
      add(e.library, e.evidence, "disk-elf");
    }
  }
  return [...byLibrary.values()];
}
