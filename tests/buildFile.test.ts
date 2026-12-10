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

// --- A8 parser grammar (10 Dec 2026): mkqnximage-native constructs ------

test("parser: +dupignore, +optional and -autolink are known attributes", () => {
  const build = parseBuildFile(
    "[+dupignore]\n[+optional]\n[-autolink]\nlibc.so.6\n[+optional] libm.so.2\n",
    "t.build",
  );
  assert.equal(build.warnings.length, 0, build.warnings.join("; "));
  assert.ok(build.entries.some((e) => e.target === "libc.so.6"));
  const libm = build.entries.find((e) => e.target === "libm.so.2");
  assert.ok(libm!.attributes.some((a) => a.name === "+optional" && a.value === true));
});

test("parser: .cfg block parses as config without warnings", () => {
  const build = parseBuildFile(
    "[perms=0444] pci_server.cfg = {\n" +
      "[buscfg]\n" +
      "DO_BUS_CONFIG=no\n" +
      "\n" +
      "[envars]\n" +
      "PCI_DEBUG_MODULE=pci_debug2.so\n" +
      "PCI_HW_CONFIG_FILE=/proc/boot/pci_hw.cfg\n" +
      "}\n" +
      "/proc/boot/ksh = ksh\n",
    "t.build",
  );
  assert.equal(build.warnings.length, 0, build.warnings.join("; "));
  assert.equal(build.entries.length, 2, "config block + one real file");
  assert.equal(build.entries[0].kind, "config");
  assert.equal(build.entries[0].target, "pci_server.cfg");
  assert.equal(build.entries[0].attributes.find((a) => a.name === "perms")?.value, "0444");
  assert.ok(build.entries[0].blockLines!.some((l) => l.includes("DO_BUS_CONFIG=no")));
  assert.ok(!build.entries.some((e) => e.target === "DO_BUS_CONFIG"));
  assert.ok(!build.entries.some((e) => e.target === "PCI_DEBUG_MODULE"));
  // A config block must NOT overwrite build.script.
  assert.equal(build.script, undefined);
});

test("parser: .conf block with no space before brace parses as config", () => {
  const build = parseBuildFile(
    "[uid=0 gid=0 perms=0444] qcrypto.conf={\n" +
      "openssl-3 tags=*\n" +
      "}\n" +
      "[type=link] /bin/ksh=/proc/boot/ksh\n",
    "t.build",
  );
  assert.equal(build.warnings.length, 0, build.warnings.join("; "));
  assert.equal(build.entries.length, 2);
  assert.equal(build.entries[0].kind, "config");
  assert.equal(build.entries[0].target, "qcrypto.conf");
  assert.ok(build.entries[0].blockLines!.some((l) => l.includes("openssl-3 tags=*")));

// --- External validation (10 Dec 2026): SDP mkqnximage inputs --------

test("parser: PATH = { } inline-data file (SDP system.build PAM config)", () => {
  // Real syntax from the official QNX SDP 8.0 mkqnximage inputs:
  // `etc/pam/login = { ... }` defines a file whose content is the
  // block. Before the fix the block name (with `/`) missed the block
  // pattern, so every content line leaked out as a fake file entry
  // (24 duplicate-target warnings in system.build).
  const build = parseBuildFile(
    "[perms=444] etc/pam/login = {\n" +
      "auth requisite pam_qnx.so\n" +
      "account requisite pam_qnx.so\n" +
      "session requisite pam_qnx.so\n" +
      "password requisite pam_qnx.so\n" +
      "}\n" +
      "[perms=444] etc/pam/sshd = {\n" +
      "auth requisite pam_qnx.so\n" +
      "}\n" +
      "/proc/boot/ksh = ksh\n",
    "t.build",
  );
  assert.equal(build.warnings.length, 0, build.warnings.join("; "));
  assert.equal(build.entries.length, 3, "two inline-data files + one real file");
  assert.equal(build.entries[0].kind, "file");
  assert.equal(build.entries[0].target, "etc/pam/login");
  assert.ok(build.entries[0].blockLines!.some((l) => l.includes("auth requisite pam_qnx.so")));
  assert.ok(build.entries[1].blockLines!.some((l) => l.includes("auth requisite pam_qnx.so")));
  assert.ok(!build.entries.some((e) => e.target === "auth requisite pam_qnx.so"));
  assert.ok(!build.entries.some((e) => e.target === "}"));
});

test("parser: [perms=ugo=rx,u+s] symbolic modes stay one value, no warning", () => {
  // Real syntax from the SDP mkqnximage inputs (setuid login/su/passwd).
  const build = parseBuildFile("[perms=ugo=rx,u+s] bin/login=bin/login\n", "t.build");
  assert.equal(build.warnings.length, 0, build.warnings.join("; "));
  assert.equal(
    build.entries[0].attributes.find((a) => a.name === "perms")?.value,
    "ugo=rx,u+s",
  );
});

test("parser: mkqnximage filesystem-geometry attributes are known, not warned", () => {
  const build = parseBuildFile(
    "[num_inodes=100 num_sectors=200 max_sectors=300 blksize=512 compressor=lz4 needs_expansion] x=y\n",
    "t.build",
  );
  assert.equal(build.warnings.length, 0, build.warnings.join("; "));
});
});

test("parser: nested .cfg block is consumed, inner lines never leak", () => {
  const build = parseBuildFile(
    "outer.cfg = {\n" +
      "mode=fast\n" +
      "inner.cfg = {\n" +
      "  key=val\n" +
      "}\n" +
      "tail=1\n" +
      "}\n" +
      "libc.so.6\n",
    "t.build",
  );
  assert.equal(build.warnings.length, 0, build.warnings.join("; "));
  assert.equal(build.entries.length, 2, "one config block + one real file");
  assert.equal(build.entries[0].kind, "config");
  assert.ok(!build.entries.some((e) => e.target === "}"));
  assert.ok(!build.entries.some((e) => e.target === "inner.cfg"));
  assert.ok(build.entries[0].blockLines!.some((l) => l.includes("inner.cfg = {")));
});

test("parser: unterminated .cfg block warns but keeps the block", () => {
  const build = parseBuildFile(
    "broken.cfg = {\n" + "key=val\n" + "libc.so.6\n",
    "t.build",
  );
  assert.equal(build.entries.length, 1, "block swallows the rest; no leak");
  assert.equal(build.entries[0].kind, "config");
  assert.ok(build.warnings.some((w) => w.includes("unterminated broken.cfg block")));
});

test("mkqnximage default ifs.build: 0 warnings, 88 entries", () => {
  const build = parseBuildFile(readSample("mkqnximage-default.build"), "mkqnximage-default.build");
  assert.equal(build.warnings.length, 0, build.warnings.join("; "));
  assert.equal(build.entries.length, 88);
  assert.equal(imageFiles(build).length, 83);
  assert.ok(build.bootstrap, "expected bootstrap block");
  assert.ok(build.script, "expected script block");
  assert.equal(build.script!.target, "startup-script");
  assert.deepEqual(build.searchPaths.length, 4);
  const configs = build.entries.filter((e) => e.kind === "config").map((e) => e.target);
  assert.deepEqual(configs, ["pci_server.cfg", "pci_hw.cfg", "qcrypto.conf"]);
});
