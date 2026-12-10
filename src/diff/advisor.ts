/**
 * Opt-in heuristic advisor (Rank 6b, A16) — explains, for every
 * library the Diff calls dead or keeps, WHY it should be kept or
 * removed, citing only evidence the tool actually observed.
 *
 * HEURISTIC ONLY, OFFLINE, NO AI/LLM, NO NETWORK. Every
 * recommendation is a deterministic rule over one of these evidence
 * kinds, in priority order:
 *
 *   1. boot-log FATAL — a re-boot printed `ldd:FATAL` for the
 *      library: removing it reproduces a boot failure. KEEP, high.
 *   2. transient LD_DEBUG load — a traced (possibly short-lived)
 *      loader loads it: invisible to /proc snapshots. KEEP, high.
 *   3. DT_NEEDED by a LIVE file — the Diff already refuses to call
 *      it removable; the advisor agrees. KEEP, high.
 *   4. DT_NEEDED by a COLD file — the binary may run later (the
 *      Optimizer's closure guard keeps it too). KEEP, medium.
 *   5. dlopen string reference — a disk-loaded binary's bytes name
 *      the library (`.rodata` scan): a conditional dlopen may load
 *      it. KEEP, medium.
 *   6. no evidence at all — no live/cold needer, no dlopen string,
 *      no transient or boot-log observation in the evidence given.
 *      REMOVE, low. (A needer that is itself dead does NOT protect:
 *      a chain of dead libraries is removed as a group, exactly as
 *      the Optimizer's closure guard treats it.)
 *   7. loaded library — mapped by >= 1 live process. KEEP, low.
 *
 * A `remove` recommendation is always scoped to the evidence given:
 * the entry says which sources were consulted, and the CLI prints
 * the caveat that a template-constructed dlopen (`lib%s.so`) or an
 * untraced loader cannot be seen by any of these scans — the
 * `--boot-log` guard remains the safety net for those. The advisor
 * never claims a library is safe in absolute terms, and never
 * invents a needer, a loader, or a CVE.
 *
 * `buildStaticAdvice` is the analyze-time variant: no runtime
 * snapshot exists, so the only evidence is the DT_NEEDED graph. A
 * library with a needer is KEEP; a library with none is
 * INVESTIGATE (a removal candidate statically, unproven without a
 * runtime snapshot — never a bare REMOVE).
 */

import type { Analysis } from "../analyzer";
import type { BootLogFatal } from "./runtimeGuard";
import type { TransientLoad } from "./transient";

export type AdviceRecommendation = "keep" | "remove" | "investigate";
export type AdviceRisk = "high" | "medium" | "low";

export interface AdviceEntry {
  /** Library basename, e.g. `libjail.so.1`. */
  library: string;
  /** Image path when known (diff rows carry it; static advice too). */
  path: string;
  /** Size in bytes (0 when unknown). */
  sizeBytes: number;
  /** Diff verdict when known (`dead` / `loaded`); `unknown` for static advice. */
  verdict: "dead" | "loaded" | "unknown";
  recommendation: AdviceRecommendation;
  /** Risk of removing the library, given the evidence cited. */
  risk: AdviceRisk;
  /** Human-readable reasons, each tied to one cited evidence item. */
  reasons: string[];
  /** Verbatim evidence strings (trace lines, log lines, needer paths). */
  evidence: string[];
}

export interface DlopenReference {
  library: string;
  evidence: string;
}

export interface AdvisorInput {
  rows: {
    path: string;
    name: string;
    size: number;
    verdict: "dead" | "loaded";
    removable: boolean;
    loadedByPids: number[];
  }[];
  /** Reverse DT_NEEDED index: lib basename -> needer image paths. */
  neededBy: Record<string, string[]>;
  /**
   * Verdict of every image file (path -> verdict), so needers can be
   * labelled live vs cold. When absent, needers are labelled by the
   * rows table only (a needer with no row is reported as unknown).
   */
  verdictByPath?: Map<string, string>;
  /** Parsed transient LD_DEBUG loads (Rank 5). */
  transientLoads?: TransientLoad[];
  /** Parsed boot-log FATALs (optimize only). */
  bootLogFatals?: BootLogFatal[];
  /** dlopen-string references from disk-ELF scans. */
  dlopenRefs?: DlopenReference[];
}

