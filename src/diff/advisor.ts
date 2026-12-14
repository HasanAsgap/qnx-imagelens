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
 *
 * Symbol-level dead-export grouping (Rank 6, A18): for every
 * REMOVE entry, `buildAdvice` also groups the exported dynamic
 * symbols the removal takes out of the image, by type (FUNC /
 * OBJECT / NOTYPE / OTHER) with counts and up to
 * MAX_DEAD_EXPORT_EXAMPLES example names per group. The data comes
 * from `parseExportedSymbols` — a pure-TypeScript ELF64
 * little-endian `.dynsym` reader (section headers when present,
 * PT_DYNAMIC + GNU_HASH when mkifs stripped them). No CVE/OSV
 * claim is ever made: there is no offline CVE data in this repo,
 * and the grouping says only which exported entry points disappear.
 * When no symbol data exists for a library the entry says so
 * honestly ("symbols unknown (no --elf-dir)" / "(not in --elf-dir)"
 * / "(no .dynsym in ELF file)") instead of inventing counts.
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
  /**
   * Symbol-level dead-export grouping (A18) — only on REMOVE
   * entries: which exported entry points disappear with the library.
   * Absent on KEEP/INVESTIGATE entries (their symbols stay shipped).
   */
  deadExports?: DeadExports;
}

export interface DlopenReference {
  library: string;
  evidence: string;
}

/**
 * One exported dynamic symbol, as `readelf --dyn-syms` reports it:
 * defined in the file (Ndx != UND), Bind GLOBAL or WEAK, with a name.
 * Type is the ELF symbol type: FUNC (callable entry point), OBJECT
 * (exported datum), NOTYPE (no type recorded), OTHER (e.g. GNU_IFUNC,
 * TLS, COMMON — anything else).
 */
export type ExportedSymbolType = "FUNC" | "OBJECT" | "NOTYPE" | "OTHER";

export interface ExportedSymbol {
  name: string;
  type: ExportedSymbolType;
}

/** Exported symbols of one type, with example names (alphabetical). */
export interface DeadExportGroup {
  type: ExportedSymbolType;
  count: number;
  /** Up to MAX_DEAD_EXPORT_EXAMPLES names, alphabetical (deterministic). */
  examples: string[];
}

/**
 * Symbol-level grouping attached to a REMOVE entry: `known` when the
 * library's exported symbols were read from an ELF file, `unknown`
 * with an honest reason otherwise. Never fabricated.
 */
export type DeadExports =
  | { known: true; groups: DeadExportGroup[]; total: number }
  | { known: false; reason: string };

/** Totals over all REMOVE entries with known symbol data. */
export interface DeadExportSummary {
  func: number;
  object: number;
  notype: number;
  other: number;
  total: number;
  /** REMOVE libraries whose symbols were known (counted above). */
  knownLibraries: number;
  /** REMOVE libraries with no symbol data (not counted above). */
  unknownLibraries: number;
}

/** Example names shown per dead-export group (A18: keep output compact). */
export const MAX_DEAD_EXPORT_EXAMPLES = 3;

/** Fixed group order, so output is identical on every run. */
const EXPORT_TYPE_ORDER: ExportedSymbolType[] = ["FUNC", "OBJECT", "NOTYPE", "OTHER"];

/**
 * Group exported symbols by type. Empty groups are omitted; example
 * names are the alphabetically first MAX_DEAD_EXPORT_EXAMPLES names
 * of the group, so the result depends only on the symbol set, never
 * on input order. Deterministic, offline, no network.
 */
export function groupExportedSymbols(symbols: ExportedSymbol[]): DeadExportGroup[] {
  const namesByType = new Map<ExportedSymbolType, string[]>();
  for (const s of symbols) {
    if (!s.name) continue;
    const list = namesByType.get(s.type) ?? [];
    list.push(s.name);
    namesByType.set(s.type, list);
  }
  const groups: DeadExportGroup[] = [];
  for (const type of EXPORT_TYPE_ORDER) {
    const names = namesByType.get(type);
    if (!names || names.length === 0) continue;
    const sorted = [...new Set(names)].sort();
    groups.push({ type, count: names.length, examples: sorted.slice(0, MAX_DEAD_EXPORT_EXAMPLES) });
  }
  return groups;
}

