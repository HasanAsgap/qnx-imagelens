import React, { useMemo, useState } from "react";
import { formatBytes } from "../data/loader";
import type { Analysis, AnalysisMode, GraphNode } from "../data/types";

interface Props {
  analysis: Analysis;
  mode: AnalysisMode;
  /** True for the measured real-image datasets (x86_64 / aarch64). */
  isRealDataset: boolean;
  selectedPath: string | null;
  onSelectPath: (path: string | null) => void;
  onSwitchToElfMode: () => void;
}

interface UniqueSizeNode {
  path: string;
  name: string;
  size: number;
  closureSize: number;
  occurrences: number;
  category: "library" | "executable" | "missing" | "other";
}

interface TreemapRect {
  node: UniqueSizeNode;
  x: number;
  y: number;
  w: number;
  h: number;
  metric: number;
}

/**
 * Simple deterministic slice-and-dice / two-row treemap layout in pure math
 * (no external chart library) producing crisp non-overlapping SVG tiles.
 */
function layoutTreemap(
  items: { node: UniqueSizeNode; metric: number }[],
  width: number,
  height: number,
): TreemapRect[] {
  const valid = items.filter((it) => it.metric > 0).sort((a, b) => b.metric - a.metric);
  if (valid.length === 0) return [];

  const rects: TreemapRect[] = [];

  function partition(
    slice: { node: UniqueSizeNode; metric: number }[],
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    if (slice.length === 0 || w <= 0 || h <= 0) return;
    if (slice.length === 1) {
      rects.push({ node: slice[0].node, x, y, w, h, metric: slice[0].metric });
      return;
    }

    const total = slice.reduce((sum, it) => sum + it.metric, 0);
    // Split into two balanced halves by cumulative weight
    let acc = 0;
    let splitIdx = 1;
    for (let i = 0; i < slice.length - 1; i++) {
      acc += slice[i].metric;
      splitIdx = i + 1;
      if (acc >= total * 0.45) break;
    }

    const first = slice.slice(0, splitIdx);
    const second = slice.slice(splitIdx);
    const firstSum = first.reduce((s, it) => s + it.metric, 0);
    const ratio = total > 0 ? firstSum / total : 0.5;

    if (w >= h) {
      const w1 = w * ratio;
      partition(first, x, y, w1, h);
      partition(second, x + w1, y, w - w1, h);
    } else {
      const h1 = h * ratio;
      partition(first, x, y, w, h1);
      partition(second, x, y + h1, w, h - h1);
    }
  }

  partition(valid, 0, 0, width, height);
  return rects;
}

function classifyNode(node: GraphNode, missingSet: Set<string>): UniqueSizeNode["category"] {
  if (missingSet.has(node.path)) return "missing";
  if (node.name.includes(".so")) return "library";
  if (node.path.startsWith("/bin/") || node.path.startsWith("/usr/bin/")) return "executable";
  return "other";
}

