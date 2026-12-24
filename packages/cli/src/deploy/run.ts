// Runs a deploy of one target: the deploy checklist, the steps, the release checklist and the
// record. The shell, the person and the clock come from `DeployDeps`, so tests give fakes.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { UsageError, type IO } from '../core/command'
import { matchesAny } from '../ladder/glob'
import { expand, type Rung } from '../ladder/ladder'
import {
  blockers,
  planFor,
  rungOf,
  skipReason,
  type DeployConfig,
  type Item,
  type Plan,
  type Result,
  type State,
} from './plan'

export interface DeployDeps {
  /** Runs a shell command in the repo. `out` has the standard output and the standard error. */
  sh(command: string): { ok: boolean; out: string }
  /** Asks a person at the terminal. Absent: no terminal. */
  ask?(question: string): Promise<string | undefined>
  sleep(ms: number): Promise<void>
  env: Record<string, string | undefined>
}

export type Action = 'show' | 'check' | 'run' | 'release'
export type Answer = 'done' | 'no' | 'na'

export interface DeployOptions {
  action: Action
  target?: string
  ci: boolean
  yes: boolean
  json: boolean
  dryRun: boolean
  rung: Rung | 'auto'
  answers: Record<string, Answer>
  /** The reason of each item that the owner accepts. */
  accept: Record<string, string>
}

type Vars = Record<string, string | undefined>

interface Context {
  deps: DeployDeps
  opts: DeployOptions
  io: IO
  vars: Vars
  rung: Rung
  changed: string[] | null
  /** The login of the owner who accepts items, when `--accept` is there. */
  acceptor?: string
}

const tail = (text: string) => text.trim().split('\n').slice(-3).join(' | ')

function line(deps: DeployDeps, command: string): string {
  const r = deps.sh(command)
  return r.ok ? (r.out.trim().split('\n')[0] ?? '').trim() : ''
}

function versionOf(root: string, file: string | undefined): string | undefined {
  if (!file) return undefined
  let text: string
  try {
    text = readFileSync(join(root, file), 'utf8')
  } catch {
    throw new UsageError(`cannot read the version file ${file}`)
  }
  if (!file.endsWith('.json')) return text.trim() || undefined
  let data: { version?: unknown } | null
  try {
    data = JSON.parse(text) as typeof data
  } catch {
    throw new UsageError(`the version file ${file} is not JSON`)
  }
  return typeof data?.version === 'string' ? data.version : undefined
}

/** The variables of the commands and the titles. */
export function variables(root: string, config: DeployConfig, deps: DeployDeps): Vars {
  const remote = /github\.com[:/](.+?)(?:\.git)?$/.exec(
    line(deps, 'git remote get-url origin'),
  )?.[1]
  const sha = line(deps, 'git rev-parse HEAD')
  const version = versionOf(root, config.version)
  return {
    sha,
    short: sha.slice(0, 7),
    branch: line(deps, 'git branch --show-current'),
    repo: config.repo ?? remote ?? '',
    version,
    tag: version && `v${version}`,
    ...config.vars,
  }
}

const REF = /^[\w./-]+$/

/** The lines of an output that are not empty. */
const linesOf = (out: string): string[] =>
  out
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean)

/** The commit that the `since` command prints, or undefined when it prints no commit. */
function sinceRef(deps: DeployDeps, since: string | undefined, vars: Vars): string | undefined {
  const ref = since ? line(deps, expand(since, vars)) : ''
  return ref && ref !== 'null' && REF.test(ref) ? ref : undefined
}

/** The commit of the last deploy and the files changed since then, or null when not known. */
export function changedSince(
  deps: DeployDeps,
  since: string | undefined,
  vars: Vars,
): { ref: string | null; changed: string[] | null } {
  const ref = sinceRef(deps, since, vars)
  if (!ref) return { ref: null, changed: null }
  if (!deps.sh(`git cat-file -e ${ref}^{commit}`).ok) deps.sh(`git fetch -q origin ${ref}`)
  const diff = deps.sh(`git diff --name-only ${ref} HEAD`)
  return { ref, changed: diff.ok ? linesOf(diff.out) : null }
}

