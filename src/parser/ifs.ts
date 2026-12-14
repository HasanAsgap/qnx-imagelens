/**
 * Host-side QNX IFS (Image Filesystem) table reader.
 *
 * Reads the file table of a real QNX 8.0 IFS image without the SDP:
 * the startup header (`sys/startup.h`, signature 0x00ff7eeb) locates the
 * image filesystem, whose header (`sys/image.h`, signature "imagefs")
 * points at the directory of `image_dirent` entries. Each entry carries
 * the file's path, stored size, mode, owner and mtime — the ground truth
 * for what the image actually ships, independent of the `.build` recipe
 * and of the `mkifs` build log.
 *
 * Layout of an x86_64 image built by `mkifs` / `mkqnximage` (verified
 * against the real Gate 1 images, 5 Dec 2026 — see the tests):
 *
 *   [0 .. preboot_size)     ELF wrapper (32-bit x86 ELF) + preboot
 *   [preboot_size .. +startup_size)  startup header + startup code
 *   [.. +startup_size ..)   imagefs header ("imagefs") + dirents + data
 *   [end - 68 .. end)       image_trailer_v2 (SHA-512 + cksum), when
 *                           IMAGE_FLAGS_TRAILER_V2 is set
 *
 * Honest limits (do not claim more than this):
 * - Stored sizes are the sizes IN THE IMAGE. mkifs stores ELFs as
 *   "processed" ELFs (ino flag IFS_INO_PROCESSED_ELF): section headers
 *   and symbol tables are stripped, so a stored ELF is smaller than
 *   the host ELF file it came from (e.g. libc.so.6: 708,608 stored vs
 *   1,044,256 on the host). The stored size is the true image cost;
 *   the host size is not recoverable from the IFS alone.
 * - The v1 trailer checksum algorithm is not verified here (only the
 *   v2 SHA-512 is checked); the stored cksum value is reported as-is.
 * - Big-endian images are rejected (all fields would need swapping).
 * - A dirent's `extattr` data is not parsed; its presence is warned.
 */

import * as crypto from "node:crypto";

export const STARTUP_HDR_SIGNATURE = 0x00ff7eeb;
export const IMAGE_SIGNATURE = "imagefs";

export const IMAGE_FLAGS_BIGENDIAN = 0x01;
export const IMAGE_FLAGS_READONLY = 0x02;
export const IMAGE_FLAGS_INO_BITS = 0x04;
export const IMAGE_FLAGS_SORTED = 0x08;
export const IMAGE_FLAGS_TRAILER_V2 = 0x10;

/** ino flag: the ELF was processed by mkifs (sections/symbols stripped). */
export const IFS_INO_PROCESSED_ELF = 0x80000000;

const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;
const S_IFLNK = 0o120000;

export interface IfsStartupHeader {
  /** File offset of the startup header (usually the first PT_LOAD offset). */
  offset: number;
  signature: number;
  version: number;
  flags1: number;
  flags2: number;
  headerSize: number;
  /** e_machine (62 = x86-64). */
  machine: number;
  startupVaddr: number;
  imagePaddr: number;
  ramPaddr: number;
  ramSize: number;
  /** Size of the startup region (header + code); imagefs follows it. */
  startupSize: number;
  /** Size of the entire image from image_paddr. */
  storedSize: number;
  imagefsPaddr: number;
  imagefsSize: number;
  prebootSize: number;
}

export type IfsEntryKind = "file" | "dir" | "symlink" | "device";

export interface IfsEntry {
  kind: IfsEntryKind;
  /** Path inside the image (no leading slash), e.g. `proc/boot/libc.so.6`. */
  path: string;
  /** Stored size in bytes (files only; 0 for dirs/links/devices). */
  size: number;
  /** File-data offset from the start of the imagefs header (files only). */
  offset: number;
  mode: number;
  uid: number;
  gid: number;
  /** Modification time (Unix seconds). */
  mtime: number;
  ino: number;
  extattrOffset: number;
  /** Symlink target (symlinks only). */
  linkTarget?: string;
  /** Device numbers (device entries only). */
  device?: { dev: number; rdev: number };
  /** mkifs stripped this ELF's sections/symbol tables (ino flag). */
  processedElf: boolean;
}

