// The change ladder: the rungs patch, fix, win and feature, and the rules that raise a change to a
// higher rung. The config is the `ladder` key of .skillsaw/config.json. This file has the pure
// logic; commands/ladder.ts runs git and prints.
import { UsageError } from '../core/command'
import { matchesAny } from './glob'

export const RUNGS = ['patch', 'fix', 'win', 'feature'] as const
export type Rung = (typeof RUNGS)[number]

export const isRung = (value: unknown): value is Rung => RUNGS.includes(value as Rung)
export const rank = (rung: Rung): number => RUNGS.indexOf(rung)
const higher = (a: Rung, b: Rung): Rung => (rank(a) >= rank(b) ? a : b)

/** What a rung asks for: the test, the polish rounds, the changeset or the chain of skills. */
export type RungSettings = Record<string, unknown>

/** A rule that raises a change to the rung `to`. One trigger is enough. */
export interface RaiseRule {
  id: string
  to: Rung
  why: string
  /** A changed file matches one of these globs. */
  paths?: string[]
  /** A question for the person. The answer yes fires the rule. */
  ask?: string
  /** The change is over a limit. */
  size?: boolean
  /** The level of the security pass that the rule asks for, for example high. */
  security?: string
}

export interface Ladder {
  limits: { lines: number; files: number; ignore: string[] }
  rungs: Record<Rung, RungSettings>
  raise: RaiseRule[]
  /** The branch name, with `{rung}` and `{slug}`. */
  branch: string
  /** The pull request label, with `{rung}`. */
  label: string
}

const KEY = '.skillsaw/config.json: ladder'

function fail(key: string, why: string): never {
  throw new UsageError(`${KEY}${key} ${why}`)
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const isTextList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every(x => typeof x === 'string')

/** Throws for the key when the value is not good. */
function must(good: unknown, key: string, why: string): asserts good {
  if (!good) fail(key, why)
}

const isText = (v: unknown): v is string => typeof v === 'string'
const isFlag = (v: unknown): v is boolean => typeof v === 'boolean'

/** True for a value that is not there, or that `is` accepts. */
const optional = <T>(value: unknown, is: (v: unknown) => v is T): value is T | undefined =>
  value === undefined || is(value)

type Triggers = Pick<RaiseRule, 'paths' | 'ask' | 'size' | 'security'>

/** The optional keys of a rule. */
function readTriggers(rule: Record<string, unknown>, key: string): Triggers {
  const { paths, ask, size, security } = rule
  must(optional(paths, isTextList), `${key}.paths`, 'must be a list of globs')
  must(optional(ask, isText), `${key}.ask`, 'must be text')
  must(optional(size, isFlag), `${key}.size`, 'must be true or false')
  must(optional(security, isText), `${key}.security`, 'must be text')
  must(paths?.length || ask || size, key, 'needs a trigger: paths, ask or size')
  return { paths, ask, size, security }
}

function readRule(value: unknown, i: number): RaiseRule {
  const key = `.raise[${i}]`
  must(isObject(value), key, 'must be an object')
  const { id, to, why } = value
  must(isText(id) && id, `${key}.id`, 'must be text')
  must(isRung(to), `${key}.to`, `must be one of ${RUNGS.join(', ')}`)
  must(isText(why), `${key}.why`, 'must be text')
  return { id: id as string, to, why, ...readTriggers(value, key) }
}

function readLimits(limits: unknown): Ladder['limits'] {
  must(isObject(limits), '.limits', 'must be an object')
  const count = (k: 'lines' | 'files'): number => {
    const n = limits[k]
    must(typeof n === 'number' && n >= 0, `.limits.${k}`, 'must be a number')
    return n as number
  }
  const [lines, files] = [count('lines'), count('files')]
  const ignore = limits.ignore ?? []
  must(isTextList(ignore), '.limits.ignore', 'must be a list of globs')
  return { lines, files, ignore }
}

function readRungs(rungs: unknown): Ladder['rungs'] {
  must(isObject(rungs), '.rungs', 'must be an object')
  for (const r of RUNGS) must(optional(rungs[r], isObject), `.rungs.${r}`, 'must be an object')
  return Object.fromEntries(RUNGS.map(r => [r, rungs[r] ?? {}])) as Ladder['rungs']
}

function readRules(raise: unknown): RaiseRule[] {
  must(Array.isArray(raise), '.raise', 'must be a list of rules')
  const rules = raise.map(readRule)
  const ids = rules.map(r => r.id)
  const twice = ids.find((id, i) => ids.indexOf(id) !== i)
  must(!twice, '.raise', `has the id ${twice} two times`)
  return rules
}

/** Reads and checks the `ladder` key. Throws a `UsageError` that names the bad key. */
export function readLadder(value: unknown): Ladder {
  if (value === undefined)
    throw new UsageError(`${CONFIG_HINT}. Run \`skillsaw ladder init\` to write the default.`)
  must(isObject(value), '', 'must be an object')
  const limits = readLimits(value.limits)
  const rungs = readRungs(value.rungs)
  const raise = readRules(value.raise ?? [])
  const { branch, label } = value
  must(optional(branch, isText), '.branch', 'must be text')
  must(optional(label, isText), '.label', 'must be text')
  return { limits, rungs, raise, branch: branch ?? '{rung}/{slug}', label: label ?? 'rung:{rung}' }
}

const CONFIG_HINT = '.skillsaw/config.json has no ladder'

const LOCKFILES = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'Gemfile.lock',
  'poetry.lock',
  'uv.lock',
  'Cargo.lock',
  'go.sum',
  'composer.lock',
]

