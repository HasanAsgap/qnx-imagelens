/**
 * advisor.test.ts — tests for the opt-in heuristic advisor
 * (Rank 6b, A16, src/diff/advisor.ts).
 *
 * Every recommendation must cite the evidence it rests on, and the
 * ladder order is pinned: boot-log FATAL > transient load > live
 * needer > cold needer > dlopen string > no evidence (REMOVE).
 * Nothing is ever recommended on a guessed needer or loader.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  buildAdvice,
  buildStaticAdvice,
  parseExportedSymbols,
  groupExportedSymbols,
  summarizeAdvice,
  summarizeDeadExportTotals,
  formatDeadExportSummary,
} from "../src/diff/advisor";
import type { AdviceEntry, AdvisorInput, ExportedSymbol } from "../src/diff/advisor";
import { loadGate0, buildSyntheticElf } from "./helpers";

function gate0Input(overrides: Partial<AdvisorInput> = {}): AdvisorInput {
  const { diff } = loadGate0();
  return {
    rows: diff.rows
      .filter((r) => r.verdict === "dead" || (r.verdict === "loaded" && /\.so(\.|$)/.test(r.name)))
      .map((r) => ({
        path: r.path,
        name: r.name,
        size: r.size,
        verdict: r.verdict as "dead" | "loaded",
        removable: r.removable,
        loadedByPids: r.loadedByPids,
      })),
    neededBy: diff.neededBy,
    verdictByPath: new Map(diff.rows.map((r) => [r.path, r.verdict])),
    ...overrides,
  };
}

test("advisor: transient load keeps libjail, high risk, loader cited", () => {
  const advice = buildAdvice(
    gate0Input({
      transientLoads: [
        {
          library: "libjail.so.1",
          loader: "ifconfig",
          kind: "needed",
          loaded: true,
          line: 11,
          text: "libs: load_object: attempt load of libjail.so.1",
          source: "libjail-loader-test3.txt",
        },
      ],
    }),
  );
  const jail = advice.find((a) => a.library === "libjail.so.1")!;
  assert.equal(jail.recommendation, "keep");
  assert.equal(jail.risk, "high");
  assert.match(jail.reasons[0], /ifconfig/);
  assert.match(jail.reasons[0], /short-lived boot binary/);
  assert.ok(jail.evidence.some((e) => e.includes("libjail-loader-test3.txt:11")));
});

test("advisor: no-evidence dead library is REMOVE, low risk", () => {
  const advice = buildAdvice(gate0Input());
  const json = advice.find((a) => a.library === "libjson.so.1")!;
  assert.equal(json.recommendation, "remove");
  assert.equal(json.risk, "low");
  assert.match(json.reasons[0], /No DT_NEEDED needer/);
  const removed = advice.filter((a) => a.recommendation === "remove");
  assert.equal(removed.length, 12, "all 12 Gate 0 dead libs remove with no extra evidence");
});

test("advisor: boot-log FATAL outranks a transient load for the same library", () => {
  const advice = buildAdvice(
    gate0Input({
      bootLogFatals: [
        {
          library: "libjail.so.1",
          line: 18,
          text: "ldd:FATAL: Could not load library libjail.so.1",
        },
      ],
      transientLoads: [
        {
          library: "libjail.so.1",
          loader: "ifconfig",
          kind: "needed",
          loaded: true,
          line: 11,
          text: "libs: load_object: attempt load of libjail.so.1",
          source: "libjail-loader-test3.txt",
        },
      ],
    }),
  );
  const jail = advice.find((a) => a.library === "libjail.so.1")!;
  assert.equal(jail.recommendation, "keep");
  assert.equal(jail.risk, "high");
  assert.match(jail.reasons[0], /ldd:FATAL/);
  assert.ok(jail.evidence.some((e) => e.includes("ldd:FATAL")));
});

test("advisor: cold needer keeps at medium risk, needer named", () => {
  const advice = buildAdvice({
    rows: [
      {
        path: "lib/libslog2parse.so.1",
        name: "libslog2parse.so.1",
        size: 40928,
        verdict: "dead",
        removable: true,
        loadedByPids: [],
      },
    ],
    neededBy: { "libslog2parse.so.1": ["bin/slog2info"] },
    verdictByPath: new Map([["bin/slog2info", "cold"]]),
  });
  assert.equal(advice.length, 1);
  assert.equal(advice[0].recommendation, "keep");
  assert.equal(advice[0].risk, "medium");
  assert.match(advice[0].reasons[0], /slog2info/);
  assert.match(advice[0].reasons[0], /may run later/);
});

test("advisor: live needer keeps at high risk", () => {
  const advice = buildAdvice({
    rows: [
      {
        path: "lib/libx.so.1",
        name: "libx.so.1",
        size: 100,
        verdict: "dead",
        removable: false,
        loadedByPids: [],
      },
    ],
    neededBy: { "libx.so.1": ["/proc/boot/app"] },
    verdictByPath: new Map([["/proc/boot/app", "loaded"]]),
  });
  assert.equal(advice[0].recommendation, "keep");
  assert.equal(advice[0].risk, "high");
  assert.match(advice[0].reasons[0], /Live file/);
});

test("advisor: dlopen string reference keeps at medium risk", () => {
  const advice = buildAdvice(
    gate0Input({
      dlopenRefs: [
        {
          library: "libjail.so.1",
          evidence: "disk-loaded io-sock references libjail.so.1 (dlopen string in binary)",
        },
      ],
    }),
  );
  const jail = advice.find((a) => a.library === "libjail.so.1")!;
  assert.equal(jail.recommendation, "keep");
  assert.equal(jail.risk, "medium");
  assert.match(jail.reasons[0], /dlopen string/);
  assert.ok(jail.evidence.some((e) => e.includes("io-sock")));
});

test("advisor: loaded library is KEEP, low risk, with its pids", () => {
  const advice = buildAdvice(gate0Input());
  const libc = advice.find((a) => a.library === "libc.so.6")!;
  assert.equal(libc.recommendation, "keep");
  assert.equal(libc.risk, "low");
  assert.match(libc.reasons[0], /Mapped by \d+ live process/);
});

test("advisor: static advice never says REMOVE without a runtime snapshot", () => {
  const { analysis } = loadGate0();
  const advice = buildStaticAdvice(analysis);
  assert.ok(advice.length > 0);
  assert.ok(advice.every((a) => a.recommendation !== "remove"));
  const jail = advice.find((a) => a.library === "libjail.so.1")!;
  assert.equal(jail.recommendation, "investigate");
  assert.equal(jail.verdict, "unknown");
  assert.match(jail.reasons[0], /no runtime snapshot/);
  const libc = advice.find((a) => a.library === "libc.so.6")!;
  assert.equal(libc.recommendation, "keep");
  assert.match(libc.reasons[0], /DT_NEEDED/);
});

// ---------------------------------------------------------------------------
// Symbol-level dead-export grouping (Rank 6, A18).
// ---------------------------------------------------------------------------

/**
 * Minimal ELF64 (LE, x86-64) with a real .dynsym/.dynstr, built in
 * memory so the .dynsym reader is tested against bytes, not mocks.
 * Exported (defined, GLOBAL/WEAK, named): 5 FUNC (incl. 1 WEAK),
 * 1 OBJECT, 1 NOTYPE, 1 GNU_IFUNC (OTHER). Traps that must be
 * excluded: an UND FUNC, a LOCAL OBJECT, and the null symbol.
 */
