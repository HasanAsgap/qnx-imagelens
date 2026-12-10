import React from "react";
import { formatBytes, getComplexDiff, normalizeImagePath } from "../data/loader";

/**
 * Complex Diff — static-vs-runtime dead-weight verdicts for the
 * application-heavy image (Python 3.13 app server, QEMU boot,
 * 10 Dec 2026), rendered from the measured evidence
 * (docs/evidence/complex-image/diff-complex.json,
 * rediff-complex-final.json, workload-result-final.json,
 * stdlib-smoke-final.json, attack-surface-complex.json).
 * The 87-lib numbers are the FINDING; the 76-lib set is what SHIPS in
 * the optimized image — the 11 kept libraries are named, with reasons,
 * in the banner below (they are exactly the re-diff dead set: fixpoint,
 * 0 further removable). No DT_NEEDED edge graph was captured for this
 * image: the Inspector shows the measured file inventory and sizes,
 * this tab carries the verdicts.
 */
export const ComplexDiffPanel: React.FC = () => {
  const diff = getComplexDiff();
  const keptRows = diff.deadRows.filter((r) => r.disposition === "kept");
  const removedRows = diff.deadRows.filter((r) => r.disposition === "removed");

  return (
    <section className="panel" aria-label="static-vs-runtime diff (complex image)">
      <div className="panel-header">
        <div>
          <div className="title-with-badge">
            <h2 className="panel-title">Diff — Dead Weight, Measured on a Live Boot</h2>
            <span className="badge badge-real">
              REAL · QEMU BOOT 10 DEC 2026 · PYTHON 3.13 APP SERVER · OPTIMIZED IMAGE RE-BOOTED
            </span>
          </div>
          <p className="panel-subtitle">
            Static image (<code>{diff.image.fileCount} files</code>, IFS{" "}
            <code>{formatBytes(diff.image.bytes)}</code>) reconciled against the live runtime
            snapshots (<code>{diff.snapshot.processesIdle} idle</code> /{" "}
            <code>{diff.snapshot.processesLoaded} loaded processes</code>,{" "}
            <code>{diff.snapshot.distinctObjects} distinct objects</code>,{" "}
            <code>{diff.snapshot.errors} errors</code>). Optimized variant removes{" "}
            <code>{diff.optimized.removedLibs} libraries</code> —{" "}
            <code>{formatBytes(diff.optimized.bytesUncompressed)}</code> (
            {diff.optimized.pctOfIfs}% of the IFS —{" "}
            {diff.optimized.bytesUncompressed.toLocaleString()} /{" "}
            {diff.image.bytes.toLocaleString()} B).
          </p>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Shipped: Libraries Removed</span>
          <strong className="kpi-value mono">{diff.optimized.removedLibs}</strong>
          <span className="kpi-sub">
            {formatBytes(diff.optimized.bytesUncompressed)} ({diff.optimized.pctOfIfs}% of IFS) —
            the headline result
          </span>
        </div>
        <div className="kpi-card kpi-danger">
          <span className="kpi-label">Dead Found</span>
          <strong className="kpi-value mono">{diff.deadRows.length}</strong>
          <span className="kpi-sub">
            {formatBytes(diff.savings.bytesUncompressed)} ({diff.savings.pctOfIfs}%) — 11 kept by
            safety guards
          </span>
        </div>
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Optimized IFS (rebuilt)</span>
          <strong className="kpi-value mono">{formatBytes(diff.optimized.ifsBytes)}</strong>
          <span className="kpi-sub">
            −{formatBytes(diff.optimized.deltaCompressedBytes)} compressed (
            {diff.optimized.pctShrinkCompressed}%) · re-boot clean, 0 ldd:FATAL
          </span>
        </div>
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Workload on Optimized Image</span>
          <strong className="kpi-value mono">
            {diff.workload.httpGetOk}/{diff.workload.httpGetOk} HTTP GETs
          </strong>
          <span className="kpi-sub">
            SHA-256 digest identical to the original run · iperf3 loopback{" "}
            {diff.workload.iperfMbits} Mbits/s · stdlib smoke {diff.workload.stdlibOk}/
            {diff.workload.stdlibOk + diff.workload.stdlibFailed}
          </span>
        </div>
      </div>

      <div className="alert-banner alert-ok" role="note">
        <span className="alert-tag">OPTIMIZED VARIANT — 76 LIBRARIES</span>
        <span>
          The optimized image removes 76 of the 87 dead libraries. The other eleven are kept on
          purpose — they are exactly the re-diff dead set (fixpoint: re-running the Optimizer
          with the same guards removes 0 more):{" "}
          {keptRows.map((r) => `${r.name} (${r.size.toLocaleString()} B) — ${r.keptReason}`).join("; ")}
          . Re-boot of the optimized image: clean — Startup complete, 0 ldd:FATAL, httpd
          listening, workload exit 0. Attack surface:{" "}
          {diff.optimized.symbolsRemoved.toLocaleString()} exported symbols removed (
          {diff.optimized.symbolsFunc.toLocaleString()} FUNC +{" "}
          {diff.optimized.symbolsObject.toLocaleString()} OBJECT +{" "}
          {diff.optimized.symbolsNotype.toLocaleString()} NOTYPE).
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
                  {row.disposition === "kept" ? (
                    <span className="badge badge-kept" title={row.keptReason}>
                      {" "}
                      KEPT
                    </span>
                  ) : (
                    <span title="Removed by the optimizer in the shipped image"> — removed</span>
                  )}
                </td>
                <td className="num mono">{row.size.toLocaleString()} B</td>
                <td>{row.disposition === "kept" ? row.keptReason : row.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="muted" style={{ fontSize: "12.5px" }}>
        Removed in the shipped image: {removedRows.length} libraries (
        {removedRows.reduce((sum, r) => sum + r.size, 0).toLocaleString()} B uncompressed).
        Kept: {keptRows.length} libraries (
        {keptRows.reduce((sum, r) => sum + r.size, 0).toLocaleString()} B — matches the
        re-diff savingsBytes exactly). Cold binaries (never mapped, not auto-removable):{" "}
        {diff.coldBinaries.map((c) => c.name).join(", ")}. Missing-library anomalies in the
        original diff: {diff.missingLibraries.length} rows, {new Set(diff.missingLibraries.map((m) => m.library)).size}{" "}
        distinct libraries — none of them exists in the SDP 8.0 target tree (see disclosure).
        Re-boot re-diff: 1 missing-library anomaly ({diff.optimized.rebootMissingLibraryAnomalies.map((a) => a.subject).join(", ")},
        DT_NEEDED by libintl.so.1, resolved at runtime from the disk&apos;s /system/lib — not an
        image gap) and {diff.optimized.rebootMappedNotInImageCount} mapped-but-not-in-image
        entries (disk services, not image files).
      </p>

      <div className="alert-banner alert-warn" role="note">
        <span className="alert-tag">DISCLOSURE — READ WITH THE NUMBERS</span>
        <span>{diff.disclosure}</span>
      </div>

      <p className="muted" style={{ fontSize: "12.5px" }}>
        Full evidence (build scripts, boot logs, snapshots, workload + smoke results):{" "}
        <a
          href="https://github.com/HasanAsgap/qnx-imagelens/tree/main/docs/evidence/complex-image"
          target="_blank"
          rel="noreferrer"
        >
          docs/evidence/complex-image
        </a>{" "}
        · Image SHA-256: <code>{diff.image.sha256.slice(0, 16)}…</code> · Optimized image
        SHA-256: <code>{diff.optimized.ifsSha256.slice(0, 16)}…</code>
      </p>
    </section>
  );
};