/** One-line rendering of a REMOVE entry's dead-export grouping. */
export function formatDeadExports(dead: DeadExports): string {
  if (!dead.known) return `dead exports: ${dead.reason}`;
  if (dead.total === 0) return "dead exports: 0 (library exports nothing)";
  const parts = dead.groups.map((g) => `${g.count} ${g.type} (e.g. ${g.examples.join(", ")})`);
  return `dead exports: ${dead.total} total — ${parts.join(", ")}`;
}

/**
 * Sum known dead-export groups over REMOVE entries. Returns null when
 * there is no REMOVE entry or none of them has known symbol data
 * (callers then print no totals line rather than a fabricated zero).
 */
export function summarizeDeadExportTotals(advice: AdviceEntry[]): DeadExportSummary | null {
  const summary: DeadExportSummary = {
    func: 0,
    object: 0,
    notype: 0,
    other: 0,
    total: 0,
    knownLibraries: 0,
    unknownLibraries: 0,
  };
  let anyRemove = false;
  for (const entry of advice) {
    if (entry.recommendation !== "remove") continue;
    anyRemove = true;
    const dead = entry.deadExports;
    if (!dead || !dead.known) {
      summary.unknownLibraries++;
      continue;
    }
    summary.knownLibraries++;
    for (const g of dead.groups) {
      if (g.type === "FUNC") summary.func += g.count;
      else if (g.type === "OBJECT") summary.object += g.count;
      else if (g.type === "NOTYPE") summary.notype += g.count;
      else summary.other += g.count;
      summary.total += g.count;
    }
  }
  if (!anyRemove || summary.knownLibraries === 0) return null;
  return summary;
}

/** One-line rendering of `summarizeDeadExportTotals` (advice-section footer). */
export function formatDeadExportSummary(summary: DeadExportSummary): string {
  const parts = [`${summary.func} FUNC`, `${summary.object} OBJECT`, `${summary.notype} NOTYPE`];
  if (summary.other > 0) parts.push(`${summary.other} OTHER`);
  const noun = (n: number): string => (n === 1 ? "library" : "libraries");
  const line =
    `Dead exports removed: ${summary.total} total — ${parts.join(" / ")} ` +
    `(across ${summary.knownLibraries} ${noun(summary.knownLibraries)} with known symbols).`;
  return summary.unknownLibraries > 0
    ? `${line} (${summary.unknownLibraries} REMOVE ${noun(summary.unknownLibraries)} without symbol data — not counted.)`
    : line;
}

// ---------------------------------------------------------------------------
// ELF64 .dynsym reader (pure TypeScript, offline, no subprocess).
//
// Reads defined, GLOBAL/WEAK, named dynamic symbols — exactly the set
// `readelf --dyn-syms` counts as exported (Bind GLOBAL or WEAK and
// Ndx != UND), grouped by Type. Two paths, in order:
//   1. section headers: `.dynsym` (SHT_DYNSYM) + its linked `.dynstr`.
//   2. PT_DYNAMIC: DT_SYMTAB + DT_STRTAB, symbol count from DT_HASH
//      (nchain) or DT_GNU_HASH (bucket/chain walk) — the path that
//      still works when mkifs stripped the section headers.
// Returns null when the buffer is not an ELF64 little-endian file, has
// no usable dynamic symbol table, or is malformed — never a partial
// count. Callers render that as "symbols unknown", never as zero.
// ---------------------------------------------------------------------------

