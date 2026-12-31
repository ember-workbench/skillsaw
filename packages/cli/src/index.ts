// The library entry of @skillsaw/cli. The CLI is in cli.ts.
export { parseArgs, flag, required, type Args } from './core/args'
export { UsageError, type Command, type IO } from './core/command'
export {
  CONFIG_PATH,
  DEFAULT_LIVERY,
  docsDir,
  loadConfig,
  saveConfig,
  type Config,
  type Livery,
} from './core/config'
export { decodeEntities, escapeHtml, Node, parse } from './core/html'
export { leadSummary, pageRow, shortSummary, updateIndex, type Row } from './core/index-page'
export { install } from './core/install'
export { isKind, KINDS, type Kind } from './core/kinds'
export { faviconUri, liveryCss, logoMarkup, safeSvg } from './core/livery'
export { assetDir, payloadDir } from './core/paths'
export { DATE, repoRoot, SLUG, today } from './core/repo'
export { buildText, inlineJs, inlineJson, type BuildOptions } from './core/runtime'

// The artifact kinds. A name that two kinds have gets the kind in its export name.
export { checkFile as checkAdrFile, checkText as checkAdr, newAdr } from './adr/adr'
export {
  buildOnePager,
  checkFile as checkOnePagerFile,
  checkOnePager,
  newOnePager,
  newUi,
} from './one-pager/one-pager'
export {
  buildNote,
  checkNote,
  checkNoteFile,
  newNote,
  noteSlug,
  type NewNote,
  type NoteCheck,
} from './note/note'
export { buildPage as buildPrd, type PageKind } from './prd/build'
export { checkFile as checkPrdFile, checkText as checkPrd } from './prd/check'
export { addCellLink, linkErrors, type LinkEnd } from './prd/links'
export { newPrd, type NewPage } from './prd/new'
export { resolveBase } from './quality/git'
export { hints } from './quality/hints'
export {
  measure,
  type FileResult,
  type Legend,
  type Measurement,
  type UsedTool,
  type Violation,
} from './quality/measure'
export {
  checkReport,
  readFindings,
  writeReport,
  type Finding,
  type Findings,
} from './quality/report'
export { realRun, type Run } from './quality/run'
export type { Ladder, Rung } from './tree/core'
export { ladderKey, orderLadder, rungOf } from './tree/ladders'
export { table } from './quality/table'
export { capture, type CaptureOptions, type Driver } from './walkthrough/capture'
export {
  buildPage as buildWalkthrough,
  checkPage as checkWalkthrough,
  newPage as newWalkthrough,
  type NewOptions as NewWalkthrough,
} from './walkthrough/page'
export { loadProfile, saveProfile, type Profile } from './walkthrough/profile'
export { loadSteps, type Audience, type StepsFile } from './walkthrough/steps'