/**
 * Build one advice entry per shared-object row: every dead library
 * plus every loaded library (a loaded `.so` is "kept" by definition).
 * Rows are returned in input order.
 */
export function buildAdvice(input: AdvisorInput): AdviceEntry[] {
  const out: AdviceEntry[] = [];
  const transientByLib = new Map<string, TransientLoad[]>();
  for (const load of input.transientLoads ?? []) {
    const list = transientByLib.get(load.library) ?? [];
    list.push(load);
    transientByLib.set(load.library, list);
  }
  const fatalByLib = new Map<string, BootLogFatal>();
  for (const f of input.bootLogFatals ?? []) {
    if (!fatalByLib.has(f.library)) fatalByLib.set(f.library, f);
  }
  const dlopenByLib = new Map<string, string[]>();
  for (const ref of input.dlopenRefs ?? []) {
    const list = dlopenByLib.get(ref.library) ?? [];
    list.push(ref.evidence);
    dlopenByLib.set(ref.library, list);
  }
  const verdictOf = (imagePath: string): string => {
    if (input.verdictByPath) return input.verdictByPath.get(imagePath) ?? "unknown";
    const row = input.rows.find((r) => r.path === imagePath);
    return row?.verdict ?? "unknown";
  };

  for (const row of input.rows) {
    const lib = row.name;
    const reasons: string[] = [];
    const evidence: string[] = [];
    let recommendation: AdviceRecommendation;
    let risk: AdviceRisk;

    if (row.verdict === "loaded") {
      recommendation = "keep";
      risk = "low";
      reasons.push(
        `Mapped by ${row.loadedByPids.length} live process(es) in the runtime snapshot — removing it breaks running processes.`,
      );
      evidence.push(`mapped by pid(s) ${row.loadedByPids.join(", ")}`);
    } else {
      // Dead library: walk the evidence ladder, strongest first.
      const fatal = fatalByLib.get(lib);
      const transient = transientByLib.get(lib) ?? [];
      const needers = input.neededBy[lib] ?? [];
      const liveNeeders = needers.filter((n) => verdictOf(n) === "loaded");
      const coldNeeders = needers.filter((n) => verdictOf(n) === "cold");
      // A needer that is itself dead protects nothing: a chain of
      // dead libraries is removed as a group (same fixpoint as the
      // Optimizer's closure guard). It is recorded only so the
      // REMOVE reason can say the needer goes with it.
      const deadNeeders = needers.filter((n) => verdictOf(n) === "dead");
      const otherNeeders = needers.filter(
        (n) =>
          verdictOf(n) !== "loaded" &&
          verdictOf(n) !== "cold" &&
          verdictOf(n) !== "dead",
      );
      const dlopen = dlopenByLib.get(lib) ?? [];

      if (fatal) {
        recommendation = "keep";
        risk = "high";
        reasons.push(
          "A re-boot of the optimized image printed ldd:FATAL for this library — removing it reproduces the boot-time load failure.",
        );
        evidence.push(fatal.text);
      } else if (transient.length > 0) {
        recommendation = "keep";
        risk = "high";
        const loaders = [...new Set(transient.map((t) => t.loader).filter((l): l is string => l !== null))];
        reasons.push(
          loaders.length > 0
            ? `Transient loader(s) ${loaders.join(", ")} load(s) it (LD_DEBUG=libs trace) — a /proc snapshot never sees a short-lived boot binary, so the Diff calls it dead by mistake.`
            : "An LD_DEBUG=libs trace shows it being loaded (the trace does not name the loader binary) — a /proc snapshot never sees a short-lived boot binary, so the Diff calls it dead by mistake.",
        );
        for (const t of transient) evidence.push(`${t.source}:${t.line}: ${t.text}`);
      } else if (liveNeeders.length > 0) {
        recommendation = "keep";
        risk = "high";
        reasons.push(
          `Live file(s) ${liveNeeders.join(", ")} DT_NEEDED it — the Diff already refuses to call it removable.`,
        );
        evidence.push(`DT_NEEDED by live ${liveNeeders.join(", ")}`);
      } else if (coldNeeders.length > 0) {
        recommendation = "keep";
        risk = "medium";
        reasons.push(
          `Cold binary ${coldNeeders.join(", ")} DT_NEEDEDs it — that binary never ran during the snapshot but may run later, and would break without this library (the Optimizer's closure guard keeps it for the same reason).`,
        );
        evidence.push(`DT_NEEDED by cold ${coldNeeders.join(", ")}`);
      } else if (otherNeeders.length > 0) {
        recommendation = "keep";
        risk = "medium";
        reasons.push(`Image file(s) ${otherNeeders.join(", ")} DT_NEEDED it.`);
        evidence.push(`DT_NEEDED by ${otherNeeders.join(", ")}`);
      } else if (dlopen.length > 0) {
        recommendation = "keep";
        risk = "medium";
        reasons.push(
          "A disk-loaded binary references it by name in its bytes (dlopen string) — a conditional dlopen may load it at runtime, and no DT_NEEDED edge can prove otherwise.",
        );
        for (const e of dlopen) evidence.push(e);
      } else {
        recommendation = "remove";
        risk = "low";
        reasons.push(
          "No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it." +
            (deadNeeders.length > 0
              ? ` Its only needer(s), ${deadNeeders.join(", ")}, ${deadNeeders.length === 1 ? "is" : "are"} itself dead and removed with it (a chain of dead libraries goes as a group).`
              : ""),
        );
        evidence.push("no needer, no dlopen reference, no transient/boot-log observation in the evidence given");
      }
    }
    out.push({
      library: lib,
      path: row.path,
      sizeBytes: row.size,
      verdict: row.verdict,
      recommendation,
      risk,
      reasons,
      evidence,
    });
  }
  return out;
}

