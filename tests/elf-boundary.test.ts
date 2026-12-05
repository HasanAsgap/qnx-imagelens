import { test } from "node:test";
import * as assert from "node:assert/strict";
import { parseElf } from "../src/parser/elf";
import { buildSyntheticElf } from "./helpers";

test("elf-boundary: 32-bit ELF is rejected", () => {
  const buf = buildSyntheticElf(["libc.so.3"]);
  buf[4] = 1; // ELFCLASS32
  assert.throws(() => parseElf(buf), /only 64-bit ELF/);
});

test("elf-boundary: big-endian ELF is rejected", () => {
  const buf = buildSyntheticElf(["libc.so.3"]);
  buf[5] = 2; // ELFDATA2MSB
  assert.throws(() => parseElf(buf), /only little-endian ELF/);
});

test("elf-boundary: bad magic is rejected", () => {
  const buf = buildSyntheticElf(["libc.so.3"]);
  buf[0] = 0x00;
  assert.throws(() => parseElf(buf), /not an ELF/);
});

test("elf-boundary: buffers under 64 bytes are too small", () => {
  assert.throws(() => parseElf(Buffer.alloc(0)), /too small/);
  assert.throws(() => parseElf(Buffer.alloc(63)), /too small/);
});

test("elf-boundary: program-header table cut short is rejected", () => {
  const buf = buildSyntheticElf(["libc.so.3"]);
  assert.throws(() => parseElf(buf.subarray(0, 130)), /extends past end of file/);
});

test("elf-boundary: program-header entry size below 56 is rejected", () => {
  const buf = buildSyntheticElf(["libc.so.3"]);
  buf.writeUInt16LE(40, 54); // e_phentsize
  assert.throws(() => parseElf(buf), /unexpected program-header entry size/);
});

test("elf-boundary: program-header offset past end of file is rejected", () => {
  const buf = buildSyntheticElf(["libc.so.3"]);
  buf.writeBigUInt64LE(0x10000n, 32); // e_phoff
  assert.throws(() => parseElf(buf), /extends past end of file/);
});

test("elf-boundary: .dynamic without DT_STRTAB is rejected", () => {
  const buf = buildSyntheticElf([]);
  buf.writeBigInt64LE(12345n, 176); // corrupt the DT_STRTAB tag
  assert.throws(() => parseElf(buf), /DT_STRTAB missing/);
});

test("elf-boundary: unterminated string in .dynstr is rejected", () => {
  const buf = buildSyntheticElf(["libc.so.3"]);
  buf[250] = 0x58; // overwrite the terminating NUL of "libc.so.3"
  assert.throws(() => parseElf(buf), /unterminated string/);
});

test("elf-boundary: DT_STRTAB address outside every PT_LOAD is rejected", () => {
  const buf = buildSyntheticElf([]);
  buf.writeBigUInt64LE(0x500000n, 184); // DT_STRTAB value
  assert.throws(() => parseElf(buf), /not covered by any PT_LOAD/);
});

test("elf-boundary: ET_EXEC parses and keeps its DT_NEEDED list", () => {
  const buf = buildSyntheticElf(["libc.so.3", "libm.so.2"], "app");
  buf.writeUInt16LE(2, 16); // e_type = ET_EXEC
  const elf = parseElf(buf);
  assert.equal(elf.type, 2);
  assert.deepEqual(elf.needed, ["libc.so.3", "libm.so.2"]);
});

test("elf-boundary: non-x86-64 e_machine still parses (reported, not rejected)", () => {
  const buf = buildSyntheticElf(["libc.so.3"]);
  buf.writeUInt16LE(183, 18); // e_machine = AArch64
  const elf = parseElf(buf);
  assert.equal(elf.machine, 183);
  assert.deepEqual(elf.needed, ["libc.so.3"]);
});

test("elf-boundary: ELF with zero DT_NEEDED parses to an empty list", () => {
  const elf = parseElf(buildSyntheticElf([]));
  assert.deepEqual(elf.needed, []);
  assert.equal(elf.soname, undefined);
});

test("elf-boundary: file cut inside .dynamic is rejected (no DT_STRTAB seen)", () => {
  const buf = buildSyntheticElf([]);
  assert.throws(() => parseElf(buf.subarray(0, 184)), /DT_STRTAB missing/);
});

test("elf-boundary: zero program headers means no PT_DYNAMIC", () => {
  const buf = buildSyntheticElf(["libc.so.3"]);
  buf.writeUInt16LE(0, 56); // e_phnum
  assert.throws(() => parseElf(buf), /no PT_DYNAMIC/);
});
