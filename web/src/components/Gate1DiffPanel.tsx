import React from "react";
import { formatBytes, getGate1Diff } from "../data/loader";

/**
 * Gate 1 Diff — static-vs-runtime dead-weight verdicts, rendered verbatim
 * from the measured Gate 1 artifacts (diff-real.json / diff-optimized.json /
 * attack-surface-gate1.json, run 5, 5 Dec 2026). Nothing here is computed
 * from fixtures: the 11 dead rows, the 518,160-byte saving and the re-boot
 * proof all come from the live QEMU snapshot.
 */
export const Gate1DiffPanel: React.FC = () => {
  const diff = getGate1Diff();
  const total = diff.deadRows.reduce((acc, r) => acc + r.size, 0);

  return (
    <section className="panel" aria-label="Gate 1 static-vs-runtime diff">
      <div className="panel-header">
        <div>
          <div className="title-with-badge">
            <h2 className="panel-title">Gate 1 Diff — Dead Weight, Measured on a Live Boot</h2>
            <span className="badge badge-real">REAL · QEMU BOOT 5 DES 2026</span>
          </div>
          <p className="panel-subtitle">
            Static image (<code>{diff.image.fileCount} files</code>, IFS{" "}
            <code>{formatBytes(diff.image.bytes)}</code>, sha256{" "}
            <code>{diff.image.sha256.slice(0, 8)}…{diff.image.sha256.slice(-6)}</code>) reconciled
            against the live runtime snapshot (<code>{diff.snapshot.processes} processes</code>,{" "}
            <code>{diff.snapshot.maps.toLocaleString()} maps</code>,{" "}
            <code>{diff.snapshot.errors} errors</code>, {diff.snapshot.generatedIso}).
          </p>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card kpi-danger">
          <span className="kpi-label">Dead Shared Objects</span>
          <strong className="kpi-value mono">{diff.deadRows.length}</strong>
          <span className="kpi-sub">never mapped by any process in the snapshot</span>
        </div>
        <div className="kpi-card kpi-danger">
          <span className="kpi-label">Dead Weight (uncompressed)</span>
          <strong className="kpi-value mono">{formatBytes(diff.savings.bytesUncompressed)}</strong>
          <span className="kpi-sub">
            {diff.savings.pctOfIfs}% of the IFS image ({total.toLocaleString()} bytes)
          </span>
        </div>
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Optimized IFS (rebuilt)</span>
          <strong className="kpi-value mono">{formatBytes(diff.optimized.ifsBytes)}</strong>
          <span className="kpi-sub">
            −{formatBytes(diff.optimized.deltaCompressedBytes)} compressed · re-boot verified
          </span>
        </div>
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Re-diff After Re-boot</span>
          <strong className="kpi-value mono">{diff.optimized.rebootDead} dead</strong>
          <span className="kpi-sub">
            {diff.optimized.rebootWarnings.length} warnings · snapshot {diff.snapshot.rebootMaps.toLocaleString()} maps
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Attack Surface Removed</span>
          <strong className="kpi-value mono">
            {diff.attackSurface.removed} symbols ({diff.attackSurface.pct}%)
          </strong>
          <span className="kpi-sub">
            {diff.attackSurface.func} FUNC + {diff.attackSurface.object} OBJECT +{" "}
            {diff.attackSurface.notype} NOTYPE, of {diff.attackSurface.denominator.toLocaleString()}{" "}
            exported symbols
          </span>
        </div>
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
                <td className="mono">{row.path}</td>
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

      <div className="alert-banner alert-danger" role="note">
        <span className="alert-tag danger-tag">BOOT-LOG FINDING — OPTIMIZED IMAGE</span>
        <span>{diff.bootLogFinding}</span>
      </div>

      <p className="muted" style={{ fontSize: "12.5px" }}>
        Cold binaries reported, never removed:{" "}
        {diff.coldBinaries.length > 0 ? diff.coldBinaries.join(", ") : "none recorded"}. Re-boot
        anomalies:{" "}
        {diff.optimized.rebootMissingLibraryAnomalies.length > 0
          ? diff.optimized.rebootMissingLibraryAnomalies
              .map((a) => `${a.kind}: ${a.subject} — ${a.detail}`)
              .join("; ")
          : "none"}
        {diff.optimized.rebootMappedNotInImageCount > 0 &&
          `; ${diff.optimized.rebootMappedNotInImageCount} mapped-but-not-in-image objects (disk services, not removable via .build).`}
      </p>
    </section>
  );
};