function symbolTypeName(infoType: number): ExportedSymbolType {
  if (infoType === 2) return "FUNC";
  if (infoType === 1) return "OBJECT";
  if (infoType === 0) return "NOTYPE";
  return "OTHER";
}

function readCString(buf: Buffer, start: number, limit: number): string | null {
  if (start < 0 || start >= limit || start >= buf.length) return null;
  const end = Math.min(limit, buf.length);
  let nul = start;
  while (nul < end && buf[nul] !== 0) nul++;
  if (nul >= end) return null;
  return buf.toString("utf8", start, nul);
}

/** Parse `count` 24-byte Elf64_Sym entries at `off`, using `strtab`. */
function readDynsymEntries(
  buf: Buffer,
  off: number,
  count: number,
  strtabOff: number,
  strtabSize: number,
): ExportedSymbol[] | null {
  if (off < 0 || count < 0 || off + count * 24 > buf.length) return null;
  if (strtabOff < 0 || strtabOff + strtabSize > buf.length) return null;
  const out: ExportedSymbol[] = [];
  for (let i = 0; i < count; i++) {
    const o = off + i * 24;
    const stName = buf.readUInt32LE(o);
    const stInfo = buf[o + 4];
    const stShndx = buf.readUInt16LE(o + 6);
    if (stShndx === 0) continue; // SHN_UNDEF — imported, not exported
    const bind = stInfo >> 4;
    if (bind !== 1 && bind !== 2) continue; // GLOBAL or WEAK only
    if (stName === 0) continue;
    const name = readCString(buf, strtabOff + stName, strtabOff + strtabSize);
    if (name === null || name.length === 0) continue;
    out.push({ name, type: symbolTypeName(stInfo & 0xf) });
  }
  return out;
}

interface Elf64Header {
  phoff: number;
  shoff: number;
  phentsize: number;
  phnum: number;
  shentsize: number;
  shnum: number;
}

/** ELF64 little-endian header fields, or null when not such a file. */
function readElf64Header(buf: Buffer): Elf64Header | null {
  if (buf.length < 64) return null;
  if (buf[0] !== 0x7f || buf[1] !== 0x45 || buf[2] !== 0x4c || buf[3] !== 0x46) return null;
  if (buf[4] !== 2 || buf[5] !== 1) return null; // ELFCLASS64, little-endian only
  return {
    phoff: Number(buf.readBigUInt64LE(32)),
    shoff: Number(buf.readBigUInt64LE(40)),
    phentsize: buf.readUInt16LE(54),
    phnum: buf.readUInt16LE(56),
    shentsize: buf.readUInt16LE(58),
    shnum: buf.readUInt16LE(60),
  };
}

/**
 * Path 1: section headers. Returns undefined when there is no usable
 * .dynsym section (caller falls through to PT_DYNAMIC); null when a
 * .dynsym exists but is malformed.
 */
function symbolsViaSections(
  buf: Buffer, hdr: Elf64Header,
): ExportedSymbol[] | null | undefined {
  const { shoff, shnum, shentsize } = hdr;
  if (shoff <= 0 || shnum === 0 || shentsize < 64 || shoff + shnum * shentsize > buf.length) {
    return undefined;
  }
  let dynsym: { offset: number; size: number; link: number; entsize: number } | null = null;
  const sections: { offset: number; size: number }[] = [];
  for (let i = 0; i < shnum; i++) {
    const o = shoff + i * shentsize;
    const shType = buf.readUInt32LE(o + 4);
    const shOffset = Number(buf.readBigUInt64LE(o + 24));
    const shSize = Number(buf.readBigUInt64LE(o + 32));
    const shLink = buf.readUInt32LE(o + 40);
    const shEntsize = Number(buf.readBigUInt64LE(o + 56));
    sections.push({ offset: shOffset, size: shSize });
    if (shType === 11) dynsym = { offset: shOffset, size: shSize, link: shLink, entsize: shEntsize };
  }
  if (dynsym === null) return undefined;
  const strtab = sections[dynsym.link];
  if (strtab === undefined) return null;
  const entsize = dynsym.entsize === 0 ? 24 : dynsym.entsize;
  if (entsize !== 24 || dynsym.size % 24 !== 0) return null;
  return readDynsymEntries(buf, dynsym.offset, dynsym.size / 24, strtab.offset, strtab.size);
}