export interface IfsTrailer {
  /** SHA-512 hex from the trailer (over header..trailer). */
  sha512: string;
  /** True when the recomputed SHA-512 matches the stored one. */
  sha512Ok: boolean;
  /** Stored cksum (algorithm not verified — reported as-is). */
  cksum: number;
}

export interface IfsImage {
  startup: IfsStartupHeader;
  /** File offset of the imagefs header. */
  imagefsOffset: number;
  flags: number;
  /** Size from the imagefs header to the end of the trailer. */
  imageSize: number;
  hdrDirSize: number;
  dirOffset: number;
  bootIno: number[];
  scriptIno: number;
  chainPaddr: number;
  mountflags: number;
  mountpoint: string;
  entries: IfsEntry[];
  fileCount: number;
  dirCount: number;
  linkCount: number;
  deviceCount: number;
  /** Total stored bytes of all file entries. */
  totalStoredBytes: number;
  /** Total .ifs file size (imagefs offset + image_size) — the headline
   * % denominator. NOTE: `imageSize` alone excludes the preboot +
   * startup region (197,448 bytes on the Gate 1 images), so it must
   * NOT be used as the denominator. */
  totalFileSize: number;
  trailer: IfsTrailer | null;
  warnings: string[];
}

function readU16(buf: Buffer, off: number): number {
  return buf.readUInt16LE(off);
}
function readU32(buf: Buffer, off: number): number {
  return buf.readUInt32LE(off);
}

/**
 * Locate the startup header. x86_64 mkifs images are wrapped in a 32-bit
 * x86 ELF whose first PT_LOAD segment starts at the startup header; a
 * raw image (no ELF wrapper) carries the header at offset 0.
 */
function findStartupHeaderOffset(buf: Buffer): number {
  if (
    buf.length >= 4 &&
    buf[0] === 0x7f &&
    buf[1] === 0x45 &&
    buf[2] === 0x4c &&
    buf[3] === 0x46
  ) {
    const is64 = buf[4] === 2;
    if (buf[4] !== 1 && !is64) throw new Error("unsupported ELF class in IFS wrapper");
    // ELF32: e_phoff @28, e_phentsize @42, e_phnum @44, phdr 32 bytes,
    // p_type @+0, p_offset @+4. ELF64: e_phoff @32, e_phentsize @54,
    // e_phnum @56, phdr 56 bytes, p_type @+0, p_offset @+8.
    const phoff = is64 ? Number(buf.readBigUInt64LE(32)) : buf.readUInt32LE(28);
    const phentsize = is64 ? buf.readUInt16LE(54) : buf.readUInt16LE(42);
    const phnum = is64 ? buf.readUInt16LE(56) : buf.readUInt16LE(44);
    for (let i = 0; i < phnum; i++) {
      const o = phoff + i * phentsize;
      if (o + (is64 ? 56 : 32) > buf.length) break;
      const pType = buf.readUInt32LE(o);
      if (pType !== 1) continue; // PT_LOAD
      const pOffset = is64 ? Number(buf.readBigUInt64LE(o + 8)) : buf.readUInt32LE(o + 4);
      return pOffset;
    }
    throw new Error("ELF-wrapped IFS has no PT_LOAD segment");
  }
  return 0;
}

function parseStartupHeader(buf: Buffer, off: number): IfsStartupHeader {
  if (off + 52 > buf.length) {
    throw new Error("file too small for a QNX startup header");
  }
  const signature = readU32(buf, off);
  if (signature !== STARTUP_HDR_SIGNATURE) {
    throw new Error(
      `not a QNX IFS image: startup signature 0x${signature.toString(16)} ` +
        `(want 0x${STARTUP_HDR_SIGNATURE.toString(16)})`,
    );
  }
  return {
    offset: off,
    signature,
    version: readU16(buf, off + 4),
    flags1: buf[off + 6],
    flags2: buf[off + 7],
    headerSize: readU16(buf, off + 8),
    machine: readU16(buf, off + 10),
    startupVaddr: readU32(buf, off + 12),
    imagePaddr: readU32(buf, off + 20),
    ramPaddr: readU32(buf, off + 24),
    ramSize: readU32(buf, off + 28),
    startupSize: readU32(buf, off + 32),
    storedSize: readU32(buf, off + 36),
    imagefsPaddr: readU32(buf, off + 40),
    imagefsSize: readU32(buf, off + 44),
    prebootSize: readU16(buf, off + 48),
  };
}

