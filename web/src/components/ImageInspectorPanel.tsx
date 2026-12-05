import React, { useMemo, useState } from "react";
import { formatBytes } from "../data/loader";
import type { Analysis, AnalysisMode, BuildEntry, SampleImageDataset } from "../data/types";

interface Props {
  dataset: SampleImageDataset;
  analysis: Analysis;
  mode: AnalysisMode;
  selectedPath: string | null;
  onSelectPath: (path: string | null) => void;
}

type KindFilter = "all" | "file" | "link" | "dir" | "missing";

interface InventoryRow {
  key: string;
  entry: BuildEntry;
  size: number;
  closureSize: number;
  directDeps: string[];
  missingDeps: string[];
  isDuplicate: boolean;
}

export const ImageInspectorPanel: React.FC<Props> = ({
  dataset,
  analysis,
  mode,
  selectedPath,
  onSelectPath,
}) => {
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [showBlocks, setShowBlocks] = useState(true);
  const [showRawJson, setShowRawJson] = useState(false);

  const { parsed } = dataset;

  const rows = useMemo<InventoryRow[]>(() => {
    // Map nodes by path (preserving occurrence order for duplicates like /bin/ls)
    const nodesByPath = new Map<string, { size: number; closureSize: number }>();
    for (const n of analysis.nodes) {
      if (!nodesByPath.has(n.path)) {
        nodesByPath.set(n.path, { size: n.size, closureSize: n.closureSize });
      }
    }

    const depsByPath = new Map<string, Set<string>>();
    for (const e of analysis.edges) {
      const set = depsByPath.get(e.from) ?? new Set<string>();
      set.add(e.to);
      depsByPath.set(e.from, set);
    }

    const missingByPath = new Map<string, Set<string>>();
    for (const m of analysis.missingLibraries) {
      const set = missingByPath.get(m.neededBy) ?? new Set<string>();
      set.add(m.library);
      missingByPath.set(m.neededBy, set);
    }

    const seenTargets = new Set<string>();
    const out: InventoryRow[] = [];

    parsed.entries.forEach((entry, idx) => {
      if (entry.kind !== "file" && entry.kind !== "link" && entry.kind !== "dir") {
        return;
      }
      const isDuplicate = seenTargets.has(entry.target);
      seenTargets.add(entry.target);
      const node = nodesByPath.get(entry.target);
      out.push({
        key: `${entry.target}#${idx}`,
        entry,
        size: node?.size ?? 0,
        closureSize: node?.closureSize ?? 0,
        directDeps: Array.from(depsByPath.get(entry.target) ?? []),
        missingDeps: Array.from(missingByPath.get(entry.target) ?? []),
        isDuplicate,
      });
    });

    return out;
  }, [parsed.entries, analysis]);

  const counts = useMemo(() => {
    let files = 0;
    let links = 0;
    let dirs = 0;
    let missing = 0;
    for (const r of rows) {
      if (r.entry.kind === "file") files++;
      if (r.entry.kind === "link") links++;
      if (r.entry.kind === "dir") dirs++;
      if (r.missingDeps.length > 0) missing++;
    }
    return { all: rows.length, file: files, link: links, dir: dirs, missing };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (kindFilter === "missing" && r.missingDeps.length === 0) return false;
      if (kindFilter !== "all" && kindFilter !== "missing" && r.entry.kind !== kindFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.entry.target.toLowerCase().includes(q) ||
        (r.entry.source ?? "").toLowerCase().includes(q) ||
        r.entry.attributes.some((a) => a.raw.toLowerCase().includes(q)) ||
        r.missingDeps.some((m) => m.toLowerCase().includes(q))
      );
    });
  }, [rows, query, kindFilter]);

  const activeCommand =
    mode === "withElfs" ? dataset.cliCommands.analyzeWithElfs : dataset.cliCommands.analyzeBuildOnly;

  return (
    <section className="panel" aria-label="Image Inspector">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Image File Inventory</h2>
          <p className="panel-subtitle">
            Parsed from <code>{dataset.buildFilePath}</code> — {analysis.fileCount} analyzer file/link
            nodes, {parsed.entries.length} total buildfile directives
          </p>
        </div>
        <div className="panel-controls">
          <input
            type="search"
            className="search-input"
            placeholder="Filter path, attr, or missing lib..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Filter image entries"
          />
        </div>
      </div>

      {/* Filter Pills */}
      <div className="filter-bar">
        {(
          [
            ["all", `All (${counts.all})`],
            ["file", `Files (${counts.file})`],
            ["link", `Links (${counts.link})`],
            ["dir", `Dirs (${counts.dir})`],
            ["missing", `Missing Deps (${counts.missing})`],
          ] as [KindFilter, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`filter-pill ${kindFilter === key ? "active" : ""} ${
              key === "missing" && counts.missing > 0 ? "danger-pill" : ""
            }`}
            onClick={() => setKindFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Parser Warnings */}
      {parsed.warnings.length > 0 && (
        <div className="alert-banner alert-warn" role="status">
          <span className="alert-tag">PARSER WARNING ({parsed.warnings.length})</span>
          <ul className="alert-list">
            {parsed.warnings.map((w, idx) => (
              <li key={idx}>
                <code>{w}</code>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Inventory Table */}
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Target Path</th>
              <th>Kind</th>
              <th>Source / Attributes</th>
              <th className="num">Line</th>
              <th className="num">Self Size</th>
              <th className="num">Closure Size</th>
              <th>Dependencies / Status</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="empty-cell">
                  No entries match the current filter.
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => {
                const isSelected = selectedPath === row.entry.target;
                const hasMissing = row.missingDeps.length > 0;
                return (
                  <tr
                    key={row.key}
                    className={`clickable-row ${isSelected ? "selected-row" : ""} ${
                      hasMissing ? "missing-row" : ""
                    }`}
                    onClick={() =>
                      onSelectPath(isSelected ? null : row.entry.target)
                    }
                  >
                    <td className="mono path-cell">
                      <span>{row.entry.target}</span>
                      {row.isDuplicate && (
                        <span className="badge badge-warn" title="Duplicate target in .build">
                          duplicate
                        </span>
                      )}
                    </td>
                    <td>
                      <span className={`badge badge-kind-${row.entry.kind}`}>
                        {row.entry.kind}
                      </span>
                    </td>
                    <td className="attr-cell">
                      {row.entry.source && (
                        <span className="source-map mono">= {row.entry.source}</span>
                      )}
                      {row.entry.attributes.map((a, i) => (
                        <span key={i} className="attr-chip mono">
                          [{a.raw}]
                        </span>
                      ))}
                      {!row.entry.source && row.entry.attributes.length === 0 && (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td className="num mono muted">L{row.entry.line}</td>
                    <td className="num mono">
                      {row.size > 0 ? formatBytes(row.size) : <span className="muted">0 B</span>}
                    </td>
                    <td className="num mono">
                      {row.closureSize > 0 ? (
                        <span className={row.closureSize > row.size ? "closure-accent" : ""}>
                          {formatBytes(row.closureSize)}
                        </span>
                      ) : (
                        <span className="muted">0 B</span>
                      )}
                    </td>
                    <td>
                      <div className="dep-tags">
                        {hasMissing &&
                          row.missingDeps.map((lib) => (
                            <span key={lib} className="badge badge-danger mono">
                              MISSING: {lib}
                            </span>
                          ))}
                        {row.directDeps.length > 0 && (
                          <span className="badge badge-ok">
                            {row.directDeps.length} resolved
                          </span>
                        )}
                        {!hasMissing && row.directDeps.length === 0 && (
                          <span className="muted">
                            {row.entry.kind === "dir"
                              ? "directory"
                              : row.entry.kind === "link"
                                ? "symlink"
                                : mode === "buildOnly"
                                  ? "no --elf-dir"
                                  : "leaf / non-ELF"}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Buildfile Directives: Search Paths, Includes, .bootstrap, .script */}
      <div className="sub-drawer">
        <button
          type="button"
          className="drawer-toggle"
          onClick={() => setShowBlocks((s) => !s)}
          aria-expanded={showBlocks}
        >
          <span>
            Buildfile Directives — Search Paths ({parsed.searchPaths.length}), Includes (
            {parsed.includes.length}), .bootstrap &amp; .script
          </span>
          <span className="mono muted">{showBlocks ? "Hide" : "Show"}</span>
        </button>

        {showBlocks && (
          <div className="directives-grid">
            <div className="directive-card">
              <div className="directive-title">[search=...] &amp; include directives</div>
              <div className="directive-meta">
                <div>
                  <span className="muted">Search paths:</span>{" "}
                  {parsed.searchPaths.length > 0 ? (
                    parsed.searchPaths.map((sp) => (
                      <code key={sp} className="inline-chip">
                        {sp}
                      </code>
                    ))
                  ) : (
                    <span className="muted">None declared</span>
                  )}
                </div>
                <div>
                  <span className="muted">Included fragments:</span>{" "}
                  {parsed.includes.length > 0 ? (
                    parsed.includes.map((inc) => (
                      <code key={inc} className="inline-chip">
                        {inc}
                      </code>
                    ))
                  ) : (
                    <span className="muted">None</span>
                  )}
                </div>
              </div>
            </div>

            {parsed.bootstrap && (
              <div className="directive-card">
                <div className="directive-title">
                  .bootstrap{" "}
                  <span className="muted mono">
                    ({parsed.bootstrap.attributes.map((a) => a.raw).join(", ")})
                  </span>
                </div>
                <pre className="code-block">
                  {(parsed.bootstrap.blockLines ?? []).join("\n")}
                </pre>
              </div>
            )}

            {parsed.script && (
              <div className="directive-card">
                <div className="directive-title">
                  .script{" "}
                  <span className="muted mono">
                    ({parsed.script.attributes.map((a) => a.raw).join(", ")})
                  </span>
                </div>
                <pre className="code-block">
                  {(parsed.script.blockLines ?? []).join("\n")}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>

      {/* CLI Fidelity Verification Drawer */}
      <div className="sub-drawer">
        <button
          type="button"
          className="drawer-toggle"
          onClick={() => setShowRawJson((s) => !s)}
          aria-expanded={showRawJson}
        >
          <span>Verify Exact CLI Output — <code>{activeCommand}</code></span>
          <span className="mono muted">{showRawJson ? "Hide JSON" : "Inspect JSON"}</span>
        </button>
        {showRawJson && (
          <div className="raw-json-wrap">
            <div className="raw-json-cmd mono">$ {activeCommand}</div>
            <pre className="code-block raw-json-pre">
              {JSON.stringify(analysis, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </section>
  );
};
