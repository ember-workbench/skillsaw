import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { updateIndex } from '../core/index-page'
import { assetDir } from '../core/paths'
import { today } from '../core/repo'
import { setCrumbs } from '../core/crumbs'
import { escapeHtml } from '../core/html'
import { buildText } from '../core/runtime'
import { reportFrame, type ReportFrame } from '../tree/tree'
import { git } from './git'
import type { Measurement } from './measure'
import { realRun, type Run } from './run'
import { healthLine } from './table'
import { joinFindings } from './report-findings'
import { pageFill } from './report-page'
import type { RoundRecord } from '../polish/record'
import { roundSection } from '../polish/round-section'
import {
  HISTORY_PATH,
  type Accepted,
  type Findings,
  type HistoryRun,
  type Level,
} from './report-types'

/** The runs of `.skillsaw/quality-history.json`, or none when the file is not there. */
export function readHistory(root: string): { schema: 1; runs: HistoryRun[] } {
  const file = join(root, HISTORY_PATH)
  if (!existsSync(file)) return { schema: 1, runs: [] }
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as { runs?: HistoryRun[] }
    if (!Array.isArray(value.runs)) throw new Error('no "runs" list')
    return { schema: 1, runs: value.runs }
  } catch (e) {
    throw new UsageError(`${HISTORY_PATH} is not valid: ${(e as Error).message}`)
  }
}

const asset = (name: string) => readFileSync(assetDir('quality', name), 'utf8')

type History = ReturnType<typeof readHistory>

/** What one report writes: the page in `dir`, then the history point. */
interface Output {
  dir: string
  fill: Record<string, string>
  history: History
  /** The crumbs of the page, for a page with a place in the tree. */
  crumbs?: string | undefined
}

/** Writes the page and the history file. */
function writeFiles(root: string, { dir, fill, history, crumbs }: Output): void {
  // One pass over the template: the text of a finding cannot become a token.
  const page = asset('template.html').replace(
    /__([A-Z_]+)__/g,
    (all, key: string) => fill[key] ?? all,
  )
  mkdirSync(dir, { recursive: true })
  const built = buildText(page, { root, css: [asset('report.css')], js: [asset('report.js')] })
  writeFileSync(join(dir, 'index.html'), crumbs ? setCrumbs(built, crumbs) : built)
  mkdirSync(join(root, '.skillsaw'), { recursive: true })
  writeFileSync(join(root, HISTORY_PATH), JSON.stringify(history, null, 2) + '\n')
}

/** The name that git gives for the branch of a detached HEAD. */
const DETACHED = 'HEAD'

/** The branch part of a folder name. A detached HEAD has no branch: its part is the short commit SHA. */
const branchSlug = (m: Measurement) =>
  (m.branch === DETACHED ? m.head.slice(0, 7) : m.branch)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'head'

/**
 * The folder name of a new report: `<date>-<branch-slug>`, then `-02`, `-03` for the next
 * reports of that day and branch. On a detached HEAD it is `<date>-<sha7>`. A report thus never writes on the page of an earlier one, and
 * the names sort in the order of the runs.
 */
const reportId = (dir: string, date: string, m: Measurement) =>
  runFolder(dir, `${date}-${branchSlug(m)}`)

/** The first free folder name of a run in `dir`: `first`, then `first-02`, `first-03`. */
export function runFolder(dir: string, first: string): string {
  const numbers = (existsSync(dir) ? readdirSync(dir) : []).flatMap(name => {
    if (name === first) return [1]
    return name.startsWith(`${first}-`) && /^\d\d$/.test(name.slice(first.length + 1))
      ? [+name.slice(-2)]
      : []
  })
  return numbers.length ? `${first}-${String(Math.max(...numbers) + 1).padStart(2, '0')}` : first
}

type Joined = ReturnType<typeof joinFindings>

/** The counts of the open findings for each level, and of the accepted findings. */
function countsOf(findings: Joined) {
  const open = (level: Level) => findings.filter(f => !f.status && f.level === level).length
  const n = {
    important: open('Important'),
    nit: open('Nit'),
    good: open('Good'),
    accepted: findings.filter(f => f.status).length,
  }
  const text =
    `${n.important} Important, ${n.nit} Nit, ${n.good} Good` +
    (n.accepted ? `, ${n.accepted} accepted` : '')
  return { ...n, text }
}

/** Where the findings come from. The count of the findings is not the count of the broken limits. */
function sourcesLine(m: Measurement, findings: Joined): string {
  const tool = findings.filter(f => f.source === 'tool').length
  const replaced = m.violations.length - tool
  const note = replaced
    ? ` (the review replaced ${replaced} of the ${m.violations.length} broken limits)`
    : ''
  return `Sources: ${tool} from the measurement, ${findings.length - tool} from the review${note}`
}

/** The short summary of a report: the health line, the counts and what is not measured. */
function summaryLines(m: Measurement, findings: Joined, report: string): string[] {
  const missing = [
    ...new Set(m.notMeasured.flatMap(n => n.metrics.map(id => `${id} (${n.language})`))),
  ]
  return [
    healthLine(m.score),
    `Findings: ${countsOf(findings).text}`,
    sourcesLine(m, findings),
    ...m.warnings.map(w => `Warning: ${w}`),
    `Not measured: ${missing.length ? missing.join(', ') : 'nothing'}`,
    ...(m.noTool.length
      ? [`Not measured: no tool reads this file type: ${m.noTool.join(', ')}`]
      : []),
    `Report: ${report}`,
  ]
}