interface LoadSegment {
  vaddr: number;
  offset: number;
  filesz: number;
}

/** PT_LOAD segments + the PT_DYNAMIC segment, or null when unusable. */
function scanProgramHeaders(
  buf: Buffer, hdr: Elf64Header,
): { loads: LoadSegment[]; dynamic: { offset: number; filesz: number } } | null {
  const { phoff, phentsize, phnum } = hdr;
  if (phoff <= 0 || phentsize < 56 || phnum === 0) return null;
  if (phoff + phnum * phentsize > buf.length) return null;
  const loads: LoadSegment[] = [];
  let dynamic: { offset: number; filesz: number } | null = null;
  for (let i = 0; i < phnum; i++) {
    const o = phoff + i * phentsize;
    const pType = buf.readUInt32LE(o);
    const pOffset = Number(buf.readBigUInt64LE(o + 8));
    const pVaddr = Number(buf.readBigUInt64LE(o + 16));
    const pFilesz = Number(buf.readBigUInt64LE(o + 32));
    if (pType === 1) loads.push({ vaddr: pVaddr, offset: pOffset, filesz: pFilesz });
    if (pType === 2) dynamic = { offset: pOffset, filesz: pFilesz };
  }
  if (dynamic === null) return null;
  return { loads, dynamic };
}

function vaddrToOffset(loads: LoadSegment[], vaddr: number): number | null {
  for (const seg of loads) {
    if (vaddr >= seg.vaddr && vaddr < seg.vaddr + seg.filesz) {
      return seg.offset + (vaddr - seg.vaddr);
    }
  }
  return null;
}

interface DynamicTags {
  symtab: number | null;
  strtab: number | null;
  hash: number | null;
  gnuHash: number | null;
}

/** DT_SYMTAB / DT_STRTAB / DT_HASH / DT_GNU_HASH values, or null if malformed. */
function scanDynamicTags(
  buf: Buffer, dynamic: { offset: number; filesz: number },
): DynamicTags | null {
  const tags: DynamicTags = { symtab: null, strtab: null, hash: null, gnuHash: null };
  const dynCount = Math.floor(dynamic.filesz / 16);
  for (let i = 0; i < dynCount; i++) {
    const o = dynamic.offset + i * 16;
    if (o + 16 > buf.length) return null;
    const tag = Number(buf.readBigInt64LE(o));
    const val = Number(buf.readBigUInt64LE(o + 8));
    if (tag === 0) break;
    if (tag === 6) tags.symtab = val;
    else if (tag === 5) tags.strtab = val;
    else if (tag === 4) tags.hash = val;
    else if (tag === 0x6ffffef5) tags.gnuHash = val;
  }
  return tags;
}

/** Symbol count from a DT_GNU_HASH table, or null when malformed. */
function gnuHashSymbolCount(buf: Buffer, ghOff: number): number | null {
  if (ghOff + 16 > buf.length) return null;
  const nbuckets = buf.readUInt32LE(ghOff);
  const symoffset = buf.readUInt32LE(ghOff + 4);
  const bloomSize = buf.readUInt32LE(ghOff + 8);
  const bucketsOff = ghOff + 16 + bloomSize * 8;
  if (bucketsOff + nbuckets * 4 > buf.length) return null;
  let maxSym = symoffset;
  for (let b = 0; b < nbuckets; b++) {
    const bucket = buf.readUInt32LE(bucketsOff + b * 4);
    if (bucket === 0) continue;
    // Chain entries live right after the buckets; walk until the
    // low bit of a chain hash is set (last symbol in the chain).
    let sym = bucket;
    for (;;) {
      const chainOff = bucketsOff + nbuckets * 4 + (sym - symoffset) * 4;
      if (chainOff + 4 > buf.length) return null;
      const h = buf.readUInt32LE(chainOff);
      if (sym + 1 > maxSym) maxSym = sym + 1;
      if ((h & 1) !== 0) break;
      sym++;
    }
  }
  return maxSym;
}

