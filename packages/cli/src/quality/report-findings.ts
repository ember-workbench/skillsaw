// The findings file of a review, and the join of its findings with the measured limits.
import { readFileSync } from 'node:fs'
import { isAbsolute, normalize } from 'node:path'
import { UsageError } from '../core/command'
import { fileLines } from './git'
import type { Measurement, Violation } from './measure'
import type { Spec } from './spec'
import { OWN_RULE } from './table'
import {
  LEVELS,
  text,
  type Accepted,
  type Finding,
  type Findings,
  type Level,
} from './report-types'

type Raw = Record<string, unknown>
type Check = [(f: Raw) => boolean, string]
const FILE_CHECK: Check = [
  f => !text(f.file) || isAbsolute(f.file) || normalize(f.file).startsWith('..'),
  '"file" must be a path inside the repo',
]
const LINE_CHECK: Check = [
  f => f.line !== undefined && !(Number.isInteger(f.line) && (f.line as number) > 0),
  '"line" must be a line number',
]
const ACCEPTED_CHECKS: Check[] = [
  [a => !text(a.id), '"id" is necessary'],
  FILE_CHECK,
  [a => !text(a.reason), '"reason" is necessary'],
  [a => !text(a.by), '"by" is necessary: the person who accepted the finding'],
  LINE_CHECK,
]

/** Refuses an entry of a list that is not an object, or that breaks one of the checks. */
function checkEntry(checks: Check[], entry: Raw, place: string): void {
  const isObject = typeof entry === 'object' && entry !== null
  const failed = isObject ? checks.find(([fails]) => fails(entry))?.[1] : 'must be an object'
  if (failed) throw new UsageError(`${place} (${String(entry?.id ?? 'no id')}): ${failed}`)
}

/** Validates one entry of an `accepted` list. */
function parseAccepted(path: string, a: Raw, i: number): Accepted {
  checkEntry(ACCEPTED_CHECKS, a, `${path}: accepted ${i + 1}`)
  return {
    id: a.id as string,
    file: a.file as string,
    reason: a.reason as string,
    by: a.by as string,
    ...(text(a.name) ? { name: a.name } : {}),
    ...(a.line === undefined ? {} : { line: a.line as number }),
  }
}

function readJson(path: string, what: string): Raw {
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Raw
    if (typeof raw !== 'object' || raw === null) throw new Error('not an object')
    return raw
  } catch (e) {
    throw new UsageError(`cannot read the ${what} file ${path}: ${(e as Error).message}`)
  }
}

const acceptedOf = (path: string, raw: Raw) =>
  (Array.isArray(raw.accepted) ? (raw.accepted as Raw[]) : []).map((a, i) =>
    parseAccepted(path, a, i),
  )

/**
 * Reads the accepted findings that the polish rounds keep: an object with an `accepted` list.
 *
 * @throws UsageError when the file is absent, is not JSON, or has an entry that is not complete.
 */
export function readAccepted(path: string): Accepted[] {
  return acceptedOf(path, readJson(path, 'accepted'))
}

const FINDING_CHECKS: Check[] = [
  [f => !text(f.id), '"id" is necessary'],
  [f => !LEVELS.includes(f.level as Level), `"level" must be one of ${LEVELS.join(', ')}`],
  FILE_CHECK,
  [f => !text(f.evidence), '"evidence" is necessary'],
  [f => f.level !== 'Good' && !text(f.fix), '"fix" is necessary for Important and Nit'],
  LINE_CHECK,
]

/** Validates one finding of the findings file. */
function parseFinding(path: string, f: Record<string, unknown>, i: number): Finding {
  checkEntry(FINDING_CHECKS, f, `${path}: finding ${i + 1}`)
  return {
    id: f.id as string,
    level: f.level as Level,
    file: f.file as string,
    evidence: f.evidence as string,
    ...(f.line === undefined ? {} : { line: f.line as number }),
    ...(text(f.fix) ? { fix: f.fix } : {}),
    ...(text(f.measured) ? { measured: f.measured } : {}),
  }
}

/**
 * The source of one interview row: its `source` text, as the other page kinds have. A file of an
 * earlier version has `assumed: true` for an assumption. A row with no source is an answer of the user.
 */
const sourceOf = (row: Raw): string =>
  text(row.source) ? row.source.trim() : row.assumed === true ? 'Assumption' : 'User'

/**
 * Reads and validates the findings file that the agent wrote in its review.
 *
 * @throws UsageError when the file is absent, is not JSON, or has a finding that is not complete.
 */