function buildDynsymElf(): Buffer {
  const syms: { name: string; info: number; shndx: number }[] = [
    { name: "", info: 0, shndx: 0 },
    { name: "alpha_func", info: (1 << 4) | 2, shndx: 1 },
    { name: "beta_func", info: (2 << 4) | 2, shndx: 1 },
    { name: "gamma_func", info: (1 << 4) | 2, shndx: 0 },
    { name: "delta_obj", info: (1 << 4) | 1, shndx: 1 },
    { name: "epsilon_obj", info: (0 << 4) | 1, shndx: 1 },
    { name: "zeta_nt", info: (1 << 4) | 0, shndx: 1 },
    { name: "eta_ifunc", info: (1 << 4) | 10, shndx: 1 },
    { name: "theta_func", info: (1 << 4) | 2, shndx: 1 },
    { name: "iota_func", info: (1 << 4) | 2, shndx: 1 },
    { name: "kappa_func", info: (1 << 4) | 2, shndx: 1 },
  ];
  let dynstr = Buffer.from([0]);
  const strOff = new Map<string, number>([["", 0]]);
  for (const s of syms) {
    if (s.name === "" || strOff.has(s.name)) continue;
    strOff.set(s.name, dynstr.length);
    dynstr = Buffer.concat([dynstr, Buffer.from(`${s.name}\0`, "utf8")]);
  }
  const shstrtab = Buffer.from("\0.dynsym\0.dynstr\0.shstrtab\0", "utf8");
  const headerSize = 64;
  const dynsymOff = headerSize;
  const dynsymSize = syms.length * 24;
  const dynstrOff = dynsymOff + dynsymSize;
  const shstrOff = dynstrOff + dynstr.length;
  const shoff = shstrOff + shstrtab.length;
  const buf = Buffer.alloc(shoff + 4 * 64);
  buf[0] = 0x7f; buf[1] = 0x45; buf[2] = 0x4c; buf[3] = 0x46;
  buf[4] = 2; buf[5] = 1; buf[6] = 1;
  buf.writeUInt16LE(3, 16); buf.writeUInt16LE(62, 18); buf.writeUInt32LE(1, 20);
  buf.writeBigUInt64LE(0x400000n, 24);
  buf.writeBigUInt64LE(BigInt(shoff), 40);
  buf.writeUInt16LE(headerSize, 52); buf.writeUInt16LE(64, 58);
  buf.writeUInt16LE(4, 60); buf.writeUInt16LE(3, 62);
  syms.forEach((s, i) => {
    const o = dynsymOff + i * 24;
    buf.writeUInt32LE(strOff.get(s.name)!, o);
    buf[o + 4] = s.info; buf[o + 5] = 0;
    buf.writeUInt16LE(s.shndx, o + 6);
    buf.writeBigUInt64LE(0n, o + 8); buf.writeBigUInt64LE(0n, o + 16);
  });
  dynstr.copy(buf, dynstrOff);
  shstrtab.copy(buf, shstrOff);
  const sh = (i: number, name: number, type: number, off: number, size: number, link: number, entsize: number): void => {
    const o = shoff + i * 64;
    buf.writeUInt32LE(name, o); buf.writeUInt32LE(type, o + 4);
    buf.writeBigUInt64LE(0n, o + 8); buf.writeBigUInt64LE(0n, o + 16);
    buf.writeBigUInt64LE(BigInt(off), o + 24); buf.writeBigUInt64LE(BigInt(size), o + 32);
    buf.writeUInt32LE(link, o + 40); buf.writeUInt32LE(0, o + 44);
    buf.writeBigUInt64LE(0n, o + 48); buf.writeBigUInt64LE(BigInt(entsize), o + 56);
  };
  sh(1, 1, 11, dynsymOff, dynsymSize, 2, 24);
  sh(2, 9, 3, dynstrOff, dynstr.length, 0, 0);
  sh(3, 17, 3, shstrOff, shstrtab.length, 0, 0);
  return buf;
}

