export interface BuildAttribute {
  name: string;
  value: string | true;
  raw: string;
}

export type EntryKind = "file" | "link" | "dir" | "bootstrap" | "script" | "include";

export interface BuildEntry {
  kind: EntryKind;
  target: string;
  source?: string;
  attributes: BuildAttribute[];
  line: number;
  blockLines?: string[];
}

export interface BuildFile {
  sourceName: string;
  entries: BuildEntry[];
  searchPaths: string[];
  includes: string[];
  bootstrap?: BuildEntry;
  script?: BuildEntry;
  warnings: string[];
}

export interface GraphNode {
  path: string;
  name: string;
  size: number;
  closureSize: number;
  /** Entry kind from the .build file: links are aliases, not files. */
  kind: "file" | "link";
  /** ELF info when the file is a parsed ELF binary (absent otherwise). */
  elf?: {
    needed: string[];
    soname?: string;
    /** e_type: 2 = EXEC, 3 = DYN (shared object). */
    type: number;
  };
}

export interface GraphEdge {
  from: string;
  to: string;
}

export interface MissingLibrary {
  neededBy: string;
  library: string;
}

export interface Analysis {
  nodes: GraphNode[];
  edges: GraphEdge[];
  missingLibraries: MissingLibrary[];
  totalSize: number;
  fileCount: number;
}

export interface SampleImageDataset {
  id: string;
  label: string;
  title: string;
  buildFilePath: string;
  description: string;
  syntheticElfNotice: string;
  cliCommands: {
    parse: string;
    analyzeBuildOnly: string;
    analyzeWithElfs: string;
  };
  parsed: BuildFile;
  analysisBuildOnly: Analysis;
  analysisWithElfs: Analysis;
  /** True for user-imported CLI JSON files (non-sample). */
  isUserImported?: boolean;
}

export interface SampleBundle {
  schemaVersion: number;
  generator: string;
  cliBinary: string;
  note: string;
  images: SampleImageDataset[];
}

export type AnalysisMode = "withElfs" | "buildOnly";

export type WorkspaceTab = "inspector" | "launcher" | "monitor";
export type InspectorSubView = "overview" | "files" | "sizes" | "graph";
