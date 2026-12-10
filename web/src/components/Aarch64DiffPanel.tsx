import React from "react";
import { formatBytes, getAarch64Diff, normalizeImagePath } from "../data/loader";

/**
 * aarch64 Diff — static-vs-runtime dead-weight verdicts for the full
 * stock aarch64 image, rendered from the measured evidence
 * (docs/evidence/aarch64/diff-aarch64-full2.json,
 * diff-aarch64-safe.json, diff-aarch64-opt2.json, 10 Dec 2026) plus
 * per-library sizes from the workbench analysis nodes (the 18 dead
 * rows sum to exactly the 7,215,768 deadBytes in the evidence).
 * The 18-lib numbers are the FINDING; the 15-lib safe set is what
 * SHIPS in the optimized image — the 3 latent libraries are named,
 * with reasons, in the banner below.
 */
export const Aarch64DiffPanel: React.FC = () => {
  const diff = getAarch64Diff();
  const latentNames = new Set(diff.deadRows.filter((r) => r.verdict === "latent").map((r) => r.name));

  return (
    <section className="panel" aria-label="static-vs-runtime diff (aarch64)">
      <div className="panel-header">
        <div>
          <div className="title-with-badge">
            <h2 className="panel-title">Diff — Dead Weight, Measured on a Live Boot</h2>
            <span className="badge badge-real">REAL · QEMU VIRT BOOT 10 DEC 2026 · OPTIMIZED IMAGE RE-BOOTED</span>
          </div>
          <p className="panel-subtitle">
            Static image (<code>{diff.image.fileCount} files</code>, IFS{" "}
            <code>{formatBytes(diff.image.bytes)}</code>) reconciled against the live runtime
            snapshot (<code>{diff.snapshot.processes} processes</code>,{" "}
            <code>{diff.snapshot.maps} maps</code>,{" "}
            <code>{diff.snapshot.distinctObjects} distinct objects</code>,{" "}
            <code>{diff.snapshot.errors} errors</code>). Optimized variant removes{" "}
            <code>{diff.safe.count} libraries</code> —{" "}
            <code>{formatBytes(diff.safe.bytesUncompressed)}</code> ({diff.safe.pctOfIfs}% of the
            IFS — {diff.safe.bytesUncompressed.toLocaleString()} /{" "}
            {diff.image.bytes.toLocaleString()} B).
          </p>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Shipped: Libraries Removed</span>
          <strong className="kpi-value mono">{diff.safe.count}</strong>
          <span className="kpi-sub">
            {formatBytes(diff.safe.bytesUncompressed)} ({diff.safe.pctOfIfs}% of IFS) — the headline result
          </span>
        </div>
        <div className="kpi-card kpi-danger">
          <span className="kpi-label">Dead Found</span>
          <strong className="kpi-value mono">{diff.deadRows.length}</strong>
          <span className="kpi-sub">
            {formatBytes(diff.savings.bytesUncompressed)} ({diff.savings.pctOfIfs}%) — 3 kept by
            safety guards
          </span>
        </div>
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Optimized IFS (rebuilt)</span>
          <strong className="kpi-value mono">{formatBytes(diff.optimized.ifsBytes)}</strong>
          <span className="kpi-sub">
            −{formatBytes(diff.optimized.deltaCompressedBytes)} compressed (
            {diff.optimized.pctSavedCompressed}%) · re-boot clean
          </span>
        </div>
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Re-diff After Re-boot (optimized)</span>
          <strong className="kpi-value mono">{diff.optimized.rebootDead} latent only</strong>
          <span className="kpi-sub">
            {diff.optimized.rebootProcesses} processes · {diff.optimized.rebootMaps} maps ·{" "}
            {diff.optimized.rebootMissingLibraryAnomalies} missing-lib anomalies
          </span>
        </div>
      </div>

      <div className="alert-banner alert-ok" role="note">
        <span className="alert-tag">OPTIMIZED VARIANT — 15 LIBRARIES</span>
        <span>
          The optimized image removes 15 of the 18 dead libraries. The other three are kept on
          purpose:{" "}
          {diff.deadRows
            .filter((r) => r.verdict === "latent")
            .map((r) => `${r.name} (${r.size.toLocaleString()} B) — ${r.reason}`)
            .join("; ")}
          . Re-boot of the optimized image: clean — kernel banner, devc-serpl011 + slogger2 +
          fsevmgr running, collector {diff.optimized.rebootProcesses} processes /{" "}
          {diff.optimized.rebootErrors} errors, ksh prompt, no ELIBACC.
        </span>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Dead library (image path)</th>
              <th className="num">Size</th>
              <th>Verdict</th>
            </tr>
          </thead>
          <tbody>
            {diff.deadRows.map((row) => (
              <tr key={row.path}>
                <td className="mono">
                  {normalizeImagePath(row.path)}
                  {latentNames.has(row.name) && (
                    <span className="badge badge-kept" title="Kept by a safety guard — see the banner above">
                      {" "}
                      KEPT
                    </span>
                  )}
                </td>
                <td className="num mono">{row.size.toLocaleString()} B</td>
                <td>{row.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="alert-banner alert-warn" role="note">
        <span className="alert-tag">DISCLOSURE — READ WITH THE NUMBERS</span>
        <span>{diff.disclosure}</span>
      </div>

      <p className="muted" style={{ fontSize: "12.5px" }}>
        Optimized re-diff: the only not-loaded libs are exactly the 3 latent ones (
        {diff.optimized.rebootDeadNames.join(", ")}). 0 unexpected dead, 0 missing libs. (The
        aarch64 equivalent of the x86_64 re-diff-0 check.)
      </p>
    </section>
  );
};