test("advisor: parseExportedSymbols reads .dynsym, skips UND/LOCAL/null", () => {
  const symbols = parseExportedSymbols(buildDynsymElf());
  assert.ok(symbols !== null);
  assert.equal(symbols.length, 8, "5 FUNC + 1 OBJECT + 1 NOTYPE + 1 OTHER");
  const names = symbols.map((s) => s.name);
  assert.ok(!names.includes("gamma_func"), "UND symbol is imported, not exported");
  assert.ok(!names.includes("epsilon_obj"), "LOCAL symbol is not exported");
  assert.ok(!names.includes(""), "null symbol has no name");
  const byType = (t: string): string[] =>
    symbols.filter((s) => s.type === t).map((s) => s.name).sort();
  assert.deepEqual(byType("FUNC"), ["alpha_func", "beta_func", "iota_func", "kappa_func", "theta_func"]);
  assert.deepEqual(byType("OBJECT"), ["delta_obj"]);
  assert.deepEqual(byType("NOTYPE"), ["zeta_nt"]);
  assert.deepEqual(byType("OTHER"), ["eta_ifunc"], "GNU_IFUNC groups as OTHER");
  // Grouping: fixed FUNC/OBJECT/NOTYPE/OTHER order, examples capped at 3, alphabetical.
  const groups = groupExportedSymbols(symbols);
  assert.deepEqual(groups.map((g) => g.type), ["FUNC", "OBJECT", "NOTYPE", "OTHER"]);
  assert.equal(groups[0].count, 5);
  assert.deepEqual(groups[0].examples, ["alpha_func", "beta_func", "iota_func"]);
  assert.equal(groups[1].count, 1);
  assert.deepEqual(groups[1].examples, ["delta_obj"]);
});

