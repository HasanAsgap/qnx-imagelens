import React from "react";
import { formatBytes, getGate1Diff, normalizeImagePath } from "../data/loader";

/**
 * x86_64 Diff — static-vs-runtime dead-weight verdicts, rendered verbatim
 * from the measured x86_64 validation artifacts (diff-real.json / diff-optimized.json /
 * attack-surface-gate1.json, run 5, 5 Dec 2026) plus the 9-lib shipped
 * variant (rediff-9lib.json, 10 Dec 2026). Nothing here is computed from
 * fixtures: the 11 dead rows, the 518,160-byte finding, the shipped 9-lib
 * saving (451,952 bytes, 441 symbols) and the re-boot proof all come from
 * live QEMU snapshots. The 11-lib numbers are the FINDING; the 9-lib
 * numbers are what SHIPS — the two kept libraries are named, with reasons,
 * in the banner below.
 */
export const Gate1DiffPanel: React.FC = () => {
  const diff = getGate1Diff();
  const shipped = diff.shipped;
  // Dead-row paths are image-root-relative in the data; the graph shows
  // them absolute, so normalize both sides before comparing.
  const keptNames = new Set(shipped.rebootDeadKept.map(normalizeImagePath));

  return (
    <section className="panel" aria-label="static-vs-runtime diff">
      <div className="panel-header">
        <div>
          <div className="title-with-badge">
            <h2 className="panel-title">Diff — Dead Weight, Measured on a Live Boot</h2>
            <span className="badge badge-real">REAL · QEMU BOOT 5 DEC 2026 · SHIPPED 9-LIB 10 DEC 2026</span>
          </div>
          <p className="panel-subtitle">
            Static image (<code>{diff.image.fileCount} files</code>, IFS{" "}
            <code>{formatBytes(diff.image.bytes)}</code>, sha256{" "}
            <code>{diff.image.sha256.slice(0, 8)}…{diff.image.sha256.slice(-6)}</code>) reconciled
            against the live runtime snapshot (<code>{diff.snapshot.processes} processes</code>,{" "}
            <code>{diff.snapshot.maps.toLocaleString()} maps</code>,{" "}
            <code>{diff.snapshot.errors} errors</code>, {diff.snapshot.generatedIso}). Shipped
            variant removes <code>{shipped.removedLibs} libraries</code> —{" "}
            <code>{formatBytes(shipped.bytesUncompressed)}</code> ({shipped.pctOfIfs}% of the IFS).
          </p>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Shipped: Libraries Removed</span>
          <strong className="kpi-value mono">{shipped.removedLibs}</strong>
          <span className="kpi-sub">
            {formatBytes(shipped.bytesUncompressed)} ({shipped.pctOfIfs}%) — the headline result
          </span>
        </div>
        <div className="kpi-card kpi-danger">
          <span className="kpi-label">Dead Found</span>
          <strong className="kpi-value mono">{diff.deadRows.length}</strong>
          <span className="kpi-sub">
            {formatBytes(diff.savings.bytesUncompressed)} ({diff.savings.pctOfIfs}%) — 2 kept by
            safety guards
          </span>
        </div>
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Shipped IFS (rebuilt)</span>
          <strong className="kpi-value mono">{formatBytes(shipped.ifsBytes)}</strong>
          <span className="kpi-sub">
            −{formatBytes(shipped.deltaCompressedBytes)} compressed · re-boot 0 ldd:FATAL
          </span>
        </div>
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Re-diff After Re-boot (shipped)</span>
          <strong className="kpi-value mono">0 missing-lib</strong>
          <span className="kpi-sub">
            {shipped.rebootWarnings.length} warnings · optimizer fixpoint (re-run removes 0)
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Attack Surface Removed (shipped)</span>
          <strong className="kpi-value mono">
            {shipped.symbolsRemoved} symbols ({shipped.symbolsPct}%)
          </strong>
          <span className="kpi-sub">
            {shipped.symbolsFunc} FUNC + {shipped.symbolsObject} OBJECT +{" "}
            {shipped.symbolsNotype} NOTYPE, of {diff.attackSurface.denominator.toLocaleString()}{" "}
            exported symbols
          </span>
        </div>
      </div>

      <div className="alert-banner alert-ok" role="note">
        <span className="alert-tag">SHIPPED VARIANT — 9 LIBRARIES</span>
        <span>
          The shipped image removes 9 of the 11 dead libraries. The other two are kept on
          purpose:{" "}
          {shipped.kept.map((k) => `${k.name} (${k.size.toLocaleString()} B) — ${k.reason}`).join("; ")}
          . 10-lib comparison: {shipped.comparison10lib.removedLibs} libs,{" "}
          {formatBytes(shipped.comparison10lib.bytesUncompressed)} (
          {shipped.comparison10lib.pctOfIfs}%), IFS{" "}
          {formatBytes(shipped.comparison10lib.ifsBytes)} — {shipped.comparison10lib.note}. A
          second image (stock mkqnximage + custom hello app, IFS{" "}
          {formatBytes(shipped.secondImage.ifsBytes)}) re-diffs to 0 dead / 0 removable / 0
          warnings.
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
                  {keptNames.has(normalizeImagePath(row.path)) && (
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

      <div className="alert-banner alert-danger" role="note">
        <span className="alert-tag danger-tag">BOOT-LOG FINDING — 11-LIB COMPARISON IMAGE</span>
        <span>{diff.bootLogFinding}</span>
      </div>

      <p className="muted" style={{ fontSize: "12.5px" }}>
        Cold binaries reported, never removed:{" "}
        {diff.coldBinaries.length > 0 ? diff.coldBinaries.join(", ") : "none recorded"}. Shipped
        re-diff: 0 missing-library anomalies; the only dead verdicts are the two kept libraries
        above. 11-lib comparison re-diff anomalies:{" "}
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
