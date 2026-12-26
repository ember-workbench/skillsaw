// The rules of the tags of a feature file that the targets of a run need (targets.ts):
//
// - `@smoke`: the scenario runs on each target, and it is the only kind that runs on production.
//   It is read-only: no step of it writes data.
// - `@local-only`: the scenario runs only on local.
//
// A step definition that creates, changes or deletes data says so with a call in its body:
// `writes()` (on local, test and staging), or `writes('local')` with the targets that it
// supports. The call is also the guard of the run: the target module of the repo gives it, and it
// stops the step on a target that the step does not support. No step writes data on production.
import { readFileSync } from 'node:fs'
import { relative, sep } from 'node:path'
import {
  findScenario,
  repoFiles,
  scenarioNames,
  stepDefinitions,
  type Scenario,
  type StepDefinition,
} from './gherkin'
import { TARGETS, type Target } from './targets'

/** The targets where a step can write data when its writes line names none. */
const WRITABLE: Target[] = TARGETS.filter(t => t !== 'production')
/** The remote targets where a scenario with no `@local-only` runs each step. */
const REMOTE: Target[] = ['test', 'staging']

/** The names of the `writes(…)` call of a step definition, or undefined when it has none. */
function writesCall(source: string): string[] | undefined {
  const m = /^\s*writes\(([^)]*)\)\s*;?\s*$/m.exec(source)
  if (!m) return undefined
  return [...m[1]!.matchAll(/['"`]([^'"`]*)['"`]/g)].map(n =>
    n[1] === 'sandbox' ? 'staging' : n[1]!,
  )
}

/**
 * The targets where a step definition writes data, or undefined for a step that only reads.
 * `writes()` is local, test and staging. A name that is not one of these is left out.
 */
export function writesOf(source: string): Target[] | undefined {
  const names = writesCall(source)
  if (!names) return undefined
  return names.length ? WRITABLE.filter(t => names.includes(t)) : WRITABLE
}

/** The problem of one step that writes data, or undefined. */
function stepProblem(
  s: Scenario,
  scenario: string,
  text: string,
  def: StepDefinition,
): string | undefined {
  const names = writesCall(def.source)
  if (!names) return undefined
  const at = `${def.path}:${def.line}`
  if (names.includes('production'))
    return `${at} names production in its writes call; no step writes data on production`
  const unknown = names.find(n => !WRITABLE.includes(n as Target))
  if (unknown) return `${at} has a writes call with "${unknown}"; use local, test and staging`
  const name = `scenario "${scenario}"`
  if (s.tags.includes('@smoke'))
    return `the smoke ${name} has a step that writes data: "${text}" (${at}); a smoke scenario is read-only`
  const missing = REMOTE.filter(t => names.length > 0 && !names.includes(t))
  if (missing.length && !s.tags.includes('@local-only'))
    return `the ${name} has a step that cannot run on ${missing.join(' and ')}: "${text}" (${at}); add @local-only`
  return undefined
}

/** The problems of one scenario, each with the line of the scenario. */
function scenarioProblems(s: Scenario, scenario: string): string[] {
  const problems = s.matched.flatMap(m => stepProblem(s, scenario, m.text, m.definition) ?? [])
  if (s.tags.includes('@smoke')) {
    const name = `the smoke scenario "${scenario}"`
    if (s.tags.includes('@local-only'))
      problems.push(`${name} has @local-only; a smoke scenario runs on each target`)
    if (!s.planned)
      for (const text of s.unmatched)
        problems.push(
          `${name} has a step with no step definition: "${text}"; the check cannot tell that it is read-only`,
        )
  }
  return [...new Set(problems)].map(p => `line ${s.line}: ${p}`)
}

/**
 * Each feature file of the repo, with the problems of its scenarios: a smoke scenario that
 * writes data, that has `@local-only` or that has a step with no definition, and a scenario with
 * a step that a remote target does not support and no `@local-only`.
 */
export function featureProblems(root: string): { file: string; problems: string[] }[] {
  let defs: StepDefinition[] | undefined
  return repoFiles(root, /\.feature$/)
    .sort()
    .map(path => {
      const file = relative(root, path).split(sep).join('/')
      const names = [...new Set(scenarioNames(readFileSync(path, 'utf8')))]
      const problems = names.flatMap(name => {
        const s = findScenario(root, { path: file, name }, () => (defs ??= stepDefinitions(root)))
        return s ? scenarioProblems(s, name) : []
      })
      return { file, problems }
    })
}
