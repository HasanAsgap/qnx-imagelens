# Codelab — QNX ImageLens (in-repo mirror)

## Files

| File | What it is |
|---|---|
| `qnx-imagelens.md` | **Clean mirror of the codelab "Find the dead weight in your QNX image with ImageLens"**, submitted as [PR #105](https://github.com/qnx/codelabs/pull/105) to `qnx/codelabs` (`markdown/qnx-imagelens/qnx-imagelens.md`). Open, 0 reviews, unmerged at mirror time (10 Dec 2026). |
| `CODELAB-OUTLINE.md` | Older outline + verified outputs (7 Dec 2026, HEAD `273a669`) — pre-existing in this repo. |

## Mirror provenance

- **Source:** PR #105 file `markdown/qnx-imagelens/qnx-imagelens.md`, PR head `476ee8ce`, fetched 10 Dec 2026 via the GitHub API (files endpoint + raw fetch; the PR metadata endpoint was rate-limited at fetch time, but the file list and raw content fetched fine — 525 lines, 24,775 bytes). Nothing was posted to GitHub; read-only fetch.
- **Numbers unchanged:** every byte count, sha256, process count, and percentage in the mirror is identical to the PR text and matches repo HEAD `a283cddf` (11 dead / 518,160 B, shipped 9-lib / 451,952 B, IFS 10,852,928 B → 10,453,972 B, 19 processes, 1,055 maps).
- **Clean-ups vs the PR text (only these):**
  1. Internal validation-run labels ("Gate 0" / "Gate 1") neutralized to plain dates ("first validation run", "5 Dec 2026 validation run").
  2. The `libjail.so.1` loader wording corrected to the identified loader from HEAD `f7d5316` (A15, 10 Dec 2026): `/system/bin/ifconfig` loads it on every invocation (proven by `LD_DEBUG=libs`); `/proc/boot/on -j` dlopens it conditionally. The PR text claimed `io-sock` loads it at runtime; that claim was retracted (see `FIX-A14`, §4), and the A14 wording (loader unknown at the time) is superseded by the A15 proof (see `FIX-A15`, §5).
  3. The stray `(A3)` round tag removed.
  4. A "Mirror note" header records the above, plus the fact that as of HEAD `a283cddf`, `optimize --boot-log <log>` guards `libjail.so.1` automatically, so `--protect libjail.so.1` in Step 6 is optional.
- **Kept verbatim:** the `Hello from ImageLens Gate 1 (QNX 8.0 x86_64)` string appears twice — it is the literal stdout of the Hello World program run on the target, so it is not reworded. Those are the only two "Gate 1" strings left in the mirror.

## Status

The upstream PR is still open and unmerged — merging is the maintainer's decision. This mirror exists so judges and readers can inspect the full codelab text inside this repo even while PR #105 stays unmerged.
