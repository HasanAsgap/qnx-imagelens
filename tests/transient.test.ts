/**
 * transient.test.ts — tests for proactive transient-load capture
 * (Rank 5, A16, src/diff/transient.ts + the transient source in
 * src/diff/runtimeGuard.ts).
 *
 * The LD_DEBUG cases parse the REAL A15 target traces in
 * docs/evidence/live-bridge/ (committed): the ifconfig trace, the
 * `on -j` trace, and the Python ssl trace. Loader attribution is
 * asserted exactly — including the honest `null` where the trace
 * file never names its loader.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  parseLdDebugTrace,
  parseTraceprinterText,
  parseTransientLog,
} from "../src/diff/transient";
import { detectRuntimeLoads } from "../src/diff/runtimeGuard";

const evidenceDir = path.join(
  __dirname,
  "..",
  "..",
  "docs",
  "evidence",
  "live-bridge",
);

function readEvidence(name: string): string {
  return fs.readFileSync(path.join(evidenceDir, name), "utf8");
}

test("transient: real ifconfig trace identifies libjail, loader ifconfig, line 11", () => {
  const { loads, warnings } = parseLdDebugTrace(
    readEvidence("libjail-loader-test3.txt"),
    "libjail-loader-test3.txt",
  );
  assert.deepEqual(warnings, []);
  assert.equal(loads.length, 1);
  const [load] = loads;
  assert.equal(load.library, "libjail.so.1");
  assert.equal(load.loader, "ifconfig");
  assert.equal(load.kind, "needed");
  assert.equal(load.loaded, true, "searchpath success marks the load as loaded");
  assert.equal(load.line, 11);
  assert.equal(load.text, "libs: load_object: attempt load of libjail.so.1");
  assert.equal(load.source, "libjail-loader-test3.txt");
});

test("transient: real on -j trace has dlopen + needed libjail, loader on; control adds nothing", () => {
  const { loads } = parseLdDebugTrace(
    readEvidence("libjail-loader-test.txt"),
    "libjail-loader-test.txt",
  );
  const libjail = loads.filter((l) => l.library === "libjail.so.1");
  assert.equal(libjail.length, 2, "dlopen + load_object entries for the same library");
  assert.ok(libjail.every((l) => l.loader === "on"));
  const dlopen = libjail.find((l) => l.kind === "dlopen")!;
  assert.equal(dlopen.line, 3);
  assert.equal(dlopen.text, 'libs: dlopen("libjail.so.1",0)');
  assert.equal(dlopen.loaded, true);
  const needed = libjail.find((l) => l.kind === "needed")!;
  assert.equal(needed.line, 4);
  // The TEST 2 control run (on without -j) contributes no libjail load.
  assert.ok(loads.every((l) => l.loader === "on"));
  // libsocket is dlopen'd first, also by on.
  const socket = loads.find((l) => l.library === "libsocket.so.4")!;
  assert.equal(socket.kind, "dlopen");
  assert.equal(socket.line, 2);
});

test("transient: real ssl trace loads libssl/libcrypto, loader unknown (honest null)", () => {
  const { loads, warnings } = parseLdDebugTrace(
    readEvidence("lddebug-ssl.err"),
    "lddebug-ssl.err",
  );
  assert.deepEqual(warnings, []);
  const byLib = new Map(loads.map((l) => [l.library, l]));
  for (const lib of ["libssl.so.3", "libcrypto.so.3", "libpython3.13.so.1.0", "libz.so.2"]) {
    assert.ok(byLib.has(lib), `expected a load event for ${lib}`);
  }
  // The trace file never names its loader process (python3.13) —
  // the parser must NOT guess it.
  assert.ok(loads.every((l) => l.loader === null));
  assert.equal(byLib.get("libssl.so.3")!.loaded, true);
  // Explicit dlopen() calls are kind dlopen, with the module path's basename.
  // (One library can have both a dlopen and a needed entry — look the
  // dlopen one up by kind, not by library name alone.)
  const sslModule = loads.find(
    (l) => l.library === "_ssl.cpython-313.so" && l.kind === "dlopen",
  )!;
  assert.equal(sslModule.kind, "dlopen");
  assert.equal(sslModule.loaded, true);
});

test("transient: repeat load lines dedupe to one entry per (library, loader, kind)", () => {
  const trace = [
    "libs: load_object: attempt load of libjail.so.1",
    "libs: searchpath:2139:/proc/boot/libjail.so.1: success",
    "libs: load_object: attempt load of libjail.so.1",
    "libs: searchpath:2139:/proc/boot/libjail.so.1: success",
    'libs: dlopen("libjail.so.1",0)',
    'libs: dlopen("libjail.so.1",0)',
  ].join("\n");
  const { loads } = parseLdDebugTrace(trace, "synthetic.txt");
  assert.equal(loads.length, 2, "one needed + one dlopen entry");
  assert.ok(loads.every((l) => l.loaded));
});

test("transient: attempt with no success line is still a load (loaded: false)", () => {
  const trace = [
    "libs: load_object: attempt load of libghost.so.9",
    "libs: searchpath:2143:/proc/boot/libghost.so.9: failed (-2)",
  ].join("\n");
  const { loads, warnings } = parseLdDebugTrace(trace, "synthetic.txt");
  assert.deepEqual(warnings, []);
  assert.equal(loads.length, 1);
  assert.equal(loads[0].library, "libghost.so.9");
  assert.equal(loads[0].loaded, false);
});

test("transient: '# loader:' comment names the loader; other === headers do not", () => {
  const trace = [
    "=== ifconfig libjail strings:",
    "libjail.so.1",
    "# loader: ifconfig",
    "libs: load_object: attempt load of libjail.so.1",
    "=== some other section ===",
    "libs: load_object: attempt load of libother.so.1",
  ].join("\n");
  const { loads } = parseLdDebugTrace(trace, "synthetic.txt");
  assert.equal(loads.length, 2);
  assert.ok(loads.every((l) => l.loader === "ifconfig"));
});

test("transient: no loads yields [] plus a warning; non-trace text says so", () => {
  const empty = parseLdDebugTrace("Startup complete\n", "empty.txt");
  assert.deepEqual(empty.loads, []);
  assert.equal(empty.warnings.length, 1);
  assert.match(empty.warnings[0], /not an LD_DEBUG=libs trace/);
  const noLoads = parseLdDebugTrace("libs: init: libc.so.6 obj->refcount: 1\n", "init.txt");
  assert.deepEqual(noLoads.loads, []);
  assert.match(noLoads.warnings[0], /no library loads found/);
});

test("transient: traceprinter text yields transient processes, never libraries", () => {
  const { processes, warnings } = parseTraceprinterText(
    readEvidence("trace-a15.txt"),
  );
  assert.deepEqual(warnings, []);
  // 23 PROCCREATE_NAME events, 21 unique process names (sshd and
  // python3.13 appear twice each).
  assert.equal(processes.length, 21);
  const byName = new Map(processes.map((p) => [p.name, p]));
  for (const name of ["io-sock", "sshd", "python3.13", "procnto-smp-instr", "tracelogger"]) {
    assert.ok(byName.has(name), `expected transient process ${name}`);
  }
  assert.equal(byName.get("sshd")!.occurrences, 2);
  assert.equal(byName.get("python3.13")!.occurrences, 2);
  assert.equal(byName.get("io-sock")!.occurrences, 1);
  assert.equal(byName.get("io-sock")!.path, "system/bin/io-sock");
  // No ifconfig / on in this 3-second idle capture — the trace
  // cannot prove what it never saw.
  assert.ok(!byName.has("ifconfig"), "ifconfig is not in the idle capture");
});

test("transient: parseTransientLog auto-detects both formats", () => {
  const ld = parseTransientLog(
    'libs: dlopen("libjail.so.1",0)\n',
    "a.txt",
  );
  assert.equal(ld.kind, "lddebug");
  assert.equal(ld.loads.length, 1);
  assert.deepEqual(ld.processes, []);
  const tp = parseTransientLog(readEvidence("trace-a15.txt"), "trace-a15.txt");
  assert.equal(tp.kind, "traceprinter");
  assert.deepEqual(tp.loads, []);
  assert.equal(tp.processes.length, 21);
  const garbage = parseTransientLog("hello, not a trace\n", "g.txt");
  assert.equal(garbage.kind, "lddebug");
  assert.deepEqual(garbage.loads, []);
  assert.equal(garbage.warnings.length, 1);
});

test("transient: detectRuntimeLoads protects from a transient trace alone", () => {
  const { loads } = parseLdDebugTrace(
    readEvidence("libjail-loader-test3.txt"),
    "libjail-loader-test3.txt",
  );
  const found = detectRuntimeLoads({
    transientLoads: loads,
    candidates: ["libjail.so.1", "libother.so.1"],
  });
  assert.equal(found.length, 1);
  assert.equal(found[0].library, "libjail.so.1");
  assert.equal(found[0].source, "transient-log");
  assert.match(found[0].evidence, /ifconfig loads libjail\.so\.1/);
  assert.match(found[0].evidence, /libjail-loader-test3\.txt:11/);
});

test("transient: boot-log stays primary when both sources name the same library", () => {
  const { loads } = parseLdDebugTrace(
    readEvidence("libjail-loader-test3.txt"),
    "libjail-loader-test3.txt",
  );
  const found = detectRuntimeLoads({
    bootLogText: "ldd:FATAL: Could not load library libjail.so.1\n",
    bootLogLabel: "qemu-opt.log",
    transientLoads: loads,
    candidates: ["libjail.so.1"],
  });
  assert.equal(found.length, 1);
  assert.equal(found[0].source, "boot-log", "boot-log evidence is primary");
  assert.match(found[0].evidence, /qemu-opt\.log:1/);
  assert.match(found[0].evidence, /also: transient LD_DEBUG/);
});
