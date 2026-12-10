import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatBytes, getGate1Dataset, getGate1Snapshots } from "../data/loader";
import type { Gate1Snapshot, Gate1SnapshotProcess } from "../data/types";

type MonitorTableTab = "processes" | "threads" | "memory";
type MonitorMode = "recorded" | "live";

/** Minimal shape of the raw imagelens-runtime/v1 snapshot the bridge serves. */
interface RawRuntimeMap {
  object?: string;
  size?: number;
}
interface RawRuntimeProcess {
  pid: number;
  exe: string;
  threads: number;
  privateMemBytes: number;
  maps: RawRuntimeMap[];
}
interface RawRuntimeSnapshot {
  schemaVersion?: number;
  target?: string;
  generatedIso?: string;
  errors?: number;
  processes?: RawRuntimeProcess[];
}

const DEFAULT_BRIDGE_URL = "http://127.0.0.1:8765/snapshot";

/**
 * Convert a raw imagelens-runtime/v1 snapshot (as served by
 * `imagelens serve`) into the display shape used by this panel — the
 * same aggregation the recorded datasets use (see
 * scripts/generate-gate1-data.py `trim_snapshot`): maps aggregated
 * per (process, object), imagePath by basename against the real
 * image nodes. No per-thread detail is synthesized. Returns null
 * when the payload is not a valid runtime snapshot.
 */
export function convertRuntimeSnapshot(
  raw: RawRuntimeSnapshot,
  nodeByBasename: Map<string, string>,
): Gate1Snapshot | null {
  if (raw.schemaVersion !== 1 || !Array.isArray(raw.processes)) return null;
  const base = (p: string): string => {
    const i = p.lastIndexOf("/");
    return i === -1 ? p : p.slice(i + 1);
  };
  const processes: Gate1SnapshotProcess[] = raw.processes
    .map((p) => {
      const agg = new Map<string, { name: string; size: number; count: number }>();
      for (const m of p.maps ?? []) {
        const name = m.object || "(anonymous)";
        const e = agg.get(name) ?? { name, size: 0, count: 0 };
        e.size += m.size ?? 0;
        e.count += 1;
        agg.set(name, e);
      }
      const objects = [...agg.values()]
        .sort((a, b) => b.size - a.size)
        .map((o) => ({
          name: o.name,
          size: o.size,
          count: o.count,
          imagePath: nodeByBasename.get(base(o.name)) ?? null,
        }));
      return {
        pid: p.pid,
        exe: p.exe,
        exeImagePath: nodeByBasename.get(base(p.exe)) ?? null,
        threads: p.threads,
        privateMemBytes: p.privateMemBytes,
        mapCount: (p.maps ?? []).length,
        objects,
      };
    })
    .sort((a, b) => a.pid - b.pid);
  const totalMaps = processes.reduce((acc, p) => acc + p.mapCount, 0);
  const distinct = new Set<string>();
  for (const p of raw.processes) {
    for (const m of p.maps ?? []) if (m.object) distinct.add(m.object);
  }
  return {
    id: "live-bridge",
    label: `Live — ${raw.target ?? "unknown target"}`,
    generatedIso: raw.generatedIso ?? "",
    errors: raw.errors ?? 0,
    processes,
    totalMaps,
    distinctObjects: distinct.size,
  };
}

interface Props {
  selectedPath: string | null;
  onSelectPath: (path: string | null) => void;
  /** Switch the workbench to the Image Inspector so a cross-linked path is visible. */
  onGoToInspector: () => void;
}

