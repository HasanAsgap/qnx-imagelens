/**
 * runtimeGuard.test.ts — tests for the automatic runtime-load guard
 * (Rule 1d, src/diff/runtimeGuard.ts).
 *
 * The guard keeps a dead library automatically when machine evidence
 * proves it is loaded at runtime: `ldd:FATAL` lines in a re-boot log
 * (boot-log source) or DT_NEEDED / dlopen-string references in
 * disk-loaded binaries' ELFs (disk-ELF source). No hand-typed list.
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  parseBootLogFatals,
  findDlopenStringReferences,
  scanDiskElfNeeds,
  detectRuntimeLoads,
} from "../src/diff/runtimeGuard";
import { buildSyntheticElf } from "./helpers";

// Real log lines from the Gate 1 11-lib re-boot (qemu-opt.log):
// the FATAL line is line 18, printed during Networking startup.
const BOOT_LOG_EXCERPT = [
  "---> Starting Networking",
  "network: starting services",
  "ldd:FATAL: Could not load library libjail.so.1",
  "---> Starting sshd",
  "sshd: listening",
].join("\n");

test("runtimeGuard: parseBootLogFatals finds the real Gate 1 FATAL line", () => {
  const fatals = parseBootLogFatals(BOOT_LOG_EXCERPT);
  assert.equal(fatals.length, 1);
  assert.equal(fatals[0].library, "libjail.so.1");
  assert.equal(fatals[0].line, 3);
  assert.ok(fatals[0].text.includes("ldd:FATAL"), fatals[0].text);
});

test("runtimeGuard: parseBootLogFatals returns [] for a clean log", () => {
  assert.deepEqual(parseBootLogFatals("---> Starting Networking\nStartup complete\n"), []);
  assert.deepEqual(parseBootLogFatals(""), []);
});

test("runtimeGuard: parseBootLogFatals dedupes repeat lines, keeps first", () => {
  const log = [
    "ldd:FATAL: Could not load library libjail.so.1",
    "ldd:FATAL: Could not load library libjail.so.1",
    "ldd:FATAL: Could not load library libfoo.so.2.",
  ].join("\n");
  const fatals = parseBootLogFatals(log);
  assert.deepEqual(
    fatals.map((f) => f.library),
    ["libjail.so.1", "libfoo.so.2"],
    "trailing punctuation is stripped; repeats deduped",
  );
  assert.equal(fatals[0].line, 1);
});

test("runtimeGuard: parseBootLogFatals reads the real Gate 1 re-boot log when present", () => {
  // The frozen evidence lives outside the repo (goal workspace); the
  // test skips when it is absent (e.g. CI) instead of failing.
  const logPath =
    "/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files/gate1-20261205-003940/qemu-opt.log";
  if (!fs.existsSync(logPath)) {
    test.skip("Gate 1 evidence not present in this checkout");
    return;
  }
  const fatals = parseBootLogFatals(fs.readFileSync(logPath, "utf8"));
  assert.equal(fatals.length, 1, "exactly one FATAL in the real 11-lib re-boot log");
  assert.equal(fatals[0].library, "libjail.so.1");
  assert.equal(fatals[0].line, 18, "FATAL is line 18 of qemu-opt.log");
});

test("runtimeGuard: findDlopenStringReferences finds .so strings, ignores templates", () => {
  const buf = Buffer.concat([
    buildSyntheticElf(["libc.so.6"], "libdisk.so.1"),
    // Trailing dlopen string bytes, as they appear in .rodata.
    Buffer.from("libjail.so.1\0devs-<name>.so\0mods-<name>.so\0", "utf8"),
  ]);
  const found = findDlopenStringReferences(buf, ["libjail.so.1", "libother.so.1"]);
  assert.deepEqual(found, ["libjail.so.1"]);
});

test("runtimeGuard: scanDiskElfNeeds detects DT_NEEDED and dlopen strings", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-guard-"));
  try {
    // Subject 1: DT_NEEDEDs the dead library.
    fs.writeFileSync(
      path.join(dir, "sshd"),
      buildSyntheticElf(["libjail.so.1", "libc.so.6"], "sshd"),
    );
    // Subject 2: no DT_NEEDED for it, but the name sits in .rodata.
    const plain = buildSyntheticElf(["libc.so.6"], "io-sock");
    fs.writeFileSync(
      path.join(dir, "io-sock"),
      Buffer.concat([plain, Buffer.from("libjail.so.1\0", "utf8")]),
    );
    // Subject 3: not an ELF — skipped silently.
    fs.writeFileSync(path.join(dir, "notelf"), Buffer.from("hello, not an elf\n"));
    const found = scanDiskElfNeeds(dir, ["sshd", "io-sock", "notelf", "missing-binary"], ["libjail.so.1"]);
    assert.equal(found.length, 2);
    assert.ok(found[0].evidence.includes("DT_NEEDED"), found[0].evidence);
    assert.ok(found[0].evidence.includes("sshd"), found[0].evidence);
    assert.ok(found[1].evidence.includes("dlopen"), found[1].evidence);
    assert.ok(found[1].evidence.includes("io-sock"), found[1].evidence);
    assert.ok(found.every((e) => e.library === "libjail.so.1"));
    assert.ok(found.every((e) => e.source === "disk-elf"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("runtimeGuard: scanDiskElfNeeds changes nothing when no dead lib is referenced", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-guard-"));
  try {
    fs.writeFileSync(
      path.join(dir, "sshd"),
      buildSyntheticElf(["libcrypto.so.3", "libregex.so.1", "libc.so.6"], "sshd"),
    );
    // libcrypto/libregex are LIVE on x86_64, not dead candidates here.
    const found = scanDiskElfNeeds(dir, ["sshd"], ["libjail.so.1"]);
    assert.deepEqual(found, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("runtimeGuard: detectRuntimeLoads merges both sources, boot-log wins", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-guard-"));
  try {
    fs.writeFileSync(
      path.join(dir, "sshd"),
      buildSyntheticElf(["libjail.so.1"], "sshd"),
    );
    const found = detectRuntimeLoads({
      bootLogText: BOOT_LOG_EXCERPT,
      bootLogLabel: "qemu-opt.log",
      diskElfDir: dir,
      diskSubjects: ["sshd"],
      candidates: ["libjail.so.1", "libother.so.1"],
    });
    assert.equal(found.length, 1);
    assert.equal(found[0].library, "libjail.so.1");
    assert.equal(found[0].source, "boot-log", "boot-log evidence is primary");
    assert.ok(found[0].evidence.includes("qemu-opt.log:3"), found[0].evidence);
    assert.ok(found[0].evidence.includes("also: disk-loaded sshd DT_NEEDEDs"), found[0].evidence);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("runtimeGuard: detectRuntimeLoads returns [] with no evidence", () => {
  assert.deepEqual(
    detectRuntimeLoads({ candidates: ["libjail.so.1"] }),
    [],
  );
  assert.deepEqual(
    detectRuntimeLoads({
      bootLogText: "Startup complete\n",
      candidates: ["libjail.so.1"],
    }),
    [],
  );
});
