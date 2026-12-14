import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseBuildFile } from "../src/parser/buildFile";
import { parseElf } from "../src/parser/elf";
import { parseIfs } from "../src/parser/ifs";
import { diffStaticVsRuntime } from "../src/diff/diff";
import { optimizeBuildfile } from "../src/diff/optimizer";
import { buildSyntheticElf, buildSyntheticIfs, loadGate0, IMAGE_BYTES, samplesDir } from "./helpers";

/**
 * Fuzzing with a SEEDED PRNG (mulberry32) — every run explores the
 * exact same inputs, so failures reproduce and passes stay green.
 * Property under test: parsers / Diff / Optimizer NEVER crash or hang
 * on hostile input; they return a result or throw a plain Error.
 */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PRINTABLE =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 /\\=[]{}\"+#.,:;_-()<>";

function randomString(rng: () => number, maxLen: number): string {
  const len = Math.floor(rng() * maxLen);
  let s = "";
  for (let i = 0; i < len; i++) {
    s += PRINTABLE[Math.floor(rng() * PRINTABLE.length)];
    if (rng() < 0.05) s += "\n";
  }
  return s;
}

function mutateByte(rng: () => number, buf: Buffer): Buffer {
  const out = Buffer.from(buf);
  if (out.length === 0) return out;
  const idx = Math.floor(rng() * out.length);
  out[idx] = Math.floor(rng() * 256);
  return out;
}

test("fuzz: .build parser survives 200 random strings (no crash, deterministic)", () => {
  const rng = mulberry32(0x5eed);
  for (let i = 0; i < 200; i++) {
    const input = randomString(rng, 300);
    const a = parseBuildFile(input, "fuzz.build");
    const b = parseBuildFile(input, "fuzz.build");
    assert.ok(Array.isArray(a.entries));
    assert.ok(Array.isArray(a.warnings));
    assert.equal(JSON.stringify(a), JSON.stringify(b), `iter ${i}: non-deterministic`);
  }
});

test("fuzz: .build parser survives 200 single-byte mutations of gate0-like.build", () => {
  const original = fs.readFileSync(path.join(samplesDir, "gate0-like.build"));
  const rng = mulberry32(0x9a11);
  for (let i = 0; i < 200; i++) {
    const mutated = mutateByte(rng, original).toString("utf8");
    const a = parseBuildFile(mutated, "mutated.build");
    assert.ok(Array.isArray(a.entries));
    assert.ok(a.entries.length < 200, `iter ${i}: entry explosion`);
  }
});

test("fuzz: ELF parser survives 200 random buffers (Error or ElfInfo, never a crash)", () => {
  const rng = mulberry32(0xe1f);
  for (let i = 0; i < 200; i++) {
    const len = Math.floor(rng() * 400);
    const buf = Buffer.alloc(len);
    for (let j = 0; j < len; j++) buf[j] = Math.floor(rng() * 256);
    let threw: unknown = null;
    let result: unknown = null;
    try {
      result = parseElf(buf);
    } catch (e) {
      threw = e;
    }
    if (threw !== null) {
      assert.ok(threw instanceof Error, `iter ${i}: non-Error throw`);
    } else {
      assert.ok(Array.isArray((result as { needed: unknown }).needed), `iter ${i}: no needed[]`);
    }
  }
});

test("fuzz: ELF parser survives 200 single-byte mutations of a valid ELF", () => {
  const valid = buildSyntheticElf(["libc.so.3", "libm.so.2"], "libx.so.1");
  const rng = mulberry32(0xbeef);
  for (let i = 0; i < 200; i++) {
    const mutated = mutateByte(rng, valid);
    let threw: unknown = null;
    let result: unknown = null;
    try {
      result = parseElf(mutated);
    } catch (e) {
      threw = e;
    }
    if (threw !== null) {
      assert.ok(threw instanceof Error, `iter ${i}: non-Error throw`);
    } else {
      assert.ok(Array.isArray((result as { needed: unknown }).needed), `iter ${i}: no needed[]`);
    }
  }
});

test("fuzz: Diff survives 100 mutated snapshots (invariants hold when it returns)", () => {
  const { analysis, runtime } = loadGate0();
  const rng = mulberry32(0xd1ff);
  for (let i = 0; i < 100; i++) {
    const snap = JSON.parse(JSON.stringify(runtime));
    const nMut = 1 + Math.floor(rng() * 3);
    for (let m = 0; m < nMut; m++) {
      const kind = Math.floor(rng() * 5);
      const procs = snap.processes;
      if (procs.length === 0) break;
      const p = procs[Math.floor(rng() * procs.length)];
      if (kind === 0) snap.processes.splice(Math.floor(rng() * procs.length), 1);
      else if (kind === 1 && p.maps.length > 0) p.maps.push({ ...p.maps[0] });
      else if (kind === 2 && p.maps.length > 0) p.maps[0].object = "";
      else if (kind === 3 && p.maps.length > 0) p.maps[0].flags = 0xffff;
      else if (kind === 4) p.pid = -1;
    }
    let threw: unknown = null;
    let result: any = null;
    try {
      result = diffStaticVsRuntime(analysis, "gate0-like.build", snap, {
        imageBytes: IMAGE_BYTES,
      });
    } catch (e) {
      threw = e;
    }
    if (threw !== null) {
      assert.ok(threw instanceof Error, `iter ${i}: non-Error throw`);
    } else {
      assert.ok(result.savingsBytes <= IMAGE_BYTES, `iter ${i}: savings exceed image`);
      assert.ok(result.savingsPct >= 0 && result.savingsPct <= 100, `iter ${i}: pct out of range`);
      assert.equal(result.rows.length, analysis.nodes.length, `iter ${i}: row count`);
    }
  }
});