test("advisor: parseExportedSymbols returns null for non-ELF / no-dynsym", () => {
  assert.equal(parseExportedSymbols(Buffer.from("hello world, not an elf file at all........")), null);
  assert.equal(parseExportedSymbols(Buffer.alloc(0)), null);
  assert.equal(parseExportedSymbols(Buffer.alloc(64)), null);
  // A well-formed ELF with no .dynsym at all (synthetic fixture ELF).
  assert.equal(parseExportedSymbols(buildSyntheticElf(["libx.so.1"], "libx.so.1")), null);
  // Truncated mid-.dynsym: a partial count is never reported.
  const truncated = buildDynsymElf().subarray(0, 64 + 3 * 24);
  assert.equal(parseExportedSymbols(truncated), null);
});

test("advisor: REMOVE entries carry dead-export grouping; KEEP entries do not", () => {
  const jsonSymbols: ExportedSymbol[] = [
    { name: "alpha_func", type: "FUNC" },
    { name: "beta_func", type: "FUNC" },
    { name: "theta_func", type: "FUNC" },
    { name: "iota_func", type: "FUNC" },
    { name: "kappa_func", type: "FUNC" },
    { name: "delta_obj", type: "OBJECT" },
  ];
  const advice = buildAdvice(
    gate0Input({
      exportedSymbols: {
        "libjson.so.1": jsonSymbols,
        // KEEP libraries may have symbol data too — it must not leak
        // into a grouping, because their symbols stay shipped.
        "libc.so.6": [{ name: "memcpy", type: "FUNC" }],
      },
      elfDirGiven: true,
      elfDirFiles: ["libjson.so.1", "libc.so.6"],
    }),
  );
  const json = advice.find((a) => a.library === "libjson.so.1")!;
  assert.equal(json.recommendation, "remove");
  assert.ok(json.deadExports !== undefined && json.deadExports.known);
  assert.equal(json.deadExports.total, 6);
  assert.deepEqual(
    json.deadExports.groups.map((g) => [g.type, g.count]),
    [["FUNC", 5], ["OBJECT", 1]],
  );
  assert.deepEqual(json.deadExports.groups[0].examples, ["alpha_func", "beta_func", "iota_func"]);
  assert.match(
    summarizeAdvice(json),
    /dead exports: 6 total — 5 FUNC \(e\.g\. alpha_func, beta_func, iota_func\), 1 OBJECT \(e\.g\. delta_obj\)/,
  );
  const libc = advice.find((a) => a.library === "libc.so.6")!;
  assert.equal(libc.recommendation, "keep");
  assert.equal(libc.deadExports, undefined, "KEEP entries carry no dead-export grouping");
  // REMOVE/KEEP behaviour itself is unchanged by the grouping.
  assert.equal(advice.filter((a) => a.recommendation === "remove").length, 12);
});