/**
 * Static-only advice for `analyze` (no runtime snapshot): keep a
 * library when any image file DT_NEEDEDs it; otherwise INVESTIGATE
 * — a removal candidate on static evidence alone, unproven without
 * a runtime snapshot. Never a bare REMOVE without runtime proof.
 */
export function buildStaticAdvice(analysis: Analysis): AdviceEntry[] {
  const neededBy = new Map<string, string[]>();
  for (const e of analysis.edges) {
    const to = e.to.slice(e.to.lastIndexOf("/") + 1);
    const list = neededBy.get(to) ?? [];
    list.push(e.from);
    neededBy.set(to, list);
  }
  const out: AdviceEntry[] = [];
  for (const node of analysis.nodes) {
    if (!node.elf || node.elf.type !== 3) continue; // libraries only
    if (!node.elf.soname && !/\.so(\.|$)/.test(node.name)) continue;
    const needers = neededBy.get(node.name) ?? [];
    if (needers.length > 0) {
      out.push({
        library: node.name,
        path: node.path,
        sizeBytes: node.size,
        verdict: "unknown",
        recommendation: "keep",
        risk: "high",
        reasons: [`Image file(s) ${needers.join(", ")} DT_NEEDED it — removing it breaks those binaries.`],
        evidence: [`DT_NEEDED by ${needers.join(", ")}`],
      });
    } else {
      out.push({
        library: node.name,
        path: node.path,
        sizeBytes: node.size,
        verdict: "unknown",
        recommendation: "investigate",
        risk: "medium",
        reasons: [
          "No image file DT_NEEDEDs it, but no runtime snapshot was given — static analysis alone cannot prove it is never loaded (dlopen / transient boot loads are invisible here). Run `diff` with a runtime snapshot before removing it.",
        ],
        evidence: ["no DT_NEEDED needer in the image; no runtime evidence consulted (analyze has no snapshot)"],
      });
    }
  }
  return out;
}

/** One-line human summary of one advice entry (CLI output). */
export function summarizeAdvice(entry: AdviceEntry): string {
  const verb =
    entry.recommendation === "keep"
      ? "KEEP"
      : entry.recommendation === "remove"
        ? "REMOVE"
        : "INVESTIGATE";
  return `${verb} ${entry.library} (${entry.sizeBytes} bytes, risk ${entry.risk}): ${entry.reasons[0]}`;
}
