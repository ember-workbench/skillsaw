// `e2e verify`: is a feature proved end to end? It reads a Playwright JSON report and the
// design pages of Switchyard (`switchyard design build`). The report gives the result of each
// test, each comparison with a design (`design-match: <ref>`, from `@harnessed-ts/playwright`)
// and the traces of each machine (`switchyard-trace`, from `exposeMachine` of `@switchyard-ts/test`).
// The design page gives the states, the transitions and the screen of each state.
// This file is pure: the command reads the files.

/** One comparison of a screen with its design, as `@harnessed-ts/playwright/design` writes it. */
export interface DesignMatch {
  ref: string
  pass: boolean
  /** The part of the pixels of a region that may differ, from 0 to 1. */
  threshold?: number
  /** The largest part of the pixels of a region that differed. */
  ratio: number
  message?: string
}

/** What one machine did in one test, as `@switchyard-ts/test` records it. */
export interface MachineTrace {
  machine: string
  name?: string
  /** The leaf states after each step. */
  states: string[][]
  events: { event: string; from: string[]; taken: { source: string; target: string }[] }[]
}

/** The parts of a Switchyard design page that verify reads (`#sd-data`). */
export interface DesignData {
  name: string
  title?: string
  graph: {
    root: GraphState
    transitions: { source: string; target?: string; event: string; guard?: string; label: string }[]
  }
  leaves: string[]
  screens: Record<string, string | { ui: false; why: string }>
}

interface GraphState {
  id: string
  type: string
  children: GraphState[]
}

/** The tests, the comparisons and the traces of one run. */
export interface RunFacts {
  tests: { title: string; status: 'pass' | 'fail' | 'skip'; message?: string }[]
  matches: DesignMatch[]
  traces: MachineTrace[]
}

export type StateResult = 'pass' | 'fail' | 'reached' | 'not-compared' | 'not-reached'

export interface StateRow {
  state: string
  ref?: string
  why?: string
  result: StateResult
  ratio?: number
  note?: string
}

export interface Count {
  covered: number
  total: number
  missing: string[]
}

export interface DesignVerdict {
  path: string
  name: string
  rows: StateRow[]
  states: Count
  transitions: Count
  guards: Count
}

export interface Verdict {
  threshold: number
  tests: { passed: number; failed: number; skipped: number; failures: string[] }
  /** Comparisons that failed, or that loosened the threshold, in no design that verify read. */
  loose: string[]
  designs: DesignVerdict[]
  /** One line for each reason that the feature is not ready. Empty: it is ready. */
  gaps: string[]
}

/** The default threshold: 1% of the pixels of each region. */
export const THRESHOLD = 0.01

/** The ref of a comparison names a screen when it is the screen, or ends with `/<screen>`. */
export const names = (ref: string, screen: string) => ref === screen || ref.endsWith(`/${screen}`)

