import React from "react";
import { formatBytes, getNetMmioDiff, normalizeImagePath } from "../data/loader";

/**
 * net-mmio Diff — static-vs-runtime dead-weight verdicts for the
 * networked + storage aarch64 image, rendered from the measured evidence
 * (docs/evidence/aarch64-net-mmio/diff-full-a20.json, diff-opt-a20.json,
 * snapshot-full-a20.json, snapshot-opt-a20.json, boot-net9-mmio-a20.log,
 * A20 11 Dec 2026; A19 diff-net-mmio.json, 10 Dec 2026) plus per-library
 * sizes from the workbench analysis nodes (the 13 dead rows sum to
 * exactly the 1,567,768 deadBytes in the evidence; the CLI diff re-run
 * reproduces it). The 13-lib numbers are the FINDING; the 8-lib safe set
 * is what SHIPS in the optimized image — the 5 latent libraries are
 * named, with reasons, in the banner below. The network (vtnet0 + ping
 * 2/2), storage (sync=optional RW) and NEON-free startup proofs are
 * shown as their own KPI cards because they are what makes this pill
 * different from the diskless aarch64 pill: the storage stack is LIVE
 * here and is never removed.
 */
export const NetMmioDiffPanel: React.FC = () => {
  const diff = getNetMmioDiff();
  const latentNames = new Set(diff.deadRows.filter((r) => r.verdict === "latent").map((r) => r.name));

  return (
    <section className="panel" aria-label="static-vs-runtime diff (aarch64 net-mmio)">
      <div className="panel-header">
        <div>
          <div className="title-with-badge">
            <h2 className="panel-title">Diff — Dead Weight, Measured on a Live Networked Boot</h2>
            <span className="badge badge-real">REAL · QEMU VIRT BOOT 10–11 DEC 2026 · OPTIMIZED IMAGE RE-BOOTED</span>
          </div>
          <p className="panel-subtitle">
            Static image (<code>{diff.image.fileCount} files</code>, IFS{" "}
            <code>{formatBytes(diff.image.bytes)}</code>, <code>32 .so</code>) reconciled against
            the live runtime snapshot (<code>{diff.snapshot.processes} processes</code>,{" "}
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
            {formatBytes(diff.savings.bytesUncompressed)} ({diff.savings.pctOfIfs}%) — 5 kept by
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
            0 DEAD-SAFE · {diff.optimized.rebootProcesses} processes ·{" "}
            {diff.optimized.rebootMaps} maps ·{" "}
            {diff.optimized.rebootMissingLibraryAnomalies} missing-lib anomalies
          </span>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Network — vtnet0 (A19)</span>
          <strong className="kpi-value mono">
            ping {diff.network.pingReceived}/{diff.network.pingTransmitted}
          </strong>
          <span className="kpi-sub">
            {diff.network.interface} · ether {diff.network.ether} · {diff.network.address} →{" "}
            {diff.network.pingTarget} · {diff.network.pingLossPct}% loss ·{" "}
            {diff.network.driver}
          </span>
        </div>
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Storage RW — sync=optional (A20)</span>
          <strong className="kpi-value mono">4 × exit 0</strong>
          <span className="kpi-sub">
            mount / write / remount / readback all exit 0 · read back{" "}
            <code>{diff.storage.readbackContent}</code> · control default mount exit{" "}
            {diff.storage.controlDefaultMountExit} (EROFS reproduced)
          </span>
        </div>
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Startup — NEON-free (A20)</span>
          <strong className="kpi-value mono">{diff.startup.neonUsesInBoardO} NEON</strong>
          <span className="kpi-sub">
            board.o built with <code>{diff.startup.flag}</code> · 0 NEON/FP register uses in
            the board startup
          </span>
        </div>
        <div className="kpi-card kpi-ok">
          <span className="kpi-label">Live Libraries</span>
          <strong className="kpi-value mono">19</strong>
          <span className="kpi-sub">
            {formatBytes(8542904)} live · storage stack LIVE (fs-qnx6.so, io-blk.so,
            cam-disk.so, libcam.so.2) — never removed
          </span>
        </div>
      </div>

      <div className="alert-banner alert-ok" role="note">
        <span className="alert-tag">OPTIMIZED VARIANT — 8 LIBRARIES</span>
        <span>
          The optimized image removes 8 of the 13 dead libraries. The other five are kept on
          purpose:{" "}
          {diff.deadRows
            .filter((r) => r.verdict === "latent")
            .map((r) => `${r.name} (${r.size.toLocaleString()} B) — ${r.reason}`)
            .join("; ")}
          . Re-boot of the optimized image: clean — vtnet0 up, ping 2/2, storage RW
          sync=optional, collector {diff.optimized.rebootProcesses} processes /{" "}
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
        Optimized re-diff: the only not-loaded libs are exactly the 5 latent ones (
        {diff.optimized.rebootDeadNames.join(", ")}). 0 DEAD-SAFE, 0 missing libs. (The
        net-mmio equivalent of the aarch64 re-diff-0 check — the 5 latent libs are the
        same set the CLI diff reports on the optimized image.)
      </p>
    </section>
  );
};