function readCString(buf: Buffer, start: number, limit: number): string {
  const end = buf.indexOf(0, start);
  if (end === -1 || end >= limit) {
    throw new Error("unterminated string in IFS directory");
  }
  return buf.toString("utf8", start, end);
}

interface ImageHeaderFields {
  flags: number;
  imageSize: number;
  hdrDirSize: number;
  dirOffset: number;
  bootIno: number[];
  scriptIno: number;
  chainPaddr: number;
  mountflags: number;
  mountpoint: string;
}

function checkStartup(buf: Buffer, hdrOff: number, startup: IfsStartupHeader, warnings: string[]): number {
  if (startup.version !== 1) {
    warnings.push(`startup header version ${startup.version} (want 1) — parsed anyway`);
  }
  if (startup.prebootSize === 0) {
    throw new Error("startup header preboot_size is 0 — cannot locate the imagefs");
  }
  const imagefsOffset = hdrOff + startup.startupSize;
  if (imagefsOffset + 88 > buf.length) {
    throw new Error("imagefs header lies past the end of the file (truncated image?)");
  }
  // stored_size is measured from the startup header, so the file must be
  // at least hdrOff + stored_size long (preboot_size == hdrOff for
  // ELF-wrapped images; it is NOT added on top of stored_size).
  if (hdrOff + startup.storedSize > buf.length) {
    warnings.push(
      "file is shorter than the startup header offset + stored_size — image may be truncated",
    );
  }
  if (startup.startupSize + startup.imagefsSize !== startup.storedSize) {
    warnings.push(
      `startup_size (${startup.startupSize}) + imagefs_size (${startup.imagefsSize}) ` +
        `!= stored_size (${startup.storedSize})`,
    );
  }
  return imagefsOffset;
}

function readMountpoint(buf: Buffer, imagefsOffset: number, dirOffset: number): string {
  try {
    return readCString(buf, imagefsOffset + 88, imagefsOffset + dirOffset);
  } catch {
    return "";
  }
}

/** image_header (sys/image.h): signature[7], flags, sizes, inos, mountpoint. */
function readImageHeader(buf: Buffer, imagefsOffset: number): ImageHeaderFields {
  if (buf.toString("latin1", imagefsOffset, imagefsOffset + 7) !== IMAGE_SIGNATURE) {
    throw new Error(
      `not a QNX IFS image: imagefs signature missing at offset ${imagefsOffset}`,
    );
  }
  const flags = buf[imagefsOffset + 7];
  if (flags & IMAGE_FLAGS_BIGENDIAN) {
    throw new Error("big-endian IFS images are not supported (fields need swapping)");
  }
  const fields: ImageHeaderFields = {
    flags,
    imageSize: readU32(buf, imagefsOffset + 8),
    hdrDirSize: readU32(buf, imagefsOffset + 12),
    dirOffset: readU32(buf, imagefsOffset + 16),
    bootIno: [
      readU32(buf, imagefsOffset + 20),
      readU32(buf, imagefsOffset + 24),
      readU32(buf, imagefsOffset + 28),
      readU32(buf, imagefsOffset + 32),
    ],
    scriptIno: readU32(buf, imagefsOffset + 36),
    chainPaddr: readU32(buf, imagefsOffset + 40),
    mountflags: readU32(buf, imagefsOffset + 84),
    mountpoint: "",
  };
  fields.mountpoint = readMountpoint(buf, imagefsOffset, fields.dirOffset);
  if (fields.imageSize === 0 || imagefsOffset + fields.imageSize > buf.length) {
    throw new Error("imagefs image_size is 0 or runs past the end of the file");
  }
  if (fields.dirOffset < 88 || fields.dirOffset >= fields.hdrDirSize) {
    throw new Error(`implausible dir_offset ${fields.dirOffset} (hdr_dir_size ${fields.hdrDirSize})`);
  }
  return fields;
}

type DirentBase = Omit<IfsEntry, "kind" | "path" | "size" | "offset">;

function readDirentBase(buf: Buffer, pos: number, warnings: string[]): DirentBase {
  const extattrOffset = readU16(buf, pos + 2);
  const ino = readU32(buf, pos + 4);
  if (extattrOffset !== 0) {
    warnings.push(`entry at offset ${pos} carries extattr data (not parsed)`);
  }
  return {
    mode: readU32(buf, pos + 8),
    uid: readU32(buf, pos + 16),
    gid: readU32(buf, pos + 12),
    mtime: readU32(buf, pos + 20),
    ino,
    extattrOffset,
    processedElf: (ino & IFS_INO_PROCESSED_ELF) !== 0,
  };
}