/** The number and the labels of a pull request. */
interface Pull {
  n: number
  l: string[]
}

/** The pull requests of a commit. An error of gh gives none. */
function pullsOf(deps: DeployDeps, commit: string, repo: string): Pull[] {
  const res = deps.sh(
    `gh api repos/${repo}/commits/${commit}/pulls --jq '[.[] | {n: .number, l: [.labels[].name]}]'`,
  )
  try {
    return res.ok ? (JSON.parse(res.out || '[]') as Pull[]) : []
  } catch {
    return []
  }
}

/**
 * The labels of the pull request of each commit since `ref`, for `--rung auto`. A commit with no
 * pull request gives an empty set. Over 100 commits give one empty set: the rung is feature.
 * https://docs.github.com/en/rest/commits/commits#list-pull-requests-associated-with-a-commit
 */
function labelSetsSince(deps: DeployDeps, ref: string, repo: string): string[][] {
  const r = deps.sh(`git rev-list --max-count=101 ${ref}..HEAD`)
  const commits = r.ok ? linesOf(r.out) : []
  if (commits.length > 100) return [[]]
  const byPull = new Map<number, string[]>()
  const sets: string[][] = []
  for (const commit of commits) {
    const pulls = pullsOf(deps, commit, repo)
    if (!pulls.length) sets.push([])
    for (const { n, l } of pulls) byPull.set(n, l)
  }
  return [...sets, ...byPull.values()]
}

const ANSWERS = new Map<string | undefined, State>([
  ['done', 'done'],
  ['no', 'not done'],
  ['na', 'n/a'],
])

/** Why an item does not apply here, or undefined. Runs the command of `when.run`. */
function skipHere(item: Item, { deps, vars, rung, changed, opts }: Context): string | undefined {
  const ran = item.when?.run ? deps.sh(expand(item.when.run, vars)).ok : undefined
  return skipReason(item, { rung, changed, ci: opts.ci }, ran)
}

/** The answer of the arguments, else of a person at the terminal. In CI, no person is there. */
async function answerOf(item: Item, { deps, opts, vars }: Context): Promise<string | undefined> {
  const given = opts.answers[item.id]
  if (given || opts.ci) return given
  return (await deps.ask?.(`${expand(item.ask!, vars)} [done/no/na]`))?.trim().toLowerCase()
}

/** Runs the command of an item, and again as its `retry` says, until it passes. */
async function tryItem(item: Item, { deps, vars }: Context): Promise<{ ok: boolean; out: string }> {
  const { times = 1, every = 10 } = item.retry ?? {}
  for (let attempt = 1; ; attempt++) {
    const result = deps.sh(expand(item.run!, vars))
    if (result.ok || attempt >= Math.floor(times)) return result
    await deps.sleep(every * 1000)
  }
}

/** The result of a command. A command that fails shows its last lines. */
const runResult = (item: Item, r: { ok: boolean; out: string }): Result =>
  r.ok ? { item, state: 'done', detail: '' } : { item, state: 'not done', detail: tail(r.out) }

async function checkItem(item: Item, ctx: Context): Promise<Result> {
  const why = skipHere(item, ctx)
  if (why) return { item, state: 'n/a', detail: why }
  if (item.ask === undefined) return runResult(item, await tryItem(item, ctx))
  const state = ANSWERS.get(await answerOf(item, ctx))
  return state
    ? { item, state, detail: 'a person answered' }
    : { item, state: 'no answer', detail: `--answer ${item.id}=done|no|na` }
}

function printResults(label: string, results: Result[], ctx: Context): void {
  if (ctx.opts.json) return
  ctx.io.out(`\n== ${label}`)
  for (const { item, state, detail } of results) {
    const mark = item.blocking === false ? ' ' : '*'
    ctx.io.out(`${state.padEnd(9)}${mark} ${item.id.padEnd(22)} ${expand(item.title, ctx.vars)}`)
    if (detail && state !== 'done') ctx.io.out(`${' '.repeat(34)}${detail}`)
  }
}