test("advisor: library without symbol data is honestly labelled unknown", () => {
  // (a) No --elf-dir at all: every REMOVE entry says so.
  const noElfDir = buildAdvice(gate0Input());
  const json = noElfDir.find((a) => a.library === "libjson.so.1")!;
  assert.ok(json.deadExports !== undefined && !json.deadExports.known);
  assert.equal(json.deadExports.reason, "symbols unknown (no --elf-dir)");
  assert.match(summarizeAdvice(json), /symbols unknown \(no --elf-dir\)/);
  assert.ok(
    noElfDir.filter((a) => a.recommendation === "remove").every((a) => a.deadExports !== undefined && !a.deadExports.known),
  );
  // (b) --elf-dir given, file present, but no .dynsym in it.
  const noDynsym = buildAdvice(
    gate0Input({ elfDirGiven: true, elfDirFiles: ["libjson.so.1"] }),
  );
  const jsonB = noDynsym.find((a) => a.library === "libjson.so.1")!;
  assert.ok(jsonB.deadExports !== undefined && !jsonB.deadExports.known);
  assert.equal(jsonB.deadExports.reason, "symbols unknown (no .dynsym in ELF file)");
  // (c) --elf-dir given, file not in it at all.
  const notInDir = buildAdvice(
    gate0Input({ elfDirGiven: true, elfDirFiles: ["libc.so.6"] }),
  );
  const jsonC = notInDir.find((a) => a.library === "libjson.so.1")!;
  assert.ok(jsonC.deadExports !== undefined && !jsonC.deadExports.known);
  assert.equal(jsonC.deadExports.reason, "symbols unknown (not in --elf-dir)");
});

test("advisor: dead-export output is deterministic across runs", () => {
  const symbols: ExportedSymbol[] = [
    { name: "theta_func", type: "FUNC" },
    { name: "alpha_func", type: "FUNC" },
    { name: "delta_obj", type: "OBJECT" },
    { name: "kappa_func", type: "FUNC" },
    { name: "zeta_nt", type: "NOTYPE" },
    { name: "beta_func", type: "FUNC" },
  ];
  const input = gate0Input({
    exportedSymbols: { "libjson.so.1": symbols },
    elfDirGiven: true,
    elfDirFiles: ["libjson.so.1"],
  });
  const first = buildAdvice(input);
  const second = buildAdvice(
    gate0Input({
      exportedSymbols: { "libjson.so.1": [...symbols].reverse() },
      elfDirGiven: true,
      elfDirFiles: ["libjson.so.1"],
    }),
  );
  assert.equal(JSON.stringify(first), JSON.stringify(second), "input order must not change output");
  assert.deepEqual(groupExportedSymbols(symbols), groupExportedSymbols([...symbols].reverse()));
  assert.equal(summarizeAdvice(first.find((a) => a.library === "libjson.so.1")!), summarizeAdvice(second.find((a) => a.library === "libjson.so.1")!));
});

test("advisor: dead-export totals sum the Gate 1 headline (434 FUNC / 13 OBJECT / 20 NOTYPE)", () => {
  const entry = (library: string, groups: { type: "FUNC" | "OBJECT" | "NOTYPE" | "OTHER"; count: number; examples: string[] }[]): AdviceEntry => ({
    library,
    path: `lib/${library}`,
    sizeBytes: 1000,
    verdict: "dead",
    recommendation: "remove",
    risk: "low",
    reasons: ["No DT_NEEDED needer in the image."],
    evidence: ["no needer"],
    deadExports: { known: true, groups, total: groups.reduce((s, g) => s + g.count, 0) },
  });
  const advice: AdviceEntry[] = [
    entry("fs-dos.so", [
      { type: "FUNC", count: 103, examples: ["DOS_BALLOC", "DOS_READ", "DOS_SETSIZE"] },
      { type: "OBJECT", count: 3, examples: ["ioblk_version", "vfs_funcs", "vnode_funcs"] },
      { type: "NOTYPE", count: 2, examples: ["_btext", "_end"] },
    ]),
    entry("libjson.so.1", [
      { type: "FUNC", count: 95, examples: ["_fini", "_init", "jsnprintf"] },
      { type: "NOTYPE", count: 2, examples: ["_btext", "_end"] },
    ]),
    entry("rest.so", [
      { type: "FUNC", count: 236, examples: ["a_func", "b_func", "c_func"] },
      { type: "OBJECT", count: 10, examples: ["a_obj", "b_obj", "c_obj"] },
      { type: "NOTYPE", count: 16, examples: ["_btext", "_end", "x_nt"] },
    ]),
  ];
  const totals = summarizeDeadExportTotals(advice);
  assert.ok(totals !== null);
  assert.deepEqual(
    [totals.func, totals.object, totals.notype, totals.total, totals.knownLibraries, totals.unknownLibraries],
    [434, 13, 20, 467, 3, 0],
  );
  assert.match(
    formatDeadExportSummary(totals),
    /Dead exports removed: 467 total — 434 FUNC \/ 13 OBJECT \/ 20 NOTYPE \(across 3 libraries with known symbols\)\./,
  );
  // An unknown REMOVE library is counted separately, never as zero.
  const withUnknown: AdviceEntry[] = [
    ...advice,
    {
      library: "libmystery.so.1",
      path: "lib/libmystery.so.1",
      sizeBytes: 100,
      verdict: "dead",
      recommendation: "remove",
      risk: "low",
      reasons: ["No DT_NEEDED needer in the image."],
      evidence: ["no needer"],
      deadExports: { known: false, reason: "symbols unknown (no --elf-dir)" },
    },
  ];
  const totals2 = summarizeDeadExportTotals(withUnknown)!;
  assert.equal(totals2.total, 467);
  assert.equal(totals2.unknownLibraries, 1);
  assert.match(formatDeadExportSummary(totals2), /1 REMOVE library without symbol data — not counted/);
  // No REMOVE entries, or none known: no totals line at all.
  assert.equal(summarizeDeadExportTotals([]), null);
  assert.equal(
    summarizeDeadExportTotals([
      { library: "libc.so.6", path: "lib/libc.so.6", sizeBytes: 1, verdict: "loaded", recommendation: "keep", risk: "low", reasons: ["x"], evidence: ["y"] },
    ]),
    null,
  );
});

