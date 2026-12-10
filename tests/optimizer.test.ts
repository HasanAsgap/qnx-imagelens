/**
 * optimizer.test.ts — rule-guided Optimizer against the gate0-like fixture
 * plus its two safety guards (included-file, [+keeplinked]).
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseBuildFile } from "../src/parser/buildFile";
import { parseElf } from "../src/parser/elf";
import { parseIfs } from "../src/parser/ifs";
import { analyzeImage } from "../src/analyzer";
import { diffStaticVsRuntime } from "../src/diff/diff";
import { optimizeBuildfile } from "../src/diff/optimizer";
import type { RuntimeSnapshot } from "../src/diff/types";
import { loadGate0, loadElfDir, buildSyntheticIfs, buildSyntheticElf, DEAD_WEIGHT, COLD_BINARIES, IMAGE_BYTES } from "./helpers";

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

test("optimizer: byte-preservation — comments and blank lines survive untouched", () => {
  // The optimizer must change NOTHING but the removed lines: comments,
  // blank lines and surviving entries stay byte-identical and in order.
  const text =
    "# header comment\n" +
    "\n" +
    "[data=copy]\n" +
    "/proc/boot/libz.so.2 = libz.so.2\n" +
    "# a comment between entries\n" +
    "/proc/boot/libc.so.6 = libc.so.6\n" +
    "\n" +
    "/proc/boot/ksh = ksh\n";
  const build = parseBuildFile(text, "t.build");
  const { elfByPath, sizes } = loadElfDir(
    path.join(samplesDir, "synthetic-elfs", "gate0-like"),
  );
  const analysis = analyzeImage({ build, elfByPath, sizes });
  const { runtime } = loadGate0();
  const diff = diffStaticVsRuntime(analysis, "t.build", runtime, {
    imageBytes: IMAGE_BYTES,
  });
  const result = optimizeBuildfile(build, text, diff, { imageBytes: IMAGE_BYTES });
  assert.equal(result.removed.length, 1);
  // Header is 12 lines (no --ifs); the body must be the original lines
  // with exactly the removed line replaced by the REMOVE comment.
  const body = result.optimizedText.split("\n").slice(12);
  const originalLines = text.split("\n");
  assert.equal(body.length, originalLines.length);
  for (let i = 0; i < originalLines.length; i++) {
    if (originalLines[i].includes("libz.so.2")) {
      // The removed line is commented out with '#' and the marker is
      // appended: `#/proc/boot/libz.so.2 = libz.so.2 # IMAGELENS-REMOVE: ...`
      assert.ok(body[i].startsWith("#/proc/boot/libz.so.2"));
      assert.ok(body[i].includes("# IMAGELENS-REMOVE: /proc/boot/libz.so.2"));
    } else {
      assert.equal(body[i], originalLines[i], `line ${i} must be byte-identical`);
    }
  }
  assert.ok(result.optimizedText.includes("# header comment"));
  assert.ok(result.optimizedText.includes("# a comment between entries"));
});

test("optimizer: two dead libs in an included file are both KEPT", () => {
  // Same guard as the single-lib include test, with two dead libs in
  // the include — both must be refused, not just the first.
  const mainText =
    "include sub.build\n" +
    "/proc/boot/libc.so.6 = libc.so.6\n" +
    "/proc/boot/ksh = ksh\n";
  const subText =
    "/proc/boot/libz.so.2 = libz.so.2\n" +
    "/proc/boot/libjson.so.1 = libjson.so.1\n";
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
  assert.equal(diff.rows.filter((r) => r.verdict === "dead").length, 2);
  const result = optimizeBuildfile(build, mainText, diff, { imageBytes: IMAGE_BYTES });
  assert.equal(result.removed.length, 0);
  assert.equal(result.kept.length, 2);
  assert.ok(result.kept.every((k) => k.reason.includes("included file sub.build")));
  // No removed LINE for either lib (the header text itself mentions
  // '# IMAGELENS-REMOVE:' as documentation — that is not a removal).
  assert.ok(!result.optimizedText.includes("IMAGELENS-REMOVE: /proc/boot/libz.so.2"));
  assert.ok(!result.optimizedText.includes("IMAGELENS-REMOVE: /proc/boot/libjson.so.1"));
});

test("optimizer: --image-bytes changes only the percentage, not the bytes", () => {
  const { text, build, diff } = loadGate0();
  const a = optimizeBuildfile(build, text, diff, { imageBytes: IMAGE_BYTES });
  const b = optimizeBuildfile(build, text, diff, { imageBytes: IMAGE_BYTES * 2 });
  assert.equal(a.savingsBytes, b.savingsBytes);
  assert.equal(a.removed.length, b.removed.length);
  assert.ok(Math.abs(b.savingsPct - a.savingsPct / 2) < 0.01);
  assert.ok(Math.abs(a.savingsPct - 12.24) < 0.01);
});

test("optimizer: --ifs cross-check matches all removed files + uses the IFS size", () => {
  // Synthetic IFS table holding every gate0-like file (by basename under
  // proc/boot/) — the stored sizes are fixture values, only the names
  // matter for the cross-check.
  const ifs = parseIfs(
    buildSyntheticIfs([
      ...DEAD_WEIGHT.map((n) => ({ kind: "file" as const, path: `proc/boot/${n}`, data: Buffer.alloc(100) })),
      { kind: "file" as const, path: "proc/boot/libc.so.6", data: Buffer.alloc(100) },
      { kind: "file" as const, path: "proc/boot/ksh", data: Buffer.alloc(100) },
    ]),
  );
  const { text, build, diff } = loadGate0();
  const result = optimizeBuildfile(build, text, diff, { ifs });
  assert.equal(result.ifsCheck?.matched.length, 12, "all 12 removed files found in the IFS table");
  assert.deepEqual(result.ifsCheck?.missingInIfs, []);
  assert.equal(result.ifsCheck?.imageSize, ifs.totalFileSize);
  assert.ok(Math.abs(result.savingsPct - (1328544 / ifs.totalFileSize) * 100) < 0.01);
  assert.ok(result.rebuildCommand.startsWith("mkifs "));
  assert.ok(result.optimizedText.includes("IFS cross-check: 12/12 removed files found"));
});

test("optimizer: --ifs flags a removed file missing from the IFS table", () => {
  const ifs = parseIfs(
    buildSyntheticIfs(
      DEAD_WEIGHT.filter((n) => n !== "libz.so.2").map((n) => ({
        kind: "file" as const,
        path: `proc/boot/${n}`,
        data: Buffer.alloc(100),
      })),
    ),
  );
  const { text, build, diff } = loadGate0();
  const result = optimizeBuildfile(build, text, diff, { ifs });
  assert.equal(result.ifsCheck?.matched.length, 11);
  assert.deepEqual(result.ifsCheck?.missingInIfs, ["/proc/boot/libz.so.2"]);
  assert.ok(
    result.warnings.some((w) => w.includes("libz.so.2") && w.includes("NOT in the IFS table")),
  );
  // The saving still counts the file (the .build is the recipe) — but the
  // warning makes the disagreement visible instead of silent.
  assert.equal(result.savingsBytes, 1328544);
});

test("optimizer: --ifs SONAME fallback matches a versioned stored name", () => {
  // mkifs stores a library under its SONAME: .build target libjson.so.1
  // is stored as libjson.so.1.2 in this fixture, and plain .build target
  // fs-qtd.so is stored as fs-qtd.so.1.0. The cross-check must still
  // find both (match: "soname"), not report them missing.
  const ifs = parseIfs(
    buildSyntheticIfs([
      ...DEAD_WEIGHT.filter((n) => n !== "libjson.so.1" && n !== "fs-qtd.so").map((n) => ({
        kind: "file" as const,
        path: `proc/boot/${n}`,
        data: Buffer.alloc(100),
      })),
      { kind: "file" as const, path: "proc/boot/libjson.so.1.2", data: Buffer.alloc(100) },
      { kind: "file" as const, path: "proc/boot/fs-qtd.so.1.0", data: Buffer.alloc(100) },
    ]),
  );
  const { text, build, diff } = loadGate0();
  const result = optimizeBuildfile(build, text, diff, { ifs });
  assert.equal(result.ifsCheck?.matched.length, 12);
  assert.deepEqual(result.ifsCheck?.missingInIfs, []);
  const json = result.ifsCheck!.matched.find((m) => m.path === "/proc/boot/libjson.so.1")!;
  assert.equal(json.match, "soname");
  assert.equal(json.ifsPath, "proc/boot/libjson.so.1.2");
  const qtd = result.ifsCheck!.matched.find((m) => m.path === "/proc/boot/fs-qtd.so")!;
  assert.equal(qtd.match, "soname", "plain .build name vs versioned IFS name");
  assert.equal(qtd.ifsPath, "proc/boot/fs-qtd.so.1.0");
  assert.equal(
    result.ifsCheck!.matched.filter((m) => m.match === "exact").length,
    10,
  );
});

test("optimizer: explicit --image-bytes wins over --ifs size (with warning)", () => {
  const ifs = parseIfs(
    buildSyntheticIfs([
      ...DEAD_WEIGHT.map((n) => ({ kind: "file" as const, path: `proc/boot/${n}`, data: Buffer.alloc(100) })),
    ]),
  );
  const { text, build, diff } = loadGate0();
  const result = optimizeBuildfile(build, text, diff, { ifs, imageBytes: IMAGE_BYTES });
  assert.ok(Math.abs(result.savingsPct - 12.24) < 0.01, "explicit --image-bytes is the denominator");
  assert.ok(result.warnings.some((w) => w.includes("disagrees with the IFS file size")));
  assert.equal(result.ifsCheck?.matched.length, 12, "cross-check still runs");
});

// --- A8 closure guard (10 Dec 2026): a dead lib DT_NEEDED by ANY
// image file — live or cold — is kept, and a library on the explicit
// protected list (runtime/dlopen load) is kept too. ------------------

/** Minimal image: live libc, dead libvictim (needed by cold coldapp),
 * dead liborphan (needed by nobody), cold PIE coldapp. Only libc is
 * mapped in the snapshot. */
