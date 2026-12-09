import React, { useMemo, useState } from "react";
import { getGate1BootLog } from "../data/loader";

interface Props {
  buildFilePath: string;
}

/**
 * Recorded Boot — the console shows the REAL recorded Gate 1 boot logs
 * (qemu-serial.log + qemu-opt.log, 5 Dec 2026; qemu-9lib.log, 10 Dec 2026)
 * instead of a live session.
 *
 * Honesty contract:
 * - The logs are verbatim (only ANSI/control chars stripped). The 11-lib
 *   comparison log's `ldd:FATAL: Could not load library libjail.so.1` is
 *   shown and called out — it is real evidence, not hidden. The shipped
 *   9-lib log (default tab) has 0 `ldd:FATAL`.
 * - Live build/boot buttons stay DISABLED: this static build has no host
 *   backend, so it cannot launch QEMU. The exact commands to reproduce the
 *   boot locally are shown instead (they ran on 5 Dec 2026).
 * - SDP is installed on the build host (~/qnx800/qnxsdp-env.sh) — the old
 *   "not installed yet" copy was stale and is removed.
 */
export const QemuLauncherPanel: React.FC<Props> = ({ buildFilePath }) => {
  const bootLog = useMemo(() => getGate1BootLog(), []);
  const [logTab, setLogTab] = useState<"original" | "optimized" | "shipped">("shipped");
  const activeLog =
    logTab === "original" ? bootLog.original : logTab === "optimized" ? bootLog.optimized : bootLog.shipped;

  const mkqnxCmd = "mkqnximage --type=qemu --arch=x86_64 --ssh-ident=$HOME/.ssh/id_ed25519.pub";
  const qemuCmd =
    "qemu-system-x86_64 -m 512 -smp 2 -machine q35 -accel tcg -nographic " +
    "-drive file=output/disk-qemu.vmdk,if=ide,format=vmdk " +
    "-netdev user,id=net0,hostfwd=tcp::2222-:22 -device e1000,netdev=net0";

  return (
    <section className="panel" aria-label="Recorded Boot">
      <div className="panel-header">
        <div>
          <div className="title-with-badge">
            <h2 className="panel-title">Recorded Boot — QEMU Target</h2>
            <span className="badge badge-real">RECORDED BOOT — GATE 1 + SHIPPED 9-LIB</span>
          </div>
          <p className="panel-subtitle">
            Build a QNX 8.0 x86_64 IFS image via <code>mkqnximage</code> and boot it in QEMU with
            serial boot-log streaming and localhost SSH forwarding. The boot below is a real
            recorded run: <code>{bootLog.banner}</code>, banner after{" "}
            {bootLog.bootSecondsToBanner} s, SSH up. Default tab is the <strong>shipped 9-lib
            re-boot (10 Dec 2026, 0 <code>ldd:FATAL</code>)</strong>; the 11-lib comparison tab
            shows the one <code>ldd:FATAL</code> that is why it is not shipped.
          </p>
        </div>
      </div>

      <div className="recorded-banner" role="status">
        <div className="recorded-banner-icon" aria-hidden="true">
          REC
        </div>
        <div>
          <div className="recorded-banner-title">
            Recorded evidence — Gate 1 boot, 5 Dec 2026 (not a live session)
          </div>
          <p className="sdp-gate-body">
            SDP 8.0 is installed on the build host (<code>~/qnx800/qnxsdp-env.sh</code>) and this
            image was built and booted for real. This static web build has no host backend, so it
            cannot launch QEMU live — the console shows the recorded serial log verbatim, and the
            commands below reproduce the boot locally.
          </p>
        </div>
      </div>

      <div className="launcher-grid">
        {/* Configuration Form — still locked (no backend), but honest about why */}
        <form className="config-card" onSubmit={(e) => e.preventDefault()}>
          <div className="card-section-title">Target Launch Configuration (Locked — no backend)</div>

          <div className="form-grid">
            <label className="field field-full">
              <span className="field-label">Buildfile / IFS Image Path</span>
              <input
                type="text"
                value={buildFilePath}
                disabled
                readOnly
                className="mono"
              />
            </label>

            <label className="field">
              <span className="field-label">Target Architecture</span>
              <select disabled value="x86_64">
                <option value="x86_64">x86_64 (QEMU x86pc)</option>
              </select>
            </label>

            <label className="field">
              <span className="field-label">Guest RAM</span>
              <select disabled value="512">
                <option value="512">512 MB (safe TCG/WSL2 default)</option>
                <option value="1024">1024 MB</option>
              </select>
            </label>

            <label className="field">
              <span className="field-label">Guest vCPUs</span>
              <select disabled value="2">
                <option value="2">2 vCPU</option>
                <option value="4">4 vCPU</option>
              </select>
            </label>

            <label className="field">
              <span className="field-label">SSH Forward Port (Host → Guest :22)</span>
              <input type="number" value={2222} disabled readOnly className="mono" />
            </label>

            <label className="field">
              <span className="field-label">QEMU Accelerator</span>
              <select disabled value="tcg">
                <option value="tcg">TCG (software emulation, no KVM)</option>
                <option value="kvm">KVM (when /dev/kvm available)</option>
              </select>
            </label>

            <label className="field">
              <span className="field-label">SSH Identity Key</span>
              <input
                type="text"
                value="~/.ssh/id_ed25519.pub"
                disabled
                readOnly
                className="mono"
              />
            </label>
          </div>

          <div className="command-preview-box">
            <div className="command-preview-label">Reproduce this boot locally (verified 5 Dec 2026)</div>
            <pre className="code-block">
              {`# 1. Source QNX SDP 8.0 environment & build image\nsource ~/qnx800/qnxsdp-env.sh\n${mkqnxCmd}\n\n# 2. Boot reduced-footprint QEMU guest (512 MB, 2 vCPU, SSH :2222)\n${qemuCmd}`}
            </pre>
          </div>

          <div className="action-row">
            <button
              type="button"
              className="btn-disabled"
              disabled
              title="Live launch needs a host backend — this static build shows the recorded Gate 1 boot instead."
            >
              Build with mkqnximage (live — needs backend)
            </button>
            <button
              type="button"
              className="btn-disabled"
              disabled
              title="Live launch needs a host backend — this static build shows the recorded Gate 1 boot instead."
            >
              Boot QNX 8.0 in QEMU (live — needs backend)
            </button>
            <button type="button" className="btn-disabled" disabled>
              Stop VM
            </button>
          </div>
        </form>

        {/* Recorded Serial Console — real Gate 1 logs */}
        <div className="console-card">
          <div className="console-header">
            <span className="card-section-title">Serial Boot Console — Recorded</span>
            <span className="status-dot status-recorded">Recorded · Gate 1, 5 Dec 2026</span>
          </div>

          <div className="filter-bar">
            <button
              type="button"
              className={`filter-pill ${logTab === "shipped" ? "active" : ""}`}
              onClick={() => setLogTab("shipped")}
            >
              Shipped 9-lib image · 0 ldd:FATAL (10 Dec 2026)
            </button>
            <button
              type="button"
              className={`filter-pill ${logTab === "original" ? "active" : ""}`}
              onClick={() => setLogTab("original")}
            >
              Original image ({bootLog.original.processCountAtBanner} procs at banner)
            </button>
            <button
              type="button"
              className={`filter-pill ${logTab === "optimized" ? "active" : ""}`}
              onClick={() => setLogTab("optimized")}
            >
              11-lib comparison ({bootLog.optimized.processCountAtBanner} procs at banner · 1 ldd:FATAL)
            </button>
          </div>

          <pre className="console-log" aria-label={`${activeLog.label} — recorded serial log`}>
            {activeLog.lines.join("\n")}
          </pre>

          {logTab === "shipped" && (
            <div className="ok-callout" role="note">
              <strong>No boot-time errors in this log:</strong> 0 <code>ldd:FATAL</code>,{" "}
              <code>Startup complete</code>, same 19 processes in the pidin snapshot. This is the
              shipped variant — the two guard-kept libraries (<code>libjail.so.1</code>,{" "}
              <code>libslog2parse.so.1</code>) are what make the re-boot clean. See the Gate 1 Diff
              panel.
            </div>
          )}

          {activeLog.fatalLines.length > 0 && (
            <div className="fatal-callout" role="note">
              <strong>Boot-time error in this log (not in the original):</strong>{" "}
              {activeLog.fatalLines.join("; ")} — io-sock dlopens libjail.so.1 at startup; the
              library was removed as dead. Networking still comes up and all 19 processes are
              present in the pidin snapshot, but jail enforcement inside io-sock may be silently
              off. See the Gate 1 Diff disclosure.
            </div>
          )}

          <ul className="prereq-checklist">
            <li>
              <span className="check-done">✓</span> QNX SDP 8.0 installed (
              <code>~/qnx800/qnxsdp-env.sh</code>)
            </li>
            <li>
              <span className="check-done">✓</span> Real x86_64 QEMU image built via{" "}
              <code>mkqnximage</code> (IFS 10,852,928 B)
            </li>
            <li>
              <span className="check-done">✓</span> Booted <code>qemu-system-x86_64</code> —{" "}
              <code>Startup complete</code>, banner {bootLog.banner}
            </li>
            <li>
              <span className="check-done">✓</span> SSH verified on <code>localhost:2222</code> —
              collector ran, 19 processes, 0 errors
            </li>
          </ul>

          <p className="muted" style={{ fontSize: "12px", margin: 0 }}>
            {bootLog.phaseNote}
          </p>
        </div>
      </div>
    </section>
  );
};
