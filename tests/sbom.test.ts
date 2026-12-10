/**
 * sbom.test.ts — tests for the CycloneDX SBOM diff export
 * (Rank 6a, A16, src/sbom.ts).
 *
 * The SBOM is checked structurally (CycloneDX 1.6 shape: bomFormat,
 * specVersion, serialNumber URN, tools, one component per library)
 * and semantically (removed libraries are scope "excluded", kept
 * ones "required", hashes appear only when supplied, versions are
 * never invented).
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { diffToCycloneDx, CYCLONEDX_SPEC_VERSION } from "../src/sbom";
import { loadGate0, DEAD_WEIGHT } from "./helpers";
import type { DiffResult } from "../src/diff/types";

interface CycloneDoc {
  bomFormat: string;
  specVersion: string;
  serialNumber: string;
  version: number;
  metadata: {
    timestamp: string;
    tools: { vendor: string; name: string; version: string }[];
    component: { type: string; "bom-ref": string; name: string };
    properties: { name: string; value: string }[];
  };
  components: {
    type: string;
    "bom-ref": string;
    name: string;
    scope: string;
    version?: string;
    hashes?: { alg: string; content: string }[];
    properties: { name: string; value: string }[];
  }[];
  properties: { name: string; value: string }[];
}

function asDoc(v: object): CycloneDoc {
  return v as unknown as CycloneDoc;
}

function prop(
  c: CycloneDoc["components"][number],
  name: string,
): string | undefined {
  return c.properties.find((p) => p.name === name)?.value;
}

test("sbom: Gate 0 diff emits a valid CycloneDX 1.6 document", () => {
  const { diff } = loadGate0();
  const doc = asDoc(diffToCycloneDx(diff, "gate0-like.build"));
  assert.equal(doc.bomFormat, "CycloneDX");
  assert.equal(doc.specVersion, "1.6");
  assert.equal(doc.specVersion, CYCLONEDX_SPEC_VERSION);
  assert.equal(doc.version, 1);
  assert.match(doc.serialNumber, /^urn:uuid:[0-9a-f-]{36}$/);
  assert.ok(!Number.isNaN(Date.parse(doc.metadata.timestamp)), "timestamp parses");
  assert.equal(doc.metadata.tools.length, 1);
  assert.equal(doc.metadata.tools[0].name, "ImageLens");
  assert.equal(doc.metadata.tools[0].version, "0.1.0");
  assert.equal(doc.metadata.component.type, "application");
  assert.equal(doc.metadata.component.name, "gate0-like.build");
  // Headline numbers travel as bom-level properties.
  const metaProps = new Map(doc.metadata.properties.map((p) => [p.name, p.value]));
  assert.equal(metaProps.get("imagelens:dead-weight-bytes"), "1328544");
  assert.equal(metaProps.get("imagelens:removed-libraries"), "12");
  assert.equal(metaProps.get("imagelens:snapshot-processes"), "19");
});

test("sbom: every dead library is excluded, every loaded library required", () => {
  const { diff } = loadGate0();
  const doc = asDoc(diffToCycloneDx(diff, "gate0-like.build"));
  const excluded = doc.components.filter((c) => c.scope === "excluded");
  const required = doc.components.filter((c) => c.scope === "required");
  assert.equal(excluded.length, DEAD_WEIGHT.length);
  assert.deepEqual(
    excluded.map((c) => c.name).sort(),
    [...DEAD_WEIGHT].sort(),
  );
  assert.ok(required.length > 0, "loaded libraries are kept components");
  assert.ok(
    required.some((c) => c.name === "libc.so.6"),
    "loaded libc is a required component",
  );
  for (const c of doc.components) {
    assert.equal(c.type, "library");
    assert.ok(c["bom-ref"].length > 0);
    assert.ok(c.name.length > 0);
    assert.equal(c.version, undefined, "versions are never invented");
    assert.equal(prop(c, "imagelens:verdict"), c.scope === "excluded" ? "dead" : "loaded");
    assert.equal(
      prop(c, "imagelens:status"),
      c.scope === "excluded" ? "removed" : "kept",
    );
    assert.ok(Number(prop(c, "imagelens:size-bytes")!) > 0, "size property present");
  }
  // Excluded sizes sum to the diff saving.
  const sum = excluded.reduce((s, c) => s + Number(prop(c, "imagelens:size-bytes")!), 0);
  assert.equal(sum, 1328544);
});

test("sbom: hashes appear only for libraries the caller hashed", () => {
  const { diff } = loadGate0();
  const hashes = new Map([["libjail.so.1", "a".repeat(64)]]);
  const doc = asDoc(diffToCycloneDx(diff, "gate0-like.build", { hashes }));
  const jail = doc.components.find((c) => c.name === "libjail.so.1")!;
  assert.deepEqual(jail.hashes, [{ alg: "SHA-256", content: "a".repeat(64) }]);
  const others = doc.components.filter((c) => c.name !== "libjail.so.1");
  assert.ok(others.every((c) => c.hashes === undefined), "no hash is guessed");
});

test("sbom: a dead-but-not-removable library is required, not excluded", () => {
  const { diff } = loadGate0();
  // Clone the diff and flip one removable row to kept (as the
  // Optimizer's closure guard would): remove it from `removable`.
  const clone = JSON.parse(JSON.stringify(diff)) as DiffResult;
  const victim = clone.rows.find((r) => r.name === "libjail.so.1")!;
  victim.removable = false;
  clone.removable = clone.removable.filter((r) => r.name !== "libjail.so.1");
  const doc = asDoc(diffToCycloneDx(clone, "gate0-like.build"));
  const jail = doc.components.find((c) => c.name === "libjail.so.1")!;
  assert.equal(jail.scope, "required");
  assert.equal(prop(jail, "imagelens:status"), "kept");
  assert.equal(doc.components.filter((c) => c.scope === "excluded").length, 11);
});

test("sbom: optimize removedPaths override beats the diff removable set", () => {
  const { diff } = loadGate0();
  // Optimizer removed 11 of 12 (libjail kept by the transient guard).
  const removedPaths = new Set(
    diff.removable.filter((r) => r.name !== "libjail.so.1").map((r) => r.path),
  );
  const doc = asDoc(
    diffToCycloneDx(diff, "gate0-like.build", {
      removedPaths,
      command: "optimize",
    }),
  );
  assert.equal(doc.components.filter((c) => c.scope === "excluded").length, 11);
  assert.equal(
    doc.components.find((c) => c.name === "libjail.so.1")!.scope,
    "required",
  );
  const metaProps = new Map(doc.metadata.properties.map((p) => [p.name, p.value]));
  assert.equal(metaProps.get("imagelens:command"), "optimize");
});

test("sbom: transient loads are noted at bom level, not as components", () => {
  const { diff } = loadGate0();
  const doc = asDoc(
    diffToCycloneDx(diff, "gate0-like.build", {
      transientLoads: [
        {
          library: "libjail.so.1",
          loader: "ifconfig",
          kind: "needed",
          loaded: true,
          line: 11,
          text: "libs: load_object: attempt load of libjail.so.1",
          source: "libjail-loader-test3.txt",
        },
      ],
    }),
  );
  const note = doc.properties.find((p) => p.name === "imagelens:note")!.value;
  assert.match(note, /Transient LD_DEBUG evidence: 1 load\(s\) observed \(libjail\.so\.1\)/);
  assert.equal(doc.components.filter((c) => c.name === "libjail.so.1").length, 1);
});