/** The rules of the default ladder. */
function defaultRules(docs: { adr: string; prd: string }): RaiseRule[] {
  return [
    {
      id: 'database',
      to: 'win',
      why: 'A database migration',
      paths: ['**/migrations/**'],
      security: 'high',
    },
    { id: 'auth', to: 'win', why: 'Sign-in and tokens', paths: ['**/auth/**'], security: 'high' },
    {
      id: 'dependency',
      to: 'feature',
      why: 'A new dependency',
      paths: LOCKFILES.map(f => `**/${f}`),
    },
    {
      id: 'decision',
      to: 'feature',
      why: 'A recorded decision',
      paths: [`${docs.adr}/**`, `${docs.prd}/**`],
      ask: 'Does the change go against a decision of a PRD or an ADR?',
    },
    {
      id: 'business-process',
      to: 'feature',
      why: 'A business process',
      ask: 'Does the change make a business process different, for example how a person signs in, pays or approves?',
    },
    { id: 'size', to: 'feature', why: 'Over the size limit', size: true },
  ]
}

/** The default ladder. `docs` gives the folders of the ADRs and the PRDs. */
export function defaultLadder(docs: { adr: string; prd: string }): Ladder {
  return {
    limits: {
      lines: 200,
      files: 10,
      ignore: [
        '**/tests/**',
        '**/test/**',
        '**/*.test.*',
        '**/*.spec.*',
        '**/__snapshots__/**',
        '**/CHANGELOG.md',
        ...LOCKFILES.map(f => `**/${f}`),
      ],
    },
    rungs: {
      patch: { test: 'existing', polish: 'none' },
      fix: { test: 'repro', polish: 'once', level: 'medium' },
      win: { test: 'first', polish: 'once', level: 'medium', changeset: true },
      feature: { chain: ['idea', 'prd', 'tickets', 'implement', 'pr', 'one-pager'] },
    },
    raise: defaultRules(docs),
    branch: '{rung}/{slug}',
    label: 'rung:{rung}',
  }
}

/** The files of a change. `lines` is the added and the removed lines of the file. */
export interface FileChange {
  path: string
  lines: number
}

export interface Change {
  /** Each changed file. */
  files: string[]
  /** The files that count for the size. */
  counted: string[]
  /** The files that the ignore globs remove from the size. */
  ignored: string[]
  /** The lines of the counted files. */
  lines: number
}

/** Counts a change. The files that match `ignore` do not count for the size. */
export function countDiff(files: FileChange[], ignore: readonly string[]): Change {
  const counted = files.filter(f => !matchesAny(f.path, ignore))
  return {
    files: files.map(f => f.path),
    counted: counted.map(f => f.path),
    ignored: files.filter(f => matchesAny(f.path, ignore)).map(f => f.path),
    lines: counted.reduce((sum, f) => sum + f.lines, 0),
  }
}

export interface Choice {
  /** The rung that the person claims. */
  claim: Rung
  /** The answers to the questions of the rules, by rule id. */
  answers: Record<string, boolean>
  /** The rung that the person keeps. A rung under the computed rung needs `reason`. */
  keep?: Rung
  reason?: string
}

export interface Raised {
  id: string
  to: Rung
  why: string
  by: 'paths' | 'size' | 'ask'
  /** The files that matched, for `by: 'paths'`. */
  files?: string[]
  security?: string
}

export interface Decision {
  rung: Rung
  /** The rung of the claim and the rules, before `keep`. */
  computed: Rung
  claim: Rung
  size: { lines: number; files: number; overLines: boolean; overFiles: boolean }
  raised: Raised[]
  /** The questions that can still raise the rung. */
  open: { id: string; to: Rung; question: string }[]
  /** The highest security level of the rules that fired. */
  security?: string
  override?: { from: Rung; to: Rung; reason: string }
  settings: RungSettings
}

const SECURITY = ['low', 'medium', 'high', 'xhigh', 'max']
const securityRank = (s: string) => (SECURITY.includes(s) ? SECURITY.indexOf(s) : -1)

function fired(rule: RaiseRule, change: Change, over: boolean, answers: Choice['answers']) {
  const files = rule.paths ? change.files.filter(f => matchesAny(f, rule.paths!)) : []
  if (files.length) return { by: 'paths' as const, files }
  if (rule.size && over) return { by: 'size' as const }
  if (rule.ask && answers[rule.id] === true) return { by: 'ask' as const }
  return undefined
}