/**
 * Recorded Snapshot Replay + Live Bridge — populated with the REAL
 * x86_64 validation snapshots captured by imagelens-collector on the QEMU target
 * (5 Dec 2026), and (bridge mode) with live snapshots polled from
 * `imagelens serve` over SSH.
 *
 * Honesty contract of this panel:
 * - Every row comes from imagelens-runtime.json / imagelens-runtime2.json
 *   (recorded) or from the bridge's latest poll (live). Maps are
 *   aggregated per (process, object); no per-thread detail is
 *   synthesized (the snapshot stores thread COUNTS only) and no code/data/
 *   stack split is invented (pidin mem was not captured — private bytes and
 *   mapped totals are shown instead).
 * - Recorded mode is a REPLAY, not a live feed. Live mode is only live
 *   while a bridge is connected: the panel fetches
 *   http://127.0.0.1:8765/snapshot (default) every 2 s. With no bridge
 *   running it says so and shows how to start one — it never invents
 *   rows and never shows recorded data as if it were live.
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
  const nodeByBasename = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of getGate1Dataset().analysisWithElfs.nodes) {
      const base = n.path.split("/").pop() ?? n.path;
      if (!map.has(base)) map.set(base, n.path);
    }
    return map;
  }, []);
  const [snapshotId, setSnapshotId] = useState<string>("gate1-boot");
  const [tableTab, setTableTab] = useState<MonitorTableTab>("processes");
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [mode, setMode] = useState<MonitorMode>("recorded");
  const [bridgeUrl, setBridgeUrl] = useState<string>(DEFAULT_BRIDGE_URL);
  const [bridgeConnected, setBridgeConnected] = useState<boolean>(false);
  const [liveSnapshot, setLiveSnapshot] = useState<Gate1Snapshot | null>(null);
  const [liveTarget, setLiveTarget] = useState<string | null>(null);
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [lastPollIso, setLastPollIso] = useState<string | null>(null);
  const pollTimer = useRef<number | null>(null);

  const fetchLive = useCallback(async () => {
    try {
      const res = await fetch(bridgeUrl);
      if (!res.ok) throw new Error(`bridge answered HTTP ${res.status}`);
      const raw = (await res.json()) as RawRuntimeSnapshot;
      const converted = convertRuntimeSnapshot(raw, nodeByBasename);
      if (!converted) throw new Error("bridge snapshot is not an imagelens-runtime/v1 document");
      setLiveSnapshot(converted);
      setLiveTarget(raw.target ?? null);
      setBridgeError(null);
      setLastPollIso(new Date().toISOString());
    } catch (err) {
      setBridgeError((err as Error).message);
      setLastPollIso(new Date().toISOString());
    }
  }, [bridgeUrl, nodeByBasename]);

  useEffect(() => {
    if (!bridgeConnected) {
      if (pollTimer.current !== null) {
        window.clearInterval(pollTimer.current);
        pollTimer.current = null;
      }
      return;
    }
    void fetchLive();
    pollTimer.current = window.setInterval(() => void fetchLive(), 2000);
    return () => {
      if (pollTimer.current !== null) {
        window.clearInterval(pollTimer.current);
        pollTimer.current = null;
      }
    };
  }, [bridgeConnected, fetchLive]);

  const handleConnect = () => {
    setBridgeError(null);
    setBridgeConnected(true);
    setMode("live");
  };
  const handleDisconnect = () => {
    setBridgeConnected(false);
    setMode("recorded");
  };

  const snapshot = useMemo(
    () => snapshotsData.snapshots.find((s) => s.id === snapshotId) ?? snapshotsData.snapshots[0],
    [snapshotsData, snapshotId],
  );

  // Live mode shows the bridge snapshot when one has arrived; with no
  // snapshot yet the panel renders the not-connected state instead.
  const displaySnapshot: Gate1Snapshot | null =
    mode === "live" ? liveSnapshot : snapshot;

  const totalThreads = useMemo(
    () => (displaySnapshot?.processes ?? []).reduce((acc, p) => acc + p.threads, 0),
    [displaySnapshot],
  );
  const selectedProcess: Gate1SnapshotProcess | null = useMemo(
    () => displaySnapshot?.processes.find((p) => p.pid === selectedPid) ?? null,
    [displaySnapshot, selectedPid],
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
    <section className="panel" aria-label="Snapshot Replay and Live Bridge">
      <div className="panel-header">
        <div>
          <div className="title-with-badge">
            <h2 className="panel-title">
              {mode === "live" ? "Live Monitor — QNX Target (bridge)" : "Recorded Snapshot Replay — QNX Target (pidin)"}
            </h2>
            <span className="badge badge-real">
              {mode === "live" ? "LIVE — BRIDGE" : "RECORDED SNAPSHOT — REAL IMAGE"}
            </span>
          </div>
          <p className="panel-subtitle">
            {mode === "live" ? (
              <>
                Tables below show the latest snapshot polled live from{" "}
                <code>/dev/imagelens</code> on the target by <code>imagelens serve</code> — a fresh
                sample every 2 s, not a recording. Switch back to Recorded to replay the
                captured boot / re-boot snapshots.
              </>
            ) : (
              <>
                Tables below show the recorded snapshot captured by{" "}
                <code>imagelens-collector</code> on the QEMU target — not a live feed and not
                fabricated rows. For live data, start the bridge (below) and switch to Live.
              </>
            )}
          </p>
        </div>
      </div>

      {/* Mode toggle */}
      <div className="filter-bar" role="group" aria-label="Monitor mode">
        <button
          type="button"
          className={`filter-pill ${mode === "recorded" ? "active" : ""}`}
          onClick={() => setMode("recorded")}
        >
          Recorded replay
        </button>
        <button
          type="button"
          className={`filter-pill ${mode === "live" ? "active" : ""}`}
          onClick={() => setMode("live")}
        >
          Live bridge
        </button>
        {mode === "live" && bridgeConnected && (
          <span className="snapshot-replayed">
            {liveSnapshot ? (
              <>Polling {liveTarget ?? "target"} · last poll {lastPollIso ?? "—"}</>
            ) : (
              <>Waiting for the first snapshot…</>
            )}
            {bridgeError && <> · <span className="text-err">last poll failed: {bridgeError}</span></>}
          </span>
        )}
      </div>

      {/* Snapshot / Replay bar — recorded mode only */}
      {mode === "recorded" && (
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
              {s.id === "gate1-boot" ? "▶ Boot" : "▶ Re-boot"} · {s.generatedIso}
            </button>
          ))}
          <span className="snapshot-replayed">
            Replaying: <strong>{snapshot.label}</strong> · {snapshot.generatedIso} ·{" "}
            {snapshot.totalMaps.toLocaleString()} maps
          </span>
        </div>
      )}

      {mode === "recorded" && (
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
            Dead libs: <strong className="mono">11 → 0</strong> (see Diff)
          </span>
        </div>
      )}

      {/* Live bridge connection bar — the bridge is a local CLI, not a backend in this build */}
      <div className="monitor-connect-bar">
        <label className="field-inline">
          <span className="field-label">Bridge URL</span>
          <input
            type="text"
            value={bridgeUrl}
            onChange={(e) => setBridgeUrl(e.target.value)}
            disabled={bridgeConnected}
            className="mono"
            style={{ width: "300px" }}
            title="URL of the local imagelens serve bridge (/snapshot endpoint)"
          />
        </label>
        {bridgeConnected ? (
          <button type="button" className="btn" onClick={handleDisconnect}>
            Disconnect bridge
          </button>
        ) : (
          <button type="button" className="btn" onClick={handleConnect}>
            Connect live bridge
          </button>
        )}
        <span className="muted" style={{ fontSize: "12.5px" }}>
          Start the bridge first:{" "}
          <code>imagelens serve --ssh root@&lt;target&gt; --port 8765</code> (target must run the
          collector with <code>--serve</code>). Polls <code>/dev/imagelens</code> every 2 s.
        </span>
      </div>

      {/* No bridge yet — honest empty state, never recorded data passed off as live */}
      {mode === "live" && displaySnapshot === null && (
        <div className="snapshot-detail">
          <div className="card-section-title">No live snapshot yet</div>
          <p className="muted" style={{ fontSize: "13px" }}>
            {bridgeConnected
              ? "The bridge is connected but has not returned a valid snapshot yet. " +
                (bridgeError ? `Last poll failed: ${bridgeError}. ` : "") +
                "Check that the bridge is running and the target serves /dev/imagelens " +
                "(collector with --serve)."
              : "No bridge connected. Start it on your host, then press “Connect live bridge” above:"}
          </p>
          {!bridgeConnected && (
            <pre className="mono" style={{ fontSize: "12.5px", whiteSpace: "pre-wrap" }}>
              {`imagelens serve --ssh root@<target> --port 8765\n# then open this tab and press "Connect live bridge"`}
            </pre>
          )}
        </div>
      )}

      {displaySnapshot !== null && (
        <>
      {/* Real summary tiles from the snapshot */}
      <div className="monitor-kpi-grid">
        <div className="mini-kpi">
          <span className="mini-kpi-label">Active Processes</span>
          <strong className="mono">{displaySnapshot.processes.length}</strong>
          <span className="mini-kpi-hint">{mode === "live" ? "from live poll" : "from recorded snapshot"}</span>
        </div>
        <div className="mini-kpi">
          <span className="mini-kpi-label">Total Threads</span>
          <strong className="mono">{totalThreads}</strong>
          <span className="mini-kpi-hint">sum of per-process counts</span>
        </div>
        <div className="mini-kpi">
          <span className="mini-kpi-label">Total Maps</span>
          <strong className="mono">{displaySnapshot.totalMaps.toLocaleString()}</strong>
          <span className="mini-kpi-hint">{displaySnapshot.distinctObjects} distinct objects</span>
        </div>
        <div className="mini-kpi">
          <span className="mini-kpi-label">Session State</span>
          <strong className="mono text-ok">{mode === "live" ? "Live (bridge)" : "Recorded snapshot"}</strong>
          <span className="mini-kpi-hint">{displaySnapshot.generatedIso}</span>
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
              {displaySnapshot.processes.map((p) => (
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
              come from live <code>pidin threads</code>, which the snapshot format does not carry —
              the bridge serves the same snapshot document. Counts below are real.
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
                {displaySnapshot.processes.map((p) => (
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
                {displaySnapshot.processes.map((p) => (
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
        </>
      )}
    </section>
  );
};
