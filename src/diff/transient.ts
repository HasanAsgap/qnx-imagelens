/**
 * Proactive transient-load capture (Rank 5, A16) — wires boot-phase
 * dynamic-load observation directly into `diff` / `optimize`, so a
 * library loaded only by a short-lived boot binary is protected
 * BEFORE the optimized image is built, not after a failed re-boot.
 *
 * Two trace formats are supported (both verified against real QNX
 * 8.0 target output in docs/evidence/live-bridge/):
 *
 * 1. LD_DEBUG=libs traces (stderr of `ldqnx`). One trace is the
 *    stderr of ONE process invocation, so the loader binary is NOT
 *    named by the trace lines themselves — it is known only when the
 *    trace file says so (a `# loader: <binary>` comment, an
 *    `=== LD_DEBUG=libs <binary> ...:` section header, or an
 *    `=== TEST <n>: <binary> ...:` header, all used by the A15
 *    evidence files). When no header names it, `loader` is null and
 *    the load is still recorded — the guard protects by library
 *    name, and the evidence cites the trace file + line, never a
 *    guessed loader.
 *
 *    Lines parsed (QNX 8.0 ldqnx, verified on lddebug-ssl.err,
 *    libjail-loader-test.txt, libjail-loader-test3.txt):
 *      libs: dlopen("<path>",<mode>)           — explicit dlopen call
 *      libs: load_object: attempt load of <name>
 *                                             — DT_NEEDED or dlopen load
 *      libs: object <name> loaded; ...         — marks a load successful
 *    `find_file` / `searchpath` / `init` / `fini` lines are ignored:
 *    they restate the same load. An `attempt load` with no later
 *    `object ... loaded` line is still a load (loaded: false) — the
 *    loader wanted the library, and a library the loader wants but
 *    cannot find is exactly the boot failure the guard prevents.
 *
 * 2. traceprinter-decoded kernel traces (text decoded from a
 *    tracelogger .kev capture with the QNX `traceprinter` tool).
 *    The committed A15 decode (trace-a15.txt, 2,505 events) carries
 *    THREAD / PROCESS / INTERRUPT / SYSTEM classes only: it names
 *    transient PROCESSES (PROCCREATE_NAME events) but NO library
 *    loads — the kernel trace as captured contains no DLL-load
 *    events. `parseTraceprinterText` therefore returns the transient
 *    process list, and the CLI reports it as processes only, never
 *    as library evidence. The binary .kev file itself is NOT in the
 *    repo (git-excluded; decoding needs `traceprinter` on the
 *    target), so this parser reads the decoded TEXT, not the .kev.
 *
 * LIMITS, stated honestly: an LD_DEBUG trace only covers the
 * processes it was actually run against (capture `LD_DEBUG=libs`
 * on the boot scripts / binaries you care about — e.g.
 * `LD_DEBUG=libs /system/bin/ifconfig` — and feed every trace);
 * a library loaded by a binary nobody traced is still invisible,
 * and the `--boot-log` guard remains the safety net for that case.
 * Template-constructed dlopen names (`lib%s.so`) cannot be resolved
 * from a trace either — the trace shows the CONSTRUCTED name only
 * when the load is actually attempted.
 */

export interface TransientLoad {
  /** Library basename, e.g. `libjail.so.1`. */
  library: string;
  /** Loader binary basename when the trace names it, else null. */
  loader: string | null;
  /** `dlopen`: an explicit dlopen() call. `needed`: a DT_NEEDED (or dlopen) load. */
  kind: "dlopen" | "needed";
  /** True when an `object <lib> loaded` line was seen for this library. */
  loaded: boolean;
  /** 1-based line number of the first evidence line. */
  line: number;
  /** The verbatim first evidence line (trimmed). */
  text: string;
  /** Label for the trace in evidence strings (file path, when known). */
  source: string;
}

export interface TransientProcess {
  /** Process basename, e.g. `io-sock`. */
  name: string;
  /** Full path as traced, e.g. `/system/bin/io-sock`. */
  path: string;
  /** PID when the trace gives one, else undefined. */
  pid?: number;
  /** 1-based line number of the PROCCREATE_NAME event. */
  line: number;
  /** How many times this process name was created in the trace. */
  occurrences: number;
}