test("fuzz: Optimizer survives 50 mutated buildfiles (removed stays inside dead set)", () => {
  const { text, build, diff } = loadGate0();
  const deadPaths = new Set(diff.deadWeight.map((r) => r.path));
  const rng = mulberry32(0x0771);
  for (let i = 0; i < 50; i++) {
    const mutated = mutateByte(rng, Buffer.from(text, "utf8")).toString("utf8");
    const parsed = parseBuildFile(mutated, "mutated.build");
    let threw: unknown = null;
    let result: any = null;
    try {
      result = optimizeBuildfile(parsed, mutated, diff, { imageBytes: IMAGE_BYTES });
    } catch (e) {
      threw = e;
    }
    if (threw !== null) {
      assert.ok(threw instanceof Error, `iter ${i}: non-Error throw`);
    } else {
      for (const r of result.removed) {
        assert.ok(deadPaths.has(r.path), `iter ${i}: removed ${r.path} not in dead set`);
      }
      // Optimized text must re-parse without throwing.
      parseBuildFile(result.optimizedText, "optimized.build");
    }
  }
});

test("fuzz: IFS parser survives 300 random buffers (Error or IfsImage, never a crash)", () => {
  const rng = mulberry32(0x1f5);
  for (let i = 0; i < 300; i++) {
    const len = Math.floor(rng() * 600);
    const buf = Buffer.alloc(len);
    for (let j = 0; j < len; j++) buf[j] = Math.floor(rng() * 256);
    let threw: unknown = null;
    let result: unknown = null;
    try {
      result = parseIfs(buf);
    } catch (e) {
      threw = e;
    }
    if (threw !== null) {
      assert.ok(threw instanceof Error, `iter ${i}: non-Error throw`);
    } else {
      assert.ok(Array.isArray((result as { entries: unknown }).entries), `iter ${i}: no entries[]`);
    }
  }
});

test("fuzz: IFS parser survives 300 mutations/truncations of a valid IFS", () => {
  const valid = buildSyntheticIfs([
    { kind: "file", path: "proc/boot/libc.so.6", data: Buffer.alloc(100, 0x41), mode: 0o100555, ino: 0x80000034 },
    { kind: "dir", path: "proc/boot/build", mode: 0o040755 },
    { kind: "symlink", path: "proc/boot/cat", linkTarget: "/proc/boot/toybox" },
    { kind: "device", path: "proc/boot/null", mode: 0o020666, dev: 1, rdev: 3 },
  ]);
  const rng = mulberry32(0x5a17);
  for (let i = 0; i < 300; i++) {
    let mutated = mutateByte(rng, valid);
    if (rng() < 0.5) mutated = mutated.subarray(0, Math.floor(rng() * mutated.length));
    let threw: unknown = null;
    let result: unknown = null;
    try {
      result = parseIfs(Buffer.from(mutated));
    } catch (e) {
      threw = e;
    }
    if (threw !== null) {
      assert.ok(threw instanceof Error, `iter ${i}: non-Error throw`);
    } else {
      const img = result as { entries: unknown[]; fileCount: number };
      assert.ok(Array.isArray(img.entries), `iter ${i}: no entries[]`);
      assert.ok(img.fileCount <= img.entries.length, `iter ${i}: fileCount exceeds entries`);
    }
  }
});

test("fuzz: boundary corpus — empty/zero/0xff/max inputs to all three parsers", () => {
  const buffers = [
    Buffer.alloc(0),
    Buffer.alloc(1),
    Buffer.alloc(63),
    Buffer.alloc(64),
    Buffer.alloc(4096),
    Buffer.alloc(4096, 0xff),
    Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
    Buffer.alloc(1024, 0x7f),
  ];
  for (const buf of buffers) {
    for (const parse of [parseElf, parseIfs]) {
      try {
        parse(buf);
      } catch (e) {
        assert.ok(e instanceof Error, "non-Error throw on boundary buffer");
      }
    }
  }
  const texts = ["", "\n", "[", "[]", "= {", "}", "include", "include ".repeat(50),
    "[".repeat(500), "a = {".repeat(50), "\0\0\0", "x".repeat(100000)];
  for (const text of texts) {
    const a = parseBuildFile(text, "boundary.build");
    assert.ok(Array.isArray(a.entries));
  }
});
