/**
 * cli-a16.test.ts — end-to-end CLI tests for A16 Rank 5 + 6:
 * `--transient-log` (diff/optimize), `--format cyclonedx`,
 * `--advise`, plus the real Gate 1 proof (skipped when the frozen
 * Gate 1 artifacts are absent, e.g. CI — same pattern as
 * runtimeGuard.test.ts).
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.join(__dirname, "..", "..");
const cli = path.join(root, "dist", "src", "cli.js");

function run(args: string[]): string {
  return execFileSync("node", [cli, ...args], { encoding: "utf8" });
}

const gate0Build = path.join(root, "samples", "gate0-like.build");
const gate0Runtime = path.join(
  root,
  "samples",
  "synthetic-runtime",
  "gate0-like.snapshot.json",
);
const gate0ElfDir = path.join(root, "samples", "synthetic-elfs", "gate0-like");

const diffArgs = [
  "diff",
  gate0Build,
  "--runtime",
  gate0Runtime,
  "--elf-dir",
  gate0ElfDir,
  "--image-bytes",
  "10852928",
];

/** A synthetic LD_DEBUG trace: ifconfig loads libjail (the Gate 1 case). */
function writeTrace(dir: string): string {
  const p = path.join(dir, "ifconfig.lddebug.txt");
  fs.writeFileSync(
    p,
    [
      "# loader: ifconfig",
      "libs: load_object: attempt load of libjail.so.1",
      "libs: searchpath:2139:/proc/boot/libjail.so.1: success",
      "",
    ].join("\n"),
  );
  return p;
}

