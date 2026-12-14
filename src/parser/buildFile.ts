/**
 * QNX .build / IFS (Image Filesystem) parser.
 *
 * Parses QNX mkifs build files into a structured model without needing the
 * QNX SDP: pure text parsing of the documented .build syntax.
 *
 * Supported syntax (QNX SDP 8.0 mkifs buildfiles):
 *   - `#` comments (to end of line) and `\` line continuations
 *   - `[attr=value, flag, +flag]` attribute lists, alone on a line or
 *     prefixing an entry (multiple bracket groups per line allowed)
 *   - `[search=path1:path2]` search-path directive
 *   - `include <file>` directive (relative to the including file)
 *   - `target = source` file entries and bare `target` entries
 *   - `[type=link] /tmp = /dev/shmem` symlinks, `[type=dir] /path` dirs
 *   - `.bootstrap = { ... }` and `[+script] .script = { ... }` blocks
 *     (mkqnximage also spells them `boot = {` and `startup-script = {`)
 *   - `[+dupignore]`, `[+optional]`, `[-autolink]`, `[-optional]`
 *     standalone flags (mkqnximage emits them; they apply to following
 *     entries). `[-optional]` marks the following file(s) as optional:
 *     the image still builds when the file is absent from the search
 *     path (SDP 8.0 BSP buildfiles use it, e.g. rpi4.build line 7).
 *   - `NAME.sh = { ... }` named script blocks (SDP BSP buildfiles:
 *     `.storage-server.sh`, `.ssh-server.sh`, `customize_startup.sh`,
 *     `usb_start.sh` in rpi4.build) — inline shell-script files whose
 *     contents are the block lines, executed at boot. Parsed as `script`
 *     entries, never as file entries, and their inner lines never leak
 *   - `NAME.cfg = { ... }` / `NAME.conf = { ... }` inline config blocks
 *     (e.g. pci_server.cfg, pci_hw.cfg, qcrypto.conf in the default
 *     mkqnximage buildfile) — parsed as `config` entries, never as
 *     file entries, and their inner lines never leak out
 *
 * Known attributes (others are kept verbatim and produce a warning):
 *   image, virtual, boot, data, perms, dperms, type, uid, gid, optional,
 *   search, filter, +script, +compress, +keeplinked, +need, +raw,
 *   +dupignore, +optional, -autolink, -optional
 */

export interface BuildAttribute {
  /** Attribute name, e.g. `perms`, `type`, `+script`. */
  name: string;
  /** Attribute value, or `true` for bare flags such as `optional`. */
  value: string | true;
  /** The raw token as written, e.g. `perms=0755`. */
  raw: string;
}

export type EntryKind = "file" | "link" | "dir" | "bootstrap" | "script" | "config" | "include";

export interface BuildEntry {
  kind: EntryKind;
  /** Path inside the image (or the block name for .bootstrap / .script). */
  target: string;
  /** Host source path / link target. Undefined for bare entries and dirs. */
  source?: string;
  attributes: BuildAttribute[];
  /** 1-based line number in the source file. */
  line: number;
  /** File the entry was read from (main file or an included file). */
  sourceFile?: string;
  /** Raw lines inside a .bootstrap / .script / config block (without braces). */
  blockLines?: string[];
}

export interface BuildFile {
  /** File name as passed to the parser (for diagnostics). */
  sourceName: string;
  entries: BuildEntry[];
  /** Search paths from `[search=...]` directives, in order. */
  searchPaths: string[];
  /** Files named by `include` directives, in order. */
  includes: string[];
  bootstrap?: BuildEntry;
  /** The image startup script (`.script` / `startup-script`), if any.
   * Named `.sh` script files are entries, not this pointer. */
  script?: BuildEntry;
  /** Non-fatal problems found while parsing. */
  warnings: string[];
}

const KNOWN_ATTRIBUTES = new Set([
  "image",
  "virtual",
  "boot",
  "data",
  "perms",
  "dperms",
  "type",
  "uid",
  "gid",
  "optional",
  "search",
  "filter",
  "script",
  "compress",
  "keeplinked",
  "need",
  "raw",
  "+script",
  "+compress",
  "+keeplinked",
  "+need",
  "+raw",
  "+dupignore",
  "+optional",
  "-autolink",
  // `[-optional]` (SDP 8.0 BSP buildfiles, e.g. rpi4.build line 7):
  // the following file is optional — the image still builds when it is
  // absent from the search path. Real mkifs attribute, not unknown.
  "-optional",
  // Filesystem-geometry attributes (mkqnximage inputs): recorded, not
  // modeled — they size the image, they never change the file list.
  // `prefix` / `mount` are deliberately NOT here: they change target
  // paths, which the parser does not model, so they still warn.
  "num_inodes",
  "num_sectors",
  "max_sectors",
  "blksize",
  "compressor",
  "needs_expansion",
]);