function loadClosureFixture() {
  const text =
    "/proc/boot/libc.so.6 = libc.so.6\n" +
    "/proc/boot/libvictim.so.1 = libvictim.so.1\n" +
    "/proc/boot/liborphan.so.1 = liborphan.so.1\n" +
    "/proc/boot/coldapp = coldapp\n";
  const build = parseBuildFile(text, "closure.build");
  const bufs = new Map([
    ["/proc/boot/libc.so.6", buildSyntheticElf([], "libc.so.6")],
    ["/proc/boot/libvictim.so.1", buildSyntheticElf(["libc.so.6"], "libvictim.so.1")],
    ["/proc/boot/liborphan.so.1", buildSyntheticElf(["libc.so.6"], "liborphan.so.1")],
    // PIE executable (ET_DYN, no SONAME, no .so name) that needs the victim.
    ["/proc/boot/coldapp", buildSyntheticElf(["libvictim.so.1", "libc.so.6"])],
  ]);
  const elfByPath = new Map(
    [...bufs.entries()].map(([p, b]) => [p, parseElf(b)] as const),
  );
  const sizes = new Map([...bufs.entries()].map(([p, b]) => [p, b.length] as const));
  const analysis = analyzeImage({ build, elfByPath, sizes });
  const runtime: RuntimeSnapshot = {
    schemaVersion: 1,
    generator: "closure-fixture",
    target: "test",
    generatedUnix: 0,
    generatedIso: "2026-12-10T00:00:00.000Z",
    synthetic: true,
    processes: [
      {
        pid: 1,
        parent: 0,
        exe: "/proc/boot/libc.so.6",
        threads: 1,
        privateMemBytes: 0,
        startTimeNs: 0,
        maps: [
          { vaddr: 0x1000, size: 4096, flags: 0x20, object: "/proc/boot/libc.so.6" },
        ],
      },
    ],
  };
  const diff = diffStaticVsRuntime(analysis, "closure.build", runtime, {
    imageBytes: IMAGE_BYTES,
  });
  return { text, build, analysis, diff, bufs };
}

