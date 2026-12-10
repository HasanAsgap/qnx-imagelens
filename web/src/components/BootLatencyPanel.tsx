import rawLatency from "../data/boot-latency.json";

interface LatencySide {
  n: number;
  medianMs: number;
  minMs: number;
  maxMs: number;
  q1Ms?: number;
  q3Ms?: number;
  iqrMs?: number;
}

interface LatencyRound {
  round: string;
  date: string;
  snapshotFlag: boolean;
  fullBoot: {
    stock: LatencySide;
    optimized: LatencySide;
    deltaMs: number;
    deltaPct: number;
  };
  allRuns: {
    stockMedianMs: number;
    optimizedMedianMs: number;
    deltaMs: number;
  };
  rssPeakKb: {
    stockMedian: number;
    optimizedMedian: number;
    deltaKb: number;
    fullBootStockMedian: number;
    fullBootOptimizedMedian: number;
    fullBootDeltaKb: number;
  };
  degradedRuns: number;
  totalRuns: number;
  note: string;
}

interface LatencyData {
  method: string;
  rounds: LatencyRound[];
  honestNote: string;
}

const data = rawLatency as unknown as LatencyData;

function fmtMs(ms: number): string {
  return `${ms.toLocaleString("en-US")} ms`;
}

export function BootLatencyPanel() {
  return (
    <section className="panel" aria-label="Measured boot latency">
      <div className="panel-header">
        <h2 className="panel-title">Boot latency — measured, not estimated</h2>
        <span className="panel-tag">QEMU 8.2.2 TCG · 10 boots per variant</span>
      </div>
      <p className="panel-intro">
        Wall-clock launch to the <code>Startup complete</code> serial marker, stock IFS
        (10,852,928 B) vs shipped 9-lib IFS (10,453,972 B). {data.method}
      </p>
      {data.rounds.map((round) => (
        <div key={round.round} className="latency-round">
          <h3>
            Round {round.round} — {round.date}
            {round.snapshotFlag ? " · QEMU -snapshot (immutable disk)" : " · shared disk"}
          </h3>
          <table className="data-table">
            <thead>
              <tr>
                <th>Like-for-like full boots</th>
                <th>Stock</th>
                <th>Optimized 9-lib</th>
                <th>Delta</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Median (n)</td>
                <td className="mono">
                  {fmtMs(round.fullBoot.stock.medianMs)} (n={round.fullBoot.stock.n})
                </td>
                <td className="mono">
                  {fmtMs(round.fullBoot.optimized.medianMs)} (n={round.fullBoot.optimized.n})
                </td>
                <td className="mono">
                  {fmtMs(round.fullBoot.deltaMs)} ({round.fullBoot.deltaPct}%)
                </td>
              </tr>
              <tr>
                <td>IQR — interquartile range (Q1–Q3)</td>
                <td className="mono">
                  {round.fullBoot.stock.iqrMs !== undefined &&
                  round.fullBoot.stock.q1Ms !== undefined &&
                  round.fullBoot.stock.q3Ms !== undefined
                    ? `${fmtMs(round.fullBoot.stock.iqrMs)} (Q1 ${fmtMs(round.fullBoot.stock.q1Ms)} – Q3 ${fmtMs(round.fullBoot.stock.q3Ms)})`
                    : "—"}
                </td>
                <td className="mono">
                  {round.fullBoot.optimized.iqrMs !== undefined &&
                  round.fullBoot.optimized.q1Ms !== undefined &&
                  round.fullBoot.optimized.q3Ms !== undefined
                    ? `${fmtMs(round.fullBoot.optimized.iqrMs)} (Q1 ${fmtMs(round.fullBoot.optimized.q1Ms)} – Q3 ${fmtMs(round.fullBoot.optimized.q3Ms)})`
                    : "—"}
                </td>
                <td className="muted">spread, not an effect</td>
              </tr>
              <tr>
                <td>Range</td>
                <td className="mono">
                  {fmtMs(round.fullBoot.stock.minMs)} – {fmtMs(round.fullBoot.stock.maxMs)}
                </td>
                <td className="mono">
                  {fmtMs(round.fullBoot.optimized.minMs)} –{" "}
                  {fmtMs(round.fullBoot.optimized.maxMs)}
                </td>
                <td className="muted">—</td>
              </tr>
              <tr>
                <td>All runs median (incl. degraded)</td>
                <td className="mono">{fmtMs(round.allRuns.stockMedianMs)}</td>
                <td className="mono">{fmtMs(round.allRuns.optimizedMedianMs)}</td>
                <td className="mono">{fmtMs(round.allRuns.deltaMs)}</td>
              </tr>
              <tr>
                <td>Peak RSS, QEMU process (median)</td>
                <td className="mono">
                  {(round.rssPeakKb.stockMedian / 1024).toFixed(1)} MiB
                </td>
                <td className="mono">
                  {(round.rssPeakKb.optimizedMedian / 1024).toFixed(1)} MiB
                </td>
                <td className="mono">
                  {(round.rssPeakKb.deltaKb / 1024).toFixed(1)} MiB
                </td>
              </tr>
            </tbody>
          </table>
          <p className="muted">
            Degraded runs excluded from the like-for-like median: {round.degradedRuns} of{" "}
            {round.totalRuns}. {round.note}
          </p>
        </div>
      ))}
      <p className="honest-note">
        <strong>Read before quoting:</strong> {data.honestNote}
      </p>
    </section>
  );
}
