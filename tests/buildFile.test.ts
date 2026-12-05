import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseBuildFile, imageFiles } from "../src/parser/buildFile";

const samplesDir = path.join(__dirname, "..", "..", "samples");

function readSample(name: string): string {
  return fs.readFileSync(path.join(samplesDir, name), "utf8");
}

test("minimal-qemu.build: bootstrap, script, links, files", () => {
  const build = parseBuildFile(readSample("minimal-qemu.build"), "minimal-qemu.build");
  assert.equal(build.warnings.length, 0, build.warnings.join("; "));
  assert.ok(build.bootstrap, "expected .bootstrap");
  assert.equal(build.bootstrap!.attributes[0].name, "image");
  assert.equal(build.bootstrap!.attributes[0].value, "0x100000");
  assert.ok(build.bootstrap!.blockLines!.some((l) => l.includes("startup-x86_64")));
  assert.ok(build.bootstrap!.blockLines!.some((l) => l.includes("procnto-smp-instr")));
  assert.ok(build.script, "expected .script");
  assert.ok(build.script!.blockLines!.some((l) => l.includes("ksh")));
  const links = build.entries.filter((e) => e.kind === "link");
  assert.equal(links.length, 2);
  assert.equal(links[0].target, "/tmp");
  assert.equal(links[0].source, "/dev/shmem");
  const files = imageFiles(build);
  assert.ok(files.some((f) => f.target === "libc.so.3"));
  assert.ok(files.some((f) => f.target === "/bin/pidin"));
  const sh = build.entries.find((e) => e.target === "/bin/sh");
  assert.equal(sh!.source, "/bin/ksh");
  assert.equal(sh!.attributes.find((a) => a.name === "perms")?.value, "0755");
});

test("desktop.build: search paths, continuation, filter, duplicate warning", () => {
  const build = parseBuildFile(readSample("desktop.build"), "desktop.build");
  assert.deepEqual(build.searchPaths, ["/lib", "/usr/lib", "/proc/boot"]);
  // The backslash continuation in .bootstrap must join the two lines.
  assert.ok(build.bootstrap!.blockLines!.some((l) => l.includes("procnto-smp-instr")));
  assert.ok(
    build.bootstrap!.blockLines!.some((l) => l.includes("LD_LIBRARY_PATH")),
    "continued line must keep the LD_LIBRARY_PATH part",
  );
  const dirs = build.entries.filter((e) => e.kind === "dir");
  assert.deepEqual(dirs.map((d) => d.target), ["/etc", "/var"]);
  const ldqnx = build.entries.find((e) => e.target === "/usr/lib/ldqnx-64.so.2");
  assert.ok(ldqnx!.attributes.some((a) => a.name === "filter"));
  const ssh = build.entries.find((e) => e.target === "/usr/bin/ssh");
  assert.ok(ssh!.attributes.some((a) => a.name === "optional" && a.value === true));
  const hostname = build.entries.find((e) => e.target === "/etc/hostname");
  assert.equal(hostname!.attributes.find((a) => a.name === "uid")?.value, "0");
  // Intentional duplicate /bin/ls must warn, not crash.
  assert.ok(build.warnings.some((w) => w.includes("duplicate target '/bin/ls'")));
});

test("with-include.build: include is resolved and inlined", () => {
  const text = readSample("with-include.build");
  const build = parseBuildFile(text, "with-include.build", (inc) => {
    const p = path.join(samplesDir, inc);
    return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : undefined;
  });
  assert.deepEqual(build.includes, ["include/common.build"]);
  assert.ok(build.entries.some((e) => e.target === "libm.so.2"), "included file entry");
  assert.ok(build.entries.some((e) => e.target === "/bin/pidin"), "included file entry");
  assert.ok(build.entries.some((e) => e.kind === "include"));
  assert.ok(build.entries.some((e) => e.target === "/bin/app" && e.source === "/bin/myapp"));
});

test("with-include.build: missing include warns instead of throwing", () => {
  const build = parseBuildFile("include nope/missing.build\nlibc.so.3\n", "t.build", () => undefined);
  assert.ok(build.warnings.some((w) => w.includes("not found")));
  assert.ok(build.entries.some((e) => e.target === "libc.so.3"));
});

test("parser: comments, empty lines and unknown attributes", () => {
  const build = parseBuildFile(
    "# full-line comment\n" +
      "[bogusattr=1] libc.so.3  # trailing comment\n" +
      "\n" +
      "[perms=0755] /bin/ls\n",
    "t.build",
  );
  assert.equal(build.entries.length, 2);
  assert.ok(build.warnings.some((w) => w.includes("unknown attribute 'bogusattr'")));
  assert.equal(build.entries[0].target, "libc.so.3");
});

test("gate0-like.build: boot = { and startup-script = { blocks parse", () => {
  const build = parseBuildFile(readSample("gate0-like.build"), "gate0-like.build");
  assert.equal(build.warnings.length, 0, build.warnings.join("; "));
  assert.equal(build.entries.length, 87, "85 file/link nodes + bootstrap + script");
  assert.ok(build.bootstrap, "expected bootstrap block");
  assert.equal(build.bootstrap!.target, ".bootstrap");
  assert.ok(
    build.bootstrap!.blockLines!.some((l) => l.includes("procnto-smp-instr")),
  );
  assert.ok(build.script, "expected script block");
  assert.equal(build.script!.target, "startup-script");
  assert.ok(
    build.script!.blockLines!.some((l) => l.includes("Startup complete")),
  );
  assert.equal(build.searchPaths.length, 4);
  const files = imageFiles(build);
  assert.equal(files.length, 85);
});

test("parser: unknown NAME = { block is consumed, inner lines never leak", () => {
  const build = parseBuildFile(
    "weird-block = {\n" +
      "  TERM=qansi\n" +
      "  /proc/boot/startup.sh\n" +
      "}\n" +
      "/proc/boot/ksh = ksh\n",
    "t.build",
  );
  assert.equal(build.entries.length, 2, "block + one real file");
  assert.equal(build.entries[0].kind, "script");
  assert.equal(build.entries[0].target, "weird-block");
  assert.ok(build.warnings.some((w) => w.includes("unknown block 'weird-block'")));
  assert.ok(!build.entries.some((e) => e.target === "TERM"));
  assert.ok(!build.entries.some((e) => e.target === "/proc/boot/startup.sh"));
});