export interface LdDebugParseResult {
  loads: TransientLoad[];
  warnings: string[];
}

export interface TraceprinterParseResult {
  processes: TransientProcess[];
  warnings: string[];
}

export interface TransientLogParseResult {
  /** "lddebug" or "traceprinter", by content detection. */
  kind: "lddebug" | "traceprinter";
  loads: TransientLoad[];
  processes: TransientProcess[];
  warnings: string[];
}

function baseName(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? p : p.slice(i + 1);
}

/** True when the basename looks like a shared object / loadable module. */
function looksLikeLibrary(name: string): boolean {
  return name.includes(".so");
}

const DLOPEN_RE = /libs:\s*dlopen\("([^"]+)",\s*\d+\)/;
const ATTEMPT_RE = /libs:\s*load_object:\s*attempt load of\s+(\S+)/;
const LOADED_RE = /libs:\s*object\s+(\S+)\s+loaded;/;
// `libs: searchpath:2139:/proc/boot/libjail.so.1: success` — the
// loader found the library on its search path (a real success
// signal; the trimmed A15 excerpts end here, with no `object ...
// loaded` line following).
const SEARCHPATH_SUCCESS_RE = /libs:\s*searchpath:\d+:(\S+):\s*success/;
// `# loader: ifconfig` / `// loader: /system/bin/ifconfig`
const LOADER_COMMENT_RE = /^\s*(?:#|\/\/)\s*loader:\s*(\S+)\s*$/;
// `=== LD_DEBUG=libs ifconfig (no args, read-only):`
const LDDEBUG_HEADER_RE = /^===\s*LD_DEBUG=libs\s+(\S+)/;
// `=== TEST 1: on -j (should attempt libjail load):`
const TEST_HEADER_RE = /^===\s*TEST\s+\d+:\s*(\S+)/;

/**
 * Parse one LD_DEBUG=libs trace. `label` names the trace in evidence
 * strings (usually the file path). Returns one entry per
 * (library, loader, kind) triple, first evidence first; repeat loads
 * of the same library by the same loader collapse to one entry.
 */
export function parseLdDebugTrace(text: string, label: string): LdDebugParseResult {
  const loads: TransientLoad[] = [];
  const byKey = new Map<string, TransientLoad>();
  // Libraries already seen successfully loaded (via an `object ...
  // loaded` or a `searchpath ... success` line). A load entry
  // created AFTER its success line still counts as loaded — trace
  // lines do not arrive in a fixed order across ldqnx versions.
  const loadedLibraries = new Set<string>();
  const markLoaded = (library: string): void => {
    loadedLibraries.add(library);
    for (const entry of loads) {
      if (entry.library === library) entry.loaded = true;
    }
  };
  const warnings: string[] = [];
  let loader: string | null = null;
  let sawLibsLine = false;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    // Loader context: only the three header shapes above name a
    // loader. Any other `=== ... ===` section header does NOT reset
    // the loader (a strings listing for the same binary must not
    // leak a wrong attribution into the next section).
    const comment = trimmed.match(LOADER_COMMENT_RE);
    if (comment) {
      loader = baseName(comment[1]);
      continue;
    }
    const ldHeader = trimmed.match(LDDEBUG_HEADER_RE);
    if (ldHeader) {
      loader = baseName(ldHeader[1].replace(/[(:,]+$/, ""));
      continue;
    }
    const testHeader = trimmed.match(TEST_HEADER_RE);
    if (testHeader) {
      loader = baseName(testHeader[1]);
      continue;
    }
    if (!trimmed.startsWith("libs:")) continue;
    sawLibsLine = true;
    const dlopen = trimmed.match(DLOPEN_RE);
    if (dlopen) {
      const library = baseName(dlopen[1]);
      if (!looksLikeLibrary(library)) continue;
      const key = `${library}|${loader ?? ""}|dlopen`;
      if (!byKey.has(key)) {
        const entry: TransientLoad = {
          library,
          loader,
          kind: "dlopen",
          loaded: loadedLibraries.has(library),
          line: i + 1,
          text: trimmed,
          source: label,
        };
        byKey.set(key, entry);
        loads.push(entry);
      }
      continue;
    }
    const attempt = trimmed.match(ATTEMPT_RE);
    if (attempt) {
      const library = baseName(attempt[1]);
      if (!looksLikeLibrary(library)) continue;
      const key = `${library}|${loader ?? ""}|needed`;
      if (!byKey.has(key)) {
        const entry: TransientLoad = {
          library,
          loader,
          kind: "needed",
          loaded: loadedLibraries.has(library),
          line: i + 1,
          text: trimmed,
          source: label,
        };
        byKey.set(key, entry);
        loads.push(entry);
      }
      continue;
    }
    const loaded = trimmed.match(LOADED_RE);
    if (loaded) {
      markLoaded(baseName(loaded[1]));
      continue;
    }
    const found = trimmed.match(SEARCHPATH_SUCCESS_RE);
    if (found) {
      markLoaded(baseName(found[1]));
    }
  }
  if (loads.length === 0) {
    warnings.push(
      sawLibsLine
        ? `no library loads found in LD_DEBUG trace '${label}' (expected 'libs: dlopen(...)' or 'libs: load_object: attempt load of ...' lines)`
        : `no 'libs:' lines found in '${label}' — not an LD_DEBUG=libs trace?`,
    );
  }
  return { loads, warnings };
}

/**
 * Parse traceprinter-decoded kernel-trace text. Extracts transient
 * processes from PROCCREATE_NAME events (the event line, then the
 * `ppid:` / `pid:` / `name:` detail lines that follow it). Returns
 * one entry per process NAME, first-seen order, with an occurrence
 * count. No library information exists in this trace class — callers
 * must not present these processes as library evidence.
 */
export function parseTraceprinterText(text: string): TraceprinterParseResult {
  const byName = new Map<string, TransientProcess>();
  const processes: TransientProcess[] = [];
  const warnings: string[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes("PROCCREATE_NAME")) continue;
    const eventLine = i + 1;
    let pid: number | undefined;
    let procPath: string | undefined;
    for (let j = i + 1; j < Math.min(i + 5, lines.length); j++) {
      const detail = lines[j].trim();
      const pidMatch = detail.match(/^pid:(\d+)\s*$/);
      if (pidMatch) pid = Number(pidMatch[1]);
      const nameMatch = detail.match(/^name:(\S+)\s*$/);
      if (nameMatch) procPath = nameMatch[1];
      if (detail === "" && procPath !== undefined) break;
    }
    if (procPath === undefined) continue;
    const name = baseName(procPath);
    const prev = byName.get(name);
    if (prev) {
      prev.occurrences += 1;
      if (pid !== undefined && prev.pid === undefined) prev.pid = pid;
    } else {
      const entry: TransientProcess = {
        name,
        path: procPath,
        ...(pid !== undefined ? { pid } : {}),
        line: eventLine,
        occurrences: 1,
      };
      byName.set(name, entry);
      processes.push(entry);
    }
  }
  if (processes.length === 0) {
    warnings.push(
      "no PROCCREATE_NAME events found — not traceprinter output, or an empty capture",
    );
  }
  return { processes, warnings };
}

/**
 * Detect the trace format by content and parse it. LD_DEBUG traces
 * contain `libs:` lines; traceprinter text contains the
 * `TRACEPRINTER` header / `-- KERNEL EVENTS --` marker /
 * `PROCCREATE_NAME` events. A file matching neither yields empty
 * results plus a warning — never a silent misparse.
 */
export function parseTransientLog(text: string, label: string): TransientLogParseResult {
  const isTraceprinter =
    text.includes("TRACEPRINTER") ||
    text.includes("-- KERNEL EVENTS --") ||
    text.includes("PROCCREATE_NAME");
  if (isTraceprinter) {
    const { processes, warnings } = parseTraceprinterText(text);
    return { kind: "traceprinter", loads: [], processes, warnings };
  }
  const { loads, warnings } = parseLdDebugTrace(text, label);
  return { kind: "lddebug", loads, processes: [], warnings };
}
