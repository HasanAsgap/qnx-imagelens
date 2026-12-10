/**
 * net-mmio web-data integrity (A21, 11 Dec 2026).
 *
 * The workbench's FOURTH pill ships the REAL A19/A20 networked + storage
 * measurements as bundled JSON (web/src/data/net-mmio-*.json), generated
 * from the committed evidence (docs/evidence/aarch64-net-mmio/) with the
 * committed CLI — the CLI re-run reproduces the diff byte-for-byte
 * (13 dead, 1,567,768 bytes; opt re-diff 5 latent only = 0 DEAD-SAFE).
 * These tests pin the headline numbers so a bad edit to the data files
 * fails loudly instead of silently showing wrong numbers to a judge.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

const dataDir = path.join(__dirname, "..", "..", "web", "src", "data");
const evDir = path.join(__dirname, "..", "..", "docs", "evidence", "aarch64-net-mmio");

function readJson<T>(dir: string, name: string): T {
  return JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) as T;
}

interface AnalysisJson {
  nodes: { name: string; path: string; size: number }[];
  edges: { from: string; to: string }[];
  missingLibraries: unknown[];
  totalSize: number;
  fileCount: number;
}

interface DatasetJson {
  id: string;
  label: string;
  isNetMmioReal: boolean;
  buildFilePath: string;
  parsed: { entries: unknown[]; warnings: unknown[] };
  analysisBuildOnly: AnalysisJson;
  analysisWithElfs: AnalysisJson;
}

interface DiffJson {
  image: { bytes: number; fileCount: number; totalUncompressedBytes: number };
  snapshot: { processes: number; maps: number; distinctObjects: number; errors: number };
  deadRows: { name: string; path: string; size: number; verdict: string }[];
  savings: { bytesUncompressed: number; pctOfIfs: number };
  safe: { count: number; bytesUncompressed: number; pctOfIfs: number };
  latent: { count: number; bytesUncompressed: number };
  optimized: {
    ifsBytes: number;
    deltaCompressedBytes: number;
    pctSavedCompressed: number;
    rebootDead: number;
    rebootDeadNames: string[];
    rebootErrors: number;
    rebootMaps: number;
    rebootMissingLibraryAnomalies: number;
    rebootProcesses: number;
  };
  network: {
    interface: string;
    ether: string;
    address: string;
    pingTarget: string;
    pingTransmitted: number;
    pingReceived: number;
    pingLossPct: number;
  };
  storage: {
    controlDefaultMountExit: number;
    mountRwSyncOptExit: number;
    writeSyncOptExit: number;
    remountExit: number;
    readbackExit: number;
    readbackContent: string;
  };
  startup: { neonFree: boolean; neonUsesInBoardO: number };
  disclosure: string;
}

interface EvidenceDiffJson {
  processes: number;
  errors: number;
  so_in_image: number;
  live: { lib: string; bytes: number }[];
  dead_safe: { lib: string; bytes: number }[];
  dead_latent: { lib: string; bytes: number }[];
  live_bytes: number;
  dead_safe_bytes: number;
  dead_latent_bytes: number;
}

const dataset = readJson<DatasetJson>(dataDir, "net-mmio-analysis.json");
const diff = readJson<DiffJson>(dataDir, "net-mmio-diff.json");
const evFull = readJson<EvidenceDiffJson>(evDir, "diff-full-a20.json");
const evOpt = readJson<EvidenceDiffJson>(evDir, "diff-opt-a20.json");

test("net-mmio dataset is the 4th real pill, from the real CLI analyze", () => {
  assert.equal(dataset.id, "net-mmio-real");
  assert.equal(dataset.isNetMmioReal, true);
  assert.equal(dataset.label, "aarch64 net-mmio — networked + storage (A19/A20)");
  assert.equal(dataset.buildFilePath, "aarch64/net/net9-mmio.build");
  // Fresh CLI analyze --elf-dir: 74 files, 22,934,776 B, 152 DT_NEEDED edges, 0 missing.
  assert.equal(dataset.analysisWithElfs.fileCount, 74);
  assert.equal(dataset.analysisWithElfs.totalSize, 22934776);
  assert.equal(dataset.analysisWithElfs.edges.length, 152);
  assert.deepEqual(dataset.analysisWithElfs.missingLibraries, []);
  // Build-only mode: same file count, 0 B (no --elf-dir sizes).
  assert.equal(dataset.analysisBuildOnly.fileCount, 74);
  assert.equal(dataset.analysisBuildOnly.totalSize, 0);
  assert.equal(dataset.parsed.warnings.length, 0);
});

test("net-mmio diff headline numbers match the A20 evidence exactly", () => {
  assert.equal(diff.image.bytes, 18256916);
  assert.equal(diff.image.fileCount, 74);
  assert.equal(diff.image.totalUncompressedBytes, 22934776);
  assert.equal(diff.snapshot.processes, 9);
  assert.equal(diff.snapshot.maps, 519);
  assert.equal(diff.snapshot.distinctObjects, 30);
  assert.equal(diff.snapshot.errors, 0);
  // LIVE 19 / 8,542,904 B; DEAD-SAFE 8 / 803,408 B; DEAD-LATENT 5 / 764,360 B.
  assert.equal(evFull.live.length, 19);
  assert.equal(evFull.live_bytes, 8542904);
  assert.equal(evFull.dead_safe.length, 8);
  assert.equal(evFull.dead_safe_bytes, 803408);
  assert.equal(evFull.dead_latent.length, 5);
  assert.equal(evFull.dead_latent_bytes, 764360);
  assert.equal(evFull.so_in_image, 32);
  assert.equal(diff.deadRows.length, 13);
  assert.equal(diff.savings.bytesUncompressed, 1567768);
  assert.equal(diff.safe.count, 8);
  assert.equal(diff.safe.bytesUncompressed, 803408);
  assert.equal(diff.latent.count, 5);
  assert.equal(diff.latent.bytesUncompressed, 764360);
  // Dead rows sum to the savings; safe + latent = total dead.
  assert.equal(
    diff.deadRows.reduce((s, r) => s + r.size, 0),
    diff.savings.bytesUncompressed,
  );
  assert.equal(
    diff.safe.bytesUncompressed + diff.latent.bytesUncompressed,
    diff.savings.bytesUncompressed,
  );
});

test("net-mmio dead rows are the evidence libs with the CLI node sizes", () => {
  const byName = new Map(dataset.analysisWithElfs.nodes.map((n) => [n.name, n.size]));
  const safeNames = diff.deadRows.filter((r) => r.verdict === "safe").map((r) => r.name);
  const latentNames = diff.deadRows.filter((r) => r.verdict === "latent").map((r) => r.name);
  assert.deepEqual(new Set(safeNames), new Set(evFull.dead_safe.map((r) => r.lib)));
  assert.deepEqual(new Set(latentNames), new Set(evFull.dead_latent.map((r) => r.lib)));
  for (const row of diff.deadRows) {
    assert.equal(byName.get(row.name), row.size, row.name);
  }
  // The storage stack is LIVE and never in the dead rows.
  for (const live of ["fs-qnx6.so", "io-blk.so", "cam-disk.so", "libcam.so.2"]) {
    assert.ok(!diff.deadRows.some((r) => r.name === live), live);
    assert.ok(evFull.live.some((r) => r.lib === live), live);
  }
});

test("net-mmio optimize: IFS 18,256,916 -> 17,583,592 B, re-diff 0 DEAD-SAFE", () => {
  assert.equal(diff.optimized.ifsBytes, 17583592);
  assert.equal(diff.optimized.deltaCompressedBytes, 673324);
  assert.equal(diff.optimized.pctSavedCompressed, 3.69);
  assert.deepEqual(evOpt.dead_safe, []);
  assert.equal(evOpt.dead_safe_bytes, 0);
  assert.equal(diff.optimized.rebootDead, 5);
  assert.deepEqual(
    [...diff.optimized.rebootDeadNames].sort(),
    evOpt.dead_latent.map((r) => r.lib).sort(),
  );
  assert.equal(diff.optimized.rebootProcesses, 9);
  assert.equal(diff.optimized.rebootMaps, 522);
  assert.equal(diff.optimized.rebootErrors, 0);
  assert.equal(diff.optimized.rebootMissingLibraryAnomalies, 0);
});

test("net-mmio network + storage + NEON-free startup proofs", () => {
  assert.equal(diff.network.interface, "vtnet0");
  assert.equal(diff.network.ether, "52:54:00:12:34:56");
  assert.equal(diff.network.address, "10.0.2.15");
  assert.equal(diff.network.pingTarget, "10.0.2.2");
  assert.equal(diff.network.pingTransmitted, 2);
  assert.equal(diff.network.pingReceived, 2);
  assert.equal(diff.network.pingLossPct, 0);
  // A20 storage: control default mount fails (EROFS reproduced), then
  // sync=optional mount / write / remount / readback all exit 0.
  assert.equal(diff.storage.controlDefaultMountExit, 1);
  assert.equal(diff.storage.mountRwSyncOptExit, 0);
  assert.equal(diff.storage.writeSyncOptExit, 0);
  assert.equal(diff.storage.remountExit, 0);
  assert.equal(diff.storage.readbackExit, 0);
  assert.equal(diff.storage.readbackContent, "imagelens-a20-syncopt");
  assert.equal(diff.startup.neonFree, true);
  assert.equal(diff.startup.neonUsesInBoardO, 0);
  // Honest scope: the MMIO-only trade-off and the still-dead pci-server
  // are disclosed, not hidden.
  assert.match(diff.disclosure, /MMIO-only/);
  assert.match(diff.disclosure, /pci-server is still dead/);
});
