# Evidence — CycloneDX SBOM diff export + heuristic advisor (Rank 6, A16)

All files below are real CLI output (`--format cyclonedx` /
`--advise`), generated 10 Dec 2026 from the repo root. No file here
was hand-edited.

## SBOM files

| File | Command (short form) | Result |
|---|---|---|
| `gate1-diff.cyclonedx.json` | `diff <Gate 1 ifs.build> --runtime <Gate 1 snapshot> --elf-dir <Gate 1 elf-flat> --image-bytes 10852928 --format cyclonedx` | CycloneDX 1.6, 35 components: **11 excluded** (518,160 B), 24 required; **all 35 carry a real SHA-256** of the staged ELF bytes |
| `gate1-optimize-transient.cyclonedx.json` | `optimize <Gate 1 ...> --transient-log docs/evidence/live-bridge/libjail-loader-test3.txt --out /tmp/... --format cyclonedx` | Same 35 components: **9 excluded** (451,952 B), 26 required — `libjail.so.1` and `libslog2parse.so.1` are `required` here because the Optimizer kept them (transient guard + closure guard), not because the Diff changed |
| `gate0-diff.cyclonedx.json` | `diff samples/gate0-like.build --runtime samples/synthetic-runtime/gate0-like.snapshot.json --elf-dir samples/synthetic-elfs/gate0-like --image-bytes 10852928 --format cyclonedx` | CycloneDX 1.6, 35 components: **12 excluded** (1,328,544 B), 23 required; all 35 hashed. Synthetic fixture — labelled as such (the Gate 1 files above are the real-data proof) |

Structure (checked by `tests/sbom.test.ts`): `bomFormat`
CycloneDX, `specVersion` 1.6, `serialNumber` `urn:uuid:<random>`,
`metadata.tools` ImageLens 0.1.0, one component per library
(`type` library, `bom-ref` = image path, `scope` excluded/required,
`imagelens:size-bytes` / `imagelens:verdict` /
`imagelens:status` / `imagelens:reason` properties). Versions are
omitted — the image carries no version metadata, and none is
invented. Hashes are SHA-256 of the staged ELF bytes and appear only
when `--elf-dir` was given.

## Advisor evidence

The advisor output for Gate 1 lives in
[`../transient-load/diff-gate1-transient-advise.json`](../transient-load/diff-gate1-transient-advise.json)
(`diff --transient-log <ifconfig trace> --advise --json`, 35
entries). Key entries, verbatim:

- **KEEP `libjail.so.1` (25,280 B, risk high)** — "Transient
  loader(s) ifconfig load(s) it (LD_DEBUG=libs trace) — a /proc
  snapshot never sees a short-lived boot binary, so the Diff calls
  it dead by mistake." Evidence:
  `docs/evidence/live-bridge/libjail-loader-test3.txt:11: libs: load_object: attempt load of libjail.so.1`.
- **KEEP `libslog2parse.so.1` (40,928 B, risk medium)** — "Cold
  binary bin/slog2info DT_NEEDEDs it — that binary never ran during
  the snapshot but may run later, and would break without this
  library (the Optimizer's closure guard keeps it for the same
  reason)."
- **REMOVE × 9** (the other dead libraries, risk low) — "No
  DT_NEEDED needer in the image, no dlopen string reference in the
  scanned disk binaries, and no transient-load or boot-log
  observation in the evidence given — nothing observed needs it."
- **KEEP × 24** (loaded libraries, risk low) — mapped by N live
  process(es).

The advisor is deterministic rules over cited evidence only —
offline, no AI/LLM, no network (`src/diff/advisor.ts`). A REMOVE
recommendation covers only the evidence given; `analyze --advise`
is static-only and says INVESTIGATE, never REMOVE, without a
runtime snapshot. No CVE data is included or claimed anywhere in
the SBOM or the advisor.