/** .dynsym entry count from DT_HASH nchain or DT_GNU_HASH, else null. */
function dynamicSymbolCount(
  buf: Buffer, loads: LoadSegment[], tags: DynamicTags,
): number | null {
  if (tags.hash !== null) {
    const hashOff = vaddrToOffset(loads, tags.hash);
    if (hashOff === null || hashOff + 8 > buf.length) return null;
    return buf.readUInt32LE(hashOff + 4); // DT_HASH nchain
  }
  if (tags.gnuHash !== null) {
    const ghOff = vaddrToOffset(loads, tags.gnuHash);
    if (ghOff === null) return null;
    return gnuHashSymbolCount(buf, ghOff);
  }
  return null;
}

/** Path 2: PT_DYNAMIC (section headers stripped, e.g. by mkifs). */
function symbolsViaDynamic(buf: Buffer, hdr: Elf64Header): ExportedSymbol[] | null {
  const scanned = scanProgramHeaders(buf, hdr);
  if (scanned === null) return null;
  const tags = scanDynamicTags(buf, scanned.dynamic);
  if (tags === null || tags.symtab === null || tags.strtab === null) return null;
  const symtabOff = vaddrToOffset(scanned.loads, tags.symtab);
  const strtabOff = vaddrToOffset(scanned.loads, tags.strtab);
  if (symtabOff === null || strtabOff === null) return null;
  // .dynstr size is not in PT_DYNAMIC; bound it by the end of the
  // file (readCString enforces the limit) — names past the buffer
  // fail the read and are skipped, never fabricated.
  const count = dynamicSymbolCount(buf, scanned.loads, tags);
  if (count === null) return null;
  return readDynsymEntries(buf, symtabOff, count, strtabOff, buf.length - strtabOff);
}

/**
 * Parse exported dynamic symbols from an ELF64 little-endian buffer.
 * Returns null when no dynamic symbol table can be read (not an ELF,
 * wrong class/encoding, no .dynsym and no usable PT_DYNAMIC, or
 * malformed tables) — callers must render that as unknown, not zero.
 */
export function parseExportedSymbols(buf: Buffer): ExportedSymbol[] | null {
  try {
    const hdr = readElf64Header(buf);
    if (hdr === null) return null;
    const viaSections = symbolsViaSections(buf, hdr);
    if (viaSections !== undefined) return viaSections;
    return symbolsViaDynamic(buf, hdr);
  } catch {
    return null;
  }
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
  /**
   * Exported dynamic symbols per library basename (A18), as read by
   * `parseExportedSymbols` from the --elf-dir files. Only consulted
   * for REMOVE entries. A library absent from this map has unknown
   * symbols — never a fabricated zero.
   */
  exportedSymbols?: Record<string, ExportedSymbol[]>;
  /** True when --elf-dir was given (drives the honest unknown label). */
  elfDirGiven?: boolean;
  /** Basenames present in --elf-dir (when given). */
  elfDirFiles?: string[];
}

/**
 * Honest label for a REMOVE library with no symbol data: say exactly
 * which step is missing instead of reporting zero exported symbols.
 */
function unknownSymbolsReason(input: AdvisorInput, lib: string): string {
  if (!input.elfDirGiven) return "symbols unknown (no --elf-dir)";
  if (input.elfDirFiles !== undefined && !input.elfDirFiles.includes(lib)) {
    return "symbols unknown (not in --elf-dir)";
  }
  return "symbols unknown (no .dynsym in ELF file)";
}