async function runStage(label: string, items: Item[], ctx: Context): Promise<Result[]> {
  const results: Result[] = []
  for (const item of items) {
    let result = await checkItem(item, ctx)
    const reason = ctx.opts.accept[item.id]
    if (reason !== undefined && blockers([result]).length)
      result = { ...result, state: 'accepted', detail: `${ctx.acceptor}: ${reason}` }
    results.push(result)
  }
  printResults(label, results, ctx)
  return results
}

/** The login of the person who runs the deploy: `$GITHUB_ACTOR` in CI, else the gh login. */
const loginOf = (opts: DeployOptions, deps: DeployDeps): string =>
  opts.ci || deps.env.CI ? (deps.env.GITHUB_ACTOR ?? '') : line(deps, 'gh api user --jq .login')

/** Only the owner accepts an item. */
function acceptor(config: DeployConfig, opts: DeployOptions, deps: DeployDeps): string | undefined {
  if (!Object.keys(opts.accept).length) return undefined
  const { owner } = config
  if (!owner) throw new UsageError('deploy.owner is not set, so nobody can accept an item')
  const user = loginOf(opts, deps)
  if (user !== owner)
    throw new UsageError(
      `only the owner (${owner}) can accept an item; you are ${user || 'unknown'}`,
    )
  return user
}

async function confirm(plan: Plan, steps: Item[], ctx: Context): Promise<boolean> {
  if (ctx.opts.yes) return true
  if (!ctx.deps.ask) {
    ctx.io.err('error: give --yes to deploy with no prompt')
    return false
  }
  const answer = await ctx.deps.ask(`Run ${steps.length} deploy steps of ${plan.name}? [y/N]`)
  return answer?.trim().toLowerCase() === 'y'
}

const stageReport = (results: Result[], vars: Vars) =>
  results.map(({ item, state, detail }) => ({
    id: item.id,
    title: expand(item.title, vars),
    state,
    detail,
    blocking: item.blocking !== false,
  }))

/** A count with its noun: `1 file`, `2 files`. */
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** One target of the list. `changed` is null when the last deploy is not known. */
interface Row {
  name: string
  title: string
  since: string | null
  changed: string[] | null
}

function printRow({ name, title, since, changed }: Row, io: IO): void {
  const at = since ? `since ${since.slice(0, 7)}` : 'last deploy unknown'
  const files = changed?.length ? plural(changed.length, 'changed file') : 'no change'
  io.out(`${name.padEnd(10)} ${title}`)
  io.out(`${' '.repeat(11)}${at}${changed ? `; ${files}` : ''}`)
}

/** The files of a target, of the files that changed. */
const filesOf = (changed: string[] | null, paths: string[]): string[] | null =>
  changed?.filter(f => matchesAny(f, paths)) ?? null

/** Each target with the commit of its last deploy and its changed files. */
function rowsOf(root: string, config: DeployConfig, deps: DeployDeps): Row[] {
  const base = variables(root, config, deps)
  return Object.entries(config.targets).map(([name, target]) => {
    const vars = { ...base, ...target.vars, target: name }
    const { ref, changed } = changedSince(deps, target.since, vars)
    const { paths } = planFor(config, name, root)
    const title = expand(target.title ?? name, vars)
    return { name, title, since: ref, changed: filesOf(changed, paths) }
  })
}

function list(rows: Row[], io: IO, json: boolean): number {
  if (json) io.out(JSON.stringify(rows, null, 2))
  else for (const row of rows) printRow(row, io)
  return 0
}

const STAGES = {
  deploy: 'Deploy checklist',
  steps: 'Deploy steps',
  release: 'Release checklist',
} as const
type Stage = keyof typeof STAGES

/** One item of the plan, as `deploy show` prints it. */
function planned(item: Item, ctx: Context) {
  const skip = skipHere(item, ctx)
  return {
    id: item.id,
    title: expand(item.title, ctx.vars),
    kind: item.run !== undefined ? 'run' : 'ask',
    blocking: item.blocking !== false,
    ...(skip ? { skip } : {}),
  }
}