export function readFindings(path: string): Findings {
  const raw = readJson(path, 'findings')
  if (!Array.isArray(raw.findings)) {
    throw new UsageError(`${path}: must be an object with a "findings" list`)
  }
  const findings = (raw.findings as Record<string, unknown>[]).map((f, i) =>
    parseFinding(path, f, i),
  )
  const rows = <T>(key: string, a: string, b: string): (T & Raw)[] =>
    (Array.isArray(raw[key]) ? (raw[key] as Raw[]) : []).map((r, i) => {
      if (!text(r?.[a]) || !text(r?.[b]))
        throw new UsageError(`${path}: ${key} ${i + 1} needs "${a}" and "${b}"`)
      return r as T & Raw
    })
  return {
    ...(text(raw.owner) ? { owner: raw.owner } : {}),
    findings,
    accepted: acceptedOf(path, raw),
    commands: rows<Findings['commands'][number]>('commands', 'command', 'result').map(
      ({ command, result }) => ({ command, result }),
    ),
    interview: rows<Omit<Findings['interview'][number], 'source'>>(
      'interview',
      'question',
      'answer',
    ).map(r => ({ question: r.question, answer: r.answer, source: sourceOf(r) })),
  }
}

type Joined = Finding & {
  source: string
  name?: string
  status?: 'accepted'
  reason?: string
  by?: string
}

const TEMPLATE_FIX =
  'Move a part of the template into a new component, or move a condition into a getter of the class.'

/**
 * The broken limits that the review did not report, as findings. Only an Important or Nit finding
 * of the review replaces a measured limit: a Good finding never hides one.
 */
function toolFindings(spec: Spec, m: Measurement, review: Finding[]): Joined[] {
  const covered = (id: string, file: string, line: number | null) =>
    review.some(
      f =>
        f.level !== 'Good' &&
        f.id === id &&
        f.file === file &&
        (f.line === undefined || f.line === line),
    )
  return m.violations.filter(v => !covered(v.id, v.file, v.line)).map(v => toolFinding(spec, v))
}

/** How to fix a broken limit. */
const fixOf = (spec: Spec, v: Violation) =>
  v.template
    ? TEMPLATE_FIX
    : (spec.metrics.find(x => x.id === v.id)?.fix ?? 'Make the code simpler.')

/** A broken limit as a finding. A rule that the repo did not select is advice, not a broken rule of the repo. */
function toolFinding(spec: Spec, v: Violation): Joined {
  const own = `${OWN_RULE[0]!.toUpperCase()}${OWN_RULE.slice(1)}.`
  return {
    id: v.id,
    level: v.skillsawRule ? 'Nit' : 'Important',
    file: v.file,
    ...(v.line ? { line: v.line } : {}),
    ...(v.name ? { name: v.name } : {}),
    evidence: v.skillsawRule ? `${v.detail} ${own}` : v.detail,
    measured: v.measured,
    fix: fixOf(spec, v),
    source: 'tool',
  }
}

const matches = (a: Accepted, f: Joined) =>
  a.id === f.id &&
  a.file === f.file &&
  (a.name ? a.name === f.name : a.line === undefined || a.line === f.line)

/** A finding with the code lines around its line. */
function withExcerpt(root: string, f: Joined) {
  const start = Math.max(1, (f.line ?? 0) - 2)
  const lines = f.line ? fileLines(root, f.file, start, f.line + 3).map(l => l.slice(0, 200)) : []
  return { ...f, ...(lines.length ? { excerpt: { start, lines } } : {}) }
}

/** What `joinFindings` joins: the measurement, the findings of the review and the accepted list. */
export interface JoinInput {
  spec: Spec
  m: Measurement
  review: Finding[]
  accepted: Accepted[]
}

/**
 * The findings of the review, then each broken limit that the review did not report, in the
 * order of the levels. The accepted findings come last: they are not open.
 */
export function joinFindings(root: string, { spec, m, review, accepted }: JoinInput) {
  const rank = (f: Joined) => (f.status ? LEVELS.length : LEVELS.indexOf(f.level))
  return [...review.map(f => ({ ...f, source: 'review' })), ...toolFindings(spec, m, review)]
    .map((f: Joined, i) => {
      const a = f.level === 'Good' ? undefined : accepted.find(x => matches(x, f))
      return { f: a ? { ...f, status: 'accepted' as const, reason: a.reason, by: a.by } : f, i }
    })
    .sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i)
    .map(({ f }) => withExcerpt(root, f))
}