const gitUser = (root: string, run: Run) =>
  git(run, root, 'config', 'user.name')?.trim() || 'unknown'

/** The commit date of the measured head, for the history point. Empty when git does not give it. */
function commitTime(root: string, m: Measurement, run: Run): { commitTime?: string } {
  const time = m.head && git(run, root, 'show', '-s', '--format=%cI', m.head)?.trim()
  return time ? { commitTime: time } : {}
}

/** The path of the page for the `Report:` line of the summary, with a note for a detached HEAD. */
const reportPlace = (root: string, path: string, m: Measurement) =>
  relative(root, path).split('\\').join('/') +
  (m.branch === DETACHED
    ? ' (detached HEAD: the folder has the commit SHA, not a branch name)'
    : '')

/** The choices of one report. */
export interface ReportOptions {
  now?: Date
  owner?: string
  run?: Run
  /** `false`: write no page, no history point and no index. The summary is the same. */
  save?: boolean
  /** The accepted findings of `--accepted`, on top of the list in the findings file. */
  accepted?: Accepted[]
  /**
   * A folder outside the quality folder, for a page that goes to a link (a claude.ai artifact)
   * and not into the repo. The page is `<out>/index.html`; the quality index does not change.
   */
  out?: string
  /** The round record of a polish round: the page gets a section for the round. */
  round?: RoundRecord
}

/** The place of the report of a polish round in the tree. It goes to a link, so it has no folder of its own. */
const frameOf = (root: string, m: Measurement, { out, round }: ReportOptions) =>
  out !== undefined && round ? reportFrame(root, m.branch, round) : undefined

const frameFill = (frame: ReportFrame | undefined) => ({
  OVERLINE: escapeHtml(frame?.overline ?? ''),
  LADDER_META: frame?.meta ?? '',
  LADDER_STRIP: frame?.strip ?? '',
})

/** What each report has: its time, its owner and the runner. */
interface Session {
  now: Date
  date: string
  owner: string
  run: Run
}

/** The history point of a report. */
function historyRun(
  root: string,
  m: Measurement,
  s: Session,
  findings: Joined,
): Omit<HistoryRun, 'id'> {
  const { text: _, ...counts } = countsOf(findings)
  return {
    time: s.now.toISOString(),
    ...commitTime(root, m, s.run),
    date: s.date,
    branch: m.branch,
    head: m.head,
    base: m.base,
    score: m.score.after,
    direction: m.score.direction,
    ...counts,
    author: s.owner,
  }
}

function sessionOf(root: string, review: Findings | undefined, opts: ReportOptions): Session {
  const now = opts.now ?? new Date()
  const run = opts.run ?? realRun
  const owner = review?.owner ?? opts.owner ?? gitUser(root, run)
  return { now, date: today(now), owner, run }
}

/**
 * Writes the report page of a measurement into a new folder of the quality folder of the repo,
 * appends the run to the history file and writes the index again. One call with `save` gives
 * exactly one page and one history point.
 *
 * @returns the path of the page, and a short summary to paste into a reply or a PR comment. The
 *   summary of a page in the quality folder ends with its page key.
 */
export function writeReport(
  root: string,
  m: Measurement,
  review: Findings | undefined,
  opts: ReportOptions = {},
): { path: string; summary: string[] } {
  if (!m.legend)
    throw new UsageError(
      'The measurement has no "legend". Measure again with this version of skillsaw.',
    )
  const session = sessionOf(root, review, opts)
  const { date, owner } = session
  const accepted = [...(review?.accepted ?? []), ...(opts.accepted ?? [])]
  const findings = joinFindings(root, { m, review: review?.findings ?? [], accepted })
  if (opts.save === false)
    return { path: '', summary: summaryLines(m, findings, 'not saved (--no-save)') }

  const docs = join(root, docsDir(loadConfig(root), 'quality'))
  const id = reportId(docs, date, m)
  const history = readHistory(root)
  history.runs.push({ id, ...historyRun(root, m, session, findings) })
  const runs = history.runs.filter(r => r.branch === m.branch)
  const counts = countsOf(findings).text
  const health = healthLine(m.score)
  const frame = frameOf(root, m, opts)
  const fill = {
    ...pageFill({ m, review, findings, runs, owner, date, counts, health }),
    ROUND: roundSection(opts.round),
    ...frameFill(frame),
  }
  if (opts.out !== undefined) {
    writeFiles(root, { dir: opts.out, fill, history, crumbs: frame?.crumbs })
    return linkedReport(m, findings, opts.out, frame)
  }
  writeFiles(root, { dir: join(docs, id), fill, history })
  updateIndex(root, 'quality')
  const path = join(docs, id, 'index.html')
  const summary = summaryLines(m, findings, reportPlace(root, path, m))
  // The page key goes into "report" of the round record of a polish round.
  return { path, summary: [...summary, `Page key: ${pageKey(id)}`] }
}

/** The path and the summary of a page that goes to a link. The line of the ladder is before the path. */
function linkedReport(
  m: Measurement,
  findings: Joined,
  out: string,
  frame: ReportFrame | undefined,
): { path: string; summary: string[] } {
  const path = join(out, 'index.html')
  const summary = summaryLines(m, findings, path)
  if (frame) summary.splice(summary.length - 1, 0, frame.line)
  return { path, summary }
}

/** The page key of a report folder of the quality folder, such as `quality/2026-12-04-feat-x`. */
export const pageKey = (folder: string) => `quality/${folder}`

export { checkReport } from './report-check'
export { readAccepted, readFindings } from './report-findings'
export * from './report-types'
