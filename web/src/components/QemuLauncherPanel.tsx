import React from "react";

interface Props {
  buildFilePath: string;
}

export const QemuLauncherPanel: React.FC<Props> = ({ buildFilePath }) => {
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
            <span className="badge badge-sdp">Requires SDP 8.0 + QEMU — connects on Day 3–4</span>
          </div>
          <p className="panel-subtitle">
            Build a QNX 8.0 x86_64 IFS image via <code>mkqnximage</code> and boot it in QEMU with
            serial boot-log streaming and localhost SSH forwarding.
          </p>
        </div>
      </div>

      {/* Explicit Day 3-4 Requirement Banner */}
      <div className="sdp-gate-banner" role="status">
        <div className="sdp-gate-icon" aria-hidden="true">
          SDP
        </div>
        <div>
          <div className="sdp-gate-title">
            Requires SDP 8.0 + QEMU — connects on Day 3–4
          </div>
          <p className="sdp-gate-body">
            Launcher controls are intentionally disabled in this Day 1–2 host scaffold because QNX
            SDP 8.0 (<code>qnxsdp-env.sh</code>, <code>mkqnximage</code>, and QNX target binaries) is
            not installed on this build host yet. No simulated boot log is shown here — once SDP 8.0
            is installed on Day 3–4, this panel invokes the host backend to build and stream real QEMU
            serial output.
          </p>
        </div>
      </div>

      <div className="launcher-grid">
        {/* Disabled Configuration Form */}
        <form className="config-card" onSubmit={(e) => e.preventDefault()}>
          <div className="card-section-title">Target Launch Configuration (Locked)</div>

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
            <div className="command-preview-label">Planned Day 3–4 Host Invocations</div>
            <pre className="code-block">
              {`# 1. Source QNX SDP 8.0 environment & build image\nsource ~/qnx800/qnxsdp-env.sh\n${mkqnxCmd}\n\n# 2. Boot reduced-footprint QEMU guest (512 MB, 2 vCPU, SSH :2222)\n${qemuCmd}`}
            </pre>
          </div>

          <div className="action-row">
            <button type="button" className="btn-disabled" disabled>
              Build with mkqnximage
            </button>
            <button type="button" className="btn-disabled" disabled>
              Boot QNX 8.0 in QEMU
            </button>
            <button type="button" className="btn-disabled" disabled>
              Stop VM
            </button>
          </div>
        </form>

        {/* Honest Empty Serial Console */}
        <div className="console-card">
          <div className="console-header">
            <span className="card-section-title">Serial Boot Console Stream</span>
            <span className="status-dot status-offline">Offline · No VM Running</span>
          </div>
          <div className="console-empty-state">
            <div className="empty-state-title">Waiting for QNX SDP 8.0 + QEMU (Day 3–4)</div>
            <p className="empty-state-text">
              No fake or pre-canned boot output is rendered here. When connected to a live QEMU
              session, this console will stream the real QNX Neutrino startup banner (
              <code>QNX noname 8.0.0 ... x86pc x86_64</code>), <code>.script</code> service
              initialization, and SSH readiness status.
            </p>
            <ul className="prereq-checklist">
              <li>
                <span className="check-pending">○</span> Install QNX SDP 8.0 (
                <code>~/qnx800/qnxsdp-env.sh</code>)
              </li>
              <li>
                <span className="check-pending">○</span> Build real x86_64 QEMU image via{" "}
                <code>mkqnximage</code>
              </li>
              <li>
                <span className="check-pending">○</span> Boot <code>qemu-system-x86_64</code> &amp;
                verify SSH on <code>localhost:2222</code>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
};