export const SizeBreakdownPanel: React.FC<Props> = ({
  analysis,
  mode,
  isRealDataset,
  selectedPath,
  onSelectPath,
  onSwitchToElfMode,
}) => {
  const [metricMode, setMetricMode] = useState<"closure" | "self">("closure");

  const missingSet = useMemo(
    () => new Set(analysis.missingLibraries.map((m) => m.neededBy)),
    [analysis.missingLibraries],
  );

  const uniqueNodes = useMemo<UniqueSizeNode[]>(() => {
    const map = new Map<string, UniqueSizeNode>();
    for (const n of analysis.nodes) {
      const existing = map.get(n.path);
      if (existing) {
        existing.occurrences += 1;
      } else {
        map.set(n.path, {
          path: n.path,
          name: n.name,
          size: n.size,
          closureSize: n.closureSize,
          occurrences: 1,
          category: classifyNode(n, missingSet),
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      metricMode === "closure"
        ? b.closureSize - a.closureSize || b.size - a.size
        : b.size - a.size || b.closureSize - a.closureSize,
    );
  }, [analysis.nodes, missingSet, metricMode]);

  const sizedNodes = useMemo(
    () => uniqueNodes.filter((n) => n.size > 0 || n.closureSize > 0),
    [uniqueNodes],
  );

  const maxBarValue = useMemo(() => {
    let max = 0;
    for (const n of sizedNodes) {
      if (n.closureSize > max) max = n.closureSize;
      if (n.size > max) max = n.size;
    }
    return max || 1;
  }, [sizedNodes]);

  const treemapWidth = 640;
  const treemapHeight = 260;

  const treemapRects = useMemo(
    () =>
      layoutTreemap(
        sizedNodes.map((node) => ({
          node,
          metric: metricMode === "closure" ? node.closureSize : node.size,
        })),
        treemapWidth,
        treemapHeight,
      ),
    [sizedNodes, metricMode],
  );

  const uniqueTotalSelf = useMemo(
    () => uniqueNodes.reduce((sum, n) => sum + n.size, 0),
    [uniqueNodes],
  );

  return (
    <section className="panel" aria-label="Size Breakdown">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Size Breakdown &amp; Dependency Closure</h2>
          <p className="panel-subtitle">
            Compare each binary&apos;s own footprint against its full transitive{" "}
            <code>DT_NEEDED</code> closure
            {mode === "withElfs"
              ? isRealDataset
                ? " (measured ELF64 sizes from the real QNX image)"
                : " (sample fixture sizes)"
              : ""}
          </p>
        </div>
        <div className="segmented-control" role="group" aria-label="Treemap metric">
          <button
            type="button"
            className={metricMode === "closure" ? "active" : ""}
            onClick={() => setMetricMode("closure")}
          >
            Closure Size
          </button>
          <button
            type="button"
            className={metricMode === "self" ? "active" : ""}
            onClick={() => setMetricMode("self")}
          >
            Self Size
          </button>
        </div>
      </div>

      {sizedNodes.length === 0 ? (
        <div className="empty-state-box">
          <div className="empty-state-title">
            No ELF byte sizes in Buildfile-Only mode (total: 0 B)
          </div>
          <p className="empty-state-text">
            A QNX <code>.build</code> file declares target paths and attributes, not compiled binary
            sizes. In raw buildfile-only mode (<code>imagelens analyze &lt;file.build&gt; --json</code>),
            every node reports <code>0 B</code> until you pass <code>--elf-dir &lt;dir&gt;</code>{" "}
            pointing to ELF64 binaries.
          </p>
          <button type="button" className="btn-primary" onClick={onSwitchToElfMode}>
            Switch to ELF Mode (--elf-dir)
          </button>
        </div>
      ) : (
        <div className="size-layout">
          {/* SVG Treemap */}
          <div className="size-card">
            <div className="size-card-head">
              <span className="size-card-title">
                {metricMode === "closure" ? "Closure Size Treemap" : "Self Size Treemap"}
              </span>
              <span className="muted mono">
                CLI total: {formatBytes(analysis.totalSize)} · unique files:{" "}
                {formatBytes(uniqueTotalSelf)}
              </span>
            </div>

            <div className="treemap-wrap">
              <svg
                viewBox={`0 0 ${treemapWidth} ${treemapHeight}`}
                className="treemap-svg"
                role="img"
                aria-label="Image size treemap"
              >
                {treemapRects.map((r) => {
                  const isSelected = selectedPath === r.node.path;
                  const pad = 2.5;
                  const rx = r.x + pad;
                  const ry = r.y + pad;
                  const rw = Math.max(0, r.w - pad * 2);
                  const rh = Math.max(0, r.h - pad * 2);
                  const showLabel = rw > 56 && rh > 28;
                  const showSub = rw > 72 && rh > 46;
                  return (
                    <g
                      key={r.node.path}
                      className={`treemap-tile cat-${r.node.category} ${
                        isSelected ? "selected" : ""
                      }`}
                      onClick={() =>
                        onSelectPath(isSelected ? null : r.node.path)
                      }
                    >
                      <title>
                        {`${r.node.path}\nSelf: ${formatBytes(r.node.size)}\nClosure: ${formatBytes(
                          r.node.closureSize,
                        )}`}
                      </title>
                      <rect x={rx} y={ry} width={rw} height={rh} rx={5} />
                      {showLabel && (
                        <text x={rx + 8} y={ry + 19} className="treemap-name">
                          {r.node.name}
                        </text>
                      )}
                      {showSub && (
                        <text x={rx + 8} y={ry + 36} className="treemap-meta">
                          {formatBytes(r.metric)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="legend-row">
              <span className="legend-item">
                <i className="swatch swatch-lib" /> Shared library (.so)
              </span>
              <span className="legend-item">
                <i className="swatch swatch-exec" /> Executable
              </span>
              <span className="legend-item">
                <i className="swatch swatch-missing" /> Has missing DT_NEEDED
              </span>
            </div>
          </div>

          {/* Self vs Closure Bar Chart */}
          <div className="size-card">
            <div className="size-card-head">
              <span className="size-card-title">Self vs. Transitive Closure Bars</span>
              <span className="muted">Solid = self · translucent = dependency closure</span>
            </div>

            <div className="bars-list">
              {sizedNodes.map((n) => {
                const isSelected = selectedPath === n.path;
                const selfPct = Math.max(2, (n.size / maxBarValue) * 100);
                const closurePct = Math.max(selfPct, (n.closureSize / maxBarValue) * 100);
                const overhead = Math.max(0, n.closureSize - n.size);
                return (
                  <button
                    key={n.path}
                    type="button"
                    className={`bar-row ${isSelected ? "selected" : ""}`}
                    onClick={() => onSelectPath(isSelected ? null : n.path)}
                  >
                    <div className="bar-label-row">
                      <span className="mono bar-path">
                        {n.path}
                        {n.occurrences > 1 && (
                          <span className="badge badge-warn">×{n.occurrences}</span>
                        )}
                        {n.category === "missing" && (
                          <span className="badge badge-danger">missing dep</span>
                        )}
                      </span>
                      <span className="mono bar-numbers">
                        {formatBytes(n.size)}
                        {overhead > 0 && (
                          <span className="muted"> → {formatBytes(n.closureSize)}</span>
                        )}
                      </span>
                    </div>
                    <div className="bar-track">
                      <div
                        className={`bar-closure cat-${n.category}`}
                        style={{ width: `${closurePct}%` }}
                      />
                      <div
                        className={`bar-self cat-${n.category}`}
                        style={{ width: `${selfPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