interface EvidenceIndex {
  transientByLib: Map<string, TransientLoad[]>;
  fatalByLib: Map<string, BootLogFatal>;
  dlopenByLib: Map<string, string[]>;
  verdictOf: (imagePath: string) => string;
}

function indexEvidence(input: AdvisorInput): EvidenceIndex {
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
  return { transientByLib, fatalByLib, dlopenByLib, verdictOf };
}

interface RowVerdict {
  recommendation: AdviceRecommendation;
  risk: AdviceRisk;
  reasons: string[];
  evidence: string[];
}

function loadedVerdict(row: AdvisorInput["rows"][number]): RowVerdict {
  return {
    recommendation: "keep",
    risk: "low",
    reasons: [
      `Mapped by ${row.loadedByPids.length} live process(es) in the runtime snapshot — removing it breaks running processes.`,
    ],
    evidence: [`mapped by pid(s) ${row.loadedByPids.join(", ")}`],
  };
}

interface NeederSplit {
  live: string[];
  cold: string[];
  dead: string[];
  other: string[];
}

function splitNeeders(input: AdvisorInput, idx: EvidenceIndex, lib: string): NeederSplit {
  const needers = input.neededBy[lib] ?? [];
  // A needer that is itself dead protects nothing: a chain of dead
  // libraries is removed as a group (same fixpoint as the
  // Optimizer's closure guard). It is recorded only so the REMOVE
  // reason can say the needer goes with it.
  return {
    live: needers.filter((n) => idx.verdictOf(n) === "loaded"),
    cold: needers.filter((n) => idx.verdictOf(n) === "cold"),
    dead: needers.filter((n) => idx.verdictOf(n) === "dead"),
    other: needers.filter(
      (n) =>
        idx.verdictOf(n) !== "loaded" &&
        idx.verdictOf(n) !== "cold" &&
        idx.verdictOf(n) !== "dead",
    ),
  };
}

function transientVerdict(transient: TransientLoad[]): RowVerdict {
  const loaders = [...new Set(transient.map((t) => t.loader).filter((l): l is string => l !== null))];
  return {
    recommendation: "keep",
    risk: "high",
    reasons: [
      loaders.length > 0
        ? `Transient loader(s) ${loaders.join(", ")} load(s) it (LD_DEBUG=libs trace) — a /proc snapshot never sees a short-lived boot binary, so the Diff calls it dead by mistake.`
        : "An LD_DEBUG=libs trace shows it being loaded (the trace does not name the loader binary) — a /proc snapshot never sees a short-lived boot binary, so the Diff calls it dead by mistake.",
    ],
    evidence: transient.map((t) => `${t.source}:${t.line}: ${t.text}`),
  };
}

function neederVerdict(split: NeederSplit): RowVerdict | null {
  if (split.live.length > 0) {
    return {
      recommendation: "keep",
      risk: "high",
      reasons: [
        `Live file(s) ${split.live.join(", ")} DT_NEEDED it — the Diff already refuses to call it removable.`,
      ],
      evidence: [`DT_NEEDED by live ${split.live.join(", ")}`],
    };
  }
  if (split.cold.length > 0) {
    return {
      recommendation: "keep",
      risk: "medium",
      reasons: [
        `Cold binary ${split.cold.join(", ")} DT_NEEDEDs it — that binary never ran during the snapshot but may run later, and would break without this library (the Optimizer's closure guard keeps it for the same reason).`,
      ],
      evidence: [`DT_NEEDED by cold ${split.cold.join(", ")}`],
    };
  }
  if (split.other.length > 0) {
    return {
      recommendation: "keep",
      risk: "medium",
      reasons: [`Image file(s) ${split.other.join(", ")} DT_NEEDED it.`],
      evidence: [`DT_NEEDED by ${split.other.join(", ")}`],
    };
  }
  return null;
}

