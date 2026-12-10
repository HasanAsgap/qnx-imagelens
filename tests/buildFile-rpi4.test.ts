import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseBuildFile } from "../src/parser/buildFile";
import { analyzeImage } from "../src/analyzer";

// --- A18 parser fix (10 Dec 2026): 5 parser warnings on the official
// QNX SDP 8.0 RPi 4 BSP buildfile (docs/evidence/external-build/rpi4.build,
// sha256 933b999fcd8918defcadc4751cf8b18fc97b825774235a56501f260dbbff9c33):
//   L7   `[-optional]`                       -> unknown attribute '-optional'
//   L201 `.storage-server.sh = {`            -> unknown block, treating as script
//   L319 `.ssh-server.sh = {`                -> unknown block, treating as script
//   L774 `customize_startup.sh = {`          -> unknown block, treating as script
//   L788 `usb_start.sh = {`                  -> unknown block, treating as script
// `[-optional]` is a real mkifs attribute (optional file: the image still
// builds when the file is absent from the search path) and a `NAME.sh = {`
// block is a real mkifs inline script file. Both are now recognised —
// not silenced: the attribute is recorded on the entry, the script blocks
// are parsed as `script` entries with their lines in blockLines.
// Fixtures below are VERBATIM excerpts of rpi4.build (truncated blocks,
// lines copied as-is), not free synthesis.

const RPI4_EXCERPT =
  "[-optional]\n" +
  "[+keeplinked]\n" +
  "[image=0x80000]\n" +
  "[virtual=aarch64le,raw -compress] boot = {\n" +
  "    startup-bcm2711-rpi4 -v -D miniuart -W 2500 -u reg -r 0,4096,1 \n" +
  "    PATH=/proc/boot:/sbin:/bin:/usr/bin:/usr/sbin:/usr/libexec LD_LIBRARY_PATH=/proc/boot:/lib:/usr/lib:/lib/dll:/lib/dll/pci procnto-smp-instr -v\n" +
  "}\n" +
  "[perms=0744] .storage-server.sh = {\n" +
  "#!/bin/ksh\n" +
  "\n" +
  "## Check if the /var/run directory exists\n" +
  "if [ ! -d /var/run ]\n" +
  "then\n" +
  "}\n" +
  "[perms=0744] .ssh-server.sh={\n" +
  "#!/bin/ksh\n" +
  "\n" +
  "## Create the ssh keys if they do not exist\n" +
  "if [ ! -f /etc/ssh/ssh_host_rsa_key ]\n" +
  "then\n" +
  "}\n" +
  "customize_startup.sh = {\n" +
  "#!/bin/ksh\n" +
  "\n" +
  "if [ -e /scripts/board_startup.sh ]; then\n" +
  "    echo \"Starting board customize script ...\"\n" +
  "}\n" +
  "usb_start.sh = {\n" +
  "#!/bin/sh\n" +
  "    VL805_VERSION=/dev/shmem/vl805_version.txt\n" +
  "    pci-tool -d 1:0:0 --read=\"CFG:0x50\" > $VL805_VERSION\n" +
  "}\n";

const RPI4_SCRIPT_TARGETS = [
  ".storage-server.sh",
  ".ssh-server.sh",
  "customize_startup.sh",
  "usb_start.sh",
];

test("parser (A18/rpi4): [-optional] is a known attribute, 0 warnings", () => {
  const build = parseBuildFile(RPI4_EXCERPT, "rpi4-excerpt.build");
  assert.equal(build.warnings.length, 0, build.warnings.join("; "));
  const boot = build.entries.find((e) => e.kind === "bootstrap");
  assert.ok(boot, "expected bootstrap (boot = {) entry");
  assert.ok(
    boot!.attributes.some((a) => a.name === "-optional" && a.value === true),
    "expected '-optional' recorded on the boot entry",
  );
  assert.ok(
    boot!.attributes.some((a) => a.name === "+keeplinked" && a.value === true),
  );
  assert.equal(boot!.attributes.find((a) => a.name === "image")?.value, "0x80000");
});

test("parser (A18/rpi4): named .sh blocks parse as script entries, 0 warnings", () => {
  const build = parseBuildFile(RPI4_EXCERPT, "rpi4-excerpt.build");
  assert.equal(build.warnings.length, 0, build.warnings.join("; "));
  assert.equal(build.entries.length, 5, "boot + 4 named script blocks");
  for (const target of RPI4_SCRIPT_TARGETS) {
    const entry = build.entries.find((e) => e.target === target);
    assert.ok(entry, `expected entry for ${target}`);
    assert.equal(entry!.kind, "script", target);
    assert.ok(entry!.blockLines!.length > 0, `${target}: expected block lines`);
    assert.ok(
      entry!.blockLines![0].startsWith("#!"),
      `${target}: expected shebang as first block line`,
    );
  }
  // Inner lines must not leak out as fake file entries.
  assert.ok(!build.entries.some((e) => e.target === "then"));
  assert.ok(!build.entries.some((e) => e.target === "VL805_VERSION"));
  // The .sh blocks are script FILES, not the image startup script:
  // build.script stays unset (rpi4.build has no .script block).
  assert.equal(build.script, undefined);
});

test("parser (A18/rpi4): full official rpi4.build parses with 0 warnings", () => {
  const text = fs.readFileSync(
    path.join(__dirname, "..", "..", "docs", "evidence", "external-build", "rpi4.build"),
    "utf8",
  );
  const build = parseBuildFile(text, "rpi4.build");
  assert.equal(build.warnings.length, 0, build.warnings.join("; "));
  assert.ok(build.bootstrap, "expected bootstrap entry");
  assert.equal(build.bootstrap!.target, ".bootstrap");
  const scripts = build.entries.filter((e) => e.kind === "script");
  // The canonical startup script plus exactly the 4 named .sh blocks.
  // (rpi4.build line 15 is `[+script] startup-script = {`.)
  assert.deepEqual(
    scripts.map((e) => e.target),
    ["startup-script", ...RPI4_SCRIPT_TARGETS],
    "expected startup-script + the 4 named .sh script blocks",
  );
  assert.equal(build.script?.target, "startup-script");
  for (const s of scripts) {
    if (s.target === "startup-script") {
      // QNX startup script (no shebang): env assignments + commands.
      assert.ok(s.blockLines!.some((l) => l.includes("SYSNAME=nto")));
    } else {
      assert.ok(s.blockLines!.some((l) => l.startsWith("#!")), `${s.target}: shebang`);
    }
  }
  // A17 headline numbers must be unchanged by the warning fix.
  const analysis = analyzeImage({ build, elfByPath: new Map(), sizes: new Map() });
  assert.equal(analysis.fileCount, 310);
  assert.equal(analysis.missingLibraries.length, 0);
  assert.equal(analysis.edges.length, 0);
  const distinctNames = [...new Set(analysis.nodes.map((n) => n.name))];
  assert.equal(
    distinctNames.filter((n) => /\.so(\.|$)/.test(n)).length,
    98,
    "98 distinct shared-object nodes (A17)",
  );
});