/** Refuses an answer for a rule with no question. */
function checkAnswers(ladder: Ladder, answers: Choice['answers']): void {
  for (const id of Object.keys(answers)) {
    if (!ladder.raise.some(r => r.id === id && r.ask))
      throw new UsageError(`the ladder has no rule ${id} with a question`)
  }
}

function sizeOf(change: Change, limits: Ladder['limits']): Decision['size'] {
  const files = change.counted.length
  return {
    lines: change.lines,
    files,
    overLines: change.lines > limits.lines,
    overFiles: files > limits.files,
  }
}

/** The rule as a raise, or none when it does not fire. */
function raisedBy(
  rule: RaiseRule,
  change: Change,
  over: boolean,
  answers: Choice['answers'],
): Raised[] {
  const hit = fired(rule, change, over, answers)
  if (!hit) return []
  const { id, to, why, security } = rule
  return [{ id, to, why, ...hit, ...(security ? { security } : {}) }]
}

/** The reason that keeps a rung under the computed one, or undefined when the rung is not under it. */
function overrideOf(choice: Choice, computed: Rung): Decision['override'] {
  const { keep } = choice
  if (!keep || rank(keep) >= rank(computed)) return undefined
  const reason = choice.reason?.trim()
  if (!reason)
    throw new UsageError(`--keep ${keep} is under the rung ${computed}: give --reason <text>`)
  return { from: computed, to: keep, reason }
}

/** The rung of a change: the claim, raised by each rule that fires, then kept by the person. */
export function decide(ladder: Ladder, change: Change, choice: Choice): Decision {
  const { answers, claim } = choice
  checkAnswers(ladder, answers)
  const size = sizeOf(change, ladder.limits)
  const over = size.overLines || size.overFiles
  const raised = ladder.raise.flatMap(rule => raisedBy(rule, change, over, answers))
  const computed = raised.reduce<Rung>((r, x) => higher(r, x.to), claim)
  const open = ladder.raise
    .filter(r => r.ask && answers[r.id] === undefined)
    .filter(r => !raised.some(x => x.id === r.id) && rank(r.to) > rank(computed))
    .map(r => ({ id: r.id, to: r.to, question: r.ask! }))
  const override = overrideOf(choice, computed)
  const rung = choice.keep || computed
  const levels = raised.map(r => r.security).filter((s): s is string => Boolean(s))
  const security = levels.sort((a, b) => securityRank(b) - securityRank(a))[0]
  return {
    rung,
    computed,
    claim,
    size,
    raised,
    open,
    ...(security ? { security } : {}),
    override,
    settings: ladder.rungs[rung],
  }
}

/** Puts each `{name}` of `vars` into `text`. An unknown name stays as it is. */
export const expand = (text: string, vars: Record<string, string | undefined>): string =>
  text.replace(/\{(\w+)\}/g, (all, name: string) => vars[name] ?? all)

const settingText = ([key, value]: [string, unknown]): string =>
  Array.isArray(value)
    ? `${key} ${value.join(' → ')}`
    : typeof value === 'boolean'
      ? `${key} ${value ? 'yes' : 'no'}`
      : `${key} ${String(value)}`

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function sizeText(limits: Ladder['limits'], size: Decision['size'], ignored: number): string {
  const counted = `Size: ${plural(size.lines, 'line')} in ${plural(size.files, 'file')}.`
  const limit = `Limits: ${plural(limits.lines, 'line')}, ${plural(limits.files, 'file')}.`
  return `${counted} ${limit}${ignored ? ` Not counted: ${plural(ignored, 'file')}.` : ''}`
}

function raisedText(r: Raised): string {
  const files = r.files?.length ? ` Files: ${r.files.slice(0, 5).join(', ')}.` : ''
  const by = r.by === 'ask' ? ' The person answered yes.' : ''
  return `Raised to ${r.to} by ${r.id}: ${r.why}.${files}${by}`
}

const overrideText = ({ from, to, reason }: NonNullable<Decision['override']>): string =>
  `Override: the rung stays at ${to}, not ${from}. Reason: ${reason}`

/** The lines that `ladder check` prints for a decision. */
export function decisionText(
  ladder: Ladder,
  d: Decision,
  change: Change,
  slug: string | undefined,
): string[] {
  const settings = Object.entries(d.settings).map(settingText).join(', ')
  return [
    `Rung: ${d.rung}`,
    `Claim: ${d.claim}`,
    sizeText(ladder.limits, d.size, change.ignored.length),
    ...d.raised.map(raisedText),
    ...(d.security ? [`Security pass: ${d.security}.`] : []),
    ...(d.override ? [overrideText(d.override)] : []),
    `Settings of ${d.rung}: ${settings || 'none'}.`,
    ...(slug ? [`Branch: ${expand(ladder.branch, { rung: d.rung, slug })}`] : []),
    `Label: ${expand(ladder.label, { rung: d.rung })}`,
    ...d.open.flatMap(o => [
      `Open question (${o.id}): ${o.question}`,
      `  A yes raises the change to ${o.to}. Run again with --answer ${o.id}=yes or --answer ${o.id}=no.`,
    ]),
  ]
}