function removeVerdict(split: NeederSplit): RowVerdict {
  return {
    recommendation: "remove",
    risk: "low",
    reasons: [
      "No DT_NEEDED needer in the image, no dlopen string reference in the scanned disk binaries, and no transient-load or boot-log observation in the evidence given — nothing observed needs it." +
        (split.dead.length > 0
          ? ` Its only needer(s), ${split.dead.join(", ")}, ${split.dead.length === 1 ? "is" : "are"} itself dead and removed with it (a chain of dead libraries goes as a group).`
          : ""),
    ],
    evidence: ["no needer, no dlopen reference, no transient/boot-log observation in the evidence given"],
  };
}

/** Dead library: walk the evidence ladder, strongest first. */
function deadVerdict(
  input: AdvisorInput, idx: EvidenceIndex, lib: string,
): RowVerdict {
  const fatal = idx.fatalByLib.get(lib);
  if (fatal) {
    return {
      recommendation: "keep",
      risk: "high",
      reasons: [
        "A re-boot of the optimized image printed ldd:FATAL for this library — removing it reproduces the boot-time load failure.",
      ],
      evidence: [fatal.text],
    };
  }
  const transient = idx.transientByLib.get(lib) ?? [];
  if (transient.length > 0) return transientVerdict(transient);
  const split = splitNeeders(input, idx, lib);
  const byNeeder = neederVerdict(split);
  if (byNeeder !== null) return byNeeder;
  const dlopen = idx.dlopenByLib.get(lib) ?? [];
  if (dlopen.length > 0) {
    return {
      recommendation: "keep",
      risk: "medium",
      reasons: [
        "A disk-loaded binary references it by name in its bytes (dlopen string) — a conditional dlopen may load it at runtime, and no DT_NEEDED edge can prove otherwise.",
      ],
      evidence: [...dlopen],
    };
  }
  return removeVerdict(split);
}

/**
 * A18: symbol-level dead-export grouping, REMOVE entries only.
 * KEEP/INVESTIGATE entries keep their symbols — nothing to group.
 */
function deadExportsFor(
  input: AdvisorInput, lib: string, recommendation: AdviceRecommendation,
): DeadExports | undefined {
  if (recommendation !== "remove") return undefined;
  const symbols = input.exportedSymbols?.[lib];
  if (symbols === undefined) {
    return { known: false, reason: unknownSymbolsReason(input, lib) };
  }
  const groups = groupExportedSymbols(symbols);
  return {
    known: true,
    groups,
    total: groups.reduce((s, g) => s + g.count, 0),
  };
}

function adviceForRow(
  input: AdvisorInput, idx: EvidenceIndex, row: AdvisorInput["rows"][number],
): AdviceEntry {
  const verdict = row.verdict === "loaded"
    ? loadedVerdict(row)
    : deadVerdict(input, idx, row.name);
  const deadExports = deadExportsFor(input, row.name, verdict.recommendation);
  return {
    library: row.name,
    path: row.path,
    sizeBytes: row.size,
    verdict: row.verdict,
    recommendation: verdict.recommendation,
    risk: verdict.risk,
    reasons: verdict.reasons,
    evidence: verdict.evidence,
    ...(deadExports !== undefined ? { deadExports } : {}),
  };
}

/**
 * Build one advice entry per shared-object row: every dead library
 * plus every loaded library (a loaded `.so` is "kept" by definition).
 * Rows are returned in input order.
 */
export function buildAdvice(input: AdvisorInput): AdviceEntry[] {
  const idx = indexEvidence(input);
  return input.rows.map((row) => adviceForRow(input, idx, row));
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
  const base = `${verb} ${entry.library} (${entry.sizeBytes} bytes, risk ${entry.risk}): ${entry.reasons[0]}`;
  // A18: append the dead-export grouping (or its honest unknown
  // label) as a second sentence; the first sentence is unchanged.
  return entry.deadExports ? `${base} ${formatDeadExports(entry.deadExports)}.` : base;
}
