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
import * as crypto from "node:crypto";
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

// ---------------------------------------------------------------------------
// Synthetic IFS builder (for ifs.test.ts / cli.test.ts).
//
// Builds a minimal but structurally faithful QNX 8.0 IFS image, mirroring
// the layout mkifs produces for x86_64 (verified against the real Gate 1
// images): a 32-bit ELF wrapper whose first PT_LOAD starts at the startup
// header, the startup header, the "imagefs" header + dirents, the file
// data, and (by default) a trailer_v2 with a correct SHA-512.
// ---------------------------------------------------------------------------

export interface SyntheticIfsEntry {
  kind: "file" | "dir" | "symlink" | "device";
  path: string;
  /** File content (its length is the stored size). */
  data?: Buffer;
  mode?: number;
  mtime?: number;
  ino?: number;
  extattrOffset?: number;
  linkTarget?: string;
  dev?: number;
  rdev?: number;
}

export function buildSyntheticIfs(
  entries: SyntheticIfsEntry[],
  opts: { flags?: number; withTrailer?: boolean; corruptSha?: boolean } = {},
): Buffer {
  const flags = opts.flags ?? 0x1c; // INO_BITS | SORTED | TRAILER_V2
  const withTrailer = opts.withTrailer ?? true;
  const align4 = (n: number) => (n + 3) & ~3;

  // --- dirents (sizes depend only on paths) -------------------------------
  const direntBufs: Buffer[] = [];
  for (const e of entries) {
    const pathBuf = Buffer.from(e.path + "\0", "utf8");
    const mode =
      e.mode ??
      (e.kind === "file" ? 0o100555 : e.kind === "dir" ? 0o040755 : e.kind === "symlink" ? 0o120777 : 0o020600);
    const ino = e.ino ?? 0x10;
    const mtime = e.mtime ?? 1796451868;
    const ext = e.extattrOffset ?? 0;
    let body: Buffer;
    if (e.kind === "file") {
      body = Buffer.alloc(32);
      body.writeUInt16LE(0, 0); // size (patched below)
      body.writeUInt16LE(ext, 2);
      body.writeUInt32LE(ino, 4);
      body.writeUInt32LE(mode, 8);
      body.writeUInt32LE(0, 12); // gid
      body.writeUInt32LE(0, 16); // uid
      body.writeUInt32LE(mtime, 20);
      body.writeUInt32LE(0, 24); // data offset (patched below)
      body.writeUInt32LE(e.data?.length ?? 0, 28);
      body = Buffer.concat([body, pathBuf]);
    } else if (e.kind === "dir") {
      body = Buffer.alloc(24);
      body.writeUInt16LE(0, 0);
      body.writeUInt16LE(ext, 2);
      body.writeUInt32LE(ino, 4);
      body.writeUInt32LE(mode, 8);
      body.writeUInt32LE(0, 12);
      body.writeUInt32LE(0, 16);
      body.writeUInt32LE(mtime, 20);
      body = Buffer.concat([body, pathBuf]);
    } else if (e.kind === "symlink") {
      const target = Buffer.from(e.linkTarget ?? "", "utf8");
      body = Buffer.alloc(28);
      body.writeUInt16LE(0, 0);
      body.writeUInt16LE(ext, 2);
      body.writeUInt32LE(ino, 4);
      body.writeUInt32LE(mode, 8);
      body.writeUInt32LE(0, 12);
      body.writeUInt32LE(0, 16);
      body.writeUInt32LE(mtime, 20);
      body.writeUInt16LE(pathBuf.length, 24); // sym_offset (after path)
      body.writeUInt16LE(target.length, 26); // sym_size
      body = Buffer.concat([body, pathBuf, target]);
    } else {
      body = Buffer.alloc(32);
      body.writeUInt16LE(0, 0);
      body.writeUInt16LE(ext, 2);
      body.writeUInt32LE(ino, 4);
      body.writeUInt32LE(mode, 8);
      body.writeUInt32LE(0, 12);
      body.writeUInt32LE(0, 16);
      body.writeUInt32LE(mtime, 20);
      body.writeUInt32LE(e.dev ?? 0, 24);
      body.writeUInt32LE(e.rdev ?? 0, 28);
      body = Buffer.concat([body, pathBuf]);
    }
    const padded = Buffer.alloc(align4(body.length));
    body.copy(padded);
    padded.writeUInt16LE(padded.length, 0); // dirent size includes padding
    direntBufs.push(padded);
  }
  // Zero dirent terminator (4 bytes), as mkifs emits.
  const dirents = Buffer.concat([...direntBufs, Buffer.alloc(4)]);

  // --- data area (after the directory) ------------------------------------
  const dirOffset = 92;
  const hdrDirSize = dirOffset + dirents.length;
  const dataStart = align4(hdrDirSize);
  let dataOff = dataStart;
  const dataOffsets: number[] = [];
  for (const e of entries) {
    if (e.kind !== "file") {
      dataOffsets.push(0);
      continue;
    }
    dataOffsets.push(dataOff);
    dataOff = align4(dataOff + (e.data?.length ?? 0));
  }
  // Rebuild the data area with per-file alignment padding included.
  const paddedChunks: Buffer[] = [];
  {
    let cursor = dataStart;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].kind !== "file") continue;
      const d = entries[i].data ?? Buffer.alloc(0);
      paddedChunks.push(d);
      cursor += d.length;
      const pad = align4(cursor) - cursor;
      if (pad > 0) paddedChunks.push(Buffer.alloc(pad));
      cursor += pad;
    }
  }
  const dataArea = Buffer.concat(paddedChunks);
  // Patch the data offsets into the file dirents.
  let di = 0;
  for (const e of entries) {
    if (e.kind === "file") direntBufs[di].writeUInt32LE(dataOffsets[di], 24);
    di++;
  }
  const dirents2 = Buffer.concat([...direntBufs, Buffer.alloc(4)]);

  // --- imagefs header + body ----------------------------------------------
  const imageSizeWithoutTrailer = dataOff; // hdrDirSize + gap + padded data
  const trailerLen = withTrailer ? 68 : 0;
  const imageSize = imageSizeWithoutTrailer + trailerLen;
  const header = Buffer.alloc(92);
  header.write("imagefs", 0, "latin1");
  header[7] = flags;
  header.writeUInt32LE(imageSize, 8);
  header.writeUInt32LE(hdrDirSize, 12);
  header.writeUInt32LE(dirOffset, 16);
  header.writeUInt32LE(2, 20); // boot_ino[0]
  header.writeUInt32LE(3, 36); // script_ino
  header.write("/", 88, "latin1"); // mountpoint "/"
  const ifsBody = Buffer.concat([header, dirents2, Buffer.alloc(dataStart - hdrDirSize), dataArea]);

  // --- trailer v2 ----------------------------------------------------------
  let trailer = Buffer.alloc(0);
  if (withTrailer) {
    const sha = crypto.createHash("sha512").update(ifsBody).digest();
    if (opts.corruptSha) sha[0] ^= 0xff;
    trailer = Buffer.concat([sha, Buffer.from([0x78, 0x56, 0x34, 0x12])]);
  }

  // --- startup header + ELF wrapper ---------------------------------------
  const startupSize = 1024;
  const storedSize = startupSize + imageSize;
  const startup = Buffer.alloc(256);
  startup.writeUInt32LE(0x00ff7eeb, 0);
  startup.writeUInt16LE(1, 4); // version
  startup[6] = 0x20; // flags1: TRAILER_V2
  startup.writeUInt16LE(256, 8); // header_size
  startup.writeUInt16LE(62, 10); // machine x86-64
  startup.writeUInt32LE(0x01402058, 12); // startup_vaddr
  startup.writeUInt32LE(0x01400200, 20); // image_paddr
  startup.writeUInt32LE(0x01400200, 24); // ram_paddr
  startup.writeUInt32LE(storedSize, 28); // ram_size
  startup.writeUInt32LE(startupSize, 32);
  startup.writeUInt32LE(storedSize, 36);
  startup.writeUInt32LE(0, 40); // imagefs_paddr
  startup.writeUInt32LE(imageSize, 44); // imagefs_size
  startup.writeUInt16LE(512, 48); // preboot_size

  // ELF32 wrapper: 52-byte header + 32-byte PT_LOAD (p_offset 512).
  const elf = Buffer.alloc(512);
  elf[0] = 0x7f; elf[1] = 0x45; elf[2] = 0x4c; elf[3] = 0x46;
  elf[4] = 1; elf[5] = 1; elf[6] = 1;
  elf.writeUInt16LE(2, 16); // ET_EXEC
  elf.writeUInt16LE(3, 18); // EM_386
  elf.writeUInt32LE(1, 20);
  elf.writeUInt32LE(0x01405092, 24); // e_entry
  elf.writeUInt32LE(52, 28); // e_phoff
  elf.writeUInt32LE(0, 32); // e_shoff
  elf.writeUInt16LE(52, 40); // e_ehsize
  elf.writeUInt16LE(32, 42); // e_phentsize
  elf.writeUInt16LE(1, 44); // e_phnum
  elf.writeUInt32LE(1, 52); // p_type PT_LOAD
  elf.writeUInt32LE(512, 56); // p_offset
  elf.writeUInt32LE(0x01400200, 60); // p_vaddr
  elf.writeUInt32LE(0x01400200, 64); // p_paddr
  elf.writeUInt32LE(storedSize, 68); // p_filesz
  elf.writeUInt32LE(storedSize, 72); // p_memsz
  elf.writeUInt32LE(7, 76); // p_flags
  elf.writeUInt32LE(0x200, 80); // p_align

  const startupRegion = Buffer.concat([startup, Buffer.alloc(startupSize - 256)]);
  return Buffer.concat([elf, startupRegion, ifsBody, trailer]);
}
