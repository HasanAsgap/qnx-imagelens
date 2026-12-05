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

export function parseElf(buf: Buffer): ElfInfo {
  if (buf.length < 64) throw new Error("ELF file too small (< 64 bytes)");
  if (buf[0] !== 0x7f || buf[1] !== 0x45 || buf[2] !== 0x4c || buf[3] !== 0x46) {
    throw new Error("not an ELF file (bad magic)");
  }
  const is64Bit = buf[4] === 2;
  if (!is64Bit) throw new Error("only 64-bit ELF is supported");
  const isLittleEndian = buf[5] === 1;
  if (!isLittleEndian) throw new Error("only little-endian ELF is supported");

  const read16 = (off: number) => buf.readUInt16LE(off);
  const read32 = (off: number) => buf.readUInt32LE(off);
  const read64 = (off: number) => Number(buf.readBigUInt64LE(off));

  const type = read16(16);
  const machine = read16(18);
  const phoff = read64(32);
  const phentsize = read16(54);
  const phnum = read16(56);
  if (phentsize < 56) throw new Error("unexpected program-header entry size");
  if (phoff + phnum * phentsize > buf.length) {
    throw new Error("program header table extends past end of file");
  }

  const segments: Segment[] = [];
  let dynamic: Segment | undefined;
  for (let i = 0; i < phnum; i++) {
    const o = phoff + i * phentsize;
    const seg: Segment = {
      type: read32(o),
      offset: read64(o + 8),
      vaddr: read64(o + 16),
      filesz: read64(o + 32),
      memsz: read64(o + 40),
    };
    segments.push(seg);
    if (seg.type === PT_DYNAMIC) dynamic = seg;
  }
  if (!dynamic) throw new Error("no PT_DYNAMIC segment (not a dynamically linked ELF)");

  const vaddrToOffset = (vaddr: number): number => {
    for (const seg of segments) {
      if (seg.type !== PT_LOAD) continue;
      if (vaddr >= seg.vaddr && vaddr < seg.vaddr + seg.memsz) {
        const off = seg.offset + (vaddr - seg.vaddr);
        if (off > buf.length) throw new Error("string table address outside file");
        return off;
      }
    }
    throw new Error(`virtual address 0x${vaddr.toString(16)} not covered by any PT_LOAD segment`);
  };

  // First pass over .dynamic: collect DT_NEEDED / DT_SONAME string offsets
  // plus DT_STRTAB / DT_STRSZ so we can resolve them.
  const neededOffsets: number[] = [];
  let sonameOffset: number | undefined;
  let strtabVaddr: number | undefined;
  let strsz: number | undefined;
  const dynOff = dynamic.offset;
  const dynEnd = Math.min(dynOff + dynamic.filesz, buf.length);
  for (let o = dynOff; o + 16 <= dynEnd; o += 16) {
    const tag = Number(buf.readBigInt64LE(o));
    const val = Number(buf.readBigUInt64LE(o + 8));
    if (tag === DT_NULL) break;
    if (tag === DT_NEEDED) neededOffsets.push(val);
    else if (tag === DT_SONAME) sonameOffset = val;
    else if (tag === DT_STRTAB) strtabVaddr = val;
    else if (tag === DT_STRSZ) strsz = val;
  }
  if (strtabVaddr === undefined) throw new Error("DT_STRTAB missing from .dynamic");
  const strtabOff = vaddrToOffset(strtabVaddr);
  const readStr = (off: number): string => {
    const end = buf.indexOf(0, strtabOff + off);
    if (end === -1) throw new Error("unterminated string in .dynstr");
    if (strsz !== undefined && off >= strsz) throw new Error("string offset past DT_STRSZ");
    return buf.toString("utf8", strtabOff + off, end);
  };

  return {
    needed: neededOffsets.map(readStr),
    soname: sonameOffset !== undefined ? readStr(sonameOffset) : undefined,
    type,
    machine,
    is64Bit,
    isLittleEndian,
  };
}