function readFileDirent(
  buf: Buffer, pos: number, size: number, base: DirentBase,
  imageSize: number, warnings: string[],
): IfsEntry {
  const offset = readU32(buf, pos + 24);
  const fsize = readU32(buf, pos + 28);
  const path = readCString(buf, pos + 32, pos + size);
  if (offset + fsize > imageSize) {
    warnings.push(`${path}: data range (offset ${offset} + size ${fsize}) exceeds image_size`);
  }
  return { ...base, kind: "file", path, size: fsize, offset };
}

function readSymlinkDirent(buf: Buffer, pos: number, size: number, base: DirentBase): IfsEntry {
  const symOffset = readU16(buf, pos + 24);
  const symSize = readU16(buf, pos + 26);
  const path = readCString(buf, pos + 28, pos + size);
  const linkStart = pos + 28 + symOffset;
  if (linkStart + symSize > pos + size) {
    throw new Error(`symlink ${path}: link target runs past the dirent`);
  }
  const linkTarget = buf.toString("utf8", linkStart, linkStart + symSize);
  return { ...base, kind: "symlink", path, size: 0, offset: 0, linkTarget };
}

function readDirent(
  buf: Buffer, pos: number, size: number,
  imageSize: number, warnings: string[],
): IfsEntry {
  const base = readDirentBase(buf, pos, warnings);
  const fmt = base.mode & S_IFMT;
  if (fmt === S_IFREG) return readFileDirent(buf, pos, size, base, imageSize, warnings);
  if (fmt === S_IFDIR) {
    const path = readCString(buf, pos + 24, pos + size);
    return { ...base, kind: "dir", path, size: 0, offset: 0 };
  }
  if (fmt === S_IFLNK) return readSymlinkDirent(buf, pos, size, base);
  // device (CHR/BLK/FIFO/NAM/SOCK): dev + rdev, then path.
  const dev = readU32(buf, pos + 24);
  const rdev = readU32(buf, pos + 28);
  const path = readCString(buf, pos + 32, pos + size);
  return { ...base, kind: "device", path, size: 0, offset: 0, device: { dev, rdev } };
}

function walkDirents(
  buf: Buffer, imagefsOffset: number, hdr: ImageHeaderFields, warnings: string[],
): IfsEntry[] {
  const entries: IfsEntry[] = [];
  const seen = new Set<string>();
  const dirEnd = imagefsOffset + hdr.hdrDirSize;
  let pos = imagefsOffset + hdr.dirOffset;
  while (pos + 24 <= dirEnd) {
    const size = readU16(buf, pos);
    if (size === 0) break; // zero dirent terminates the directory
    if (size < 24) {
      throw new Error(`corrupt dirent at offset ${pos}: size ${size} < 24`);
    }
    if (pos + size > dirEnd) {
      throw new Error(`dirent at offset ${pos} (size ${size}) runs past the directory end`);
    }
    const entry = readDirent(buf, pos, size, hdr.imageSize, warnings);
    if (seen.has(entry.path)) warnings.push(`duplicate path in IFS directory: ${entry.path}`);
    seen.add(entry.path);
    entries.push(entry);
    pos += size;
  }
  return entries;
}

/** Trailer v2 (flags 0x10): SHA-512 + cksum, last 68 bytes of the image. */
function readTrailer(
  buf: Buffer, imagefsOffset: number, hdr: ImageHeaderFields, warnings: string[],
): IfsTrailer | null {
  if (!(hdr.flags & IMAGE_FLAGS_TRAILER_V2)) return null;
  const trailerStart = imagefsOffset + hdr.imageSize - 68;
  if (trailerStart < imagefsOffset + hdr.hdrDirSize) {
    warnings.push("image too small for a trailer_v2 — skipped");
    return null;
  }
  const stored = buf.subarray(trailerStart, trailerStart + 64);
  const calc = crypto.createHash("sha512").update(buf.subarray(imagefsOffset, trailerStart)).digest();
  const trailer: IfsTrailer = {
    sha512: Buffer.from(stored).toString("hex"),
    sha512Ok: crypto.timingSafeEqual(Buffer.from(stored), calc),
    cksum: readU32(buf, trailerStart + 64),
  };
  if (!trailer.sha512Ok) {
    warnings.push("trailer SHA-512 mismatch — image bytes differ from the recorded hash");
  }
  return trailer;
}

