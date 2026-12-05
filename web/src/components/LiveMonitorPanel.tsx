import React, { useState } from "react";

type MonitorTableTab = "processes" | "threads" | "memory";

export const LiveMonitorPanel: React.FC = () => {
  const [tableTab, setTableTab] = useState<MonitorTableTab>("processes");

  return (
    <section className="panel" aria-label="Live Target Monitor">
      <div className="panel-header">
        <div>
          <div className="title-with-badge">
            <h2 className="panel-title">Live QNX Target Monitor (pidin)</h2>
            <span className="badge badge-sdp">Requires SDP 8.0 + QEMU — connects on Day 3–4</span>
          </div>
          <p className="panel-subtitle">
            Polls a running QNX 8.0 target over SSH (<code>pidin</code>, <code>pidin threads</code>,{" "}
            <code>pidin mem</code>) to inspect live processes, scheduling priorities, and memory
            regions.
          </p>
        </div>
      </div>

      {/* Explicit Day 3-4 Requirement Banner */}
      <div className="sdp-gate-banner" role="status">
        <div className="sdp-gate-icon" aria-hidden="true">
          SSH
        </div>
        <div>
          <div className="sdp-gate-title">
            Requires SDP 8.0 + QEMU — connects on Day 3–4
          </div>
          <p className="sdp-gate-body">
            Live telemetry tables are disabled and intentionally empty — QNX ImageLens never displays
            fabricated <code>pidin</code> rows as real OS output. Connect to a booted QNX 8.0 QEMU
            target on Day 3–4 (via <code>ssh -p 2222 root@localhost</code>) to populate live process,
            thread, and memory tables. Day 5 stretch: optional native QNX C resource manager probe at{" "}
            <code>/dev/imagelens</code> using <code>ChannelCreate</code> / <code>MsgSend</code>.
          </p>
        </div>
      </div>

      {/* Disabled Connection Bar */}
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
        <label className="field-inline">
          <span className="field-label">Transport</span>
          <select disabled value="ssh-pidin">
            <option value="ssh-pidin">SSH pidin (Day 3–4 MVP)</option>
            <option value="resmgr">/dev/imagelens resmgr (Day 5 stretch)</option>
          </select>
        </label>
        <button type="button" className="btn-disabled" disabled>
          Connect Monitor
        </button>
      </div>

      {/* Honest Null Summary Tiles */}
      <div className="monitor-kpi-grid">
        <div className="mini-kpi">
          <span className="mini-kpi-label">Active Processes</span>
          <strong className="mono muted">—</strong>
          <span className="mini-kpi-hint">from pidin</span>
        </div>
        <div className="mini-kpi">
          <span className="mini-kpi-label">Total Threads</span>
          <strong className="mono muted">—</strong>
          <span className="mini-kpi-hint">from pidin threads</span>
        </div>
        <div className="mini-kpi">
          <span className="mini-kpi-label">Target Memory</span>
          <strong className="mono muted">—</strong>
          <span className="mini-kpi-hint">from pidin mem</span>
        </div>
        <div className="mini-kpi">
          <span className="mini-kpi-label">Session State</span>
          <strong className="mono text-warn">Disconnected</strong>
          <span className="mini-kpi-hint">awaiting QEMU target</span>
        </div>
      </div>

      {/* Real-Schema pidin Table Shells */}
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
          Threads (<code>pidin threads</code>)
        </button>
        <button
          type="button"
          className={`filter-pill ${tableTab === "memory" ? "active" : ""}`}
          onClick={() => setTableTab("memory")}
        >
          Memory (<code>pidin mem</code>)
        </button>
      </div>

      <div className="table-wrap">
        {tableTab === "processes" && (
          <table className="data-table">
            <thead>
              <tr>
                <th className="num">PID</th>
                <th className="num">TID</th>
                <th>Name</th>
                <th className="num">Prio</th>
                <th>State</th>
                <th>Blocked</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={6} className="monitor-empty-cell">
                  <div className="empty-state-title">No live process data — target disconnected</div>
                  <p className="muted">
                    Requires SDP 8.0 + QEMU (Day 3–4). Once connected, this table parses live stdout
                    from <code>ssh -p 2222 root@localhost pidin</code>.
                  </p>
                </td>
              </tr>
            </tbody>
          </table>
        )}

        {tableTab === "threads" && (
          <table className="data-table">
            <thead>
              <tr>
                <th className="num">PID</th>
                <th className="num">TID</th>
                <th>Thread Name</th>
                <th>Policy</th>
                <th className="num">Priority</th>
                <th>State</th>
                <th className="num">CPU</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={7} className="monitor-empty-cell">
                  <div className="empty-state-title">No live thread data — target disconnected</div>
                  <p className="muted">
                    Requires SDP 8.0 + QEMU (Day 3–4). Once connected, this table parses live stdout
                    from <code>ssh -p 2222 root@localhost pidin threads</code>.
                  </p>
                </td>
              </tr>
            </tbody>
          </table>
        )}

        {tableTab === "memory" && (
          <table className="data-table">
            <thead>
              <tr>
                <th className="num">PID</th>
                <th>Name</th>
                <th className="num">Code</th>
                <th className="num">Data</th>
                <th className="num">Stack</th>
                <th className="num">Shared Libs</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={7} className="monitor-empty-cell">
                  <div className="empty-state-title">No live memory data — target disconnected</div>
                  <p className="muted">
                    Requires SDP 8.0 + QEMU (Day 3–4). Once connected, this table parses live stdout
                    from <code>ssh -p 2222 root@localhost pidin mem</code>.
                  </p>
                </td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
};