const under = (leaf: string, state: string) => leaf === state || leaf.startsWith(`${state}.`)

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`

function allStates(root: GraphState): string[] {
  const out: string[] = []
  const walk = (s: GraphState) => {
    if (s.id && s.type !== 'history') out.push(s.id)
    s.children.forEach(walk)
  }
  walk(root)
  return out
}

const count = (all: string[], seen: Set<string>): Count => ({
  covered: all.filter(x => seen.has(x)).length,
  total: all.length,
  missing: all.filter(x => !seen.has(x)),
})

type Transition = DesignData['graph']['transitions'][number]
type Step = MachineTrace['events'][number]

const labelOf = (t: Transition) => `${t.source || '(root)'} -> ${t.target ?? t.source}: ${t.label}`

/** Each state of the traces, with the states above it. */
function seenStates(traces: MachineTrace[]): Set<string> {
  const states = new Set<string>()
  for (const leaf of traces.flatMap(t => t.states.flat())) {
    const parts = leaf.split('.')
    parts.forEach((_, i) => states.add(parts.slice(0, i + 1).join('.')))
  }
  return states
}

/** The labels of the transitions, by `source|target|event`. */
function labelsByKey(transitions: Transition[]): Map<string, string[]> {
  const byKey = new Map<string, string[]>()
  for (const t of transitions) {
    const k = `${t.source}|${t.target ?? t.source}|${t.event}`
    byKey.set(k, [...(byKey.get(k) ?? []), labelOf(t)])
  }
  return byKey
}

/** The labels of the transitions that a step took. An eventless one runs in the step of an event. */
const takenLabels = (e: Step, byKey: Map<string, string[]>): string[] =>
  e.taken.flatMap(
    t =>
      byKey.get(`${t.source}|${t.target}|${e.event}`) ??
      byKey.get(`${t.source}|${t.target}|always`) ??
      [],
  )

/** The branch of a guard that a step ran, or none when the step does not reach the guard. */
function guardBranch(e: Step, g: Transition): string[] {
  if (g.event !== e.event || !e.from.some(l => under(l, g.source))) return []
  const took = e.taken.some(t => t.source === g.source && t.target === (g.target ?? g.source))
  return [`${labelOf(g)} (${took ? 'allowed' : 'blocked'})`]
}

/** The states, transitions and guard branches of `data` that the traces reached. */
export function coverageOf(data: DesignData, traces: MachineTrace[]) {
  const own = traces.filter(t => t.machine === data.name)
  const steps = own.flatMap(t => t.events)
  const byKey = labelsByKey(data.graph.transitions)
  const guarded = data.graph.transitions.filter(t => t.guard)
  return {
    states: count(allStates(data.graph.root), seenStates(own)),
    transitions: count(
      [...byKey.values()].flat(),
      new Set(steps.flatMap(e => takenLabels(e, byKey))),
    ),
    guards: count(
      guarded.flatMap(g => [`${labelOf(g)} (allowed)`, `${labelOf(g)} (blocked)`]),
      new Set(steps.flatMap(e => guarded.flatMap(g => guardBranch(e, g)))),
    ),
  }
}

/** The comparisons of a run and the limit that they must have. */
interface Compared {
  matches: DesignMatch[]
  threshold: number
}

const isLoose = (m: DesignMatch, threshold: number) => (m.threshold ?? threshold) > threshold

const looseNote = (m: DesignMatch, threshold: number) =>
  `the test allowed ${pct(m.threshold!)}, the limit is ${pct(threshold)}`

/** The row of a state whose screen has one comparison or more. */
function comparedRow(state: string, ref: string, own: DesignMatch[], threshold: number): StateRow {
  const ratio = Math.max(...own.map(m => m.ratio))
  const failed = own.find(m => !m.pass)
  if (failed) return { state, ref, result: 'fail', ratio, note: failed.message?.split('\n')[0] }
  const loose = own.find(m => isLoose(m, threshold))
  return loose
    ? { state, ref, result: 'fail', ratio, note: looseNote(loose, threshold) }
    : { state, ref, result: 'pass', ratio }
}

function stateRow(
  state: string,
  screen: DesignData['screens'][string] | undefined,
  { matches, threshold }: Compared,
  reached: boolean,
): StateRow {
  if (screen === undefined)
    return { state, result: 'fail', note: 'the design gives this state no screen' }
  if (typeof screen !== 'string')
    return { state, why: screen.why, result: reached ? 'reached' : 'not-reached' }
  const own = matches.filter(m => names(m.ref, screen))
  if (own.length) return comparedRow(state, screen, own, threshold)
  return reached
    ? {
        state,
        ref: screen,
        result: 'not-compared',
        note: 'no test compared this screen with its design',
      }
    : { state, ref: screen, result: 'not-reached' }
}

/** Verifies one design: each leaf state has a passing screen, or no UI and a reason. */
export function verifyDesign(
  path: string,
  data: DesignData,
  run: RunFacts,
  threshold = THRESHOLD,
): DesignVerdict {
  const cov = coverageOf(data, run.traces)
  const reached = new Set(allStates(data.graph.root).filter(s => !cov.states.missing.includes(s)))
  const rows = data.leaves.map(leaf =>
    stateRow(leaf, data.screens[leaf], { matches: run.matches, threshold }, reached.has(leaf)),
  )
  return { path, name: data.name, rows, ...cov }
}

/** "a, b, c and 2 more". */
const firstOf = (files: string[]) =>
  files.length > 3
    ? `${files.slice(0, 3).join(', ')} and ${files.length - 3} more`
    : files.join(', ')

/** The comparisons with no design that verify read, which failed or loosened the threshold. */
function looseMatches(matches: DesignMatch[], designs: DesignData[], threshold: number): string[] {
  const known = (ref: string) =>
    designs.some(d => Object.values(d.screens).some(s => typeof s === 'string' && names(ref, s)))
  return matches
    .filter(m => !known(m.ref) && (!m.pass || isLoose(m, threshold)))
    .map(m =>
      m.pass
        ? `${m.ref}: ${looseNote(m, threshold)}`
        : `${m.ref}: ${m.message?.split('\n')[0] ?? 'does not match'}`,
    )
}

/** One line for each kind of problem of a design. */
function designGaps(v: DesignVerdict): string[] {
  const by = (r: StateResult) => v.rows.filter(row => row.result === r).map(row => row.state)
  const kinds: [text: string, names: string[], separator: string][] = [
    ['screens that fail', by('fail'), ', '],
    ['screens no test compared', by('not-compared'), ', '],
    ['states no test reached', v.states.missing, ', '],
    ['transitions no test took', v.transitions.missing, '; '],
    ['guard branches no test ran', v.guards.missing, '; '],
  ]
  return kinds
    .filter(([, names]) => names.length)
    .map(([text, names, separator]) => `${v.name}: ${text}: ${names.join(separator)}`)
}

/** The gaps of the run itself: no test, a failed test, a screen with no comparison. */
function runGaps(run: RunFacts, loose: string[], screens: string[]): string[] {
  const failed = run.tests.filter(t => t.status === 'fail').length
  return [
    ...(run.tests.length ? [] : ['the report has no tests']),
    ...(failed ? [`${failed} test(s) failed`] : []),
    ...loose.map(l => `design ${l}`),
    ...(screens.length && !run.matches.length
      ? [`no test compared a changed screen with a design: ${firstOf(screens)}`]
      : []),
  ]
}

function countTests(tests: RunFacts['tests']): Verdict['tests'] {
  const failed = tests.filter(t => t.status === 'fail')
  return {
    passed: tests.filter(t => t.status === 'pass').length,
    failed: failed.length,
    skipped: tests.filter(t => t.status === 'skip').length,
    failures: failed.map(t => (t.message ? `${t.title}: ${t.message.split('\n')[0]}` : t.title)),
  }
}

/**
 * Verifies a run against its designs. With no design, the run proves backend work: tests only.
 * `screens` are the changed files of a screen: with one, the run must compare a screen with a design.
 */
export function verify(
  run: RunFacts,
  designs: { path: string; data: DesignData }[],
  threshold = THRESHOLD,
  screens: string[] = [],
): Verdict {
  const verdicts = designs.map(d => verifyDesign(d.path, d.data, run, threshold))
  const loose = looseMatches(
    run.matches,
    designs.map(d => d.data),
    threshold,
  )
  return {
    threshold,
    tests: countTests(run.tests),
    loose,
    designs: verdicts,
    gaps: [...runGaps(run, loose, screens), ...verdicts.flatMap(designGaps)],
  }
}

const MARK: Record<StateResult, string> = {
  pass: '✓',
  fail: '✗',
  reached: '·',
  'not-compared': '!',
  'not-reached': '!',
}

/** What the text says about the result of a state. */
function resultText(r: StateRow): string {
  switch (r.result) {
    case 'pass':
      return `design ${pct(r.ratio ?? 0)}`
    case 'fail':
      return `${r.ratio === undefined ? '' : `design ${pct(r.ratio)}  `}${r.note ?? ''}`
    case 'reached':
      return `no UI: ${r.why}`
    case 'not-compared':
      return 'no test compared this screen with its design'
    default:
      return 'no test reached this state'
  }
}

/** The lines of one design: its name, its states and its counts. */
function designLines(d: DesignVerdict): string[] {
  const width = Math.max(...d.rows.map(r => r.state.length))
  const of = (c: Count) => `${c.covered}/${c.total}`
  return [
    '',
    `Design     ${d.path} (${d.name})`,
    ...d.rows.map(r => `${MARK[r.result]} ${r.state.padEnd(width)}  ${resultText(r)}`.trimEnd()),
    `States ${of(d.states)}  Transitions ${of(d.transitions)}  Guards ${of(d.guards)}`,
  ]
}

/** The text of a verdict, one line for each state. */
export function formatVerdict(v: Verdict): string[] {
  const t = v.tests
  return [
    `Threshold  ${pct(v.threshold)} per region`,
    `Tests      ${t.passed} passed, ${t.failed} failed, ${t.skipped} skipped`,
    ...t.failures.map(f => `  ✗ ${f}`),
    ...v.designs.flatMap(designLines),
    '',
    v.gaps.length ? 'Not ready:' : 'Ready: each state is proved.',
    ...v.gaps.map(g => `  ${g}`),
  ]
}