export function parseAttributes(text: string, lineNo: number, warnings: string[]): BuildAttribute[] {
  const attrs: BuildAttribute[] = [];
  for (const token of splitAttrTokens(text)) {
    const tokenTrim = token.trim();
    if (!tokenTrim) continue;
    const eq = tokenTrim.indexOf("=");
    if (eq === -1) {
      // Bare token. Exception: after `virtual=arch` QNX allows a second
      // comma-separated value, e.g. [virtual=x86_64,elf] — it belongs to
      // `virtual`, it is not a new attribute. Same for `perms` /
      // `dperms`: symbolic modes are comma-separated parts of one value,
      // e.g. [perms=ugo=rx,u+s] (SDP mkqnximage inputs: bin/login,
      // bin/su, bin/passwd are setuid).
      const last = attrs[attrs.length - 1];
      if (
        last &&
        (last.name === "virtual" || last.name === "perms" || last.name === "dperms") &&
        typeof last.value === "string"
      ) {
        last.value = `${last.value},${tokenTrim}`;
        last.raw = `${last.raw},${tokenTrim}`;
        continue;
      }
      const name = tokenTrim.startsWith("+") ? tokenTrim : tokenTrim;
      attrs.push({ name, value: true, raw: tokenTrim });
      if (!KNOWN_ATTRIBUTES.has(name) && name !== "optional") {
        warnings.push(`line ${lineNo}: unknown attribute '${tokenTrim}'`);
      }
    } else {
      const name = tokenTrim.slice(0, eq).trim();
      const value = tokenTrim.slice(eq + 1).trim().replace(/^"(.*)"$/, "$1");
      attrs.push({ name, value, raw: tokenTrim });
      if (!KNOWN_ATTRIBUTES.has(name)) {
        warnings.push(`line ${lineNo}: unknown attribute '${name}'`);
      }
    }
  }
  return attrs;
}

/** Split an attribute list on commas, respecting double quotes. */
function splitAttrTokens(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes;
    if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur !== "") out.push(cur);
  return out;
}

