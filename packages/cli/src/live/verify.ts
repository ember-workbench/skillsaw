// The live check: runs each scenario against the real product, and checks the result and the effect.
// A unit test can pass with a fake of the part that does not work. Here the product starts as a user
// starts it, and the check reads the files that it leaves.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { UsageError } from '../core/command'
import { repoFiles } from '../tests/gherkin'
import { startOf, StepError } from './command-line'
import { readFeature, type LiveScenario, type LiveStep } from './feature'
import type { LiveSettings } from './settings'
import { Space, type Run } from './space'
import { definitionOf, missingBelow, type Definition } from './steps'

export interface ScenarioResult {
  /** The path of the feature file from the repo root. */
  file: string
  line: number
  name: string
  status: 'passed' | 'failed' | 'planned'
  problems: string[]
  /** The command before the failure, with the end of its output. */
  output?: string
}

export interface LiveResult {
  /** The problems of the build and of the feature files. */
  problems: string[]
  scenarios: ScenarioResult[]
}

/** A step of a scenario with what it does. */
interface Bound {
  step: LiveStep
  definition: Definition
  values: string[]
}

const TAIL = 20
const tail = (text: string) => text.trimEnd().split('\n').slice(-TAIL).join('\n')
const at = (step: LiveStep, why: string) => `line ${step.line}: ${why}`

/** The message of a StepError or of the file system. A different error is a defect, so it goes on. */
function reason(e: unknown): string {
  if (e instanceof StepError || (e instanceof Error && 'code' in e)) return e.message
  throw e
}

/** Runs `act`. Returns why it is not true, or undefined. */
function problemOf(act: () => void): string | undefined {
  try {
    act()
    return undefined
  } catch (e) {
    return reason(e)
  }
}

const isCommand = (b: Bound) => /^I (?:run|ran) /.test(b.step.text)

/** What is wrong with the commands: a bad command, or no command that starts the product. */
function commandProblems(bound: Bound[], root: string, settings: LiveSettings): string[] {
  const problems = bound.filter(isCommand).flatMap(b => {
    const why = problemOf(() => startOf(b.values[0]!, root, settings))
    return why ? [at(b.step, why)] : []
  })
  if (problems.length) return problems
  const runs = bound.filter(b => b.definition.kind === 'run')
  if (!runs.length) return ['it has no `I run` step']
  const product = runs.some(b => !/^git(?:\s|$)/.test(b.values[0]!.trim()))
  return product ? [] : ['it runs no program of live.programs']
}

/** What a scenario does not check. With the output only, a product that did nothing can pass. */
function gaps(bound: Bound[]): string[] {
  const has = (kind: Definition['kind']) => bound.some(b => b.definition.kind === kind)
  return [
    ...(has('result') ? [] : ['it checks no result: add `the exit code is 0`']),
    ...(has('effect') ? [] : ['it checks no effect: add a step for a file, or `no file changed`']),
  ]
}

/** Finds the definition of each step. The problems are the ones that need no run. */
function bind(s: LiveScenario, root: string, settings: LiveSettings) {
  const bound: Bound[] = []
  const problems: string[] = []
  for (const step of s.steps) {
    const found = definitionOf(step)
    const missing = missingBelow(step)
    if (!found) problems.push(at(step, `no step has the text "${step.text}"`))
    else if (missing) problems.push(at(step, missing))
    else bound.push({ step, ...found })
  }
  if (!problems.length) problems.push(...commandProblems(bound, root, settings), ...gaps(bound))
  return { bound, problems }
}

/** True when each effect reads a file as it is, and each one is true before the run. */
function provedBefore(space: Space, bound: Bound[]): boolean {
  const effects = bound.filter(b => b.definition.kind === 'effect')
  return effects.every(
    b =>
      b.definition.state === true &&
      problemOf(() => b.definition.act(space, b.values, b.step)) === undefined,
  )
}

/** Does the steps in their order. Returns the first problem, or undefined. */
function play(space: Space, bound: Bound[]): string | undefined {
  const first = bound.findIndex(b => b.definition.kind === 'run')
  for (const [i, b] of bound.entries()) {
    if (i === first && provedBefore(space, bound))
      return 'each file step was true before the first run, so the run proves nothing'
    const why = problemOf(() => b.definition.act(space, b.values, b.step))
    if (why) return at(b.step, why)
  }
  return undefined
}