function printChanged(changed: string[], io: IO): void {
  io.out(`Changed: ${plural(changed.length, 'file')} of the target.`)
  for (const f of changed.slice(0, 20)) io.out(`  ${f}`)
  if (changed.length > 20) io.out(`  and ${changed.length - 20} more`)
}

function printPlanned(i: ReturnType<typeof planned>, io: IO): void {
  const mark = i.blocking ? '*' : ' '
  const skip = i.skip ? `  (skip: ${i.skip})` : ''
  io.out(`${i.kind.padEnd(4)}${mark} ${i.id.padEnd(22)} ${i.title}${skip}`)
}

function showPlan(plan: Plan, ctx: Context, since: string | null): number {
  const { io, vars, rung, changed } = ctx
  const stages = Object.keys(STAGES) as Stage[]
  const report = Object.fromEntries(
    stages.map(stage => [stage, plan[stage].map(item => planned(item, ctx))]),
  ) as Record<Stage, ReturnType<typeof planned>[]>
  if (ctx.opts.json) {
    const { name: target, record } = plan
    const out = { target, sha: vars.sha, rung, since, changed, plan: report, record }
    io.out(JSON.stringify(out, null, 2))
    return 0
  }
  if (changed) printChanged(changed, io)
  for (const stage of stages) {
    io.out(`\n== ${STAGES[stage]}`)
    for (const i of report[stage]) printPlanned(i, io)
  }
  const record = plan.record.length ? plan.record.map(c => expand(c, vars)).join('; ') : 'none'
  io.out(`\nRecord: ${record}`)
  return 0
}

/** One run of an action on a target, with the report that `--json` prints. */
interface Run {
  plan: Plan
  ctx: Context
  report: {
    target: string
    sha: string | undefined
    rung: Rung
    since: string | null
    changed: string[] | null
    noChange: boolean
    stages: Record<string, ReturnType<typeof stageReport>>
    verdict: string
  }
}

/** Prints the end of a run: the report as JSON, or the text. Returns the exit code. */
function finish({ ctx, report }: Run, code: number, verdict: string, text?: string): number {
  report.verdict = verdict
  if (ctx.opts.json) ctx.io.out(JSON.stringify(report, null, 2))
  else if (text) ctx.io.out(text)
  return code
}

/** Runs the steps in order. The first step that is not done stops the deploy. */
async function runSteps(steps: Item[], ctx: Context): Promise<Result[]> {
  const done: Result[] = []
  for (const step of steps) {
    const result = await checkItem(step, ctx)
    done.push(result)
    if (blockers([result]).length) break
  }
  printResults(STAGES.steps, done, ctx)
  return done
}

function printDry(steps: Item[], { opts, io, vars }: Context): void {
  if (opts.json) return
  io.out('\n== Deploy steps (dry run)')
  for (const s of steps) io.out(`  ${expand(s.run ?? `ask: ${s.ask}`, vars)}`)
}

/**
 * The deploy checklist, then the steps for the action `run`. Returns the exit code of an end, or
 * undefined when the release checklist is next.
 */
async function runDeployStages(run: Run): Promise<number | undefined> {
  const { plan, ctx, report } = run
  const checked = await runStage(STAGES.deploy, plan.deploy, ctx)
  report.stages.deploy = stageReport(checked, ctx.vars)
  if (blockers(checked).length)
    return finish(
      run,
      1,
      'not ready',
      '\nA blocking item (*) is not done. skillsaw deployed nothing.',
    )
  if (ctx.opts.action === 'check')
    return finish(run, 0, 'ready', '\nThe deploy checklist is ready.')
  const steps = plan.steps.filter(step => !skipHere(step, ctx))
  if (ctx.opts.dryRun) {
    printDry(steps, ctx)
    return finish(run, 0, 'dry run')
  }
  if (!(await confirm(plan, steps, ctx))) return finish(run, 1, 'cancelled')
  const done = await runSteps(steps, ctx)
  report.stages.steps = stageReport(done, ctx.vars)
  const failed = blockers(done)[0]
  if (!failed) return undefined
  return finish(
    run,
    2,
    'step failed',
    `\nThe step ${failed.item.id} failed. skillsaw stopped the deploy. Do not turn on a flag.`,
  )
}

