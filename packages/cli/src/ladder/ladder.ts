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

function readRule(value: unknown, i: number): RaiseRule {
  const key = `.raise[${i}]`
  if (!isObject(value)) fail(key, 'must be an object')
  const { id, to, why, paths, ask, size, security } = value
  if (typeof id !== 'string' || !id) fail(`${key}.id`, 'must be text')
  if (!isRung(to)) fail(`${key}.to`, `must be one of ${RUNGS.join(', ')}`)
  if (typeof why !== 'string') fail(`${key}.why`, 'must be text')
  if (paths !== undefined && !isTextList(paths)) fail(`${key}.paths`, 'must be a list of globs')
  if (ask !== undefined && typeof ask !== 'string') fail(`${key}.ask`, 'must be text')
  if (size !== undefined && typeof size !== 'boolean') fail(`${key}.size`, 'must be true or false')
  if (security !== undefined && typeof security !== 'string')
    fail(`${key}.security`, 'must be text')
  if (!paths?.length && !ask && !size) fail(key, 'needs a trigger: paths, ask or size')
  return { id, to, why, paths, ask, size, security }
}

/** Reads and checks the `ladder` key. Throws a `UsageError` that names the bad key. */
export function readLadder(value: unknown): Ladder {
  if (value === undefined)
    throw new UsageError(`${CONFIG_HINT}. Run \`skillsaw ladder init\` to write the default.`)
  if (!isObject(value)) fail('', 'must be an object')
  const limits = isObject(value.limits) ? value.limits : fail('.limits', 'must be an object')
  for (const k of ['lines', 'files'] as const)
    if (typeof limits[k] !== 'number' || limits[k] < 0) fail(`.limits.${k}`, 'must be a number')
  const ignore = limits.ignore ?? []
  if (!isTextList(ignore)) fail('.limits.ignore', 'must be a list of globs')
  const rungs = isObject(value.rungs) ? value.rungs : fail('.rungs', 'must be an object')
  for (const r of RUNGS)
    if (rungs[r] !== undefined && !isObject(rungs[r])) fail(`.rungs.${r}`, 'must be an object')
  const raise = value.raise ?? []
  if (!Array.isArray(raise)) fail('.raise', 'must be a list of rules')
  const rules = raise.map(readRule)
  const ids = rules.map(r => r.id)
  const twice = ids.find((id, i) => ids.indexOf(id) !== i)
  if (twice) fail('.raise', `has the id ${twice} two times`)
  for (const k of ['branch', 'label'] as const)
    if (value[k] !== undefined && typeof value[k] !== 'string') fail(`.${k}`, 'must be text')
  return {
    limits: { lines: limits.lines as number, files: limits.files as number, ignore },
    rungs: Object.fromEntries(RUNGS.map(r => [r, (rungs[r] as RungSettings) ?? {}])) as Record<
      Rung,
      RungSettings
    >,
    raise: rules,
    branch: (value.branch as string | undefined) ?? '{rung}/{slug}',
    label: (value.label as string | undefined) ?? 'rung:{rung}',
  }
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
    raise: [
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
    ],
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

/** The rung of a change: the claim, raised by each rule that fires, then kept by the person. */
export function decide(ladder: Ladder, change: Change, choice: Choice): Decision {
  for (const id of Object.keys(choice.answers)) {
    if (!ladder.raise.some(r => r.id === id && r.ask))
      throw new UsageError(`the ladder has no rule ${id} with a question`)
  }
  const size = {
    lines: change.lines,
    files: change.counted.length,
    overLines: change.lines > ladder.limits.lines,
    overFiles: change.counted.length > ladder.limits.files,
  }
  const over = size.overLines || size.overFiles
  const raised: Raised[] = []
  for (const rule of ladder.raise) {
    const hit = fired(rule, change, over, choice.answers)
    if (!hit) continue
    raised.push({
      id: rule.id,
      to: rule.to,
      why: rule.why,
      ...hit,
      ...(rule.security ? { security: rule.security } : {}),
    })
  }
  const computed = raised.reduce<Rung>((r, x) => higher(r, x.to), choice.claim)
  const open = ladder.raise
    .filter(r => r.ask && choice.answers[r.id] === undefined)
    .filter(r => !raised.some(x => x.id === r.id) && rank(r.to) > rank(computed))
    .map(r => ({ id: r.id, to: r.to, question: r.ask! }))
  let rung = computed
  let override: Decision['override']
  if (choice.keep) {
    if (rank(choice.keep) < rank(computed)) {
      if (!choice.reason?.trim())
        throw new UsageError(
          `--keep ${choice.keep} is under the rung ${computed}: give --reason <text>`,
        )
      override = { from: computed, to: choice.keep, reason: choice.reason.trim() }
    }
    rung = choice.keep
  }
  const levels = raised.map(r => r.security).filter((s): s is string => Boolean(s))
  const security = levels.sort((a, b) => securityRank(b) - securityRank(a))[0]
  return {
    rung,
    computed,
    claim: choice.claim,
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

/** The lines that `ladder check` prints for a decision. */
export function decisionText(
  ladder: Ladder,
  d: Decision,
  change: Change,
  slug: string | undefined,
): string[] {
  const out = [`Rung: ${d.rung}`, `Claim: ${d.claim}`]
  out.push(
    `Size: ${plural(d.size.lines, 'line')} in ${plural(d.size.files, 'file')}. Limits: ${plural(ladder.limits.lines, 'line')}, ${plural(ladder.limits.files, 'file')}.` +
      (change.ignored.length ? ` Not counted: ${plural(change.ignored.length, 'file')}.` : ''),
  )
  for (const r of d.raised) {
    const files = r.files?.length ? ` Files: ${r.files.slice(0, 5).join(', ')}.` : ''
    const by = r.by === 'ask' ? ' The person answered yes.' : ''
    out.push(`Raised to ${r.to} by ${r.id}: ${r.why}.${files}${by}`)
  }
  if (d.security) out.push(`Security pass: ${d.security}.`)
  if (d.override)
    out.push(
      `Override: the rung stays at ${d.override.to}, not ${d.override.from}. Reason: ${d.override.reason}`,
    )
  const settings = Object.entries(d.settings).map(settingText).join(', ')
  out.push(`Settings of ${d.rung}: ${settings || 'none'}.`)
  if (slug) out.push(`Branch: ${expand(ladder.branch, { rung: d.rung, slug })}`)
  out.push(`Label: ${expand(ladder.label, { rung: d.rung })}`)
  for (const o of d.open) {
    out.push(`Open question (${o.id}): ${o.question}`)
    out.push(
      `  A yes raises the change to ${o.to}. Run again with --answer ${o.id}=yes or --answer ${o.id}=no.`,
    )
  }
  return out
}