test("advisor: Gate 1 real data — .dynsym counts match attack-surface-gate1.json", () => {
  const root = path.join(__dirname, "..", ".."); // dist/tests -> repo root
  const attackSurfacePath = path.join(root, "docs", "evidence", "attack-surface-gate1.json");
  const elfFlat = "/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files/gate1-20261205-003940/elf-flat";
  if (!fs.existsSync(attackSurfacePath) || !fs.existsSync(elfFlat)) {
    test.skip("Gate 1 evidence not present in this checkout");
    return;
  }
  const doc = JSON.parse(fs.readFileSync(attackSurfacePath, "utf8")) as {
    deadLibs: { name: string; exported: { func: number; object: number; notype: number; other: number; total: number } }[];
    totals: { removed: { func: number; object: number; notype: number; other: number; total: number } };
  };
  assert.equal(doc.deadLibs.length, 11, "Gate 1 has 11 dead libraries");
  let grandFunc = 0;
  let grandObject = 0;
  let grandNotype = 0;
  let grandTotal = 0;
  for (const lib of doc.deadLibs) {
    const file = path.join(elfFlat, lib.name);
    assert.ok(fs.existsSync(file), `elf-flat holds ${lib.name}`);
    const symbols = parseExportedSymbols(fs.readFileSync(file));
    assert.ok(symbols !== null, `${lib.name} parses`);
    const groups = groupExportedSymbols(symbols);
    const byType = (t: string): number => groups.find((g) => g.type === t)?.count ?? 0;
    assert.equal(byType("FUNC"), lib.exported.func, `${lib.name} FUNC`);
    assert.equal(byType("OBJECT"), lib.exported.object, `${lib.name} OBJECT`);
    assert.equal(byType("NOTYPE"), lib.exported.notype, `${lib.name} NOTYPE`);
    assert.equal(byType("OTHER"), lib.exported.other, `${lib.name} OTHER`);
    assert.equal(groups.reduce((s, g) => s + g.count, 0), lib.exported.total, `${lib.name} total`);
    grandFunc += byType("FUNC");
    grandObject += byType("OBJECT");
    grandNotype += byType("NOTYPE");
    grandTotal += lib.exported.total;
  }
  assert.deepEqual(
    [grandFunc, grandObject, grandNotype, grandTotal],
    [doc.totals.removed.func, doc.totals.removed.object, doc.totals.removed.notype, doc.totals.removed.total],
    "grand totals match the frozen Gate 1 numbers (434 / 13 / 20 / 467)",
  );
});
