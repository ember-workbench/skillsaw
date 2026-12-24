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
  root: string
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

/** The commit of the last deploy and the files changed since then, or null when not known. */
export function changedSince(
  deps: DeployDeps,
  since: string | undefined,
  vars: Vars,
): { ref: string | null; changed: string[] | null } {
  if (!since) return { ref: null, changed: null }
  const ref = line(deps, expand(since, vars))
  if (!ref || ref === 'null' || !REF.test(ref)) return { ref: null, changed: null }
  if (!deps.sh(`git cat-file -e ${ref}^{commit}`).ok) deps.sh(`git fetch -q origin ${ref}`)
  const diff = deps.sh(`git diff --name-only ${ref} HEAD`)
  return {
    ref,
    changed: diff.ok
      ? diff.out
          .split('\n')
          .map(s => s.trim())
          .filter(Boolean)
      : null,
  }
}

/**
 * The labels of the pull request of each commit since `ref`, for `--rung auto`. A commit with no
 * pull request gives an empty set. Over 100 commits give one empty set: the rung is feature.
 * https://docs.github.com/en/rest/commits/commits#list-pull-requests-associated-with-a-commit
 */
function labelSetsSince(deps: DeployDeps, ref: string, repo: string): string[][] {
  const r = deps.sh(`git rev-list --max-count=101 ${ref}..HEAD`)
  const commits = r.ok
    ? r.out
        .split('\n')
        .map(s => s.trim())
        .filter(Boolean)
    : []
  if (commits.length > 100) return [[]]
  const byPull = new Map<number, string[]>()
  const sets: string[][] = []
  for (const commit of commits) {
    const res = deps.sh(
      `gh api repos/${repo}/commits/${commit}/pulls --jq '[.[] | {n: .number, l: [.labels[].name]}]'`,
    )
    let pulls: { n: number; l: string[] }[] = []
    try {
      pulls = res.ok ? (JSON.parse(res.out || '[]') as typeof pulls) : []
    } catch {
      pulls = []
    }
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

async function checkItem(item: Item, ctx: Context): Promise<Result> {
  const ran = item.when?.run ? ctx.deps.sh(expand(item.when.run, ctx.vars)).ok : undefined
  const why = skipReason(item, { rung: ctx.rung, changed: ctx.changed, ci: ctx.opts.ci }, ran)
  if (why) return { item, state: 'n/a', detail: why }
  if (item.ask !== undefined) {
    let answer: string | undefined = ctx.opts.answers[item.id]
    if (!answer && !ctx.opts.ci && ctx.deps.ask)
      answer = (await ctx.deps.ask(`${expand(item.ask, ctx.vars)} [done/no/na]`))
        ?.trim()
        .toLowerCase()
    const state = ANSWERS.get(answer) ?? 'no answer'
    return {
      item,
      state,
      detail: state === 'no answer' ? `--answer ${item.id}=done|no|na` : 'a person answered',
    }
  }
  const { times = 1, every = 10 } = item.retry ?? {}
  let result = { ok: false, out: '' }
  for (let attempt = 1; attempt <= Math.max(1, times); attempt++) {
    result = ctx.deps.sh(expand(item.run!, ctx.vars))
    if (result.ok || attempt >= times) break
    await ctx.deps.sleep(every * 1000)
  }
  return { item, state: result.ok ? 'done' : 'not done', detail: result.ok ? '' : tail(result.out) }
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

/** Only the owner accepts an item. In CI the owner is `$GITHUB_ACTOR`, else the gh login. */
function acceptor(config: DeployConfig, opts: DeployOptions, deps: DeployDeps): string | undefined {
  if (!Object.keys(opts.accept).length) return undefined
  const owner = config.owner
  if (!owner) throw new UsageError('deploy.owner is not set, so nobody can accept an item')
  const user =
    opts.ci || deps.env.CI ? (deps.env.GITHUB_ACTOR ?? '') : line(deps, 'gh api user --jq .login')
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

/** Lists each target with the commit of its last deploy and its changed files. */
function list(root: string, config: DeployConfig, deps: DeployDeps, io: IO, json: boolean): number {
  const base = variables(root, config, deps)
  const rows = Object.entries(config.targets).map(([name, target]) => {
    const vars = { ...base, ...target.vars, target: name }
    const { ref, changed } = changedSince(deps, target.since, vars)
    const paths = planFor(config, name, root).paths
    const hits = changed?.filter(f => matchesAny(f, paths)) ?? null
    return { name, title: expand(target.title ?? name, vars), since: ref, changed: hits }
  })
  if (json) {
    io.out(JSON.stringify(rows, null, 2))
    return 0
  }
  for (const r of rows) {
    const since = r.since ? `since ${r.since.slice(0, 7)}` : 'last deploy unknown'
    const what =
      r.changed === null
        ? ''
        : `; ${r.changed.length ? `${r.changed.length} changed file${r.changed.length === 1 ? '' : 's'}` : 'no change'}`
    io.out(`${r.name.padEnd(10)} ${r.title}`)
    io.out(`${' '.repeat(11)}${since}${what}`)
  }
  return 0
}

function showPlan(plan: Plan, ctx: Context, since: string | null): number {
  const stages = { deploy: plan.deploy, steps: plan.steps, release: plan.release }
  const report = Object.fromEntries(
    Object.entries(stages).map(([stage, items]) => [
      stage,
      items.map(item => {
        const ran = item.when?.run ? ctx.deps.sh(expand(item.when.run, ctx.vars)).ok : undefined
        const skip = skipReason(
          item,
          { rung: ctx.rung, changed: ctx.changed, ci: ctx.opts.ci },
          ran,
        )
        return {
          id: item.id,
          title: expand(item.title, ctx.vars),
          kind: item.run !== undefined ? 'run' : 'ask',
          blocking: item.blocking !== false,
          ...(skip ? { skip } : {}),
        }
      }),
    ]),
  )
  if (ctx.opts.json) {
    ctx.io.out(
      JSON.stringify(
        {
          target: plan.name,
          sha: ctx.vars.sha,
          rung: ctx.rung,
          since,
          changed: ctx.changed,
          plan: report,
          record: plan.record,
        },
        null,
        2,
      ),
    )
    return 0
  }
  if (ctx.changed) {
    ctx.io.out(
      `Changed: ${ctx.changed.length} file${ctx.changed.length === 1 ? '' : 's'} of the target.`,
    )
    for (const f of ctx.changed.slice(0, 20)) ctx.io.out(`  ${f}`)
    if (ctx.changed.length > 20) ctx.io.out(`  and ${ctx.changed.length - 20} more`)
  }
  const labels = { deploy: 'Deploy checklist', steps: 'Deploy steps', release: 'Release checklist' }
  for (const [stage, items] of Object.entries(report)) {
    ctx.io.out(`\n== ${labels[stage as keyof typeof labels]}`)
    for (const i of items) {
      const mark = i.blocking ? '*' : ' '
      ctx.io.out(
        `${i.kind.padEnd(4)}${mark} ${i.id.padEnd(22)} ${i.title}${i.skip ? `  (skip: ${i.skip})` : ''}`,
      )
    }
  }
  ctx.io.out(
    `\nRecord: ${plan.record.length ? plan.record.map(c => expand(c, ctx.vars)).join('; ') : 'none'}`,
  )
  return 0
}

/** Runs one action of `skillsaw deploy`. Returns the exit code. */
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
    return list(root, config, deps, io, opts.json)
  }
  const plan = planFor(config, opts.target, root)
  const accepted = acceptor(config, opts, deps)
  const vars: Vars = { ...variables(root, config, deps), ...plan.target.vars, target: plan.name }
  const { ref, changed: all } = changedSince(deps, plan.target.since, vars)
  if (ref) vars.since = ref
  const changed = all?.filter(f => matchesAny(f, plan.paths)) ?? null
  const rung =
    opts.rung !== 'auto'
      ? opts.rung
      : ref
        ? rungOf(labelSetsSince(deps, ref, vars.repo ?? ''), labelTemplate)
        : 'feature'
  const ctx: Context = { root, deps, opts, io, vars, rung, changed, acceptor: accepted }
  const noChange = ref !== null && changed !== null && changed.length === 0
  const report = {
    target: plan.name,
    sha: vars.sha,
    rung,
    since: ref,
    changed,
    noChange,
    stages: {} as Record<string, ReturnType<typeof stageReport>>,
    verdict: '',
  }
  const finish = (code: number, verdict: string, text?: string) => {
    report.verdict = verdict
    if (opts.json) io.out(JSON.stringify(report, null, 2))
    else if (text) io.out(`\n${text}`)
    return code
  }
  if (opts.action === 'show') {
    if (!opts.json)
      io.out(
        `deploy ${plan.name} at ${vars.short}, rung ${rung}, since ${ref?.slice(0, 7) ?? 'unknown'}`,
      )
    return showPlan(plan, ctx, ref)
  }
  if (noChange) {
    report.verdict = 'no change'
    if (opts.json) io.out(JSON.stringify(report, null, 2))
    else io.out(`No change for ${plan.name} since ${ref!.slice(0, 7)}.`)
    return 0
  }
  if (!opts.json)
    io.out(
      `deploy ${plan.name} at ${vars.short}, rung ${rung}, since ${ref?.slice(0, 7) ?? 'unknown'}`,
    )

  if (opts.action !== 'release') {
    const checked = await runStage('Deploy checklist', plan.deploy, ctx)
    report.stages.deploy = stageReport(checked, vars)
    if (blockers(checked).length)
      return finish(1, 'not ready', 'A blocking item (*) is not done. skillsaw deployed nothing.')
    if (opts.action === 'check') return finish(0, 'ready', 'The deploy checklist is ready.')
    const steps = plan.steps.filter(step => {
      const ran = step.when?.run ? deps.sh(expand(step.when.run, vars)).ok : undefined
      return !skipReason(step, { rung, changed, ci: opts.ci }, ran)
    })
    if (opts.dryRun) {
      if (!opts.json) {
        io.out('\n== Deploy steps (dry run)')
        for (const s of steps) io.out(`  ${expand(s.run ?? `ask: ${s.ask}`, vars)}`)
      }
      return finish(0, 'dry run')
    }
    if (!(await confirm(plan, steps, ctx))) return finish(1, 'cancelled')
    const done: Result[] = []
    // The steps run in order, and the first step that is not done stops the deploy.
    for (const step of steps) {
      const result = await checkItem(step, ctx)
      done.push(result)
      if (blockers([result]).length) break
    }
    printResults('Deploy steps', done, ctx)
    report.stages.steps = stageReport(done, vars)
    const failed = blockers(done)[0]
    if (failed)
      return finish(
        2,
        'step failed',
        `The step ${failed.item.id} failed. skillsaw stopped the deploy. Do not turn on a flag.`,
      )
  }
  const released = await runStage('Release checklist', plan.release, ctx)
  report.stages.release = stageReport(released, vars)
  if (blockers(released).length)
    return finish(
      1,
      'open',
      `The release checklist is not done. Do not turn on a flag. Run it again:\n  skillsaw deploy release ${plan.name} --rung ${rung}`,
    )
  const recorded: Result[] = []
  for (const command of plan.record) {
    const r = deps.sh(expand(command, vars))
    const item: Item = { id: 'record', title: expand(command, vars), run: command }
    recorded.push({ item, state: r.ok ? 'done' : 'not done', detail: r.ok ? '' : tail(r.out) })
    if (!r.ok) break
  }
  if (recorded.length) {
    printResults('Record', recorded, ctx)
    report.stages.record = stageReport(recorded, vars)
  }
  if (blockers(recorded).length)
    return finish(
      2,
      'record failed',
      'The release checklist is done, but the record command failed.',
    )
  return finish(0, 'done', 'The release checklist is done. The flag step can start.')
}
