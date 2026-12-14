/**
 * Minimal ELF64 parser (little-endian, the QNX x86_64 format).
 * Extracts DT_NEEDED / DT_SONAME from the dynamic section so ImageLens can
 * build a dependency graph without any native tooling or the QNX SDP.
 */

export interface ElfInfo {
  /** DT_NEEDED entries, in order. */
  needed: string[];
  /** DT_SONAME, if present. */
  soname?: string;
  /** e_type: 2 = EXEC, 3 = DYN (shared object). */
  type: number;
  /** e_machine: 62 = x86-64. */
  machine: number;
  is64Bit: boolean;
  isLittleEndian: boolean;
}

const PT_LOAD = 1;
const PT_DYNAMIC = 2;
const DT_NULL = 0;
const DT_NEEDED = 1;
const DT_STRSZ = 10;
const DT_STRTAB = 5;
const DT_SONAME = 14;

interface Segment {
  type: number;
  offset: number;
  vaddr: number;
  filesz: number;
  memsz: number;
}

interface ElfHeader {
  type: number;
  machine: number;
  phoff: number;
  phentsize: number;
  phnum: number;
  is64Bit: boolean;
  isLittleEndian: boolean;
}

function readElfHeader(buf: Buffer): ElfHeader {
  if (buf.length < 64) throw new Error("ELF file too small (< 64 bytes)");
  const badMagic = buf[0] !== 0x7f || buf[1] !== 0x45 || buf[2] !== 0x4c || buf[3] !== 0x46;
  if (badMagic) throw new Error("not an ELF file (bad magic)");
  const is64Bit = buf[4] === 2;
  if (!is64Bit) throw new Error("only 64-bit ELF is supported");
  const isLittleEndian = buf[5] === 1;
  if (!isLittleEndian) throw new Error("only little-endian ELF is supported");
  const header: ElfHeader = {
    type: buf.readUInt16LE(16),
    machine: buf.readUInt16LE(18),
    phoff: Number(buf.readBigUInt64LE(32)),
    phentsize: buf.readUInt16LE(54),
    phnum: buf.readUInt16LE(56),
    is64Bit,
    isLittleEndian,
  };
  if (header.phentsize < 56) throw new Error("unexpected program-header entry size");
  if (header.phoff + header.phnum * header.phentsize > buf.length) {
    throw new Error("program header table extends past end of file");
  }
  return header;
}

function readSegments(buf: Buffer, header: ElfHeader): Segment[] {
  const segments: Segment[] = [];
  for (let i = 0; i < header.phnum; i++) {
    const o = header.phoff + i * header.phentsize;
    segments.push({
      type: buf.readUInt32LE(o),
      offset: Number(buf.readBigUInt64LE(o + 8)),
      vaddr: Number(buf.readBigUInt64LE(o + 16)),
      filesz: Number(buf.readBigUInt64LE(o + 32)),
      memsz: Number(buf.readBigUInt64LE(o + 40)),
    });
  }
  return segments;
}

function findDynamicSegment(segments: Segment[]): Segment {
  let dynamic: Segment | undefined;
  for (const seg of segments) {
    if (seg.type === PT_DYNAMIC) dynamic = seg;
  }
  if (!dynamic) throw new Error("no PT_DYNAMIC segment (not a dynamically linked ELF)");
  return dynamic;
}

function vaddrToOffset(buf: Buffer, segments: Segment[], vaddr: number): number {
  for (const seg of segments) {
    if (seg.type !== PT_LOAD) continue;
    if (vaddr >= seg.vaddr && vaddr < seg.vaddr + seg.memsz) {
      const off = seg.offset + (vaddr - seg.vaddr);
      if (off > buf.length) throw new Error("string table address outside file");
      return off;
    }
  }
  throw new Error(`virtual address 0x${vaddr.toString(16)} not covered by any PT_LOAD segment`);
}

interface DynamicTags {
  neededOffsets: number[];
  sonameOffset: number | undefined;
  strtabVaddr: number | undefined;
  strsz: number | undefined;
}

/** First pass over .dynamic: collect string offsets plus DT_STRTAB/DT_STRSZ. */
function readDynamicTags(buf: Buffer, dynamic: Segment): DynamicTags {
  const tags: DynamicTags = {
    neededOffsets: [],
    sonameOffset: undefined,
    strtabVaddr: undefined,
    strsz: undefined,
  };
  const dynEnd = Math.min(dynamic.offset + dynamic.filesz, buf.length);
  for (let o = dynamic.offset; o + 16 <= dynEnd; o += 16) {
    const tag = Number(buf.readBigInt64LE(o));
    const val = Number(buf.readBigUInt64LE(o + 8));
    if (tag === DT_NULL) break;
    if (tag === DT_NEEDED) tags.neededOffsets.push(val);
    else if (tag === DT_SONAME) tags.sonameOffset = val;
    else if (tag === DT_STRTAB) tags.strtabVaddr = val;
    else if (tag === DT_STRSZ) tags.strsz = val;
  }
  return tags;
}

function readDynStr(buf: Buffer, strtabOff: number, strsz: number | undefined, off: number): string {
  const end = buf.indexOf(0, strtabOff + off);
  if (end === -1) throw new Error("unterminated string in .dynstr");
  if (strsz !== undefined && off >= strsz) throw new Error("string offset past DT_STRSZ");
  return buf.toString("utf8", strtabOff + off, end);
}

export function parseElf(buf: Buffer): ElfInfo {
  const header = readElfHeader(buf);
  const segments = readSegments(buf, header);
  const dynamic = findDynamicSegment(segments);
  const tags = readDynamicTags(buf, dynamic);
  if (tags.strtabVaddr === undefined) throw new Error("DT_STRTAB missing from .dynamic");
  const strtabOff = vaddrToOffset(buf, segments, tags.strtabVaddr);
  const needed = tags.neededOffsets.map((off) => readDynStr(buf, strtabOff, tags.strsz, off));
  let soname: string | undefined;
  if (tags.sonameOffset !== undefined) {
    soname = readDynStr(buf, strtabOff, tags.strsz, tags.sonameOffset);
  }
  return {
    needed,
    soname,
    type: header.type,
    machine: header.machine,
    is64Bit: header.is64Bit,
    isLittleEndian: header.isLittleEndian,
  };
}
