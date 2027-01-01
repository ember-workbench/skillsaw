// The public API of @skillsaw/analysis. The skillsaw CLI uses only these names.
export { UsageError } from './core/command'
export { CONFIG_PATH, readConfig } from './core/config'
export { assetDir } from './core/paths'
export {
  checkLines,
  doctorOf,
  limitLines,
  type Doctor,
  type DoctorLanguage,
  type DoctorTool,
} from './quality/doctor'
export { gate, gateLines } from './quality/gate'
export { fileLines, git, resolveBase } from './quality/git'
export { hints, hookOutput, type HintPlaces } from './quality/hints'
export { legendOf } from './quality/legend'
export {
  measure,
  type FileResult,
  type Legend,
  type Measurement,
  type UsedTool,
  type Violation,
} from './quality/measure'
export { mutationLines } from './quality/mutation/lines'
export { mutate, type Mutation, type NotChecked, type Survivor } from './quality/mutation/mutate'
export { realRun, realStart, type Run } from './quality/run'
export { scan, scanLines, type CheckResult, type Scan } from './quality/scan'
export { type Finding, type Severity } from './quality/sarif'
export { loadSpec, thresholdsFor, type Metric, type Spec } from './quality/spec'
export { checkStandard, standardLines } from './quality/standard'
export { healthLine, OWN_RULE, table } from './quality/table'
export {
  GUIDE_LEVELS,
  guideSections,
  guidesFor,
  pluginHome,
  type Guide,
  type GuideHomes,
  type GuideMatch,
} from './review-guide/match'
export { reviewGuides } from './review-guide/nested'
