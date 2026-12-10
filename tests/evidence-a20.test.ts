/**
 * evidence-a20.test.ts — A20 Rank 1 (storage RW via sync=optional) +
 * Rank 2 (NEON-free startup via -mgeneral-regs-only).
 *
 * Pins the measured numbers of the A20 aarch64-net-mmio evidence
 * (docs/evidence/aarch64-net-mmio/, files *-a20.*) so a bad edit to the
 * diff JSONs, boot logs, buildfiles, or build scripts fails loudly
 * instead of silently showing wrong numbers to a judge. The .ifs
 * binaries themselves are NOT committed (build outputs — see
 * aarch64/net/README.md), so the IFS sizes are pinned from the
 * evidence README table, which is itself checked against the diff/log
 * evidence here.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

const repoRoot = path.join(__dirname, "..", "..");
const evDir = path.join(repoRoot, "docs", "evidence", "aarch64-net-mmio");
const netDir = path.join(repoRoot, "aarch64", "net");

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

function readRepo(rel: string): string {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

test("evidence-a20: all 5 startup build scripts pass -mgeneral-regs-only", () => {
  const scripts = [
    "aarch64/build-full.sh",
    "aarch64/build-opt.sh",
    "aarch64/startup/build.sh",
    "aarch64/net/build-net9-mmio.sh",
    "aarch64/net/build-net9-mmio-opt.sh",
  ];
  for (const rel of scripts) {
    const src = readRepo(rel);
    assert.ok(
      src.includes("-mgeneral-regs-only"),
      `${rel} must compile the board startup with -mgeneral-regs-only`,
    );
    assert.ok(
      src.includes('"$QCC" -Vgcc_ntoaarch64le -c -ffreestanding'),
      `${rel} must still use the qcc freestanding startup compile`,
    );
  }
});

test("evidence-a20: buildfiles mount storage sync=optional and run a20-test-storage.sh", () => {
  for (const rel of [
    "aarch64/net/net9-mmio.build",
    "aarch64/net/net9-mmio-opt.build",
  ]) {
    const src = readRepo(rel);
    assert.ok(
      src.includes("ksh /proc/boot/a20-test-storage.sh"),
      `${rel} must run a20-test-storage.sh after a16-test9.sh`,
    );
    assert.ok(
      src.includes("[perms=755] a20-test-storage.sh=a20-test-storage.sh"),
      `${rel} must embed a20-test-storage.sh by repo-relative path`,
    );
    assert.ok(
      src.includes("[perms=755] a16-test9.sh=a16-test9.sh"),
      `${rel} must embed a16-test9.sh by repo-relative path`,
    );
    assert.ok(
      !src.includes("/home/hatch/workspace/qnx-imagelens/aarch64/net/"),
      `${rel} must not reference the test scripts by absolute path outside the clone`,
    );
  }
  const script = fs.readFileSync(
    path.join(netDir, "a20-test-storage.sh"),
    "utf8",
  );
  assert.ok(script.includes("sync=optional"), "storage script must mount sync=optional");
  assert.ok(
    script.includes("MOUNT-RW-DEFAULT-EXIT"),
    "storage script must print the default-mount control marker",
  );
  assert.ok(
    script.includes("MOUNT-RW-SYNCOPT-EXIT"),
    "storage script must print the sync=optional mount marker",
  );
  assert.ok(
    script.includes("WRITE-SYNCOPT-EXIT"),
    "storage script must print the write marker",
  );
  assert.ok(
    script.includes("MOUNT-RW-REMOUNT-EXIT"),
    "storage script must print the remount marker",
  );
  assert.ok(
    script.includes("READBACK-EXIT"),
    "storage script must print the readback marker",
  );
  assert.ok(
    script.includes("imagelens-a20-syncopt"),
    "storage script must write the readback canary content",
  );
});

test("evidence-a20: full-image diff counts sum to so_in_image, storage libs LIVE", () => {
  const d = readDiff("diff-full-a20.json");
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
  // The storage workload is live at snapshot time, so the storage
  // libraries must be LIVE — the optimizer must never delete them.
  const liveLibs = d.live.map((x) => x.lib);
  for (const lib of ["fs-qnx6.so", "io-blk.so", "cam-disk.so", "libcam.so.2"]) {
    assert.ok(liveLibs.includes(lib), `${lib} must be LIVE in the A20 full diff`);
  }
  // The DEAD-SAFE set is the same 8 libs as A19 — nothing new removed.
  assert.deepEqual(
    d.dead_safe.map((x) => x.lib).sort(),
    [
      "devs-vtnet_pci.so",
      "fs-dos.so",
      "fs-qtd.so",
      "libjson.so.1",
      "libregex.so.1",
      "libslog2shim.so.1",
      "mods-pci.so",
      "mods-phy.so",
    ].sort(),
  );
});

test("evidence-a20: optimized re-diff has 0 DEAD-SAFE, same LIVE set", () => {
  const full = readDiff("diff-full-a20.json");
  const opt = readDiff("diff-opt-a20.json");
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

test("evidence-a20: IFS savings 673,324 B (3.69%) from the evidence README table", () => {
  const readme = fs.readFileSync(path.join(evDir, "README.md"), "utf8");
  assert.ok(readme.includes("18,256,916"), "evidence README must pin the A20 full IFS size");
  assert.ok(readme.includes("17,583,592"), "evidence README must pin the A20 opt IFS size");
  assert.ok(readme.includes("673,324"), "evidence README must pin the A20 saving in bytes");
  const full = 18256916;
  const opt = 17583592;
  assert.equal(full - opt, 673324);
  assert.ok(
    Math.abs(((full - opt) / full) * 100 - 3.69) < 0.005,
    "A20 saving must be 3.69% of the full IFS",
  );
});

test("evidence-a20: both boot logs show vtnet0 + ping 2/2 and the storage exit markers, PCI still dead", () => {
  for (const name of ["boot-net9-mmio-a20.log", "boot-net9-mmio-opt-a20.log"]) {
    const log = readLog(name);
    assert.ok(
      log.includes("vtnet0: <VirtIO Networking Adapter>"),
      `${name} must show vtnet0`,
    );
    assert.ok(
      log.includes("vtnet0: Ethernet address: 52:54:00:12:34:56"),
      `${name} must show the vtnet0 ether address`,
    );
    assert.ok(
      log.includes("2 packets transmitted, 2 packets received, 0.0% packet loss"),
      `${name} must show ping 2/2, 0% loss`,
    );
    // A20 storage workload: control reproduces EROFS, sync=optional works.
    assert.ok(
      log.includes("MOUNT-RW-DEFAULT-EXIT:1"),
      `${name} must reproduce the default-mount EROFS control (exit 1)`,
    );
    assert.ok(
      log.includes("MOUNT-RW-SYNCOPT-EXIT:0"),
      `${name} must show the sync=optional mount succeeding (exit 0)`,
    );
    assert.ok(
      log.includes("WRITE-SYNCOPT-EXIT:0"),
      `${name} must show the sync=optional write succeeding (exit 0)`,
    );
    assert.ok(
      log.includes("MOUNT-RW-REMOUNT-EXIT:0"),
      `${name} must show the remount succeeding (exit 0)`,
    );
    assert.ok(
      log.includes("READBACK-EXIT:0"),
      `${name} must show the readback succeeding (exit 0)`,
    );
    assert.equal(
      log.split("imagelens-a20-syncopt").length - 1,
      2,
      `${name} must contain the canary content twice (write + readback)`,
    );
    // PCI is still dead in A20 — documented, not claimed fixed.
    assert.ok(
      log.includes("PCI-TOOL-EXIT:255"),
      `${name} must still show pci-tool exit 255 (PCI open blocker)`,
    );
  }
});
