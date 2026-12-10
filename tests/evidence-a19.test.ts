/**
 * evidence-a19.test.ts — A19 Rank 5 (aarch64 networked e2e via MMIO).
 *
 * Pins the measured numbers of the aarch64-net-mmio evidence
 * (docs/evidence/aarch64-net-mmio/) so a bad edit to the diff JSONs,
 * boot logs, or README fails loudly instead of silently showing wrong
 * numbers to a judge. The .ifs binaries themselves are NOT committed
 * (build outputs — see aarch64/net/README.md), so the IFS sizes are
 * pinned from the evidence README table, which is itself checked
 * against the diff/log evidence here.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

const evDir = path.join(
  __dirname,
  "..",
  "..",
  "docs",
  "evidence",
  "aarch64-net-mmio",
);

interface DiffJson {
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

function readDiff(name: string): DiffJson {
  return JSON.parse(
    fs.readFileSync(path.join(evDir, name), "utf8"),
  ) as DiffJson;
}

function readLog(name: string): string {
  return fs.readFileSync(path.join(evDir, name), "utf8");
}

test("evidence-a19: full-image diff counts sum to so_in_image", () => {
  const d = readDiff("diff-net-mmio.json");
  assert.equal(d.processes, 9);
  assert.equal(d.errors, 0);
  assert.equal(d.so_in_image, 32);
  assert.equal(d.live.length, 19);
  assert.equal(d.dead_safe.length, 8);
  assert.equal(d.dead_latent.length, 5);
  assert.equal(
    d.live.length + d.dead_safe.length + d.dead_latent.length,
    d.so_in_image,
  );
  assert.equal(d.live_bytes, 8542904);
  assert.equal(d.dead_safe_bytes, 803408);
  assert.equal(d.dead_latent_bytes, 764360);
  assert.equal(
    d.live.reduce((s, x) => s + x.bytes, 0),
    d.live_bytes,
  );
  assert.equal(
    d.dead_safe.reduce((s, x) => s + x.bytes, 0),
    d.dead_safe_bytes,
  );
  assert.equal(
    d.dead_latent.reduce((s, x) => s + x.bytes, 0),
    d.dead_latent_bytes,
  );
});

test("evidence-a19: optimized re-diff has 0 DEAD-SAFE, same LIVE set", () => {
  const full = readDiff("diff-net-mmio.json");
  const opt = readDiff("diff-net-mmio-opt.json");
  assert.equal(opt.processes, 9);
  assert.equal(opt.errors, 0);
  assert.equal(opt.so_in_image, 24);
  assert.equal(opt.live.length, 19);
  assert.equal(opt.dead_safe.length, 0);
  assert.equal(opt.dead_safe_bytes, 0);
  assert.equal(opt.dead_latent.length, 5);
  assert.equal(
    opt.live.length + opt.dead_safe.length + opt.dead_latent.length,
    opt.so_in_image,
  );
  assert.deepEqual(
    opt.live.map((x) => x.lib),
    full.live.map((x) => x.lib),
  );
  assert.equal(opt.live_bytes, full.live_bytes);
  assert.deepEqual(
    opt.dead_latent.map((x) => x.lib),
    full.dead_latent.map((x) => x.lib),
  );
});

test("evidence-a19: optimized IFS is smaller than stock by the recorded amount", () => {
  const readme = fs.readFileSync(path.join(evDir, "README.md"), "utf8");
  const m = readme.match(
    /\| IFS \(`net9-mmio\.ifs` \/ `net9-mmio-opt\.ifs`\) \| ([\d,]+) B \| \*\*([\d,]+) B \(−([\d,]+) B, −([\d.]+)%\)\*\*/,
  );
  assert.ok(m, "IFS size row not found in evidence README");
  const full = Number(m[1].replace(/,/g, ""));
  const opt = Number(m[2].replace(/,/g, ""));
  const saved = Number(m[3].replace(/,/g, ""));
  const pct = Number(m[4]);
  assert.equal(full, 18254432);
  assert.equal(opt, 17581256);
  assert.ok(opt < full);
  assert.equal(full - opt, saved);
  assert.equal(saved, 673176);
  assert.ok(Math.abs((saved / full) * 100 - pct) < 0.01);
  assert.ok(Math.abs(pct - 3.69) < 0.01);
});

test("evidence-a19: full-image boot brings up vtnet0 and ping 2/2", () => {
  const log = readLog("boot-net-mmio.log");
  assert.match(log, /vtnet0: <VirtIO Networking Adapter>/);
  assert.match(log, /ether 52:54:00:12:34:56/);
  assert.match(log, /IFCONFIG-PCI-EXIT:0/);
  assert.match(log, /2 packets transmitted, 2 packets received, 0\.0% packet loss/);
  assert.match(log, /PING-PCI-EXIT:0/);
  assert.match(log, /FDT-PROBE fdt_asinfo done/);
});

test("evidence-a19: optimized-image re-boot brings up vtnet0 and ping 2/2", () => {
  const log = readLog("boot-net-mmio-opt.log");
  assert.match(log, /vtnet0: <VirtIO Networking Adapter>/);
  assert.match(log, /ether 52:54:00:12:34:56/);
  assert.match(log, /IFCONFIG-PCI-EXIT:0/);
  assert.match(log, /2 packets transmitted, 2 packets received, 0\.0% packet loss/);
  assert.match(log, /PING-PCI-EXIT:0/);
});
