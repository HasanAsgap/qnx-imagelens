import React, { useMemo, useState } from "react";
import { formatBytes, getGate1Snapshots } from "../data/loader";
import type { Gate1SnapshotProcess } from "../data/types";

type MonitorTableTab = "processes" | "threads" | "memory";

interface Props {
  selectedPath: string | null;
  onSelectPath: (path: string | null) => void;
  /** Switch the workbench to the Image Inspector so a cross-linked path is visible. */
  onGoToInspector: () => void;
}

/**
 * Recorded Snapshot Replay — populated with the REAL Gate 1 snapshots
 * captured by imagelens-collector on the QEMU target (5 Dec 2026), instead of
 * the empty placeholder.
 *
 * Honesty contract of this panel:
 * - Every row comes from imagelens-runtime.json / imagelens-runtime2.json.
 *   Maps are aggregated per (process, object); no per-thread detail is
 *   synthesized (the snapshot stores thread COUNTS only) and no code/data/
 *   stack split is invented (pidin mem was not captured — private bytes and
 *   mapped totals are shown instead).
 * - This is a RECORDED snapshot, not a live feed: the "Connect Monitor"
 *   controls stay disabled because this static build has no host backend
 *   for live SSH polling. Replay = load a recorded snapshot into the tables.
 * - Cross-link: clicking a mapped object that exists in the image selects
 *   its image path and jumps to the Inspector; objects that are not part of
 *   this IFS image (disk services, /dev/zero) say so instead of linking.
 */
