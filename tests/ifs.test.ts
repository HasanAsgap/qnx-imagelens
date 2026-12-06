/**
 * ifs.test.ts — host-side IFS table reader (A3, 6 Dec 2026).
 *
 * The parser is verified against synthetic images built by
 * buildSyntheticIfs (tests/helpers.ts), which mirrors the layout mkifs
 * produces for x86_64. The same parser is verified separately against
 * the two real Gate 1 images (see FIX-A1-A2-A3-A5-20261206.md) — those
 * 10 MB files live outside the repo, so they are not test fixtures.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { parseIfs } from "../src/parser/ifs";
import { buildSyntheticIfs } from "./helpers";

function fixture() {
  return buildSyntheticIfs([
    { kind: "file", path: "proc/boot/procnto-smp-instr", data: Buffer.from([0x7f, 0x45, 0x4c, 0x46, 1, 2, 3, 4]), mode: 0o100700, ino: 0xa0000002 },
    { kind: "file", path: "proc/boot/libc.so.6", data: Buffer.alloc(100, 0x41), mode: 0o100555, ino: 0x80000034 },
    { kind: "file", path: "proc/boot/startup.sh", data: Buffer.from("#!/bin/sh\n", "utf8"), mode: 0o100444 },
    { kind: "dir", path: "proc/boot/build", mode: 0o040755 },
    { kind: "symlink", path: "proc/boot/cat", linkTarget: "/proc/boot/toybox" },
    { kind: "device", path: "proc/boot/null", mode: 0o020666, dev: 1, rdev: 3 },
  ]);
}

test("ifs: parses the synthetic image — header, counts, entry fields", () => {
  const img = parseIfs(fixture());
  assert.equal(img.startup.version, 1);
  assert.equal(img.startup.machine, 62);
  assert.equal(img.startup.prebootSize, 512);
  assert.equal(img.flags, 0x1c);
  assert.equal(img.dirOffset, 92);
  assert.equal(img.scriptIno, 3);
  assert.equal(img.mountpoint, "/");
  assert.equal(img.entries.length, 6);
  assert.equal(img.fileCount, 3);
  assert.equal(img.dirCount, 1);
  assert.equal(img.linkCount, 1);
  assert.equal(img.deviceCount, 1);
  assert.equal(img.totalStoredBytes, 8 + 100 + 10);
  // totalFileSize = imagefs offset + image_size = the .ifs file size
  // (the headline % denominator — imageSize alone excludes preboot+startup).
  assert.equal(img.totalFileSize, img.imagefsOffset + img.imageSize);
  assert.equal(img.imagefsOffset, 512 + img.startup.startupSize);

  const procnto = img.entries.find((e) => e.path === "proc/boot/procnto-smp-instr")!;
  assert.equal(procnto.kind, "file");
  assert.equal(procnto.size, 8);
  assert.equal(procnto.mode, 0o100700);
  assert.equal(procnto.mtime, 1796451868);
  assert.equal(procnto.processedElf, true, "ino 0xa0000002 carries PROCESSED_ELF");

  const libc = img.entries.find((e) => e.path === "proc/boot/libc.so.6")!;
  assert.equal(libc.size, 100);
  assert.equal(libc.processedElf, true);

  const dir = img.entries.find((e) => e.path === "proc/boot/build")!;
  assert.equal(dir.kind, "dir");
  assert.equal(dir.size, 0);
  assert.equal(dir.offset, 0);

  const dev = img.entries.find((e) => e.path === "proc/boot/null")!;
  assert.equal(dev.kind, "device");
  assert.deepEqual(dev.device, { dev: 1, rdev: 3 });
});

test("ifs: symlink entry carries its target", () => {
  const img = parseIfs(fixture());
  const link = img.entries.find((e) => e.path === "proc/boot/cat")!;
  assert.equal(link.kind, "symlink");
  assert.equal(link.linkTarget, "/proc/boot/toybox");
});

test("ifs: trailer SHA-512 verifies OK", () => {
  const img = parseIfs(fixture());
  assert.ok(img.trailer, "trailer v2 expected (flags 0x1c)");
  assert.equal(img.trailer!.sha512Ok, true);
  assert.equal(img.trailer!.cksum, 0x12345678);
  assert.equal(img.warnings.length, 0);
});

test("ifs: a tampered data byte fails the SHA-512 check but still parses", () => {
  const buf = Buffer.from(fixture());
  // Flip a byte inside libc.so.6's stored data (after the directory).
  const img0 = parseIfs(buf);
  const libc = img0.entries.find((e) => e.path === "proc/boot/libc.so.6")!;
  buf[img0.imagefsOffset + libc.offset] ^= 0xff;
  const img = parseIfs(buf);
  assert.equal(img.trailer!.sha512Ok, false);
  assert.ok(img.warnings.some((w) => w.includes("SHA-512 mismatch")));
  assert.equal(img.entries.length, 6, "table still readable after tampering");
});

test("ifs: image without a trailer parses with trailer null", () => {
  const buf = buildSyntheticIfs(
    [{ kind: "file", path: "proc/boot/a", data: Buffer.alloc(4) }],
    { flags: 0x0c, withTrailer: false }, // INO_BITS | SORTED, no TRAILER_V2
  );
  const img = parseIfs(buf);
  assert.equal(img.trailer, null);
  assert.equal(img.fileCount, 1);
});

test("ifs: garbage buffer throws", () => {
  assert.throws(() => parseIfs(Buffer.from("this is not an IFS image at all, it is just plain text...........", "utf8")), /not a QNX IFS image/);
  assert.throws(() => parseIfs(Buffer.alloc(10)), /too small/);
});

test("ifs: truncated image throws", () => {
  const buf = fixture();
  assert.throws(() => parseIfs(buf.subarray(0, 600)), /past the end of the file|too small/);
  // Cut inside the directory: header claims more dirents than present.
  assert.throws(() => parseIfs(buf.subarray(0, buf.length - 100)), /past the end|runs past/);
});

test("ifs: big-endian flag is rejected", () => {
  const buf = buildSyntheticIfs(
    [{ kind: "file", path: "proc/boot/a", data: Buffer.alloc(4) }],
    { flags: 0x01 | 0x1c },
  );
  assert.throws(() => parseIfs(buf), /big-endian/);
});

test("ifs: extattr data is warned, not parsed", () => {
  const buf = buildSyntheticIfs([
    { kind: "file", path: "proc/boot/a", data: Buffer.alloc(4), extattrOffset: 16 },
  ]);
  const img = parseIfs(buf);
  assert.equal(img.fileCount, 1);
  assert.ok(img.warnings.some((w) => w.includes("extattr")));
});

test("ifs: duplicate paths are warned", () => {
  const buf = buildSyntheticIfs([
    { kind: "file", path: "proc/boot/a", data: Buffer.alloc(4) },
    { kind: "file", path: "proc/boot/a", data: Buffer.alloc(8) },
  ]);
  const img = parseIfs(buf);
  assert.equal(img.fileCount, 2);
  assert.ok(img.warnings.some((w) => w.includes("duplicate path")));
});

test("ifs: corrupted SHA-512 fixture still reports the stored hash", () => {
  const buf = buildSyntheticIfs(
    [{ kind: "file", path: "proc/boot/a", data: Buffer.alloc(4) }],
    { corruptSha: true },
  );
  const img = parseIfs(buf);
  assert.equal(img.trailer!.sha512Ok, false);
  assert.equal(img.trailer!.sha512.length, 128, "hex-encoded SHA-512");
});
