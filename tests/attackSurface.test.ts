import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

import { samplesDir } from "./helpers";

const attackSurface = JSON.parse(
  fs.readFileSync(
    path.join(samplesDir, "synthetic-runtime", "attack-surface.json"),
    "utf8",
  ),
);
const expectedDiff = JSON.parse(
  fs.readFileSync(
    path.join(samplesDir, "synthetic-runtime", "expected-diff.json"),
    "utf8",
  ),
);

test("attack-surface: headline removed total equals the sum of per-lib totals", () => {
  const sum = attackSurface.deadLibs.reduce((s: number, l: any) => s + l.exported.total, 0);
  assert.equal(attackSurface.headline.removedExportedSymbols, 993);
  assert.equal(attackSurface.headline.removedExportedSymbols, sum);
  assert.equal(attackSurface.totals.removed.total, sum);
});

test("attack-surface: per-lib FUNC + OBJECT + NOTYPE + other equals the lib total", () => {
  for (const lib of attackSurface.deadLibs) {
    const e = lib.exported;
    assert.equal(
      e.func + e.object + e.notype + e.other,
      e.total,
      `${lib.name}: parts do not add up to total`,
    );
    assert.ok(e.total > 0, `${lib.name}: no exported symbols counted`);
  }
});

test("attack-surface: dead set matches expected-diff.json exactly", () => {
  const names = attackSurface.deadLibs.map((l: any) => l.name).sort();
  assert.deepEqual(names, [...expectedDiff.deadWeight.paths].sort());
  assert.equal(attackSurface.deadLibs.length, 12);
});

test("attack-surface: removed bytes match the ground-truth dead weight", () => {
  const sum = attackSurface.deadLibs.reduce((s: number, l: any) => s + l.sizeBytes, 0);
  assert.equal(sum, expectedDiff.deadWeight.totalBytes);
  assert.equal(attackSurface.headline.removedBytes, 1328544);
  assert.equal(attackSurface.headline.removedBytesPctOfImage, 12.24);
});

test("attack-surface: every dead-lib size matches the fixture byte-for-byte", () => {
  for (const lib of attackSurface.deadLibs) {
    assert.equal(lib.sizeMatchesFixture, true, `${lib.name}: size != fixture size`);
    assert.equal(lib.fixtureSizeBytes, lib.sizeBytes);
  }
});

test("attack-surface: group totals add up to the removed total", () => {
  const t = attackSurface.totals;
  const groups = t.parsers.total + t.crypto.total + t.security.total + t.general.total;
  assert.equal(groups, t.removed.total);
  assert.equal(t.parsers.total, 272); // fs-dos 108 + fs-qtd 69 + libz 95
  assert.equal(t.crypto.total, 168); // qcrypto-openssl-3 53 + libqcrypto 115
  assert.equal(t.security.total, 41); // libsecpol 24 + libjail 17
});

test("attack-surface: headline percentage is consistent with the denominator", () => {
  const h = attackSurface.headline;
  assert.ok(h.imageExportedSymbols >= h.removedExportedSymbols);
  assert.equal(
    h.removedPctOfImageExported,
    +((h.removedExportedSymbols / h.imageExportedSymbols) * 100).toFixed(1),
  );
  assert.equal(h.imageExportedSymbols, 12734);
  assert.equal(h.removedParserSymbols, 272);
});

test("attack-surface: every dead lib has a role label and a positive count", () => {
  for (const lib of attackSurface.deadLibs) {
    assert.equal(typeof lib.role, "string");
    assert.ok(lib.role.length > 0, `${lib.name}: missing role`);
    assert.ok(lib.exported.func > 0, `${lib.name}: no exported FUNC symbols`);
  }
});

test("attack-surface: synthetic labels are present and honest", () => {
  assert.equal(attackSurface.synthetic, true);
  assert.match(attackSurface.provenance.deadSet, /DESIGNED/);
  assert.match(attackSurface.provenance.symbolCounts, /MEASURED/);
  assert.match(attackSurface.provenance.deadSet, /Gate 1/);
});