export const LiveMonitorPanel: React.FC<Props> = ({
  selectedPath,
  onSelectPath,
  onGoToInspector,
}) => {
  const snapshotsData = useMemo(() => getGate1Snapshots(), []);
  const [snapshotId, setSnapshotId] = useState<string>("gate1-boot");
  const [tableTab, setTableTab] = useState<MonitorTableTab>("processes");
  const [selectedPid, setSelectedPid] = useState<number | null>(null);

  const snapshot = useMemo(
    () => snapshotsData.snapshots.find((s) => s.id === snapshotId) ?? snapshotsData.snapshots[0],
    [snapshotsData, snapshotId],
  );

  const totalThreads = useMemo(
    () => snapshot.processes.reduce((acc, p) => acc + p.threads, 0),
    [snapshot],
  );
  const selectedProcess: Gate1SnapshotProcess | null = useMemo(
    () => snapshot.processes.find((p) => p.pid === selectedPid) ?? null,
    [snapshot, selectedPid],
  );

  const handleSelectSnapshot = (id: string) => {
    setSnapshotId(id);
    setSelectedPid(null);
    setTableTab("processes");
  };

  const handleInspectObject = (imagePath: string) => {
    onSelectPath(imagePath);
    onGoToInspector();
  };

  const exeBase = (exe: string) => exe.split("/").pop() ?? exe;

  return (
    <section className="panel" aria-label="Recorded Snapshot Replay">
      <div className="panel-header">
        <div>
          <div className="title-with-badge">
            <h2 className="panel-title">Recorded Snapshot Replay — QNX Target (pidin)</h2>
            <span className="badge badge-real">RECORDED SNAPSHOT — GATE 1</span>
          </div>
          <p className="panel-subtitle">
            Tables below show the recorded Gate 1 snapshot captured by{" "}
            <code>imagelens-collector</code> on the QEMU target — not a live feed and not
            fabricated rows. Live SSH polling (<code>pidin</code>, <code>pidin threads</code>,{" "}
            <code>pidin mem</code>) needs a host backend, which this static build does not ship.
          </p>
        </div>
      </div>

      {/* Snapshot / Replay bar — the A4 feature: load a recorded snapshot */}
      <div className="snapshot-bar" role="group" aria-label="Snapshot replay">
        <span className="snapshot-label">Snapshot / Replay:</span>
        {snapshotsData.snapshots.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`snapshot-btn mono ${s.id === snapshot.id ? "active" : ""}`}
            onClick={() => handleSelectSnapshot(s.id)}
            title={`Replay recorded snapshot ${s.generatedIso} — ${s.totalMaps.toLocaleString()} maps, ${s.processes.length} processes, ${s.errors} errors`}
          >
            {s.id === "gate1-boot" ? "▶ Gate 1 boot" : "▶ Gate 1 re-boot"} · {s.generatedIso}
          </button>
        ))}
        <span className="snapshot-replayed">
          Replaying: <strong>{snapshot.label}</strong> · {snapshot.generatedIso} ·{" "}
          {snapshot.totalMaps.toLocaleString()} maps
        </span>
      </div>

      <div className="snapshot-compare">
        <span>
          Boot: <strong className="mono">{snapshotsData.snapshots[0].totalMaps.toLocaleString()} maps</strong>
        </span>
        <span aria-hidden="true">→</span>
        <span>
          Re-boot (optimized image):{" "}
          <strong className="mono">{snapshotsData.snapshots[1].totalMaps.toLocaleString()} maps</strong>
        </span>
        <span>
          Processes: <strong className="mono">19 → 19</strong> (same set)
        </span>
        <span>
          Dead libs: <strong className="mono">11 → 0</strong> (see Gate 1 Diff)
        </span>
      </div>

      {/* Disabled live-connection bar — honest: no backend in this build */}
      <div className="monitor-connect-bar">
        <label className="field-inline">
          <span className="field-label">SSH Host</span>
          <input type="text" value="localhost" disabled readOnly className="mono" />
        </label>
        <label className="field-inline">
          <span className="field-label">SSH Port</span>
          <input type="number" value={2222} disabled readOnly className="mono short-input" />
        </label>
        <label className="field-inline">
          <span className="field-label">User</span>
          <input type="text" value="root" disabled readOnly className="mono short-input" />
        </label>
        <label className="field-inline">
          <span className="field-label">Poll Interval</span>
          <select disabled value="2000">
            <option value="2000">2.0 s</option>
            <option value="5000">5.0 s</option>
          </select>
        </label>
        <button type="button" className="btn-disabled" disabled title="Live SSH polling needs a host backend — this static build replays recorded snapshots instead.">
          Connect Monitor (live — needs backend)
        </button>
      </div>

      {/* Real summary tiles from the snapshot */}
      <div className="monitor-kpi-grid">
        <div className="mini-kpi">
          <span className="mini-kpi-label">Active Processes</span>
          <strong className="mono">{snapshot.processes.length}</strong>
          <span className="mini-kpi-hint">from recorded snapshot</span>
        </div>
        <div className="mini-kpi">
          <span className="mini-kpi-label">Total Threads</span>
          <strong className="mono">{totalThreads}</strong>
          <span className="mini-kpi-hint">sum of per-process counts</span>
        </div>
        <div className="mini-kpi">
          <span className="mini-kpi-label">Total Maps</span>
          <strong className="mono">{snapshot.totalMaps.toLocaleString()}</strong>
          <span className="mini-kpi-hint">{snapshot.distinctObjects} distinct objects</span>
        </div>
        <div className="mini-kpi">
          <span className="mini-kpi-label">Session State</span>
          <strong className="mono text-ok">Recorded snapshot</strong>
          <span className="mini-kpi-hint">{snapshot.generatedIso}</span>
        </div>
      </div>

      <div className="filter-bar">
        <button
          type="button"
          className={`filter-pill ${tableTab === "processes" ? "active" : ""}`}
          onClick={() => setTableTab("processes")}
        >
          Processes (<code>pidin</code>)
        </button>
        <button
          type="button"
          className={`filter-pill ${tableTab === "threads" ? "active" : ""}`}
          onClick={() => setTableTab("threads")}
        >
          Threads (<code>pidin threads</code> — counts only)
        </button>
        <button
          type="button"
          className={`filter-pill ${tableTab === "memory" ? "active" : ""}`}
          onClick={() => setTableTab("memory")}
        >
          Memory (<code>pidin mem</code> — snapshot view)
        </button>
      </div>

      <div className="table-wrap">
        {tableTab === "processes" && (
          <table className="data-table">
            <thead>
              <tr>
                <th className="num">PID</th>
                <th>Name</th>
                <th className="num">Threads</th>
                <th className="num">Maps</th>
                <th className="num">Private Mem</th>
                <th className="num">Objects</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.processes.map((p) => (
                <tr
                  key={p.pid}
                  className={selectedPid === p.pid ? "row-selected" : "row-clickable"}
                  onClick={() => setSelectedPid(selectedPid === p.pid ? null : p.pid)}
                >
                  <td className="num mono">{p.pid}</td>
                  <td className="mono">{exeBase(p.exe)}</td>
                  <td className="num mono">{p.threads}</td>
                  <td className="num mono">{p.mapCount}</td>
                  <td className="num mono">{formatBytes(p.privateMemBytes)}</td>
                  <td className="num mono">{p.objects.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tableTab === "threads" && (
          <>
            <p className="muted" style={{ fontSize: "12.5px", marginTop: 0 }}>
              The snapshot stores per-process thread COUNTS only — per-thread names, states and CPU
              come from live <code>pidin threads</code>, which needs the backend. Counts below are
              real.
            </p>
            <table className="data-table">
              <thead>
                <tr>
                  <th className="num">PID</th>
                  <th>Process</th>
                  <th className="num">Threads</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.processes.map((p) => (
                  <tr key={p.pid}>
                    <td className="num mono">{p.pid}</td>
                    <td className="mono">{exeBase(p.exe)}</td>
                    <td className="num mono">{p.threads}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {tableTab === "memory" && (
          <>
            <p className="muted" style={{ fontSize: "12.5px", marginTop: 0 }}>
              The snapshot stores private bytes plus the mapped objects per process — the
              code/data/stack split of live <code>pidin mem</code> was not captured, so it is not
              shown. Totals below are real sums of the recorded maps.
            </p>
            <table className="data-table">
              <thead>
                <tr>
                  <th className="num">PID</th>
                  <th>Name</th>
                  <th className="num">Private Mem</th>
                  <th className="num">Mapped Total</th>
                  <th className="num">Maps</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.processes.map((p) => (
                  <tr key={p.pid}>
                    <td className="num mono">{p.pid}</td>
                    <td className="mono">{exeBase(p.exe)}</td>
                    <td className="num mono">{formatBytes(p.privateMemBytes)}</td>
                    <td className="num mono">
                      {formatBytes(p.objects.reduce((acc, o) => acc + o.size, 0))}
                    </td>
                    <td className="num mono">{p.mapCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>

      {/* Cross-link detail: objects mapped by the selected process */}
      {selectedProcess && (
        <div className="snapshot-detail">
          <div className="card-section-title">
            Objects mapped by PID {selectedProcess.pid} ({exeBase(selectedProcess.exe)}) —{" "}
            {selectedProcess.mapCount} maps
            {selectedProcess.exeImagePath && (
              <>
                {" · "}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => handleInspectObject(selectedProcess.exeImagePath as string)}
                >
                  View binary in Image Inspector →
                </button>
              </>
            )}
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Mapped object</th>
                  <th className="num">Mapped Size</th>
                  <th className="num">Maps</th>
                  <th>Image</th>
                </tr>
              </thead>
              <tbody>
                {selectedProcess.objects.map((o) => (
                  <tr
                    key={o.name}
                    className={selectedPath === o.imagePath && o.imagePath ? "row-selected" : ""}
                  >
                    <td className="mono">{o.name}</td>
                    <td className="num mono">{formatBytes(o.size)}</td>
                    <td className="num mono">{o.count}</td>
                    <td>
                      {o.imagePath ? (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => handleInspectObject(o.imagePath as string)}
                        >
                          View in image →
                        </button>
                      ) : (
                        <span className="muted">not in this IFS image</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
