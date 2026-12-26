// The clock of a polish round: `polish time` measures how long each step takes. An agent has no
// clock of its own, so the CLI writes each start into the git folder, one file for each worktree.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { flag, type Args } from '../core/args'
import { UsageError, type IO } from '../core/command'
import type { Exec } from './exec'
import { readRecord, type RoundStep, type StepTime } from './record'
import { timeText } from './review'

/** The name of each step on the command line, in the order of a round. */
const NAMES = new Map<string, RoundStep>([
  ['simplify', 'Simplify'],
  ['quality', 'Code quality'],
  ['review', 'Code review'],
  ['areas', 'Area review'],
  ['security', 'Security review'],
  ['gates', 'Gates'],
  ['verify', 'Verify'],
])
const FIRST = 'Simplify'

/** The start of a step, in milliseconds. A step ends when the next one starts. */
interface Start {
  step: RoundStep
  at: number
}

function clockFile(exec: Exec, cwd: string): string {
  const args = ['rev-parse', '--git-path', 'skillsaw-polish-clock.json']
  const r = exec('git', ['-C', cwd, ...args])
  if (r?.code !== 0)
    throw new UsageError('polish time needs a git repo: the clock is in the git folder')
  const path = r.stdout.trim()
  return isAbsolute(path) ? path : join(cwd, path)
}

/** The starts of the round. A file that is not readable has none: the time is only information. */
function readStarts(file: string): Start[] {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Start[]) : []
  } catch {
    return []
  }
}

/** The seconds of each step that ran, in the order of a round. A step can run two times. */
function timesOf(starts: Start[], end: number): StepTime[] {
  const ms = new Map<RoundStep, number>()
  starts.forEach(({ step, at }, i) => {
    ms.set(step, (ms.get(step) ?? 0) + (starts[i + 1]?.at ?? end) - at)
  })
  return [...NAMES.values()].flatMap(step => {
    const took = ms.get(step)
    return took === undefined ? [] : [{ step, seconds: Math.max(0, Math.round(took / 1000)) }]
  })
}

function startStep(file: string, name: string | undefined, now: number): string {
  const step = NAMES.get(name ?? '')
  if (!step) {
    const names = [...NAMES.keys()]
    throw new UsageError(
      `use \`polish time\` with ${names.slice(0, -1).join(', ')} or ${names.at(-1)}, or with --record FILE`,
    )
  }
  // The first step starts a round, so a round that stopped has no effect on the next one.
  const before = step === FIRST ? [] : readStarts(file)
  writeFileSync(file, JSON.stringify([...before, { step, at: now }]))
  return `${step}: the clock runs.`
}

function writeTimes(file: string, record: string, now: number): string {
  readRecord(record)
  const times = timesOf(readStarts(file), now)
  if (!times.length) return 'No step has a time: `polish time <step>` starts the clock.'
  // Change the raw JSON, so that each field that the validator does not know stays.
  const raw = JSON.parse(readFileSync(record, 'utf8')) as object
  writeFileSync(record, `${JSON.stringify({ ...raw, times }, null, 2)}\n`)
  rmSync(file, { force: true })
  return `Time: ${timeText(times)}`
}

/** `polish time <step>` starts a step. `polish time --record FILE` writes the times of the round. */
export function polishTime(exec: Exec, args: Args, io: IO, now: () => number): number {
  const record = flag(args, 'record')
  const step = args.positionals[1]
  if (record !== undefined && step !== undefined)
    throw new UsageError('give a step or --record FILE: one of the two')
  const file = clockFile(exec, io.cwd)
  const path = (name: string) => (isAbsolute(name) ? name : join(io.cwd, name))
  io.out(
    record === undefined ? startStep(file, step, now()) : writeTimes(file, path(record), now()),
  )
  return 0
}
