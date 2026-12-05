/**
 * helpers.ts — shared builders/loaders for the test suite.
 *
 * This file is NOT a test file (no *.test.ts suffix): test files import
 * from here instead of from each other. Importing a *.test.ts file
 * re-registers its tests in the importing process, which inflated the
 * reported count (32 reported vs 24 unique before this fix).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { parseBuildFile } from "../src/parser/buildFile";
import { parseElf } from "../src/parser/elf";
import type { ElfInfo } from "../src/parser/elf";
import { analyzeImage } from "../src/analyzer";
import { diffStaticVsRuntime } from "../src/diff/diff";
import type { RuntimeSnapshot } from "../src/diff/types";

export const samplesDir = path.join(__dirname, "..", "..", "samples");
/** Real Gate 0 IFS size (10,852,928 bytes) — headline % denominator. */
export const IMAGE_BYTES = 10852928;

/**
 * Build a minimal, valid ELF64 (little-endian, x86-64) in memory:
 * one PT_LOAD covering the whole file, one PT_DYNAMIC, a .dynamic table
 * with two DT_NEEDED entries + DT_SONAME, and a .dynstr string table.
 * This is the ground truth the parser must recover.
 */
export function buildSyntheticElf(needed: string[], soname?: string): Buffer {
  const strings: string[] = [...needed];
  if (soname) strings.push(soname);
  // .dynstr: leading NUL, then each string NUL-terminated.
  const strOffsets = new Map<string, number>();
  let dynstr = Buffer.from([0]);
  for (const s of strings) {
    strOffsets.set(s, dynstr.length);
    dynstr = Buffer.concat([dynstr, Buffer.from(s + "\0", "utf8")]);
  }

  const headerSize = 64;
  const phdrSize = 56;
  const phnum = 2;
  const dynOff = headerSize + phnum * phdrSize; // 176
  const dynEntries: [number, number][] = needed.map((n) => [1, strOffsets.get(n)!]);
  if (soname) dynEntries.push([14, strOffsets.get(soname)!]);
  dynEntries.push([5, 0]); // DT_STRTAB — value filled in below
  dynEntries.push([10, dynstr.length]); // DT_STRSZ
  dynEntries.push([0, 0]); // DT_NULL
  const dynSize = dynEntries.length * 16;
  const strtabOff = dynOff + dynSize;
  const strtabVaddr = 0x400000 + strtabOff;
  dynEntries[needed.length + (soname ? 1 : 0)][1] = strtabVaddr;
  const totalSize = strtabOff + dynstr.length;

  const buf = Buffer.alloc(totalSize);
  // e_ident
  buf[0] = 0x7f; buf[1] = 0x45; buf[2] = 0x4c; buf[3] = 0x46;
  buf[4] = 2; // ELFCLASS64
  buf[5] = 1; // little-endian
  buf[6] = 1; // version
  buf.writeUInt16LE(3, 16); // e_type = ET_DYN
  buf.writeUInt16LE(62, 18); // e_machine = x86-64
  buf.writeUInt32LE(1, 20); // e_version
  buf.writeBigUInt64LE(0x400000n, 24); // e_entry
  buf.writeBigUInt64LE(BigInt(headerSize), 32); // e_phoff
  buf.writeBigUInt64LE(0n, 40); // e_shoff
  buf.writeUInt32LE(0, 48); // e_flags
  buf.writeUInt16LE(headerSize, 52); // e_ehsize
  buf.writeUInt16LE(phdrSize, 54); // e_phentsize
  buf.writeUInt16LE(phnum, 56); // e_phnum

  // PT_LOAD (whole file)
  let o = headerSize;
  buf.writeUInt32LE(1, o); // p_type = PT_LOAD
  buf.writeUInt32LE(5, o + 4); // p_flags = R+X
  buf.writeBigUInt64LE(0n, o + 8); // p_offset
  buf.writeBigUInt64LE(0x400000n, o + 16); // p_vaddr
  buf.writeBigUInt64LE(0x400000n, o + 24); // p_paddr
  buf.writeBigUInt64LE(BigInt(totalSize), o + 32); // p_filesz
  buf.writeBigUInt64LE(BigInt(totalSize), o + 40); // p_memsz
  buf.writeBigUInt64LE(0x1000n, o + 48); // p_align

  // PT_DYNAMIC
  o = headerSize + phdrSize;
  buf.writeUInt32LE(2, o); // p_type = PT_DYNAMIC
  buf.writeUInt32LE(6, o + 4); // p_flags = R+W
  buf.writeBigUInt64LE(BigInt(dynOff), o + 8); // p_offset
  buf.writeBigUInt64LE(0x400000n + BigInt(dynOff), o + 16); // p_vaddr
  buf.writeBigUInt64LE(0x400000n + BigInt(dynOff), o + 24); // p_paddr
  buf.writeBigUInt64LE(BigInt(dynSize), o + 32); // p_filesz
  buf.writeBigUInt64LE(BigInt(dynSize), o + 40); // p_memsz
  buf.writeBigUInt64LE(8n, o + 48); // p_align

  // .dynamic entries
  o = dynOff;
  for (const [tag, val] of dynEntries) {
    buf.writeBigInt64LE(BigInt(tag), o);
    buf.writeBigUInt64LE(BigInt(val), o + 8);
    o += 16;
  }

  // .dynstr
  dynstr.copy(buf, strtabOff);
  return buf;
}

