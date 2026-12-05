/**
 * cli.test.ts — smoke tests for the `diff` / `optimize` subcommands
 * against the gate0-like fixture (end-to-end through dist/src/cli.js).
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

const diffArgs = [
  "diff",
  path.join(root, "samples", "gate0-like.build"),
  "--runtime",
  path.join(root, "samples", "synthetic-runtime", "gate0-like.snapshot.json"),
  "--elf-dir",
  path.join(root, "samples", "synthetic-elfs", "gate0-like"),
  "--image-bytes",
  "10852928",
];

test("cli: diff --json reports the gate0-like ground truth", () => {
  const out = run([...diffArgs, "--json"]);
  const d = JSON.parse(out);
  assert.equal(d.savingsBytes, 1328544);
  assert.equal(d.removable.length, 12);
  assert.equal(d.coldBinaries.length, 8);
  assert.equal(
    d.anomalies.filter((a: { kind: string }) => a.kind === "mapped-but-not-in-image").length,
    10,
  );
  assert.equal(d.runtime.synthetic, true);
  assert.equal(d.runtime.processes, 19);
});

test("cli: optimize writes a file that re-parses with zero dead weight", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-cli-"));
  const outPath = path.join(tmp, "optimized.build");
  const out = run([
    "optimize",
    path.join(root, "samples", "gate0-like.build"),
    "--runtime",
    path.join(root, "samples", "synthetic-runtime", "gate0-like.snapshot.json"),
    "--elf-dir",
    path.join(root, "samples", "synthetic-elfs", "gate0-like"),
    "--image-bytes",
    "10852928",
    "--out",
    outPath,
  ]);
  assert.ok(out.includes("removed 12 dead shared object(s)"));
  const text = fs.readFileSync(outPath, "utf8");
  assert.ok(text.includes("# IMAGELENS-REMOVE:"));
  // Re-diff the optimized file: zero dead, zero removable.
  const rediff = JSON.parse(
    run([
      "diff",
      outPath,
      "--runtime",
      path.join(root, "samples", "synthetic-runtime", "gate0-like.snapshot.json"),
      "--elf-dir",
      path.join(root, "samples", "synthetic-elfs", "gate0-like"),
      "--image-bytes",
      "10852928",
      "--json",
    ]),
  );
  assert.equal(rediff.savingsBytes, 0);
  assert.equal(rediff.removable.length, 0);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("cli: diff without --runtime exits non-zero with a clear error", () => {
  assert.throws(
    () => run(["diff", path.join(root, "samples", "gate0-like.build")]),
    /requires --runtime/,
  );
});
