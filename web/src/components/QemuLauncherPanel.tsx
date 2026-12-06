import React, { useMemo, useState } from "react";
import { getGate1BootLog } from "../data/loader";

interface Props {
  buildFilePath: string;
}

/**
 * QEMU Target Launcher — the console now shows the REAL recorded Gate 1
 * boot logs (qemu-serial.log + qemu-opt.log, 5 Dec 2026) instead of the
 * empty Day 3–4 placeholder.
 *
 * Honesty contract:
 * - The logs are verbatim (only ANSI/control chars stripped). The optimized
 *   log's `ldd:FATAL: Could not load library libjail.so.1` is shown and
 *   called out — it is real evidence, not hidden.
 * - Live build/boot buttons stay DISABLED: this static build has no host
 *   backend, so it cannot launch QEMU. The exact commands to reproduce the
 *   boot locally are shown instead (they ran on 5 Dec 2026).
 * - SDP is installed on the build host (~/qnx800/qnxsdp-env.sh) — the old
 *   "not installed yet" copy was stale and is removed.
 */
export const QemuLauncherPanel: React.FC<Props> = ({ buildFilePath }) => {
  const bootLog = useMemo(() => getGate1BootLog(), []);
  const [logTab, setLogTab] = useState<"original" | "optimized">("optimized");
  const activeLog = logTab === "original" ? bootLog.original : bootLog.optimized;

  const mkqnxCmd = "mkqnximage --type=qemu --arch=x86_64 --ssh-ident=$HOME/.ssh/id_ed25519.pub";
  const qemuCmd =
    "qemu-system-x86_64 -m 512 -smp 2 -machine q35 -accel tcg -nographic " +
    "-drive file=output/disk-qemu.vmdk,if=ide,format=vmdk " +
    "-netdev user,id=net0,hostfwd=tcp::2222-:22 -device e1000,netdev=net0";

  return (
    <section className="panel" aria-label="QEMU Launcher">
      <div className="panel-header">
        <div>
          <div className="title-with-badge">
            <h2 className="panel-title">QEMU Target Launcher</h2>
            <span className="badge badge-real">RECORDED BOOT — GATE 1</span>
          </div>
          <p className="panel-subtitle">
            Build a QNX 8.0 x86_64 IFS image via <code>mkqnximage</code> and boot it in QEMU with
            serial boot-log streaming and localhost SSH forwarding. The boot below is the real Gate
            1 run (5 Dec 2026): <code>{bootLog.banner}</code>, banner after{" "}
            {bootLog.bootSecondsToBanner} s, SSH up.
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
            <div className="command-preview-label">Reproduce this boot locally (verified 5 Des 2026)</div>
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
            <span className="status-dot status-recorded">Recorded · Gate 1, 5 Des 2026</span>
          </div>

          <div className="filter-bar">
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
              Optimized image ({bootLog.optimized.processCountAtBanner} procs at banner)
            </button>
          </div>

          <pre className="console-log" aria-label={`${activeLog.label} — recorded serial log`}>
            {activeLog.lines.join("\n")}
          </pre>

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