test("cli-a16: diff --transient-log reports the load and names the would-be protection", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-a16-"));
  try {
    const trace = writeTrace(tmp);
    const out = run([...diffArgs, "--transient-log", trace]);
    assert.match(out, /Transient loads observed \(LD_DEBUG, proactive/);
    assert.match(out, /ifconfig loads libjail\.so\.1 \(needed, loaded/);
    assert.match(out, /would auto-protect this dead library/);
    const d = JSON.parse(run([...diffArgs, "--transient-log", trace, "--json"]));
    assert.equal(d.transientLoads.length, 1);
    assert.equal(d.transientLoads[0].library, "libjail.so.1");
    assert.equal(d.transientLoads[0].loader, "ifconfig");
    assert.equal(d.transientLoads[0].loaded, true);
    // The diff verdict itself does not change — the guard acts at optimize time.
    assert.equal(d.removable.length, 12);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("cli-a16: optimize --transient-log keeps libjail (11 removed, not 12)", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-a16-"));
  try {
    const trace = writeTrace(tmp);
    const outPath = path.join(tmp, "optimized.build");
    const plain = JSON.parse(run([...diffArgs, "--json"]));
    const jailSize = plain.deadWeight.find(
      (r: { name: string }) => r.name === "libjail.so.1",
    ).size;
    const out = run([
      "optimize",
      gate0Build,
      "--runtime",
      gate0Runtime,
      "--elf-dir",
      gate0ElfDir,
      "--image-bytes",
      "10852928",
      "--transient-log",
      trace,
      "--out",
      outPath,
    ]);
    assert.match(out, /removed 11 dead shared object\(s\)/);
    assert.match(out, /auto-protected by runtime guard \(Rule 1d, no --protect needed\): 1/);
    assert.match(out, /transient LD_DEBUG/);
    assert.match(out, /ifconfig loads libjail\.so\.1/);
    const json = JSON.parse(
      run([
        "optimize",
        gate0Build,
        "--runtime",
        gate0Runtime,
        "--elf-dir",
        gate0ElfDir,
        "--image-bytes",
        "10852928",
        "--transient-log",
        trace,
        "--out",
        path.join(tmp, "optimized2.build"),
        "--json",
      ]),
    );
    assert.equal(json.removed.length, 11);
    assert.equal(json.savingsBytes, 1328544 - jailSize);
    assert.equal(json.autoProtected.length, 1);
    assert.equal(json.autoProtected[0].path, "/proc/boot/libjail.so.1");
    // The optimized file no longer removes libjail.
    const text = fs.readFileSync(outPath, "utf8");
    assert.ok(!text.includes("IMAGELENS-REMOVE: /proc/boot/libjail.so.1"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("cli-a16: diff --transient-log accepts traceprinter text as processes only", () => {
  const out = run([
    ...diffArgs,
    "--transient-log",
    path.join(root, "docs", "evidence", "live-bridge", "trace-a15.txt"),
  ]);
  assert.match(out, /Transient processes seen in tracelogger decode \(23 creation event\(s\), 21 unique\)/);
  assert.match(out, /io-sock/);
  assert.match(out, /kernel trace names processes only/);
});

test("cli-a16: diff --format cyclonedx emits CycloneDX 1.6 with real hashes", () => {
  const doc = JSON.parse(run([...diffArgs, "--format", "cyclonedx"]));
  assert.equal(doc.bomFormat, "CycloneDX");
  assert.equal(doc.specVersion, "1.6");
  const excluded = doc.components.filter((c: { scope: string }) => c.scope === "excluded");
  assert.equal(excluded.length, 12);
  const jail = doc.components.find((c: { name: string }) => c.name === "libjail.so.1");
  assert.equal(jail.scope, "excluded");
  assert.ok(Array.isArray(jail.hashes), "hashes present with --elf-dir");
  assert.equal(jail.hashes[0].alg, "SHA-256");
  assert.match(jail.hashes[0].content, /^[0-9a-f]{64}$/);
  const metaProps = new Map(
    doc.metadata.properties.map((p: { name: string; value: string }) => [p.name, p.value]),
  );
  assert.equal(metaProps.get("imagelens:dead-weight-bytes"), "1328544");
});

test("cli-a16: optimize --format cyclonedx reflects the optimizer result + writes the file", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-a16-"));
  try {
    const trace = writeTrace(tmp);
    const outPath = path.join(tmp, "optimized.build");
    const doc = JSON.parse(
      run([
        "optimize",
        gate0Build,
        "--runtime",
        gate0Runtime,
        "--elf-dir",
        gate0ElfDir,
        "--image-bytes",
        "10852928",
        "--transient-log",
        trace,
        "--out",
        outPath,
        "--format",
        "cyclonedx",
      ]),
    );
    assert.equal(doc.bomFormat, "CycloneDX");
    assert.equal(doc.components.filter((c: { scope: string }) => c.scope === "excluded").length, 11);
    assert.equal(
      doc.components.find((c: { name: string }) => c.name === "libjail.so.1").scope,
      "required",
      "transient-guarded libjail is required in the optimize SBOM",
    );
    assert.ok(fs.existsSync(outPath), "optimized .build is still written");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("cli-a16: diff --advise recommends KEEP for libjail, REMOVE for the rest", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-a16-"));
  try {
    const trace = writeTrace(tmp);
    const d = JSON.parse(run([...diffArgs, "--transient-log", trace, "--advise", "--json"]));
    assert.ok(Array.isArray(d.advice));
    const jail = d.advice.find((a: { library: string }) => a.library === "libjail.so.1")!;
    assert.equal(jail.recommendation, "keep");
    assert.equal(jail.risk, "high");
    const removed = d.advice.filter((a: { recommendation: string }) => a.recommendation === "remove");
    assert.equal(removed.length, 11);
    const out = run([...diffArgs, "--transient-log", trace, "--advise"]);
    assert.match(out, /Advisor \(heuristic, offline — no AI\/LLM, no network\):/);
    assert.match(out, /KEEP libjail\.so\.1/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("cli-a16: analyze --advise works static-only; --format cyclonedx is diff/optimize only", () => {
  const d = JSON.parse(
    run([
      "analyze",
      gate0Build,
      "--elf-dir",
      gate0ElfDir,
      "--advise",
      "--json",
    ]),
  );
  assert.ok(Array.isArray(d.advice));
  const jail = d.advice.find((a: { library: string }) => a.library === "libjail.so.1")!;
  assert.equal(jail.recommendation, "investigate", "no runtime snapshot — never a bare REMOVE");
  assert.throws(() => run(["analyze", gate0Build, "--format", "cyclonedx"]), /only supported for 'diff' and 'optimize'/);
  assert.throws(() => run([...diffArgs, "--format", "spdx"]), /must be 'sarif' or 'cyclonedx'/);
});

test("cli-a16: Gate 1 real data — transient trace alone reproduces the 9-lib variant", () => {
  const hf = "/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files";
  const build = path.join(hf, "gate0-build-20261202-195936", "output", "build", "ifs.build");
  const g1 = path.join(hf, "gate1-20261205-003940");
  const runtime = path.join(g1, "imagelens-runtime.json");
  const elfDir = path.join(g1, "elf-flat");
  const bootLog = path.join(g1, "qemu-opt.log");
  const trace = path.join(
    root,
    "docs",
    "evidence",
    "live-bridge",
    "libjail-loader-test3.txt",
  );
  for (const p of [build, runtime, elfDir, bootLog, trace]) {
    if (!fs.existsSync(p)) {
      test.skip(`Gate 1 evidence not present in this checkout (missing ${p})`);
      return;
    }
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-a16-gate1-"));
  try {
    const base = [
      build,
      "--runtime",
      runtime,
      "--elf-dir",
      elfDir,
      "--image-bytes",
      "10852928",
    ];
    // Reference: the reactive --boot-log guard (shipped 9-lib variant).
    const bootOut = path.join(tmp, "opt-bootlog.build");
    const bootJson = JSON.parse(
      run(["optimize", ...base, "--boot-log", bootLog, "--out", bootOut, "--json"]),
    );
    assert.equal(bootJson.removed.length, 9);
    assert.equal(bootJson.savingsBytes, 451952);
    // Under test: the proactive --transient-log guard, no boot log.
    const transientOut = path.join(tmp, "opt-transient.build");
    const transientJson = JSON.parse(
      run(["optimize", ...base, "--transient-log", trace, "--out", transientOut, "--json"]),
    );
    assert.equal(transientJson.removed.length, 9, "transient trace protects libjail");
    assert.equal(transientJson.savingsBytes, 451952);
    assert.equal(transientJson.autoProtected.length, 1);
    assert.equal(transientJson.autoProtected[0].path, "lib/libjail.so.1");
    assert.match(transientJson.autoProtected[0].evidence, /transient LD_DEBUG/);
    assert.match(transientJson.autoProtected[0].evidence, /ifconfig loads libjail\.so\.1/);
    assert.deepEqual(
      transientJson.removed.map((r: { path: string }) => r.path).sort(),
      bootJson.removed.map((r: { path: string }) => r.path).sort(),
      "same 9 removed libraries as the --boot-log variant",
    );
    // The two optimized build files are byte-identical.
    assert.equal(
      fs.readFileSync(transientOut, "utf8"),
      fs.readFileSync(bootOut, "utf8"),
      "optimized.build from --transient-log is byte-identical to --boot-log",
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

/**
 * cli-a17: CLI savings percent prints with 2 decimals (Rank 5, A16 judge).
 * The headline "4.16%" is the Gate 1 optimize-with-guard run (9 removed,
 * 451,952 B of 10,852,928 B) — the bare `diff` without a guard reports
 * 11 removable / 518,160 B (4.77%), so the 4.16% assertion targets the
 * optimize run, not the bare diff. The synthetic gate0 diff pins the
 * 2-decimal format in the always-run path (12.24%, never 12.2%).
 */
test("cli-a17: CLI prints savings percent with 2 decimals — Gate 1 optimize prints 4.16%", () => {
  const gate0Out = run([...diffArgs]);
  assert.match(gate0Out, /\(12\.24% of image\)/);
  assert.doesNotMatch(gate0Out, /\(12\.2% of image\)/);
  const hf = "/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files";
  const build = path.join(hf, "gate0-build-20261202-195936", "output", "build", "ifs.build");
  const g1 = path.join(hf, "gate1-20261205-003940");
  const runtime = path.join(g1, "imagelens-runtime.json");
  const elfDir = path.join(g1, "elf-flat");
  const trace = path.join(
    root,
    "docs",
    "evidence",
    "live-bridge",
    "libjail-loader-test3.txt",
  );
  for (const p of [build, runtime, elfDir, trace]) {
    if (!fs.existsSync(p)) {
      test.skip(`Gate 1 evidence not present in this checkout (missing ${p})`);
      return;
    }
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-a17-gate1-"));
  try {
    const out = run([
      "optimize",
      build,
      "--runtime",
      runtime,
      "--elf-dir",
      elfDir,
      "--image-bytes",
      "10852928",
      "--transient-log",
      trace,
      "--out",
      path.join(tmp, "optimized.build"),
    ]);
    assert.match(out, /removed 9 dead shared object\(s\)/);
    assert.match(out, /saving 451952 bytes \(4\.16% of image\)/);
    assert.doesNotMatch(out, /4\.2% of image/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
