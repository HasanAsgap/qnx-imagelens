import React, { useMemo, useState } from "react";
import { formatBytes } from "../data/loader";
import type { Analysis, AnalysisMode } from "../data/types";

interface Props {
  analysis: Analysis;
  mode: AnalysisMode;
  selectedPath: string | null;
  onSelectPath: (path: string | null) => void;
  onSwitchToElfMode: () => void;
}

interface PositionedNode {
  id: string;
  label: string;
  sublabel: string;
  kind: "executable" | "mid-lib" | "base-lib" | "missing" | "isolated";
  x: number;
  y: number;
  w: number;
  h: number;
  occurrences: number;
  size: number;
  closureSize: number;
  hasMissingDep: boolean;
}

interface PositionedEdge {
  id: string;
  from: string;
  to: string;
  missing: boolean;
}

export const DependencyGraphPanel: React.FC<Props> = ({
  analysis,
  mode,
  selectedPath,
  onSelectPath,
  onSwitchToElfMode,
}) => {
  const [showIsolated, setShowIsolated] = useState(false);
  const [zoom, setZoom] = useState(1);

  const graph = useMemo(() => {
    // Deduplicate nodes by path, counting duplicates (e.g. /bin/ls in desktop.build)
    const nodeMap = new Map<
      string,
      { path: string; name: string; size: number; closureSize: number; occurrences: number }
    >();
    for (const n of analysis.nodes) {
      const prev = nodeMap.get(n.path);
      if (prev) {
        prev.occurrences += 1;
      } else {
        nodeMap.set(n.path, { ...n, occurrences: 1 });
      }
    }

    // Deduplicate edges
    const edgeSet = new Set<string>();
    const outMap = new Map<string, string[]>();
    const inMap = new Map<string, string[]>();
    const edges: PositionedEdge[] = [];

    for (const e of analysis.edges) {
      const key = `${e.from}=>${e.to}`;
      if (edgeSet.has(key)) continue;
      edgeSet.add(key);
      edges.push({ id: key, from: e.from, to: e.to, missing: false });
      outMap.set(e.from, [...(outMap.get(e.from) ?? []), e.to]);
      inMap.set(e.to, [...(inMap.get(e.to) ?? []), e.from]);
    }

    // Unique missing library nodes (prefixed so they cannot collide with image paths)
    const missingLibNames = new Set<string>();
    const callersWithMissing = new Set<string>();
    for (const m of analysis.missingLibraries) {
      const targetId = `missing:${m.library}`;
      missingLibNames.add(m.library);
      callersWithMissing.add(m.neededBy);
      const key = `${m.neededBy}=>${targetId}`;
      if (!edgeSet.has(key)) {
        edgeSet.add(key);
        edges.push({ id: key, from: m.neededBy, to: targetId, missing: true });
        outMap.set(m.neededBy, [...(outMap.get(m.neededBy) ?? []), targetId]);
        inMap.set(targetId, [...(inMap.get(targetId) ?? []), m.neededBy]);
      }
    }

    // Partition nodes into clear visual layers
    const col0: PositionedNode[] = []; // Executables / entrypoints
    const col1: PositionedNode[] = []; // Intermediate shared libs
    const col2: PositionedNode[] = []; // Core leaf libraries
    const col3: PositionedNode[] = []; // Missing libraries (alert lane)
    const isolated: PositionedNode[] = [];

    const NODE_W = 192;
    const NODE_H = 54;

    for (const n of nodeMap.values()) {
      const outDeg = (outMap.get(n.path) ?? []).length;
      const inDeg = (inMap.get(n.path) ?? []).length;
      const isLib = n.name.includes(".so");
      const hasMissing = callersWithMissing.has(n.path);

      if (outDeg === 0 && inDeg === 0) {
        if (!showIsolated && analysis.edges.length > 0) {
          continue;
        }
        isolated.push({
          id: n.path,
          label: n.name,
          sublabel: n.size > 0 ? formatBytes(n.size) : n.path,
          kind: isLib ? "base-lib" : "isolated",
          x: 0,
          y: 0,
          w: NODE_W,
          h: NODE_H,
          occurrences: n.occurrences,
          size: n.size,
          closureSize: n.closureSize,
          hasMissingDep: hasMissing,
        });
        continue;
      }

      if (!isLib || inDeg === 0) {
        col0.push({
          id: n.path,
          label: n.path,
          sublabel:
            n.size > 0
              ? `${formatBytes(n.size)} · closure ${formatBytes(n.closureSize)}`
              : "ELF executable",
          kind: "executable",
          x: 0,
          y: 0,
          w: NODE_W,
          h: NODE_H,
          occurrences: n.occurrences,
          size: n.size,
          closureSize: n.closureSize,
          hasMissingDep: hasMissing,
        });
      } else if (outDeg > 0) {
        col1.push({
          id: n.path,
          label: n.name,
          sublabel:
            n.size > 0
              ? `${formatBytes(n.size)} · closure ${formatBytes(n.closureSize)}`
              : "shared library",
          kind: "mid-lib",
          x: 0,
          y: 0,
          w: NODE_W,
          h: NODE_H,
          occurrences: n.occurrences,
          size: n.size,
          closureSize: n.closureSize,
          hasMissingDep: hasMissing,
        });
      } else {
        col2.push({
          id: n.path,
          label: n.name,
          sublabel:
            n.size > 0
              ? `${formatBytes(n.size)} · ${inDeg} dependents`
              : `${inDeg} dependents`,
          kind: "base-lib",
          x: 0,
          y: 0,
          w: NODE_W,
          h: NODE_H,
          occurrences: n.occurrences,
          size: n.size,
          closureSize: n.closureSize,
          hasMissingDep: hasMissing,
        });
      }
    }

    for (const lib of missingLibNames) {
      const targetId = `missing:${lib}`;
      const callers = inMap.get(targetId) ?? [];
      col3.push({
        id: targetId,
        label: lib,
        sublabel: `MISSING · needed by ${callers.length}`,
        kind: "missing",
        x: 0,
        y: 0,
        w: NODE_W,
        h: NODE_H,
        occurrences: 1,
        size: 0,
        closureSize: 0,
        hasMissingDep: true,
      });
    }

    // Sort columns deterministically (missing-dep nodes on top for visibility!)
    col0.sort((a, b) => Number(b.hasMissingDep) - Number(a.hasMissingDep) || a.label.localeCompare(b.label));
    col1.sort((a, b) => a.label.localeCompare(b.label));
    col2.sort((a, b) => a.label.localeCompare(b.label));
    col3.sort((a, b) => a.label.localeCompare(b.label));
    isolated.sort((a, b) => a.label.localeCompare(b.label));

    const activeCols: { title: string; danger?: boolean; nodes: PositionedNode[] }[] = [];
    if (col0.length > 0) activeCols.push({ title: "BINARIES / ROOTS", nodes: col0 });
    if (col1.length > 0) activeCols.push({ title: "SHARED LIBRARIES", nodes: col1 });
    if (col2.length > 0) activeCols.push({ title: "BASE RUNTIME", nodes: col2 });
    if (col3.length > 0) activeCols.push({ title: "MISSING LIBRARIES", danger: true, nodes: col3 });
    if (isolated.length > 0) activeCols.push({ title: "UNLINKED / NON-ELF", nodes: isolated });

    const COL_GAP = 86;
    const ROW_GAP = 18;
    const PAD_X = 28;
    const HEADER_Y = 48;

    const maxRows = Math.max(1, ...activeCols.map((c) => c.nodes.length));
    const width = Math.max(760, PAD_X * 2 + activeCols.length * NODE_W + Math.max(0, activeCols.length - 1) * COL_GAP);
    const height = Math.max(300, HEADER_Y + maxRows * (NODE_H + ROW_GAP) + 28);

    const positionedById = new Map<string, PositionedNode>();
    const colHeaders: { x: number; w: number; title: string; danger?: boolean }[] = [];

    activeCols.forEach((col, colIdx) => {
      const colX = PAD_X + colIdx * (NODE_W + COL_GAP);
      colHeaders.push({ x: colX, w: NODE_W, title: col.title, danger: col.danger });

      const colHeight = col.nodes.length * NODE_H + Math.max(0, col.nodes.length - 1) * ROW_GAP;
      const availableH = height - HEADER_Y - 24;
      const startY = HEADER_Y + Math.max(0, (availableH - colHeight) / 2);

      col.nodes.forEach((node, rowIdx) => {
        node.x = colX;
        node.y = startY + rowIdx * (NODE_H + ROW_GAP);
        positionedById.set(node.id, node);
      });
    });

    const visibleEdges = edges.filter(
      (e) => positionedById.has(e.from) && positionedById.has(e.to),
    );

    const isolatedCount = Array.from(nodeMap.values()).filter(
      (n) => (outMap.get(n.path) ?? []).length === 0 && (inMap.get(n.path) ?? []).length === 0,
    ).length;

    return {
      nodes: Array.from(positionedById.values()),
      byId: positionedById,
      edges: visibleEdges,
      colHeaders,
      width,
      height,
      outMap,
      inMap,
      isolatedCount,
    };
  }, [analysis, showIsolated]);

  // Compute highlighted set when a node is selected (upstream + transitive downstream)
  const highlighted = useMemo(() => {
    if (!selectedPath) return null;
    const targetId = graph.byId.has(selectedPath)
      ? selectedPath
      : graph.byId.has(`missing:${selectedPath}`)
        ? `missing:${selectedPath}`
        : null;
    if (!targetId) return null;

    const nodes = new Set<string>([targetId]);
    // Transitive downstream (dependencies)
    const stack = [targetId];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      for (const next of graph.outMap.get(cur) ?? []) {
        if (!nodes.has(next)) {
          nodes.add(next);
          stack.push(next);
        }
      }
    }
    // Direct upstream (dependents)
    for (const up of graph.inMap.get(targetId) ?? []) {
      nodes.add(up);
    }
    return { focus: targetId, nodes };
  }, [selectedPath, graph]);

  const focusedNode = highlighted ? graph.byId.get(highlighted.focus) : null;

  return (
    <section className="panel" aria-label="ELF Dependency Graph">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">ELF Dependency Graph</h2>
          <p className="panel-subtitle">
            Layered <code>DT_NEEDED</code> dependency graph — missing libraries are flagged in red
            before you build or flash the IFS image
          </p>
        </div>

        <div className="panel-controls">
          {graph.isolatedCount > 0 && analysis.edges.length > 0 && (
            <label className="checkbox-toggle">
              <input
                type="checkbox"
                checked={showIsolated}
                onChange={(e) => setShowIsolated(e.target.checked)}
              />
              <span>Show {graph.isolatedCount} unlinked entries</span>
            </label>
          )}
          <div className="segmented-control" aria-label="Graph zoom">
            <button type="button" onClick={() => setZoom((z) => Math.max(0.7, +(z - 0.15).toFixed(2)))}>
              −
            </button>
            <button type="button" onClick={() => setZoom(1)}>
              {Math.round(zoom * 100)}%
            </button>
            <button type="button" onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.15).toFixed(2)))}>
              +
            </button>
          </div>
        </div>
      </div>

      {/* Missing Library Alert Banner */}
      {analysis.missingLibraries.length > 0 ? (
        <div className="alert-banner alert-danger" role="alert">
          <div className="alert-danger-head">
            <span className="alert-tag danger-tag">
              MISSING LIBRARIES DETECTED ({analysis.missingLibraries.length})
            </span>
            <span className="alert-hint">
              These <code>DT_NEEDED</code> shared objects are referenced by ELF binaries but absent
              from the <code>.build</code> file — execution on QNX will fail at runtime with{" "}
              <code>ldd</code> / dynamic-linker resolution errors.
            </span>
          </div>
          <div className="missing-grid">
            {analysis.missingLibraries.map((m, idx) => (
              <button
                key={`${m.neededBy}-${m.library}-${idx}`}
                type="button"
                className="missing-card"
                onClick={() => onSelectPath(`missing:${m.library}`)}
              >
                <span className="mono missing-lib-name">{m.library}</span>
                <span className="muted">needed by</span>
                <span className="mono missing-caller">{m.neededBy}</span>
              </button>
            ))}
          </div>
          <div className="fix-snippet">
            <span className="muted">Suggested <code>.build</code> fix under <code>[data=copy]</code>:</span>
            <code className="mono">
              {Array.from(new Set(analysis.missingLibraries.map((m) => m.library))).join("   ")}
            </code>
          </div>
        </div>
      ) : (
        mode === "withElfs" && (
          <div className="alert-banner alert-ok" role="status">
            <span className="alert-tag ok-tag">DEPENDENCY CLOSURE CLEAN</span>
            <span>
              All {analysis.edges.length} <code>DT_NEEDED</code> edges resolve to files present in
              this image. Zero missing libraries.
            </span>
          </div>
        )
      )}

      {analysis.edges.length === 0 && analysis.missingLibraries.length === 0 ? (
        <div className="empty-state-box">
          <div className="empty-state-title">No ELF DT_NEEDED edges in Buildfile-Only mode</div>
          <p className="empty-state-text">
            <code>node dist/src/cli.js analyze &lt;file.build&gt; --json</code> parses the buildfile
            inventory ({analysis.fileCount} entries) without reading ELF headers. Pass{" "}
            <code>--elf-dir &lt;dir&gt;</code> to extract <code>DT_NEEDED</code> edges and detect
            missing shared libraries.
          </p>
          <button type="button" className="btn-primary" onClick={onSwitchToElfMode}>
            Inspect Graph with Synthetic ELF64 Fixtures (--elf-dir)
          </button>
        </div>
      ) : (
        <div className="graph-workspace">
          <div className="graph-canvas-wrap">
            <svg
              width={graph.width * zoom}
              height={graph.height * zoom}
              viewBox={`0 0 ${graph.width} ${graph.height}`}
              className="dep-svg"
              role="img"
              aria-label="Layered ELF dependency graph"
              onClick={(e) => {
                if (e.target === e.currentTarget) onSelectPath(null);
              }}
            >
              <defs>
                <marker
                  id="arrow-ok"
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto"
                >
                  <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#22d3ee" />
                </marker>
                <marker
                  id="arrow-dim"
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto"
                >
                  <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#334155" />
                </marker>
                <marker
                  id="arrow-missing"
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto"
                >
                  <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#f43f5e" />
                </marker>
              </defs>

              {/* Column Headers & Missing Lane Highlight */}
              {graph.colHeaders.map((col) => (
                <g key={col.title}>
                  {col.danger && (
                    <rect
                      x={col.x - 12}
                      y={12}
                      width={col.w + 24}
                      height={graph.height - 24}
                      rx={10}
                      className="missing-lane-bg"
                    />
                  )}
                  <text
                    x={col.x + col.w / 2}
                    y={30}
                    textAnchor="middle"
                    className={`graph-col-title ${col.danger ? "danger" : ""}`}
                  >
                    {col.title}
                  </text>
                </g>
              ))}

              {/* Edges */}
              {graph.edges.map((edge) => {
                const src = graph.byId.get(edge.from);
                const dst = graph.byId.get(edge.to);
                if (!src || !dst) return null;

                const x1 = src.x + src.w;
                const y1 = src.y + src.h / 2;
                const x2 = dst.x - 3;
                const y2 = dst.y + dst.h / 2;
                const dx = Math.max(40, (x2 - x1) * 0.48);
                const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

                const isDim =
                  highlighted !== null &&
                  !(highlighted.nodes.has(edge.from) && highlighted.nodes.has(edge.to));

                const markerId = edge.missing
                  ? "url(#arrow-missing)"
                  : isDim
                    ? "url(#arrow-dim)"
                    : "url(#arrow-ok)";

                return (
                  <path
                    key={edge.id}
                    d={d}
                    className={`graph-edge ${edge.missing ? "edge-missing" : "edge-ok"} ${
                      isDim ? "edge-dim" : ""
                    }`}
                    markerEnd={markerId}
                  />
                );
              })}

              {/* Nodes */}
              {graph.nodes.map((node) => {
                const isFocused = highlighted?.focus === node.id;
                const isDim = highlighted !== null && !highlighted.nodes.has(node.id);
                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    className={`graph-node kind-${node.kind} ${
                      node.hasMissingDep && node.kind !== "missing" ? "has-missing" : ""
                    } ${isFocused ? "focused" : ""} ${isDim ? "dimmed" : ""}`}
                    onClick={() =>
                      onSelectPath(isFocused ? null : node.id)
                    }
                  >
                    <rect width={node.w} height={node.h} rx={8} />
                    <text x={12} y={23} className="node-title">
                      {node.label}
                    </text>
                    <text x={12} y={40} className="node-sub">
                      {node.sublabel}
                    </text>
                    {node.occurrences > 1 && (
                      <g transform={`translate(${node.w - 30}, 7)`}>
                        <rect width={22} height={16} rx={4} className="dup-chip-bg" />
                        <text x={11} y={12} textAnchor="middle" className="dup-chip-text">
                          ×{node.occurrences}
                        </text>
                      </g>
                    )}
                    {node.kind === "missing" && (
                      <g transform={`translate(${node.w - 24}, 8)`}>
                        <circle cx={8} cy={8} r={8} fill="#f43f5e" />
                        <text x={8} y={12} textAnchor="middle" className="missing-bang">
                          !
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Node Inspector Side Card */}
          <aside className="graph-detail-card">
            {focusedNode ? (
              <>
                <div className="detail-head">
                  <span className={`badge badge-node-${focusedNode.kind}`}>
                    {focusedNode.kind === "missing" ? "MISSING LIBRARY" : focusedNode.kind}
                  </span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => onSelectPath(null)}
                  >
                    Clear
                  </button>
                </div>
                <div className="detail-path mono">{focusedNode.label}</div>
                {focusedNode.kind !== "missing" ? (
                  <div className="detail-metrics">
                    <div>
                      <span className="muted">Self Size</span>
                      <strong className="mono">{formatBytes(focusedNode.size)}</strong>
                    </div>
                    <div>
                      <span className="muted">Closure Size</span>
                      <strong className="mono">{formatBytes(focusedNode.closureSize)}</strong>
                    </div>
                  </div>
                ) : (
                  <p className="detail-warn-text">
                    No file named <code>{focusedNode.label}</code> exists anywhere in this{" "}
                    <code>.build</code> file. Add it under <code>[data=copy]</code> before building
                    the IFS image.
                  </p>
                )}

                <div className="detail-section">
                  <div className="detail-label">
                    Direct <code>DT_NEEDED</code> ({(graph.outMap.get(focusedNode.id) ?? []).length})
                  </div>
                  {(graph.outMap.get(focusedNode.id) ?? []).length === 0 ? (
                    <div className="muted">None</div>
                  ) : (
                    <ul className="detail-list mono">
                      {(graph.outMap.get(focusedNode.id) ?? []).map((dep) => {
                        const isMiss = dep.startsWith("missing:");
                        return (
                          <li key={dep} className={isMiss ? "text-danger" : ""}>
                            <button
                              type="button"
                              className="inline-node-link"
                              onClick={() => onSelectPath(dep)}
                            >
                              {isMiss ? `${dep.slice(8)} (MISSING)` : dep}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className="detail-section">
                  <div className="detail-label">
                    Required By ({(graph.inMap.get(focusedNode.id) ?? []).length})
                  </div>
                  {(graph.inMap.get(focusedNode.id) ?? []).length === 0 ? (
                    <div className="muted">Root / entrypoint</div>
                  ) : (
                    <ul className="detail-list mono">
                      {(graph.inMap.get(focusedNode.id) ?? []).map((caller) => (
                        <li key={caller}>
                          <button
                            type="button"
                            className="inline-node-link"
                            onClick={() => onSelectPath(caller)}
                          >
                            {caller}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            ) : (
              <div className="detail-placeholder">
                <div className="detail-placeholder-title">Click any node to inspect</div>
                <p className="muted">
                  Selecting a binary or shared library highlights its full transitive{" "}
                  <code>DT_NEEDED</code> dependency closure and upstream dependents.
                </p>
                <div className="legend-stack">
                  <span className="legend-item">
                    <i className="swatch swatch-exec" /> Executable / Root
                  </span>
                  <span className="legend-item">
                    <i className="swatch swatch-lib" /> Shared Library (.so)
                  </span>
                  <span className="legend-item">
                    <i className="swatch swatch-missing" /> Missing Library (unresolved DT_NEEDED)
                  </span>
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </section>
  );
};
