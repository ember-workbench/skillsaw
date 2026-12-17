import { readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { flag, parseArgs, required, type Args } from '../core/args'
import { UsageError, type Command, type IO } from '../core/command'
import { today } from '../core/repo'
import { realExec, type Exec } from '../polish/exec'
import { resolveRepo } from '../polish/post'
import { INSIGHT_KINDS, type Insight, type InsightKind } from '../tree/core'
import { insightRecord, measure, putInsight, recurrenceText, withState } from '../tree/insights'
import { ladderContext, writeTreeSection } from '../tree/tree'

const USAGE = `skillsaw insights <action>

  add --record FILE    Record a finding group of Coder insights in "insights" of tree.json, then
                       build the tree. The coder-insights skill writes FILE: { id, title, kind,
                       state (listed or open), pr, prUrl, evidence: [{ ladder, round, index,
                       after }] }. A group that exists gets the new evidence, state and pull
                       request; its title and kind stay. Its state never moves back, so a listed
                       record keeps an open group open. The command refuses a dismissed group, and
                       an evidence key that is not a finding of a rung. Nothing is written then.

  sync [--repo OWNER/NAME]
                       Read the state of the pull request of each open group with gh. A merge
                       gives merged with its date. A close with no merge gives dismissed. Then
                       count the recurrence of each merged group. It is the count of the group in
                       the 10 polished PRs before the merge and in the 10 after. With 10 after,
                       the group is measured. With no gh, it prints a warning and changes nothing.

  dismiss ID --reason TEXT [--title TEXT] [--kind KIND]
                       Dismiss a group, with the reason. A later run does not suggest it again.
                       A group that is not in tree.json gets a new entry.`

/** The output of a git or gh run, or undefined when it fails. */
const ok = (r: ReturnType<Exec>) => (r && r.code === 0 ? r.stdout : undefined)

const written = (io: IO, paths: ReturnType<typeof writeTreeSection>) => {
  io.out(`${paths.json}: written`)
  if (paths.kb) io.out(`${paths.kb}: built`)
}

function add(_exec: Exec, args: Args, io: IO, now: () => number): number {
  const file = required(args, 'record')
  const path = isAbsolute(file) ? file : join(io.cwd, file)
  let value: unknown
  try {
    value = JSON.parse(readFileSync(path, 'utf8'))
  } catch (e) {
    throw new UsageError(`${file}: ${(e as Error).message}`)
  }
  const record = insightRecord(value)
  const day = today(new Date(now()))
  const { tree } = ladderContext(io.cwd)
  const ladders = tree.artifacts ?? {}
  const g = measure(putInsight(tree, record, day), ladders, day)
  const paths = writeTreeSection(io.cwd, 'insights', s => ({ ...s, [record.id]: g }))
  const prs = new Set(g.evidence.map(e => ladders[e.ladder]?.pr).filter(n => n !== undefined))
  const branches = new Set(g.evidence.map(e => e.ladder))
  io.out(`insight ${record.id}: ${g.kind}, ${g.state}${g.pr ? `, #${g.pr}` : ''}`)
  io.out(
    `evidence: ${g.evidence.length} findings in ${prs.size} PRs from ${branches.size} branches`,
  )
  io.out(`recurrence before: ${g.recurrence!.before[0]} of ${g.recurrence!.before[1]}`)
  written(io, paths)
  return 0
}

/** The state of a pull request from `gh pr view --json state,mergedAt,closedAt`. */
function prState(out: string | undefined): { state: string; day?: string } | undefined {
  try {
    const v = JSON.parse(out ?? '') as Record<string, unknown>
    const day = (t: unknown) => (typeof t === 'string' ? t.slice(0, 10) : undefined)
    if (v.state === 'OPEN') return { state: 'open' }
    if (v.state === 'MERGED') return { state: 'merged', day: day(v.mergedAt ?? v.closedAt) }
    if (v.state === 'CLOSED') return { state: 'dismissed', day: day(v.closedAt) }
  } catch {
    // Not JSON: the caller reports it.
  }
  return undefined
}

function sync(exec: Exec, args: Args, io: IO, now: () => number): number {
  const { tree } = ladderContext(io.cwd)
  if (!exec('gh', ['--version'])) {
    io.err(
      'insights sync: gh is not available, so no state changes. Install gh, then run it again.',
    )
    return 0
  }
  const day = today(new Date(now()))
  const repo = flag(args, 'repo') ?? resolveRepo(exec, io.cwd)
  const groups: Record<string, Insight> = { ...(tree.insights ?? {}) }
  let failed = false
  for (const [id, g] of Object.entries(groups)) {
    if (g.state !== 'open' || g.pr === undefined) continue
    const fields = ['--json', 'state,mergedAt,closedAt']
    const r = exec('gh', ['pr', 'view', String(g.pr), ...fields, ...(repo ? ['--repo', repo] : [])])
    const s = prState(ok(r))
    if (!s) {
      io.err(
        `#${g.pr}: cannot read the pull request: ${r?.stderr.trim() || 'no state in the answer'}`,
      )
      failed = true
      continue
    }
    io.out(`${id}: #${g.pr} ${s.state}${s.day ? ` ${s.day}` : ''}`)
    if (s.state === 'merged') groups[id] = withState(g, 'merged', s.day ?? day)
    if (s.state === 'dismissed')
      groups[id] = withState({ ...g, reason: 'Pull request closed' }, 'dismissed', s.day ?? day)
  }
  for (const [id, g] of Object.entries(groups)) {
    if (g.state !== 'merged' && g.state !== 'measured') continue
    groups[id] = measure(g, tree.artifacts ?? {}, day)
    if (!groups[id]!.recurrence!.after![1]) continue // No polished PR after the merge yet.
    io.out(`${id}: ${groups[id]!.state}, ${recurrenceText(groups[id]!)}`)
  }
  if (Object.keys(groups).length)
    written(
      io,
      writeTreeSection(io.cwd, 'insights', () => groups),
    )
  return failed ? 1 : 0
}

function dismiss(_exec: Exec, args: Args, io: IO, now: () => number): number {
  const id = args.positionals[1]
  if (!id) throw new UsageError('insights dismiss needs the id of a group')
  const reason = required(args, 'reason').trim()
  if (!reason) throw new UsageError('--reason must be text')
  const kind = flag(args, 'kind')
  if (kind !== undefined && !INSIGHT_KINDS.includes(kind as InsightKind))
    throw new UsageError(`--kind must be ${INSIGHT_KINDS.join(', ')}`)
  const { tree } = ladderContext(io.cwd)
  const old: Insight = tree.insights?.[id] ?? {
    title: flag(args, 'title') ?? id,
    ...(kind ? { kind: kind as InsightKind } : {}),
    state: 'listed',
    dates: {},
    evidence: [],
  }
  const g = withState({ ...old, reason }, 'dismissed', today(new Date(now())))
  const paths = writeTreeSection(io.cwd, 'insights', s => ({ ...s, [id]: g }))
  io.out(`insight ${id}: dismissed`)
  written(io, paths)
  return 0
}

/** The `insights` command with a given runner of gh and a given clock. Tests give fakes. */
export function insightsCommand(
  exec: Exec,
  deps: { now: () => number } = { now: Date.now },
): Command {
  return {
    name: 'insights',
    usage: USAGE,
    summary:
      'Record the finding groups of Coder insights in tree.json, read the state of their pull requests, and dismiss a group',
    run(argv, io) {
      const args = parseArgs(argv)
      const action = { add, sync, dismiss }[args.positionals[0] ?? '']
      if (action) return action(exec, args, io, deps.now)
      throw new UsageError(
        'use `insights add`, `insights sync` or `insights dismiss`; run `skillsaw insights --help` for the arguments',
      )
    },
  }
}

export const command: Command = insightsCommand(realExec)