/** Designed dead set (12): ET_DYN, never mapped by any of the 19 processes. */
export const DEAD_WEIGHT = [
  "libgcc_s.so.1",
  "libz.so.2",
  "fs-dos.so",
  "fs-qtd.so",
  "qcrypto-openssl-3.so",
  "libjail.so.1",
  "libsecpol.so.1",
  "libqh.so.1",
  "libregex.so.1",
  "libjson.so.1",
  "libfsnotify.so.1",
  "libqcrypto.so.1.0",
].sort();

/** Designed cold set (8): ET_EXEC, never mapped — reported, NOT removable. */
export const COLD_BINARIES = [
  "toybox",
  "on",
  "mount",
  "umount",
  "getconf",
  "setfacl",
  "rtc",
  "slog2info",
].sort();

/** Designed mapped-but-not-in-image set (10): 9 disk services + kernel. */
export const MAPPED_NOT_IN_IMAGE = [
  "random",
  "pipe",
  "devc-pty",
  "io-sock",
  "dhcpcd",
  "sshd",
  "qconn",
  "mqueue",
  "io-usb-otg",
  "procnto-smp-instr",
].sort();

export function loadElfDir(dir: string): {
  elfByPath: Map<string, ElfInfo>;
  sizes: Map<string, number>;
} {
  const elfByPath = new Map<string, ElfInfo>();
  const sizes = new Map<string, number>();
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (!fs.statSync(full).isFile()) continue;
    const buf = fs.readFileSync(full);
    try {
      elfByPath.set(name, parseElf(buf));
      sizes.set(name, buf.length);
    } catch {
      // Not an ELF (script / data file) — skip silently.
    }
  }
  return { elfByPath, sizes };
}

export function loadGate0() {
  const text = fs.readFileSync(path.join(samplesDir, "gate0-like.build"), "utf8");
  const build = parseBuildFile(text, "gate0-like.build");
  const { elfByPath, sizes } = loadElfDir(
    path.join(samplesDir, "synthetic-elfs", "gate0-like"),
  );
  const analysis = analyzeImage({ build, elfByPath, sizes });
  const runtime = JSON.parse(
    fs.readFileSync(
      path.join(samplesDir, "synthetic-runtime", "gate0-like.snapshot.json"),
      "utf8",
    ),
  ) as RuntimeSnapshot;
  const diff = diffStaticVsRuntime(analysis, "gate0-like.build", runtime, {
    imageBytes: IMAGE_BYTES,
  });
  return { text, build, analysis, runtime, diff };
}
