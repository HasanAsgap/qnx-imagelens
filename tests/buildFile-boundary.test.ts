import { test } from "node:test";
import * as assert from "node:assert/strict";
import { parseBuildFile } from "../src/parser/buildFile";

test("boundary: empty input parses to zero entries and zero warnings", () => {
  const b = parseBuildFile("", "empty.build");
  assert.equal(b.entries.length, 0);
  assert.equal(b.warnings.length, 0);
  assert.equal(b.searchPaths.length, 0);
});

test("boundary: comments and blank lines only parse to zero entries", () => {
  const b = parseBuildFile("# just a comment\n\n   # indented comment\n\n", "comments.build");
  assert.equal(b.entries.length, 0);
  assert.equal(b.warnings.length, 0);
});

test("boundary: CRLF line endings parse cleanly (no stray \\r in targets)", () => {
  const b = parseBuildFile(
    "/proc/boot/a = a-src\r\n/proc/boot/b = b-src\r\n",
    "crlf.build",
  );
  assert.equal(b.entries.length, 2);
  assert.equal(b.entries[0].target, "/proc/boot/a");
  assert.equal(b.entries[1].target, "/proc/boot/b");
  assert.equal(b.entries[1].source, "b-src");
});

test("boundary: unterminated attribute list warns and never throws", () => {
  const b = parseBuildFile("[perms=0755\n/proc/boot/a = a-src\n", "unterminated-attr.build");
  assert.ok(b.warnings.some((w) => /unterminated attribute list/.test(w)));
  assert.equal(b.entries.length, 2); // bogus entry + real entry: no crash
});

test("boundary: unterminated block warns and keeps the block lines", () => {
  const b = parseBuildFile("boot = {\n    startup-x\n", "unterminated-block.build");
  assert.ok(b.warnings.some((w) => /unterminated boot block/.test(w)));
  assert.equal(b.bootstrap?.kind, "bootstrap");
  // Block lines are kept raw (leading whitespace intact); an unterminated
  // block also swallows the trailing empty line at end of input.
  assert.deepEqual(b.bootstrap?.blockLines, ["    startup-x", ""]);
});

test("boundary: duplicate target warns with the first line number", () => {
  const b = parseBuildFile(
    "/proc/boot/a = a1\n/proc/boot/a = a2\n",
    "dup.build",
  );
  assert.ok(b.warnings.some((w) => /duplicate target '\/proc\/boot\/a' \(first at line 1\)/.test(w)));
  assert.equal(b.entries.length, 2);
});

test("boundary: unknown attribute warns but is kept verbatim", () => {
  const b = parseBuildFile(
    "[frobnicate=1] /proc/boot/a = a-src\n",
    "unknown-attr.build",
  );
  assert.ok(b.warnings.some((w) => /unknown attribute 'frobnicate'/.test(w)));
  assert.equal(b.entries[0].attributes[0].name, "frobnicate");
  assert.equal(b.entries[0].attributes[0].value, "1");
});

test("boundary: [type=link] and [type=dir] produce link and dir entries", () => {
  const b = parseBuildFile(
    "[type=link] /tmp/x = /dev/shmem\n[type=dir] /tmp\n",
    "kinds.build",
  );
  assert.equal(b.entries[0].kind, "link");
  assert.equal(b.entries[0].source, "/dev/shmem");
  assert.equal(b.entries[1].kind, "dir");
  assert.equal(b.entries[1].source, undefined);
});

test("boundary: 'target =' with an empty source yields source undefined", () => {
  const b = parseBuildFile("/proc/boot/a =\n", "empty-source.build");
  assert.equal(b.entries[0].kind, "file");
  assert.equal(b.entries[0].source, undefined);
});

test("boundary: backslash continuation joins lines into one entry", () => {
  const b = parseBuildFile("foo = bar \\\n  baz\n", "continuation.build");
  assert.equal(b.entries.length, 1);
  assert.equal(b.entries[0].target, "foo");
  assert.match(b.entries[0].source ?? "", /bar/);
  assert.match(b.entries[0].source ?? "", /baz/);
  assert.equal(b.entries[0].line, 1);
});

test("boundary: '#' inside a value is kept; '#' after whitespace starts a comment", () => {
  const b = parseBuildFile(
    "/proc/boot/a = foo#bar\n/proc/boot/b = baz # trailing comment\n",
    "hash.build",
  );
  assert.equal(b.entries[0].source, "foo#bar");
  assert.equal(b.entries[1].source, "baz");
});

test("boundary: quoted attribute value may contain a comma", () => {
  const b = parseBuildFile(
    '[perms="0755,extra"] /proc/boot/a = a-src\n',
    "quoted-attr.build",
  );
  assert.equal(b.entries[0].attributes[0].name, "perms");
  assert.equal(b.entries[0].attributes[0].value, "0755,extra");
});

test("boundary: [virtual=x86_64,elf] folds the second value into virtual", () => {
  const b = parseBuildFile("[virtual=x86_64,elf] /proc/boot/a = a-src\n", "virtual.build");
  assert.equal(b.entries[0].attributes.length, 1);
  assert.equal(b.entries[0].attributes[0].name, "virtual");
  assert.equal(b.entries[0].attributes[0].value, "x86_64,elf");
});

test("boundary: self-include chain stops at the depth limit with a warning", () => {
  const self = "include self.build\n";
  const b = parseBuildFile(self, "self.build", () => self);
  assert.ok(b.warnings.some((w) => /include depth limit reached/.test(w)));
  // Levels 0..10 each record one include entry, then the limit stops it.
  assert.equal(b.entries.length, 11);
  assert.equal(b.includes.length, 11);
});

test("boundary: missing include warns instead of throwing", () => {
  const b = parseBuildFile("include nope.build\n", "missing-include.build", () => undefined);
  assert.ok(b.warnings.some((w) => /included file not found: 'nope\.build'/.test(w)));
  assert.equal(b.entries[0].kind, "include");
});
