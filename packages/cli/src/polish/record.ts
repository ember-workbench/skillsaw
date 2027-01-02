// The round record of a polish round: the JSON file that the agent writes.
import { GUIDE_LEVELS } from '@skillsaw/analysis'
import { readFileSync } from 'node:fs'
import { isAbsolute, normalize, posix } from 'node:path'
import { UsageError } from '../core/command'
import { textBlocks, type Block } from '../prose/prose'
import { text } from '../quality/report-types'
import { goodProof, shortProof, type Proof } from './proof'

export const PASSES = ['Simplify', 'Code quality', 'Code review', 'Security review'] as const
/** The steps of a round that `polish time` measures. */
export const ROUND_STEPS = [
  'Simplify',
  'Code quality',
  'Code review',
  'Area review',
  'Security review',
  'Gates',
  'Verify',
] as const
export type RoundStep = (typeof ROUND_STEPS)[number]
export const SEVERITIES = ['Critical', 'Important', 'Nit'] as const
export const STATES = ['fixed', 'accepted', 'not-fixed'] as const
export const VERIFY_RESULTS = ['confirmed', 'corrected'] as const
export const LEVELS = ['low', 'medium', 'high'] as const

/**
 * The pass of an area review: the name of the review guide, and the level that gave it. The name
 * of a nested `REVIEW.md` is the path of its folder.
 */
export type GuidePass = `Guide: ${string} (${(typeof GUIDE_LEVELS)[number]})`
/** One of the four passes, or the pass of one review guide. */
export type Pass = (typeof PASSES)[number] | GuidePass

// The name of a guide file is in kebab-case. The name of a nested `REVIEW.md` is the path of its
// folder, so a name can have `/`, capital letters, `.` and `_`. A `.` or `..` part is no folder.
const GUIDE_PART = String.raw`(?!\.{1,2}[/ ])[\w.-]+`
const GUIDE_PASS = new RegExp(
  `^Guide: ${GUIDE_PART}(?:/${GUIDE_PART})* \\((?:${GUIDE_LEVELS.join('|')})\\)$`,
)
const PASS_NAMES = `${PASSES.join(', ')}, or "Guide: <name> (${GUIDE_LEVELS.join('|')})"`

export const isGuidePass = (v: unknown): v is GuidePass => text(v) && GUIDE_PASS.test(v)
const isPass = (v: unknown): v is Pass =>
  PASSES.includes(v as (typeof PASSES)[number]) || isGuidePass(v)

/** Where a finding is in the code, so that `polish remap` finds its line at a new head. */
export interface Anchor {
  /** The name of the function, the class or the field that the finding is in. */
  symbol?: string
  /** The trimmed text of the line, or a short unique part of it. */
  snippet?: string
}

/** The result of the verify phase: a separate reviewer checked the claims of the round. */
export interface Verify {
  by: string
  /** `confirmed`: each claim was true. `corrected`: the round corrected the errors it found. */
  result: (typeof VERIFY_RESULTS)[number]
  notes?: string[]
}

/** What one pass checked: necessary for a pass with no finding. */
export interface PassCheck {
  pass: Pass
  checked: string
}

/** How long one step of the round took, from its start to the start of the next step. */
export interface StepTime {
  step: RoundStep
  seconds: number
}

export interface RoundFinding {
  pass: Pass
  severity: (typeof SEVERITIES)[number]
  /** A metric ID, for example `CQ-CC`. */
  id?: string
  file: string
  /** A line of the pull request head after the push of the round. */
  line?: number
  finding: string
  remediation: string
  state: (typeof STATES)[number]
  reason?: string
  /** The SHA of the fix. Absent: the commit of the round. */
  sha?: string
  anchor?: Anchor
  /** The run that shows the failure. `missingProofs` tells which findings need it. */
  proof?: Proof
}

export interface RoundRecord {
  round: number
  rounds?: number
  level: string
  commit: string | null
  head: string
  score?: { before: number | null; after: number | null }
  gates: { command: string; result: string }[]
  /**
   * An https URL of the published quality report, its path in the repo, or its page key in the
   * quality folder (`quality/<folder>`, see `reportKey`).
   */
  report?: string
  notes?: string[]
  /** The stop line of `polish-loop`. It stays in the comment when the report has the notes. */
  stop?: string
  passes?: PassCheck[]
  /** The time of each step. `polish time --record` writes it. */
  times?: StepTime[]
  /** The review guides (`REVIEW.md`) that the code review read: paths in the repo. */
  guides?: string[]
  verify?: Verify
  /** The lab of the code review and the security review, `<lab>` or `<lab>/<model>`, when it is not the agent of the round. */
  reviewer?: string
  /** The labs that wrote the code (`procedures/cross-lab-review.md`). */
  authors?: string[]
  findings: RoundFinding[]
}

type Raw = Record<string, unknown>
type Check = [(f: Raw) => boolean, string]

