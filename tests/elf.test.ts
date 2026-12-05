import { test } from "node:test";
import * as assert from "node:assert/strict";
import { parseElf } from "../src/parser/elf";
import { buildSyntheticElf } from "./helpers";

test("ELF parser recovers DT_NEEDED and DT_SONAME from a synthetic ELF64", () => {
  const elf = parseElf(buildSyntheticElf(["libc.so.3", "libm.so.2"], "libapp.so.1"));
  assert.deepEqual(elf.needed, ["libc.so.3", "libm.so.2"]);
  assert.equal(elf.soname, "libapp.so.1");
  assert.equal(elf.type, 3);
  assert.equal(elf.machine, 62);
  assert.equal(elf.is64Bit, true);
});

test("ELF parser rejects non-ELF input", () => {
  assert.throws(
    () =>
      parseElf(
        Buffer.from(
          "hello world, this is definitely not an ELF file, just plain text padding....",
          "utf8",
        ),
      ),
    /not an ELF/,
  );
  assert.throws(() => parseElf(Buffer.alloc(10)), /too small/);
});

test("ELF parser rejects a static ELF with no PT_DYNAMIC", () => {
  const buf = buildSyntheticElf([]);
  // Zero out the PT_DYNAMIC program header type.
  buf.writeUInt32LE(0, 64 + 56);
  assert.throws(() => parseElf(buf), /no PT_DYNAMIC/);
});
