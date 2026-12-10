import React, { useMemo, useRef, useState } from "react";
import {
  formatBytes,
  getSampleBundle,
  getSampleImages,
  parseImportedCliJson,
} from "./data/loader";
import type {
  AnalysisMode,
  InspectorSubView,
  SampleImageDataset,
  WorkspaceTab,
} from "./data/types";
import { ImageInspectorPanel } from "./components/ImageInspectorPanel";
import { SizeBreakdownPanel } from "./components/SizeBreakdownPanel";
import { DependencyGraphPanel } from "./components/DependencyGraphPanel";
import { QemuLauncherPanel } from "./components/QemuLauncherPanel";
import { LiveMonitorPanel } from "./components/LiveMonitorPanel";
import { Gate1DiffPanel } from "./components/Gate1DiffPanel";
import { Aarch64DiffPanel } from "./components/Aarch64DiffPanel";
import { ComplexDiffPanel } from "./components/ComplexDiffPanel";
import { NetMmioDiffPanel } from "./components/NetMmioDiffPanel";
import { BootLatencyPanel } from "./components/BootLatencyPanel";

export default function App() {
  const sampleBundle = useMemo(() => getSampleBundle(), []);
  const [datasets, setDatasets] = useState<SampleImageDataset[]>(() => getSampleImages());
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>(
    () => getSampleImages()[0]?.id ?? "desktop",
  );
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>("withElfs");
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("inspector");
  const [subView, setSubView] = useState<InspectorSubView>("overview");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeDataset = useMemo(
    () => datasets.find((d) => d.id === selectedDatasetId) ?? datasets[0],
    [datasets, selectedDatasetId],
  );

  const activeAnalysis = useMemo(() => {
    if (activeDataset.isUserImported) return activeDataset.analysisWithElfs;
    return analysisMode === "withElfs"
      ? activeDataset.analysisWithElfs
      : activeDataset.analysisBuildOnly;
  }, [activeDataset, analysisMode]);

  const handleSelectDataset = (id: string) => {
    setSelectedDatasetId(id);
    setSelectedPath(null);
    setImportError(null);
    // The Diff view only exists for the real datasets (x86_64, aarch64, complex).
    setSubView((prev) => (prev === "diff" ? "overview" : prev));
  };

  const handleGoToInspector = () => {
    setActiveTab("inspector");
    setSubView("files");
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedCliJson(text, file.name);
      setDatasets((prev) => [imported, ...prev]);
      setSelectedDatasetId(imported.id);
      setSelectedPath(null);
      setImportError(null);
      setActiveTab("inspector");
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      e.target.value = "";
    }
  };

  const missingCount = activeAnalysis.missingLibraries.length;
  const warningCount = activeDataset.parsed.warnings.length;

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="brand-block">
          <div className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 28 28" width="24" height="24" fill="none">
              <circle cx="12.5" cy="12.5" r="8" stroke="#22d3ee" strokeWidth="2.2" />
              <circle cx="12.5" cy="12.5" r="3" fill="#22d3ee" />
              <path
                d="M18.5 18.5L25 25"
                stroke="#22d3ee"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <div>
            <div className="brand-title-row">
              <span className="brand-name">QNX ImageLens</span>
              <span className="version-pill mono">v0.5.0</span>
            </div>
            <div className="brand-tagline">
              See inside your QNX 8.0 image — IFS/.build parser, ELF DT_NEEDED graph &amp; target
              workbench
            </div>
          </div>
        </div>

        {/* Main 3-Panel Navigation */}
        <nav className="workspace-nav" aria-label="Primary workbench panels">
          <button
            type="button"
            className={`nav-tab ${activeTab === "inspector" ? "active" : ""}`}
            onClick={() => setActiveTab("inspector")}
          >
            <span>1. Image Inspector</span>
            {missingCount > 0 && <span className="nav-badge-danger">{missingCount}</span>}
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === "launcher" ? "active" : ""}`}
            onClick={() => setActiveTab("launcher")}
          >
            <span>2. Recorded Boot</span>
            <span className="nav-badge-ok">Real ✓</span>
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === "monitor" ? "active" : ""}`}
            onClick={() => setActiveTab("monitor")}
          >
            <span>3. Snapshot Replay</span>
            <span className="nav-badge-ok">Real ✓</span>
          </button>
        </nav>
      </header>

      {/* Dataset & CLI Mode Toolbar */}
      <div className="toolbar">
        <div className="toolbar-group">
          <span className="toolbar-label">Sample Image</span>
          <div className="dataset-pills" role="group" aria-label="Select image dataset">
            {datasets.map((ds) => {
              const dsMissing = ds.analysisWithElfs.missingLibraries.length;
              return (
                <button
                  key={ds.id}
                  type="button"
                  className={`dataset-pill mono ${ds.id === activeDataset.id ? "active" : ""}`}
                  onClick={() => handleSelectDataset(ds.id)}
                >
                  <span>{ds.label}</span>
                  {dsMissing > 0 && (
                    <span
                      className="pill-alert-dot"
                      title={`${dsMissing} missing libraries detected in ELF fixture mode`}
                    >
                      !{dsMissing}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="toolbar-group toolbar-right">
          {!activeDataset.isUserImported && (
            <div className="segmented-control" role="group" aria-label="CLI analysis mode">
              <button
                type="button"
                className={analysisMode === "withElfs" ? "active" : ""}
                onClick={() => setAnalysisMode("withElfs")}
                title="Output from: imagelens analyze <file> --elf-dir <real sysroot ELFs> --json"
              >
                {activeDataset.isGate1Real
                  ? "Real ELF64 (--elf-dir, sysroot)"
                  : activeDataset.isAarch64Real
                    ? "Real ELF64 (--elf-dir, aarch64 sysroot)"
                    : activeDataset.isComplexReal
                      ? "Measured diff sizes (no --elf-dir graph)"
                      : activeDataset.isNetMmioReal
                        ? "Real ELF64 (--elf-dir, aarch64 net-mmio sysroot)"
                        : "Synthetic ELF64 (--elf-dir)"}
              </button>
              <button
                type="button"
                className={analysisMode === "buildOnly" ? "active" : ""}
                onClick={() => setAnalysisMode("buildOnly")}
                title="Exact output from: imagelens analyze <file> --json"
              >
                Buildfile Only (CLI raw)
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={handleImportFile}
          />
          <button
            type="button"
            className="btn-secondary"
            onClick={() => fileInputRef.current?.click()}
            title="Load JSON generated by `imagelens analyze <real.build> --elf-dir <dir> --json`"
          >
            Load CLI JSON…
          </button>
        </div>
      </div>

      {/* Import Error */}
      {importError && (
        <div className="main-container">
          <div className="alert-banner alert-danger" role="alert">
            <span className="alert-tag danger-tag">IMPORT ERROR</span>
            <span>{importError}</span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="main-container">
        {/* Data Provenance Strip (Honest Labelling) */}
        <div className="provenance-strip">
          <div className="provenance-left">
            <span
              className={`badge ${activeDataset.isGate1Real || activeDataset.isAarch64Real || activeDataset.isComplexReal || activeDataset.isNetMmioReal ? "badge-real" : "badge-sample"}`}
            >
              {activeDataset.isUserImported
                ? "USER-LOADED CLI JSON"
                : activeDataset.isGate1Real
                  ? "X86_64 — REAL QNX 8.0 IMAGE · QEMU BOOT 5 DEC 2026"
                  : activeDataset.isAarch64Real
                    ? "AARCH64 — REAL QNX 8.0 IMAGE · QEMU VIRT BOOT 10 DEC 2026"
                    : activeDataset.isComplexReal
                      ? "COMPLEX — REAL QNX 8.0 IMAGE · PYTHON 3.13 APP SERVER · QEMU BOOT 10 DEC 2026"
                      : activeDataset.isNetMmioReal
                        ? "AARCH64 NET-MMIO — REAL QNX 8.0 IMAGE · NETWORKED + STORAGE · QEMU VIRT BOOT 10–11 DEC 2026"
                        : analysisMode === "withElfs"
                          ? "SAMPLE .build + SYNTHETIC ELF64 FIXTURES"
                          : "SAMPLE .build — VERBATIM CLI OUTPUT"}
            </span>
            <span className="provenance-desc">{activeDataset.description}</span>
          </div>
          <code className="provenance-cmd mono">
            {analysisMode === "withElfs"
              ? activeDataset.cliCommands.analyzeWithElfs
              : activeDataset.cliCommands.analyzeBuildOnly}
          </code>
        </div>

        {/* Summary KPI Strip */}
        <div className="kpi-grid">
          <div className="kpi-card">
            <span className="kpi-label">Files &amp; Links</span>
            <strong className="kpi-value mono">{activeAnalysis.fileCount}</strong>
            <span className="kpi-sub">
              {activeDataset.parsed.entries.length} total directives in{" "}
              <code>{activeDataset.label}</code>
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">Image Footprint</span>
            <strong className="kpi-value mono">{formatBytes(activeAnalysis.totalSize)}</strong>
            <span className="kpi-sub">
              {analysisMode === "buildOnly"
                ? "0 B without --elf-dir"
                : activeDataset.isUserImported
                  ? "Sum of ELF sizes in JSON"
                  : activeDataset.isGate1Real
                    ? "Sum of real ELF sizes (uncompressed); IFS image 10,852,928 B compressed"
                    : activeDataset.isAarch64Real
                      ? "Sum of real ELF sizes (uncompressed); IFS image 9,588,804 B"
                      : activeDataset.isComplexReal
                        ? "Sum of measured file sizes (uncompressed); IFS image 40,089,740 B"
                        : activeDataset.isNetMmioReal
                          ? "Sum of real ELF sizes (uncompressed); IFS image 18,256,916 B"
                          : "Synthetic ELF64 test sizes"}
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">DT_NEEDED Edges</span>
            <strong className="kpi-value mono">{activeAnalysis.edges.length}</strong>
            <span className="kpi-sub">
              {activeAnalysis.edges.length > 0
                ? "Resolved ELF64 dependencies"
                : "Pass --elf-dir to inspect"}
            </span>
          </div>

          <div className={`kpi-card ${missingCount > 0 ? "kpi-danger" : "kpi-ok"}`}>
            <span className="kpi-label">Missing Libraries</span>
            <strong className="kpi-value mono">{missingCount}</strong>
            <span className="kpi-sub">
              {missingCount > 0
                ? activeAnalysis.missingLibraries.map((m) => m.library).join(", ")
                : analysisMode === "withElfs"
                  ? "All DT_NEEDED satisfied"
                  : "Requires --elf-dir"}
            </span>
          </div>

          <div className={`kpi-card ${warningCount > 0 ? "kpi-warn" : ""}`}>
            <span className="kpi-label">Parser Warnings</span>
            <strong className="kpi-value mono">{warningCount}</strong>
            <span className="kpi-sub">
              {warningCount > 0 ? activeDataset.parsed.warnings[0] : "Clean .build syntax"}
            </span>
          </div>
        </div>

        {/* Active Workbench Tab */}
        {activeTab === "inspector" && (
          <>
            {/* Sub-view switcher inside Image Inspector */}
            <div className="subview-bar" role="tablist" aria-label="Inspector view focus">
              {(
                [
                  ["overview", "Unified Workbench (All 3 Views)"],
                  ["graph", `Dependency Graph (${activeAnalysis.edges.length} edges${missingCount ? `, ${missingCount} missing` : ""})`],
                  ["sizes", "Size Breakdown & Closure"],
                  ["files", `File Inventory (${activeAnalysis.fileCount})`],
                  ["latency", "Boot Latency — 10×10 QEMU boots"],
                  ...(activeDataset.isGate1Real
                    ? ([["diff", "Diff — 11 dead · 518,160 B"]] as [InspectorSubView, string][])
                    : []),
                  ...(activeDataset.isAarch64Real
                    ? ([["diff", "Diff — 18 dead · 7,215,768 B"]] as [InspectorSubView, string][])
                    : []),
                  ...(activeDataset.isComplexReal
                    ? ([["diff", "Diff — 87 dead · 13,314,640 B"]] as [InspectorSubView, string][])
                    : []),
                  ...(activeDataset.isNetMmioReal
                    ? ([["diff", "Diff — 13 dead · 1,567,768 B"]] as [InspectorSubView, string][])
                    : []),
                ] as [InspectorSubView, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={subView === key}
                  className={`subview-tab ${subView === key ? "active" : ""}`}
                  onClick={() => setSubView(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {subView === "diff" && activeDataset.isGate1Real && <Gate1DiffPanel />}

            {subView === "diff" && activeDataset.isAarch64Real && <Aarch64DiffPanel />}

            {subView === "diff" && activeDataset.isComplexReal && <ComplexDiffPanel />}

            {subView === "diff" && activeDataset.isNetMmioReal && <NetMmioDiffPanel />}

            {subView === "latency" && <BootLatencyPanel />}

            <div className="panels-stack">
              {(subView === "overview" || subView === "graph") && (
                <DependencyGraphPanel
                  analysis={activeAnalysis}
                  mode={analysisMode}
                  selectedPath={selectedPath}
                  onSelectPath={setSelectedPath}
                  onSwitchToElfMode={() => setAnalysisMode("withElfs")}
                />
              )}

              {(subView === "overview" || subView === "sizes") && (
                <SizeBreakdownPanel
                  analysis={activeAnalysis}
                  mode={analysisMode}
                  isRealDataset={activeDataset.isGate1Real === true || activeDataset.isAarch64Real === true || activeDataset.isComplexReal === true || activeDataset.isNetMmioReal === true}
                  selectedPath={selectedPath}
                  onSelectPath={setSelectedPath}
                  onSwitchToElfMode={() => setAnalysisMode("withElfs")}
                />
              )}

              {(subView === "overview" || subView === "files") && (
                <ImageInspectorPanel
                  dataset={activeDataset}
                  analysis={activeAnalysis}
                  mode={analysisMode}
                  selectedPath={selectedPath}
                  onSelectPath={setSelectedPath}
                />
              )}
            </div>
          </>
        )}

        {activeTab === "launcher" && (
          <QemuLauncherPanel buildFilePath={activeDataset.buildFilePath} />
        )}

        {activeTab === "monitor" && (
          <LiveMonitorPanel
            selectedPath={selectedPath}
            onSelectPath={setSelectedPath}
            onGoToInspector={handleGoToInspector}
          />
        )}
      </main>

      <footer className="app-footer">
        <div>
          <strong>QNX ImageLens</strong> · MIT License · Copyright (c) 2026 HASAN ASGAP (
          <code>aldyfitry67@gmail.com</code>)
        </div>
        <div className="muted">
          Data source: <code>{sampleBundle.cliBinary}</code> via{" "}
          <code>{sampleBundle.generator}</code> · recorded QEMU evidence in-app (boot
          logs + snapshots, 5 Dec 2026) · Sample datasets stay labelled as synthetic
        </div>
      </footer>
    </div>
  );
}