const SHA = /^[0-9a-f]{7,40}$/
const oneOf = (list: readonly string[]) => (v: unknown) => !list.includes(v as string)
const count = (v: unknown, min: number) => !(Number.isInteger(v) && (v as number) >= min)
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const lines = (v: unknown) => v === undefined || (Array.isArray(v) && v.every(text))
const inRepo = (v: unknown) => text(v) && !isAbsolute(v) && !normalize(v).startsWith('..')

const LAB = /^[a-z0-9][a-z0-9-]*$/
const goodReviewer = (v: unknown) => {
  if (!text(v)) return false
  const [lab, ...model] = v.split('/')
  return LAB.test(lab!) && model.every(m => /^\S+$/.test(m))
}

const isOptionalText = (v: unknown) => v === undefined || text(v)

const goodAnchor = (a: unknown) =>
  isObject(a) &&
  (a.symbol !== undefined || a.snippet !== undefined) &&
  isOptionalText(a.symbol) &&
  isOptionalText(a.snippet)

const goodVerify = (v: unknown) =>
  isObject(v) &&
  text(v.by) &&
  VERIFY_RESULTS.includes(v.result as Verify['result']) &&
  lines(v.notes)

const goodPasses = (p: unknown) =>
  Array.isArray(p) && p.every(c => isObject(c) && isPass(c.pass) && text(c.checked))

const goodTimes = (t: unknown) =>
  Array.isArray(t) &&
  t.every(x => isObject(x) && ROUND_STEPS.includes(x.step as RoundStep) && !count(x.seconds, 0))

const RECORD_CHECKS: Check[] = [
  [r => count(r.round, 1), '"round" must be a number, 1 or more'],
  [r => r.rounds !== undefined && count(r.rounds, 1), '"rounds" must be a number, 1 or more'],
  [r => oneOf(LEVELS)(r.level), `"level" must be one of ${LEVELS.join(', ')}`],
  [r => r.commit !== null && !SHA.test(String(r.commit)), '"commit" must be a commit SHA or null'],
  [
    r => !/^[0-9a-f]{40}$/.test(String(r.head)),
    '"head" must be the full SHA of the pull request head',
  ],
  [r => r.report !== undefined && !text(r.report), '"report" must be a URL, a path or a page key'],
  [r => !Array.isArray(r.findings), '"findings" must be a list'],
  [r => !lines(r.notes), '"notes" must be a list of lines'],
  [r => r.stop !== undefined && !text(r.stop), '"stop" must be a line of text'],
  [
    r => r.guides !== undefined && !(Array.isArray(r.guides) && r.guides.every(inRepo)),
    '"guides" must be a list of paths inside the repo',
  ],
  [
    r => r.passes !== undefined && !goodPasses(r.passes),
    `"passes" must be a list of {"pass", "checked"}: "pass" one of ${PASS_NAMES}, "checked" a text`,
  ],
  [
    r => r.times !== undefined && !goodTimes(r.times),
    `"times" must be a list of {"step", "seconds"}: "step" one of ${ROUND_STEPS.join(', ')}. \`polish time --record\` writes it`,
  ],
  [
    r => r.reviewer !== undefined && !goodReviewer(r.reviewer),
    '"reviewer" must be <lab> or <lab>/<model>, for example openai/gpt-5.5',
  ],
  [
    r =>
      r.authors !== undefined &&
      !(Array.isArray(r.authors) && r.authors.every(a => typeof a === 'string' && LAB.test(a))),
    '"authors" must be a list of labs, for example ["anthropic"]',
  ],
  [
    r => r.verify !== undefined && !goodVerify(r.verify),
    `"verify" must be {"by", "result", "notes"}: "result" one of ${VERIFY_RESULTS.join(', ')}, "notes" a list of lines`,
  ],
]

const FINDING_CHECKS: Check[] = [
  [f => !isPass(f.pass), `"pass" must be one of ${PASS_NAMES}`],
  [f => oneOf(SEVERITIES)(f.severity), `"severity" must be one of ${SEVERITIES.join(', ')}`],
  [f => oneOf(STATES)(f.state), `"state" must be one of ${STATES.join(', ')}`],
  [f => !inRepo(f.file), '"file" must be a path inside the repo'],
  [f => f.line !== undefined && count(f.line, 1), '"line" must be a line number'],
  [f => !text(f.finding), '"finding" is necessary'],
  [f => !text(f.remediation), '"remediation" is necessary'],
  [f => f.state !== 'fixed' && !text(f.reason), '"reason" is necessary for accepted and not-fixed'],
  [f => f.sha !== undefined && !SHA.test(String(f.sha)), '"sha" must be a commit SHA'],
  [f => f.id !== undefined && !text(f.id), '"id" must be a metric ID'],
  [
    f => f.anchor !== undefined && !goodAnchor(f.anchor),
    '"anchor" must have "symbol" or "snippet", each a text',
  ],
  [
    f => f.proof !== undefined && !goodProof(f.proof),
    '"proof" must be {"command", "output"}, or {"unproven"} with the reason, each a text',
  ],
  [
    f => goodProof(f.proof) && !shortProof(f.proof),
    '"proof": the command must be one line, and the output 10 lines and 1000 characters or fewer. Keep only the lines that show the failure',
  ],
]

