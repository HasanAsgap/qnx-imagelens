import { test } from "node:test";
import * as assert from "node:assert/strict";
import { parseBuildFile } from "../src/parser/buildFile";
import { parseElf } from "../src/parser/elf";
import { analyzeImage } from "../src/analyzer";
import { buildSyntheticElf } from "./helpers";

test("analyzer: dependency graph, closure sizes, missing library flagged", () => {
  const build = parseBuildFile(
    "[data=copy]\n" +
      "libc.so.3\n" +
      "libm.so.2\n" +
      "/bin/app = /bin/app\n",
    "t.build",
  );
  const elfByPath = new Map([
    ["libc.so.3", { needed: [], type: 3, machine: 62, is64Bit: true, isLittleEndian: true }],
    ["libm.so.2", { needed: ["libc.so.3"], type: 3, machine: 62, is64Bit: true, isLittleEndian: true }],
    [
      "/bin/app",
      {
        needed: ["libc.so.3", "libm.so.2", "libghost.so.9"],
        type: 2,
        machine: 62,
        is64Bit: true,
        isLittleEndian: true,
      },
    ],
  ]);
  const sizes = new Map([
    ["libc.so.3", 1000],
    ["libm.so.2", 500],
    ["/bin/app", 200],
  ]);
  const a = analyzeImage({ build, elfByPath, sizes });
  assert.equal(a.fileCount, 3);
  assert.equal(a.totalSize, 1700);
  assert.deepEqual(
    a.edges.map((e) => `${e.from}->${e.to}`).sort(),
    ["/bin/app->libc.so.3", "/bin/app->libm.so.2", "libm.so.2->libc.so.3"].sort(),
  );
  // /bin/app closure = 200 + 500 + 1000 = 1700 (libc counted once).
  assert.equal(a.nodes.find((n) => n.path === "/bin/app")!.closureSize, 1700);
  assert.equal(a.nodes.find((n) => n.path === "libm.so.2")!.closureSize, 1500);
  // The classic QNX packaging bug: a DT_NEEDED with no file in the image.
  assert.deepEqual(a.missingLibraries, [{ neededBy: "/bin/app", library: "libghost.so.9" }]);
});

test("analyzer: real synthetic ELF binaries drive the graph end to end", () => {
  const build = parseBuildFile("[data=copy]\nlibc.so.3\nlibm.so.2\n/bin/app\n", "t.build");
  const elfByPath = new Map([
    ["libc.so.3", parseElf(buildSyntheticElf([]))],
    ["libm.so.2", parseElf(buildSyntheticElf(["libc.so.3"]))],
    ["/bin/app", parseElf(buildSyntheticElf(["libc.so.3", "libm.so.2"]))],
  ]);
  const a = analyzeImage({ build, elfByPath });
  assert.equal(a.missingLibraries.length, 0);
  assert.equal(a.edges.length, 3);
});
