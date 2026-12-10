export { diffStaticVsRuntime, summarizeDiff } from "./diff";
export type { DiffOptions } from "./diff";
export { mergeRuntimeSnapshots, MERGE_GENERATOR } from "./merge";
export { optimizeBuildfile } from "./optimizer";
export type { OptimizeOptions, OptimizerResult, IfsCrossCheck } from "./optimizer";
export {
  parseBootLogFatals,
  findDlopenStringReferences,
  scanDiskElfNeeds,
  detectRuntimeLoads,
} from "./runtimeGuard";
export type {
  RuntimeLoadEvidence,
  BootLogFatal,
  DetectRuntimeLoadsOptions,
} from "./runtimeGuard";
export type {
  RuntimeMap,
  RuntimeProcess,
  RuntimeSnapshot,
  FileVerdict,
  DiffFileRow,
  AnomalyKind,
  DiffAnomaly,
  DiffResult,
  OptimizerRemoved,
} from "./types";
export { MAP_ELF } from "./types";