const isScore = (v: unknown) => v === null || typeof v === 'number'

function score(path: string, s: unknown): RoundRecord['score'] {
  const { before, after } = (s ?? {}) as Raw
  if (!isScore(before) || !isScore(after))
    throw new UsageError(`${path}: "score" must be {"before", "after"}, each a number or null`)
  return { before: before as number | null, after: after as number | null }
}

function readFindings(path: string, list: Raw[]): RoundFinding[] {
  return list.map((f, i) => {
    const bad =
      typeof f !== 'object' || f === null
        ? 'must be an object'
        : FINDING_CHECKS.find(([fails]) => fails(f))?.[1]
    if (bad)
      throw new UsageError(`${path}: finding ${i + 1} (${String(f?.file ?? 'no file')}): ${bad}`)
    return f as unknown as RoundFinding
  })
}

function readGates(path: string, gates: unknown): RoundRecord['gates'] {
  return (Array.isArray(gates) ? (gates as Raw[]) : []).map((g, i) => {
    if (!text(g?.command) || !text(g?.result))
      throw new UsageError(`${path}: gates ${i + 1} needs "command" and "result"`)
    return { command: g.command, result: g.result }
  })
}

/**
 * Reads and validates the round record that the agent wrote.
 *
 * @throws UsageError when the file is absent, is not JSON, or has a field that is not correct.
 */
export function readRecord(path: string): RoundRecord {
  const raw = readRaw(path)
  const failed = RECORD_CHECKS.find(([fails]) => fails(raw))
  if (failed) throw new UsageError(`${path}: ${failed[1]}`)
  const findings = readFindings(path, raw.findings as Raw[])
  const gates = readGates(path, raw.gates)
  // In the order of the record. A key with no value stays out.
  const record = {
    round: raw.round,
    rounds: raw.rounds,
    level: raw.level,
    commit: raw.commit,
    head: raw.head,
    score: raw.score === undefined ? undefined : score(path, raw.score),
    gates,
    report: raw.report,
    notes: raw.notes,
    stop: raw.stop,
    passes: raw.passes,
    times: raw.times,
    guides: (raw.guides as string[] | undefined)?.map(g => posix.normalize(g)),
    verify: raw.verify,
    reviewer: raw.reviewer,
    authors: raw.authors,
    findings,
  }
  // RECORD_CHECKS made sure of each field.
  return Object.fromEntries(
    Object.entries(record).filter(([, v]) => v !== undefined),
  ) as unknown as RoundRecord
}

/** The JSON object of the file. */
function readRaw(path: string): Raw {
  try {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (isObject(raw)) return raw
    throw new Error('not an object')
  } catch (e) {
    throw new UsageError(`cannot read the round record file ${path}: ${(e as Error).message}`)
  }
}

/** The problem of a page key whose folder has no report page. The folder comes before it. */
export const NO_REPORT_PAGE =
  '"report" names this folder, and it has no report page. Run `quality report` with no --out, or correct "report".'

/** A page key of one folder of the quality folder. The first character is not a dot. */
const REPORT_KEY = /^quality\/[A-Za-z0-9][A-Za-z0-9._-]*$/

/**
 * The page key of the report, such as `quality/2026-12-04-feat-x`, when `report` names one folder
 * of the quality folder. Undefined for a URL, a path or no report.
 */
export function reportKey(r: Pick<RoundRecord, 'report'>): string | undefined {
  return r.report !== undefined && REPORT_KEY.test(r.report) ? r.report : undefined
}

/** The text of the record that people read in the review, for the STE check. */
export function recordBlocks(r: RoundRecord): Block[] {
  const keys = ['finding', 'remediation', 'reason'] as const
  return [
    ...r.findings.flatMap((f, i) =>
      keys.flatMap(k => textBlocks(`finding ${i + 1} (${f.file}) ${k}`, f[k])),
    ),
    // A command and its output are not text of the agent. The reason for no run is.
    ...r.findings.flatMap((f, i) =>
      f.proof && 'unproven' in f.proof
        ? textBlocks(`finding ${i + 1} (${f.file}) unproven`, f.proof.unproven)
        : [],
    ),
    ...(r.notes ?? []).flatMap((n, i) => textBlocks(`notes ${i + 1}`, n)),
    ...(r.stop ? textBlocks('stop', r.stop) : []),
    ...(r.passes ?? []).flatMap(p => textBlocks(`passes ${p.pass}`, p.checked)),
    ...(r.verify?.notes ?? []).flatMap((n, i) => textBlocks(`verify notes ${i + 1}`, n)),
  ]
}