function countKind(entries: IfsEntry[], kind: IfsEntryKind): number {
  return entries.filter((e) => e.kind === kind).length;
}

/** Parse a QNX IFS image from a Buffer. Throws on corrupt input. */
export function parseIfs(buf: Buffer): IfsImage {
  const warnings: string[] = [];
  if (buf.length < 64) throw new Error("file too small to be a QNX IFS image (< 64 bytes)");
  const hdrOff = findStartupHeaderOffset(buf);
  const startup = parseStartupHeader(buf, hdrOff);
  const imagefsOffset = checkStartup(buf, hdrOff, startup, warnings);
  const hdr = readImageHeader(buf, imagefsOffset);
  const entries = walkDirents(buf, imagefsOffset, hdr, warnings);
  const trailer = readTrailer(buf, imagefsOffset, hdr, warnings);
  return {
    startup,
    imagefsOffset,
    flags: hdr.flags,
    imageSize: hdr.imageSize,
    hdrDirSize: hdr.hdrDirSize,
    dirOffset: hdr.dirOffset,
    bootIno: hdr.bootIno,
    scriptIno: hdr.scriptIno,
    chainPaddr: hdr.chainPaddr,
    mountflags: hdr.mountflags,
    mountpoint: hdr.mountpoint,
    entries,
    fileCount: countKind(entries, "file"),
    dirCount: countKind(entries, "dir"),
    linkCount: countKind(entries, "symlink"),
    deviceCount: countKind(entries, "device"),
    totalStoredBytes: entries.reduce((s, e) => s + e.size, 0),
    totalFileSize: imagefsOffset + hdr.imageSize,
    trailer,
    warnings,
  };
}

/** One-line human summary of an IFS image (CLI + logs). */
export function summarizeIfs(img: IfsImage): string {
  const lines: string[] = [];
  const flagNames: string[] = [];
  if (img.flags & IMAGE_FLAGS_READONLY) flagNames.push("READONLY");
  if (img.flags & IMAGE_FLAGS_INO_BITS) flagNames.push("INO_BITS");
  if (img.flags & IMAGE_FLAGS_SORTED) flagNames.push("SORTED");
  if (img.flags & IMAGE_FLAGS_TRAILER_V2) flagNames.push("TRAILER_V2");
  lines.push(
    `IFS image: ${img.totalFileSize} bytes (file), imagefs ${img.imageSize} bytes, ` +
      `${img.entries.length} dirent(s) ` +
      `(${img.fileCount} files, ${img.dirCount} dirs, ${img.linkCount} symlinks, ` +
      `${img.deviceCount} devices), flags [${flagNames.join(", ") || "none"}]`,
  );
  lines.push(
    `  startup: version ${img.startup.version}, machine ${img.startup.machine}, ` +
      `startup_size ${img.startup.startupSize}, stored_size ${img.startup.storedSize}, ` +
      `imagefs at file offset ${img.imagefsOffset}`,
  );
  lines.push(
    `  stored file bytes: ${img.totalStoredBytes} ` +
      `(mkifs strips ELF section/symbol tables — stored size < host ELF size)`,
  );
  if (img.trailer) {
    lines.push(
      `  trailer v2: SHA-512 ${img.trailer.sha512Ok ? "OK" : "MISMATCH"}, ` +
        `cksum 0x${img.trailer.cksum.toString(16)}`,
    );
  } else {
    lines.push("  trailer v2: absent (no SHA-512 to verify)");
  }
  for (const e of img.entries) {
    const shown = e.path === "" ? "(root)" : e.path;
    const what =
      e.kind === "file"
        ? `${e.size} bytes @+${e.offset}` + (e.processedElf ? " (processed ELF)" : "")
        : e.kind === "symlink"
          ? `-> ${e.linkTarget ?? "?"}`
          : e.kind;
    lines.push(`  ${e.kind.padEnd(7)} ${shown} ${what}`);
  }
  for (const w of img.warnings) lines.push(`WARN: ${w}`);
  return lines.join("\n");
}