/** Runs the record commands in order, until one fails. */
function runRecord({ plan, ctx, report }: Run): Result[] {
  const recorded: Result[] = []
  for (const command of plan.record) {
    const text = expand(command, ctx.vars)
    const r = ctx.deps.sh(text)
    recorded.push(runResult({ id: 'record', title: text, run: command }, r))
    if (!r.ok) break
  }
  if (recorded.length) {
    printResults('Record', recorded, ctx)
    report.stages.record = stageReport(recorded, ctx.vars)
  }
  return recorded
}

/** The release checklist, then the record. Returns the exit code. */
async function runRelease(run: Run): Promise<number> {
  const { plan, ctx, report } = run
  const released = await runStage(STAGES.release, plan.release, ctx)
  report.stages.release = stageReport(released, ctx.vars)
  if (blockers(released).length)
    return finish(
      run,
      1,
      'open',
      `\nThe release checklist is not done. Do not turn on a flag. Run it again:\n  skillsaw deploy release ${plan.name} --rung ${ctx.rung}`,
    )
  if (blockers(runRecord(run)).length)
    return finish(
      run,
      2,
      'record failed',
      '\nThe release checklist is done, but the record command failed.',
    )
  return finish(run, 0, 'done', '\nThe release checklist is done. The flag step can start.')
}

/** The rung of the arguments, or the rung of the pull requests since the commit `ref`. */
function rungFor(
  { opts, deps, vars }: Pick<Context, 'opts' | 'deps' | 'vars'>,
  ref: string | null,
  labelTemplate: string | undefined,
): Rung {
  if (opts.rung !== 'auto') return opts.rung
  return ref ? rungOf(labelSetsSince(deps, ref, vars.repo ?? ''), labelTemplate) : 'feature'
}

/** Runs one action on the target of `run`. Returns the exit code. */
async function runAction(run: Run): Promise<number> {
  const { plan, ctx, report } = run
  const { action, json } = ctx.opts
  const since = report.since?.slice(0, 7) ?? 'unknown'
  if (action !== 'show' && report.noChange)
    return finish(run, 0, 'no change', `No change for ${plan.name} since ${since}.`)
  if (!json)
    ctx.io.out(`deploy ${plan.name} at ${ctx.vars.short}, rung ${ctx.rung}, since ${since}`)
  if (action === 'show') return showPlan(plan, ctx, report.since)
  const ended = action === 'release' ? undefined : await runDeployStages(run)
  return ended ?? runRelease(run)
}

/** Runs one action of `skillsaw deploy`. Returns the exit code. */
// skillsaw-exempt CQ-PARAM: the function is exported, and a new list of parameters breaks its callers.
export async function runDeploy(
  root: string,
  config: DeployConfig,
  labelTemplate: string | undefined,
  opts: DeployOptions,
  deps: DeployDeps,
  io: IO,
): Promise<number> {
  if (!opts.target) {
    if (opts.action !== 'show') throw new UsageError(`deploy ${opts.action} needs a target`)
    return list(rowsOf(root, config, deps), io, opts.json)
  }
  const plan = planFor(config, opts.target, root)
  const accepted = acceptor(config, opts, deps)
  const vars: Vars = { ...variables(root, config, deps), ...plan.target.vars, target: plan.name }
  const { ref, changed: all } = changedSince(deps, plan.target.since, vars)
  if (ref) vars.since = ref
  const changed = filesOf(all, plan.paths)
  const rung = rungFor({ opts, deps, vars }, ref, labelTemplate)
  const ctx: Context = { deps, opts, io, vars, rung, changed, acceptor: accepted }
  const report: Run['report'] = {
    target: plan.name,
    sha: vars.sha,
    rung,
    since: ref,
    changed,
    noChange: changed?.length === 0,
    stages: {},
    verdict: '',
  }
  return runAction({ plan, ctx, report })
}