test("optimizer: dead lib DT_NEEDED by a COLD binary is KEPT (closure guard)", () => {
  // libvictim.so.1 is dead in the snapshot, but cold binary `coldapp`
  // DT_NEEDEDs it. The old policy removed it (with a disclosure); the
  // A8 fix keeps it — a cold binary may run later and break without
  // its library (Gate 1: libslog2parse.so.1 / bin/slog2info).
  const { text, build, diff, bufs } = loadClosureFixture();
  assert.equal(diff.rows.find((r) => r.name === "libvictim.so.1")!.verdict, "dead");
  assert.equal(diff.rows.find((r) => r.name === "libvictim.so.1")!.removable, true);
  assert.equal(diff.rows.find((r) => r.name === "coldapp")!.verdict, "cold");
  // The Diff exposes the reverse index the guard reads.
  assert.deepEqual(diff.neededBy["libvictim.so.1"], ["/proc/boot/coldapp"]);
  assert.deepEqual(diff.neededBy["liborphan.so.1"] ?? [], []);

  const result = optimizeBuildfile(build, text, diff, { imageBytes: IMAGE_BYTES });
  assert.deepEqual(
    result.removed.map((r) => r.path),
    ["/proc/boot/liborphan.so.1"],
    "only the lib with no needer at all is removed",
  );
  assert.equal(result.savingsBytes, bufs.get("/proc/boot/liborphan.so.1")!.length);
  const keptVictim = result.kept.find((k) => k.path === "/proc/boot/libvictim.so.1");
  assert.ok(keptVictim, "libvictim must be kept");
  assert.ok(keptVictim!.reason.includes("DT_NEEDED"), keptVictim!.reason);
  assert.ok(keptVictim!.reason.includes("coldapp"), keptVictim!.reason);
  assert.ok(
    !result.optimizedText.includes("IMAGELENS-REMOVE: /proc/boot/libvictim.so.1"),
    "victim line must not be commented out",
  );
});

