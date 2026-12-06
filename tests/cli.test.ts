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
import { buildSyntheticIfs, DEAD_WEIGHT } from "./helpers";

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

test("cli: inspect-ifs --json reports the synthetic IFS table + trailer OK", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-ifs-"));
  const ifsPath = path.join(tmp, "test.ifs");
  fs.writeFileSync(
    ifsPath,
    buildSyntheticIfs([
      { kind: "file", path: "proc/boot/libc.so.6", data: Buffer.alloc(100, 0x41), ino: 0x80000034 },
      { kind: "symlink", path: "proc/boot/cat", linkTarget: "/proc/boot/toybox" },
    ]),
  );
  const d = JSON.parse(run(["inspect-ifs", ifsPath, "--json"]));
  assert.equal(d.fileCount, 1);
  assert.equal(d.linkCount, 1);
  assert.equal(d.entries.find((e: { path: string }) => e.path === "proc/boot/libc.so.6").size, 100);
  assert.equal(d.entries.find((e: { path: string }) => e.path === "proc/boot/cat").linkTarget, "/proc/boot/toybox");
  assert.equal(d.trailer.sha512Ok, true);
  assert.equal(d.warnings.length, 0);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("cli: inspect-ifs human output lists entries and the SHA-512 verdict", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-ifs-"));
  const ifsPath = path.join(tmp, "test.ifs");
  fs.writeFileSync(
    ifsPath,
    buildSyntheticIfs([
      { kind: "file", path: "proc/boot/libc.so.6", data: Buffer.alloc(100, 0x41) },
    ]),
  );
  const out = run(["inspect-ifs", ifsPath]);
  assert.ok(out.includes("IFS image:"));
  assert.ok(out.includes("proc/boot/libc.so.6"));
  assert.ok(out.includes("SHA-512 OK"));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("cli: inspect-ifs rejects a non-IFS file", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-ifs-"));
  const badPath = path.join(tmp, "bad.ifs");
  fs.writeFileSync(badPath, Buffer.from("not an IFS image, just text ".repeat(4), "utf8"));
  assert.throws(() => run(["inspect-ifs", badPath]), /cannot inspect/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("cli: optimize --ifs reports the cross-check + rebuild command", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "imagelens-ifs-"));
  const ifsPath = path.join(tmp, "test.ifs");
  fs.writeFileSync(
    ifsPath,
    buildSyntheticIfs(
      DEAD_WEIGHT.map((n: string) => ({
        kind: "file" as const,
        path: `proc/boot/${n}`,
        data: Buffer.alloc(100),
      })),
    ),
  );
  const outPath = path.join(tmp, "optimized.build");
  const out = run([
    "optimize",
    path.join(root, "samples", "gate0-like.build"),
    "--runtime",
    path.join(root, "samples", "synthetic-runtime", "gate0-like.snapshot.json"),
    "--elf-dir",
    path.join(root, "samples", "synthetic-elfs", "gate0-like"),
    "--ifs",
    ifsPath,
    "--out",
    outPath,
  ]);
  assert.ok(out.includes("IFS cross-check"));
  assert.ok(out.includes("12/12 removed files found in the IFS table"));
  assert.ok(out.includes("rebuild: mkifs"));
  const json = JSON.parse(
    run([
      "optimize",
      path.join(root, "samples", "gate0-like.build"),
      "--runtime",
      path.join(root, "samples", "synthetic-runtime", "gate0-like.snapshot.json"),
      "--elf-dir",
      path.join(root, "samples", "synthetic-elfs", "gate0-like"),
      "--ifs",
      ifsPath,
      "--out",
      path.join(tmp, "optimized2.build"),
      "--json",
    ]),
  );
  assert.equal(json.ifsCheck.matched.length, 12);
  assert.deepEqual(json.ifsCheck.missingInIfs, []);
  assert.ok(json.rebuildCommand.startsWith("mkifs "));
  fs.rmSync(tmp, { recursive: true, force: true });
});