/** Strip a `#` comment: `#` starts a comment at line start or after whitespace. */
function stripComment(line: string): string {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

/** Join `\`-continued lines; returns { text, lineNo } per logical line. */
function logicalLines(text: string): { text: string; lineNo: number }[] {
  const raw = text.split(/\r?\n/);
  const out: { text: string; lineNo: number }[] = [];
  let buf = "";
  let start = 1;
  raw.forEach((line, idx) => {
    const no = idx + 1;
    if (buf === "") start = no;
    if (/\\\s*$/.test(line)) {
      buf += line.replace(/\\\s*$/, "");
    } else {
      buf += line;
      out.push({ text: buf, lineNo: start });
      buf = "";
    }
  });
  if (buf !== "") out.push({ text: buf, lineNo: start });
  return out;
}

function attrValue(attrs: BuildAttribute[], name: string): string | true | undefined {
  const found = attrs.find((a) => a.name === name);
  return found?.value;
}

interface ParseState {
  sourceName: string;
  warnings: string[];
  entries: BuildEntry[];
  searchPaths: string[];
  includes: string[];
  seenTargets: Map<string, number>;
  bootstrap: BuildEntry | undefined;
  script: BuildEntry | undefined;
  pendingAttrs: BuildAttribute[];
}

type ResolveInclude = (path: string) => string | undefined;

/** Consume leading [attr] groups; they may stand alone or prefix an entry. */
function consumeAttrGroups(
  line: string, lineNo: number, warnings: string[],
): { rest: string; attrs: BuildAttribute[] } {
  let rest = line;
  const attrs: BuildAttribute[] = [];
  while (rest.startsWith("[")) {
    const close = rest.indexOf("]");
    if (close === -1) {
      warnings.push(`line ${lineNo}: unterminated attribute list`);
      break;
    }
    attrs.push(...parseAttributes(rest.slice(1, close), lineNo, warnings));
    rest = rest.slice(close + 1).trim();
  }
  return { rest, attrs };
}

/** Standalone attribute line: next entry, except [search=...] directive. */
function handleStandaloneAttrs(state: ParseState, attrs: BuildAttribute[]): void {
  const search = attrValue(attrs, "search");
  if (typeof search === "string") {
    state.searchPaths.push(...search.split(":").filter(Boolean));
  } else {
    state.pendingAttrs = attrs;
  }
}

function mergeIncluded(state: ParseState, sub: BuildFile): void {
  state.searchPaths.push(...sub.searchPaths);
  state.includes.push(...sub.includes);
  state.warnings.push(...sub.warnings);
  for (const e of sub.entries) {
    if (e.kind === "bootstrap" && !state.bootstrap) state.bootstrap = e;
    if (e.kind === "script" && !state.script) state.script = e;
    state.entries.push(e);
  }
}

function handleInclude(
  state: ParseState, incPath: string, attrs: BuildAttribute[],
  lineNo: number, resolveInclude: ResolveInclude | undefined, depth: number,
): void {
  state.includes.push(incPath);
  state.entries.push({
    kind: "include", target: incPath, attributes: attrs,
    line: lineNo, sourceFile: state.sourceName,
  });
  if (!resolveInclude) return;
  if (depth >= 10) {
    state.warnings.push(`line ${lineNo}: include depth limit reached for '${incPath}'`);
    return;
  }
  const incText = resolveInclude(incPath);
  if (incText === undefined) {
    state.warnings.push(`line ${lineNo}: included file not found: '${incPath}'`);
    return;
  }
  mergeIncluded(state, parseBuildFile(incText, incPath, resolveInclude, depth + 1));
}

interface BlockBody {
  blockLines: string[];
  closed: boolean;
  nextIndex: number;
}

/**
 * Read block lines until the closing `}`. Config blocks track brace
 * depth, so a nested `X.cfg = {` inside one is consumed as part of the
 * outer block instead of closing it early and leaking its `}`.
 */
function readBlockBody(
  lines: { text: string; lineNo: number }[], start: number, isConfig: boolean,
): BlockBody {
  const blockLines: string[] = [];
  let closed = false;
  let braceDepth = 1;
  let i = start;
  for (; i < lines.length; i++) {
    const innerLine = stripComment(lines[i].text).trim();
    if (innerLine === "}") {
      braceDepth--;
      if (braceDepth === 0 || !isConfig) {
        closed = true;
        break;
      }
      blockLines.push(lines[i].text.trimEnd());
      continue;
    }
    if (isConfig && /^([A-Za-z0-9_.\-/]+)\s*=\s*\{\s*$/.test(innerLine)) {
      braceDepth++;
    }
    blockLines.push(lines[i].text.trimEnd());
  }
  return { blockLines, closed, nextIndex: i };
}

function classifyBlock(
  state: ParseState, name: string, isConfig: boolean, lineNo: number,
): { kind: EntryKind; target: string; isStartupScript: boolean } {
  if (name === "boot" || name === ".bootstrap") {
    return { kind: "bootstrap", target: ".bootstrap", isStartupScript: false };
  }
  if (name === ".script" || name === "startup-script") {
    // Only the canonical startup script sets build.script.
    return { kind: "script", target: name, isStartupScript: true };
  }
  if (name.endsWith(".sh")) {
    // Named shell-script block (SDP BSP buildfiles): an inline script
    // file, not the image startup script — no warning, documented mkifs.
    return { kind: "script", target: name, isStartupScript: false };
  }
  if (isConfig) return { kind: "config", target: name, isStartupScript: false };
  if (name.includes("/")) {
    // Inline-data file (SDP mkqnximage inputs): `etc/pam/login = {`
    // defines a real file whose content is the block. No warning.
    return { kind: "file", target: name, isStartupScript: false };
  }
  state.warnings.push(`line ${lineNo}: unknown block '${name}' — treating as script`);
  return { kind: "script", target: name, isStartupScript: false };
}

/**
 * Block: `NAME = {` ... `}`. mkifs spells the bootstrap block `boot = {`
 * and the startup script `[+script] startup-script = {`; the classic
 * forms are `.bootstrap = {` and `.script = {`. Inline config blocks
 * `NAME.cfg = { ... }` / `NAME.conf = { ... }` are `config` entries.
 * Any other NAME = { is consumed as a script-kind block with a warning,
 * so its inner lines never leak out as fake file entries.
 * Returns the index of the closing line.
 */
function handleBlock(
  state: ParseState, name: string, attrs: BuildAttribute[], lineNo: number,
  lines: { text: string; lineNo: number }[], start: number,
): number {
  const isConfig = name.endsWith(".cfg") || name.endsWith(".conf");
  const body = readBlockBody(lines, start, isConfig);
  if (!body.closed) state.warnings.push(`line ${lineNo}: unterminated ${name} block`);
  const { kind, target, isStartupScript } = classifyBlock(state, name, isConfig, lineNo);
  const entry: BuildEntry = {
    kind,
    target,
    attributes: attrs,
    line: lineNo,
    sourceFile: state.sourceName,
    blockLines: body.blockLines,
  };
  if (kind === "bootstrap") state.bootstrap = entry;
  else if (isStartupScript) state.script = entry;
  state.entries.push(entry);
  return body.nextIndex;
}

/** Plain entry: `target = source` or bare `target`. */
function handlePlainEntry(
  state: ParseState, rest: string, attrs: BuildAttribute[], lineNo: number,
): void {
  const eqIdx = rest.indexOf("=");
  let target: string;
  let source: string | undefined;
  if (eqIdx !== -1) {
    target = rest.slice(0, eqIdx).trim();
    source = rest.slice(eqIdx + 1).trim();
    if (source === "") source = undefined;
  } else {
    target = rest.trim();
  }
  if (!target) {
    state.warnings.push(`line ${lineNo}: empty entry`);
    return;
  }
  const typeAttr = attrValue(attrs, "type");
  let kind: EntryKind = "file";
  if (typeAttr === "link") kind = "link";
  else if (typeAttr === "dir") kind = "dir";
  const prev = state.seenTargets.get(target);
  if (prev !== undefined) {
    state.warnings.push(`line ${lineNo}: duplicate target '${target}' (first at line ${prev})`);
  } else {
    state.seenTargets.set(target, lineNo);
  }
  state.entries.push({ kind, target, source, attributes: attrs, line: lineNo, sourceFile: state.sourceName });
}

/**
 * Parse a QNX .build / IFS file.
 * `resolveInclude` (optional) returns the text of an included file, or
 * undefined if it cannot be read; included files are parsed recursively
 * and their entries are inlined at the include point.
 */
export function parseBuildFile(
  text: string,
  sourceName = "<input>",
  resolveInclude?: ResolveInclude,
  depth = 0,
): BuildFile {
  const state: ParseState = {
    sourceName,
    warnings: [],
    entries: [],
    searchPaths: [],
    includes: [],
    seenTargets: new Map(),
    bootstrap: undefined,
    script: undefined,
    pendingAttrs: [],
  };
  const lines = logicalLines(text);
  for (let i = 0; i < lines.length; i++) {
    const { text: rawLine, lineNo } = lines[i];
    const line = stripComment(rawLine).trim();
    if (!line) continue;
    const pending = state.pendingAttrs;
    state.pendingAttrs = [];
    const consumed = consumeAttrGroups(line, lineNo, state.warnings);
    const attrs = [...pending, ...consumed.attrs];
    const rest = consumed.rest;
    if (!rest) {
      handleStandaloneAttrs(state, attrs);
      continue;
    }
    const includeMatch = rest.match(/^include\s+(\S+)$/);
    if (includeMatch) {
      handleInclude(state, includeMatch[1], attrs, lineNo, resolveInclude, depth);
      continue;
    }
    // Block: `NAME = {` ... `}` — bootstrap/script/config/.sh/path-file
    // classification lives in handleBlock/classifyBlock.
    const blockMatch = rest.match(/^([A-Za-z0-9_.\-/]+)\s*=\s*\{\s*$/);
    if (blockMatch) {
      i = handleBlock(state, blockMatch[1], attrs, lineNo, lines, i + 1);
      continue;
    }
    handlePlainEntry(state, rest, attrs, lineNo);
  }
  return {
    sourceName,
    entries: state.entries,
    searchPaths: state.searchPaths,
    includes: state.includes,
    bootstrap: state.bootstrap,
    script: state.script,
    warnings: state.warnings,
  };
}

/** Convenience: list every file the image will contain (kind file/link/dir). */
export function imageFiles(build: BuildFile): BuildEntry[] {
  return build.entries.filter((e) => e.kind === "file" || e.kind === "link" || e.kind === "dir");
}
