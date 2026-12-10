# Evidence — external QNX 8.0 buildfile validation (A17–A18, 10 Dec 2026)

First run of ImageLens against a buildfile the author did not write: the
official QNX SDP 8.0 Raspberry Pi 4 BSP buildfile, published by BlackBerry
QNX on GitHub.

## Source

- Repo: `qnx/bsp_raspberrypi-bcm2711-rpi4` (public, GitHub org `qnx`)
- File: `images/rpi4.build` on `main`
- URL:
  `https://raw.githubusercontent.com/qnx/bsp_raspberrypi-bcm2711-rpi4/main/images/rpi4.build`
- Fetched: 10 Dec 2026, no account, no NDA, plain HTTPS.
- Copy in this directory (`rpi4.build`, 30,404 B) is byte-identical to the
  fetched file:
  sha256 `933b999fcd8918defcadc4751cf8b18fc97b825774235a56501f260dbbff9c33`
- SDP 8.0 provenance: the repo README links the BSP 8.0 user guide
  (`com.qnx.doc.bsp_raspberrypi.bcm2711.rpi4_8.0`) and the
  `raspberry-pi-4-qnx-8.0` custom-target repo; the buildfile itself targets
  `[virtual=aarch64le,raw]` with `startup-bcm2711-rpi4` +
  `procnto-smp-instr`.

## What was run

```sh
node dist/src/cli.js analyze docs/evidence/external-build/rpi4.build
node dist/src/cli.js analyze docs/evidence/external-build/rpi4.build --json
```

Tool HEAD at run time: uncommitted A17 working tree on top of `bab67c57`
(2-decimal percent fix + Boot Latency IQR panel). Both commands exit 0.
Outputs: `analyze-rpi4.log` (human) and `analyze-rpi4.json` (machine).
A18 re-run (10 Dec 2026, same day): uncommitted A18 working tree on top
of `7a1b040a`, after the parser fix below — both commands exit 0, outputs
regenerated in place (`analyze-rpi4.json` byte-identical to the A17 run:
only the 5 warning lines left the log).

## Result — the parser handles a real 30 KB BSP buildfile

- **310 files** parsed (490 non-comment lines; 110 lines mention `.so`;
  **98 distinct shared-object nodes**, incl. `libcam.so`, `io-blk.so`,
  `cam-disk.so`, `fs-qnx6.so`, `devs-genet.so`, `libjail.so`).
- **0 dependency edges, 0 missing libraries, total size 0 bytes** — this
  is the honest limit of a static-only run, NOT a proof of a clean image:
  no `--elf-dir` was given (the BSP's compiled ELFs are not public — they
  ship inside the BSP archive from QNX Software Center, account
  required), so the analyzer has no DT_NEEDED data and no file sizes.
  `missingLibraries: []` here means "nothing to check against", not
  "no missing library proven".
- **No `diff` was run:** there is no runtime snapshot for this image
  (no RPi 4 target, no public snapshot), so a static-vs-runtime diff is
  impossible. The validation is `analyze`-only.

## Parser warnings — resolved in A18 (10 Dec 2026, 0 warnings)

The A17 run printed 5 warnings and still completed with all 310 files.
A18 fixed the parser (`src/parser/buildFile.ts`, regression tests in
`tests/buildFile-rpi4.test.ts`) so the re-run prints **0 warnings** with
identical results (310 files, 98 shared-object nodes, 0 missing):

- `line 7: unknown attribute '-optional'` — `[-optional]` is a real
  mkifs attribute (optional file: the image still builds when the file
  is absent from the search path). Now in `KNOWN_ATTRIBUTES`; recorded
  on the following entry, no warning.
- `line 201 / 319 / 774 / 788: unknown block ... — treating as script`
  (`.storage-server.sh`, `.ssh-server.sh`, `customize_startup.sh`,
  `usb_start.sh`) — named `NAME.sh = { ... }` blocks are real mkifs
  inline script files. Now parsed as `script` entries (shebang +
  block lines recorded), no warning. They are script *files*, not the
  image startup script: `build.script` still points at the canonical
  `[+script] startup-script = {` block (line 15) only.

Nothing in the file crashed the parser or was silently dropped: every
file entry in the buildfile appears in the 310 nodes.

## What this does NOT prove

- It does not prove dead-weight detection on a third-party image (that
  needs the BSP ELFs + a runtime snapshot, both unavailable publicly).
- It does not prove the RPi image boots or is optimizable — only that
  ImageLens parses the real BSP buildfile end to end.

## What was tried and ruled out (for the record)

- Official generic x86_64 BSP buildfiles (`x86_64-generic-uefi.build`,
  `rpi4.build` in the BSP zip): live only inside BSP archives from QNX
  Software Center — account required, not fetched.
- qnx.software blog "From The Board Up #2": a public minimal x86_64
  multiboot `.build` sample, but it lists zero libraries, so `analyze`
  on it would prove almost nothing; the official BSP file above was
  used instead.
