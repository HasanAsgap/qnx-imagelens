/**
 * optimizer.test.ts — rule-guided Optimizer against the gate0-like fixture
 * plus its two safety guards (included-file, [+keeplinked]).
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseBuildFile } from "../src/parser/buildFile";
import { analyzeImage } from "../src/analyzer";
import { diffStaticVsRuntime } from "../src/diff/diff";
import { optimizeBuildfile } from "../src/diff/optimizer";
import { loadGate0, loadElfDir, DEAD_WEIGHT, COLD_BINARIES, IMAGE_BYTES } from "./helpers";

const samplesDir = path.join(__dirname, "..", "..", "samples");

test("optimizer: gate0-like removes exactly the 12 dead libs, nothing else", () => {
  const { text, build, diff } = loadGate0();
  const result = optimizeBuildfile(build, text, diff, { imageBytes: IMAGE_BYTES });
  const removedNames = result.removed.map((r) => r.path.split("/").pop()!).sort();
  assert.deepEqual(removedNames, DEAD_WEIGHT);
  assert.equal(result.savingsBytes, 1328544);
  assert.ok(Math.abs(result.savingsPct - 12.24) < 0.01);
  assert.deepEqual(result.kept, [], "no dead file should be kept in the clean fixture");
  // Exactly 12 commented-out entry lines, one per removed file.
  const commented = result.optimizedText
    .split("\n")
    .filter((l) => l.startsWith("#/proc/boot") && l.includes("IMAGELENS-REMOVE:"));
  assert.equal(commented.length, 12);
  for (const name of DEAD_WEIGHT) {
    assert.ok(
      commented.some((l) => l.includes(name)),
      `expected a commented-out line for ${name}`,
    );
  }
  // Cold binaries are never commented out.
  for (const name of COLD_BINARIES) {
    assert.ok(
      !result.optimizedText.split("\n").some((l) => l.startsWith(`#/proc/boot/${name} `)),
      `${name} is cold — must not be removed`,
    );
  }
  // Nothing else changed: strip the 12-line header, uncomment the 12
  // lines, and the text must be byte-identical to the original.
  const body = result.optimizedText.split("\n").slice(12).join("\n");
  const restored = body
    .split("\n")
    .map((l) => {
      if (l.startsWith("#/proc/boot") && l.includes("IMAGELENS-REMOVE:")) {
        return l.slice(1).replace(/ # IMAGELENS-REMOVE:.*$/, "");
      }
      return l;
    })
    .join("\n");
  assert.equal(restored, text);
});

test("optimizer: round-trip — optimized file re-parses and diffs to zero dead", () => {
  const { text, build, diff } = loadGate0();
  const result = optimizeBuildfile(build, text, diff, { imageBytes: IMAGE_BYTES });
  const rebuilt = parseBuildFile(result.optimizedText, "gate0-like-optimized.build");
  assert.equal(rebuilt.warnings.length, 0, rebuilt.warnings.join("; "));
  assert.equal(rebuilt.entries.length, build.entries.length - 12);
  const { elfByPath, sizes } = loadElfDir(
    path.join(samplesDir, "synthetic-elfs", "gate0-like"),
  );
  const analysis = analyzeImage({ build: rebuilt, elfByPath, sizes });
  const { runtime } = loadGate0();
  const rediff = diffStaticVsRuntime(analysis, "gate0-like-optimized.build", runtime, {
    imageBytes: IMAGE_BYTES,
  });
  assert.equal(rediff.savingsBytes, 0);
  assert.equal(rediff.removable.length, 0);
  assert.equal(rediff.coldBinaries.length, 8, "cold binaries survive optimization");
  assert.equal(
    rediff.anomalies.filter((a) => a.kind === "mapped-but-not-in-image").length,
    10,
    "disk-service anomalies survive optimization",
  );
});

test("optimizer: dead lib in an included file is KEPT (line numbers belong to another file)", () => {
  // libz.so.2 is dead in the gate0-like snapshot. If it lives in an
  // included file, commenting out its line number in the MAIN file
  // would comment out the WRONG line — the optimizer must refuse.
  const mainText =
    "include sub.build\n" +
    "/proc/boot/libc.so.6 = libc.so.6\n" +
    "/proc/boot/ksh = ksh\n";
  const subText = "/proc/boot/libz.so.2 = libz.so.2\n";
  const build = parseBuildFile(mainText, "main.build", (inc) =>
    inc === "sub.build" ? subText : undefined,
  );
  const { elfByPath, sizes } = loadElfDir(
    path.join(samplesDir, "synthetic-elfs", "gate0-like"),
  );
  const analysis = analyzeImage({ build, elfByPath, sizes });
  const { runtime } = loadGate0();
  const diff = diffStaticVsRuntime(analysis, "main.build", runtime, {
    imageBytes: IMAGE_BYTES,
  });
  const libz = diff.rows.find((r) => r.name === "libz.so.2")!;
  assert.equal(libz.verdict, "dead");
  const result = optimizeBuildfile(build, mainText, diff, { imageBytes: IMAGE_BYTES });
  assert.equal(result.removed.length, 0);
  assert.equal(result.kept.length, 1);
  assert.ok(result.kept[0].reason.includes("included file sub.build"));
  assert.ok(!result.optimizedText.includes("IMAGELENS-REMOVE: /proc/boot/libz.so.2"));
});

test("optimizer: [+keeplinked] dead lib is KEPT", () => {
  const text =
    "[+keeplinked]\n/proc/boot/libz.so.2 = libz.so.2\n" +
    "/proc/boot/libc.so.6 = libc.so.6\n/proc/boot/ksh = ksh\n";
  const build = parseBuildFile(text, "t.build");
  const { elfByPath, sizes } = loadElfDir(
    path.join(samplesDir, "synthetic-elfs", "gate0-like"),
  );
  const analysis = analyzeImage({ build, elfByPath, sizes });
  const { runtime } = loadGate0();
  const diff = diffStaticVsRuntime(analysis, "t.build", runtime, {
    imageBytes: IMAGE_BYTES,
  });
  assert.equal(diff.rows.find((r) => r.name === "libz.so.2")!.verdict, "dead");
  const result = optimizeBuildfile(build, text, diff, { imageBytes: IMAGE_BYTES });
  assert.equal(result.removed.length, 0);
  assert.equal(result.kept.length, 1);
  assert.ok(result.kept[0].reason.includes("keeplinked"));
});