function outputOf(run: Run | undefined): { output?: string } {
  if (!run) return {}
  const text = [run.stdout, run.stderr].filter(t => t.trim()).map(tail)
  return { output: [`$ ${run.command}`, ...text].join('\n') }
}

function runScenario(s: LiveScenario, file: string, root: string, settings: LiveSettings) {
  const result = (status: ScenarioResult['status'], problems: string[] = []): ScenarioResult => ({
    file,
    line: s.line,
    name: s.name,
    status,
    problems,
  })
  if (s.tags.includes('@planned')) return result('planned')
  const { bound, problems } = bind(s, root, settings)
  if (problems.length) return result('failed', problems)
  const space = new Space(root, settings)
  try {
    const problem = play(space, bound)
    return problem ? { ...result('failed', [problem]), ...outputOf(space.last) } : result('passed')
  } finally {
    space.remove()
  }
}

/** The feature files of the arguments, else of the folder of the config, from the repo root. */
function featureFiles(root: string, settings: LiveSettings, asked: string[]): string[] {
  for (const path of asked)
    if (!path.endsWith('.feature') || !existsSync(join(root, path)))
      throw new UsageError(`${path} is not a feature file of the repo`)
  if (asked.length) return asked
  const dir = join(root, settings.features)
  if (!existsSync(dir)) return []
  return repoFiles(dir, /\.feature$/)
    .map(f => relative(root, f).split(sep).join('/'))
    .sort()
}

/** Builds the product, so that no scenario runs on an old build. Returns the problem, or undefined. */
function build(root: string, command: string | undefined): string | undefined {
  if (!command) return undefined
  const r = spawnSync(command, {
    cwd: root,
    shell: true,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 256 * 1024 * 1024,
  })
  if (r.status === 0) return undefined
  const why = r.error?.message ?? `exit code ${r.status ?? r.signal}`
  return `the build failed with ${why}, so no scenario ran: ${command}\n${tail(`${r.stdout}\n${r.stderr}`)}`
}

/**
 * Runs the scenarios of the feature files, each one in its own empty folder.
 *
 * @throws UsageError when an argument is not a feature file, or a variable of `live.env` is not set.
 */
export function verifyLive(root: string, settings: LiveSettings, asked: string[]): LiveResult {
  const files = featureFiles(root, settings, asked)
  const unset = settings.env.find(n => process.env[n] === undefined)
  if (unset) throw new UsageError(`the environment variable ${unset} of live.env is not set`)
  const features = files.map(file => ({
    file,
    ...readFeature(readFileSync(join(root, file), 'utf8')),
  }))
  const problems = features.flatMap(f => f.problems.map(p => `${f.file}: ${p}`))
  if (!problems.length && !features.some(f => f.scenarios.length))
    problems.push(`no scenario in ${asked.join(', ') || `${settings.features}/`}`)
  if (problems.length) return { problems, scenarios: [] }
  const failed = build(root, settings.build)
  if (failed) return { problems: [failed], scenarios: [] }
  return {
    problems,
    scenarios: features.flatMap(f => f.scenarios.map(s => runScenario(s, f.file, root, settings))),
  }
}

/** True when nothing failed and something ran or is planned. */
export const isClean = (r: LiveResult): boolean =>
  !r.problems.length && r.scenarios.every(s => s.status !== 'failed')

const indent = (text: string, by: string) => text.replace(/^/gm, by)

/** The result as text. */
export function formatLive(r: LiveResult): string[] {
  const count = (status: ScenarioResult['status']) =>
    r.scenarios.filter(s => s.status === status).length
  const lines = r.scenarios.flatMap(s => [
    `${s.status}  ${s.file}:${s.line}  ${s.name}`,
    ...s.problems.map(p => indent(p, '  ')),
    ...(s.output ? [indent(s.output, '    ')] : []),
  ])
  if (r.problems.length) return [...lines, ...r.problems]
  const others = (['failed', 'planned'] as const).filter(count).map(s => `, ${count(s)} ${s}`)
  const n = r.scenarios.length
  return [
    ...lines,
    `${n} scenario${n === 1 ? '' : 's'}: ${count('passed')} passed${others.join('')}`,
  ]
}