test("optimizer: protected library is KEPT even with no static needer", () => {
  // liborphan.so.1 has no DT_NEEDED edge at all — the closure guard
  // alone would let it go. The protected list (runtime loads with no
  // static needer — e.g. Gate 1 libjail.so.1, whose 11-lib re-boot log
  // prints ldd:FATAL during Networking startup) keeps it.
  const { text, build, diff } = loadClosureFixture();
  const result = optimizeBuildfile(build, text, diff, {
    imageBytes: IMAGE_BYTES,
    protectedLibraries: ["liborphan.so.1"],
  });
  assert.deepEqual(result.removed, [], "nothing is removed when the only candidate is protected");
  const kept = result.kept.find((k) => k.path === "/proc/boot/liborphan.so.1");
  assert.ok(kept, "liborphan must be kept");
  assert.ok(kept!.reason.includes("protected"), kept!.reason);
  // The closure-kept victim is still kept, by the closure reason.
  const victim = result.kept.find((k) => k.path === "/proc/boot/libvictim.so.1");
  assert.ok(victim && victim.reason.includes("DT_NEEDED"), victim?.reason);
});

test("optimizer: protected match works by basename, not full path", () => {
  const { text, build, diff } = loadClosureFixture();
  const result = optimizeBuildfile(build, text, diff, {
    imageBytes: IMAGE_BYTES,
    protectedLibraries: ["/proc/boot/liborphan.so.1"],
  });
  assert.deepEqual(result.removed, []);
  assert.ok(result.kept.some((k) => k.path === "/proc/boot/liborphan.so.1"));
});

// --- Rule 1d automatic runtime-load guard (10 Dec 2026): the same
// keep as --protect, but derived from machine evidence (boot-log
// ldd:FATAL / disk-ELF reference) instead of typed by hand. ---------

test("optimizer: auto-detected runtime load is KEPT without --protect", () => {
  // liborphan.so.1 has no static needer: without the guard it is
  // removed (see the closure-guard test above). With autoProtected
  // evidence it is kept, and the kept reason cites the evidence.
  const { text, build, diff } = loadClosureFixture();
  const result = optimizeBuildfile(build, text, diff, {
    imageBytes: IMAGE_BYTES,
    autoProtected: [
      {
        library: "liborphan.so.1",
        evidence: "boot log qemu-opt.log:18: ldd:FATAL: Could not load library liborphan.so.1",
      },
    ],
  });
  assert.deepEqual(result.removed, [], "nothing is removed: victim by closure, orphan by guard");
  const kept = result.kept.find((k) => k.path === "/proc/boot/liborphan.so.1");
  assert.ok(kept, "liborphan must be kept by the guard");
  assert.ok(kept!.reason.includes("auto-detected runtime load"), kept!.reason);
  assert.ok(kept!.reason.includes("qemu-opt.log:18"), kept!.reason);
  assert.deepEqual(result.autoProtected, [
    {
      path: "/proc/boot/liborphan.so.1",
      evidence: "boot log qemu-opt.log:18: ldd:FATAL: Could not load library liborphan.so.1",
    },
  ]);
  assert.ok(
    !result.optimizedText.includes("IMAGELENS-REMOVE: /proc/boot/liborphan.so.1"),
    "orphan line must not be commented out",
  );
  // The closure-kept victim is still kept, by the closure reason —
  // the guard does not disturb Rule 1b.
  const victim = result.kept.find((k) => k.path === "/proc/boot/libvictim.so.1");
  assert.ok(victim && victim.reason.includes("DT_NEEDED"), victim?.reason);
});

test("optimizer: autoProtected match works by basename, not full path", () => {
  const { text, build, diff } = loadClosureFixture();
  const result = optimizeBuildfile(build, text, diff, {
    imageBytes: IMAGE_BYTES,
    autoProtected: [{ library: "/proc/boot/liborphan.so.1", evidence: "boot log test.log:1: ldd:FATAL: Could not load library liborphan.so.1" }],
  });
  assert.deepEqual(result.removed, []);
  assert.ok(result.kept.some((k) => k.path === "/proc/boot/liborphan.so.1"));
});
