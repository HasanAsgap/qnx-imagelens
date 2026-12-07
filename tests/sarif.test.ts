import { test } from "node:test";
import * as assert from "node:assert/strict";
import { parseBuildFile } from "../src/parser/buildFile";
import { analyzeImage } from "../src/analyzer";
import { analysisToSarif, diffToSarif } from "../src/sarif";
import { loadGate0, DEAD_WEIGHT, COLD_BINARIES, MAPPED_NOT_IN_IMAGE } from "./helpers";

interface SarifDoc {
  $schema: string;
  version: string;
  runs: {
    tool: { driver: { name: string; version: string; rules: { id: string }[] } };
    results: {
      ruleId: string;
      level: string;
      message: { text: string };
      locations: { physicalLocation: { artifactLocation: { uri: string }; region?: { startLine: number } } }[];
    }[];
    properties: Record<string, unknown>;
  }[];
}

function asDoc(v: object): SarifDoc {
  return v as unknown as SarifDoc;
}

test("sarif: analyze reports a missing library as IMAGELENS001 error on the needing file's line", () => {
  const build = parseBuildFile(
    "[data=copy]\nlibc.so.3\nlibm.so.2\n/bin/app = /bin/app\n",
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
  const sizes = new Map([["libc.so.3", 1000], ["libm.so.2", 500], ["/bin/app", 200]]);
  const analysis = analyzeImage({ build, elfByPath, sizes });
  const doc = asDoc(analysisToSarif(analysis, build, "t.build"));
  assert.equal(doc.$schema, "https://json.schemastore.org/sarif-2.1.0.json");
  assert.equal(doc.version, "2.1.0");
  assert.equal(doc.runs.length, 1);
  assert.equal(doc.runs[0].tool.driver.name, "ImageLens");
  const ruleIds = doc.runs[0].tool.driver.rules.map((r) => r.id).sort();
  assert.deepEqual(ruleIds, [
    "IMAGELENS001",
    "IMAGELENS002",
    "IMAGELENS101",
    "IMAGELENS102",
    "IMAGELENS103",
    "IMAGELENS104",
    "IMAGELENS105",
  ]);
  const results = doc.runs[0].results;
  assert.equal(results.length, 1);
  assert.equal(results[0].ruleId, "IMAGELENS001");
  assert.equal(results[0].level, "error");
  assert.ok(results[0].message.text.includes("libghost.so.9"));
  assert.ok(results[0].message.text.includes("/bin/app"));
  // /bin/app is on line 4 of the .build source — the finding points there.
  assert.equal(results[0].locations[0].physicalLocation.artifactLocation.uri, "t.build");
  assert.equal(results[0].locations[0].physicalLocation.region?.startLine, 4);
});

test("sarif: .build parse warnings become IMAGELENS002 with the exact source line", () => {
  const build = parseBuildFile("[data=copy]\n[foo=bar]\nlibc.so.3\n", "w.build");
  assert.ok(build.warnings.length >= 1, "expected an unknown-attribute warning");
  const analysis = analyzeImage({ build, elfByPath: new Map(), sizes: new Map() });
  const doc = asDoc(analysisToSarif(analysis, build, "w.build"));
  const warned = doc.runs[0].results.filter((r) => r.ruleId === "IMAGELENS002");
  assert.equal(warned.length, build.warnings.length);
  assert.equal(warned[0].level, "warning");
  // The [foo=bar] attribute list is on line 2.
  assert.equal(warned[0].locations[0].physicalLocation.region?.startLine, 2);
});

test("sarif: Gate 0 diff reports every dead file as IMAGELENS101 with real lines", () => {
  const { build, diff } = loadGate0();
  const doc = asDoc(diffToSarif(diff, build, "gate0-like.build"));
  const byRule = (id: string) => doc.runs[0].results.filter((r) => r.ruleId === id);
  const dead = byRule("IMAGELENS101");
  assert.equal(dead.length, DEAD_WEIGHT.length);
  assert.ok(dead.every((r) => r.level === "warning"));
  assert.ok(dead.every((r) => r.message.text.includes("bytes")));
  // Every dead finding points at a real .build source line (no fabricated lines).
  assert.ok(
    dead.every((r) => (r.locations[0].physicalLocation.region?.startLine ?? 0) >= 1),
    "every dead finding must carry a real source line",
  );
  const cold = byRule("IMAGELENS105");
  assert.equal(cold.length, COLD_BINARIES.length);
  assert.ok(cold.every((r) => r.level === "note"));
  const mapped = byRule("IMAGELENS104");
  assert.equal(mapped.length, MAPPED_NOT_IN_IMAGE.length);
  assert.ok(mapped.every((r) => r.level === "note"));
  // The clean Gate 0 fixture has no error-level findings at all.
  assert.equal(doc.runs[0].results.filter((r) => r.level === "error").length, 0);
  // Run properties carry the headline numbers for CI dashboards.
  const props = doc.runs[0].properties;
  assert.equal(props.deadWeightBytes, 1328544);
  assert.ok(Math.abs((props.savingsPct as number) - 12.24) < 0.01);
  assert.equal(props.deadFiles, DEAD_WEIGHT.length);
  assert.equal(props.removableFiles, DEAD_WEIGHT.length);
});
