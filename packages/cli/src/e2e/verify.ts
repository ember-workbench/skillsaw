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

/** The states, transitions and guard branches of `data` that the traces reached. */
export function coverageOf(data: DesignData, traces: MachineTrace[]) {
  const own = traces.filter(t => t.machine === data.name)
  const label = (t: DesignData['graph']['transitions'][number]) =>
    `${t.source || '(root)'} -> ${t.target ?? t.source}: ${t.label}`
  const byKey = new Map<string, string[]>()
  for (const t of data.graph.transitions) {
    const k = `${t.source}|${t.target ?? t.source}|${t.event}`
    byKey.set(k, [...(byKey.get(k) ?? []), label(t)])
  }
  const guarded = data.graph.transitions.filter(t => t.guard)
  const states = new Set<string>()
  const taken = new Set<string>()
  const branches = new Set<string>()
  for (const trace of own) {
    for (const leaves of trace.states)
      for (const leaf of leaves) {
        const parts = leaf.split('.')
        parts.forEach((_, i) => states.add(parts.slice(0, i + 1).join('.')))
      }
    for (const e of trace.events) {
      for (const t of e.taken)
        for (const l of byKey.get(`${t.source}|${t.target}|${e.event}`) ??
          byKey.get(`${t.source}|${t.target}|always`) ??
          [])
          taken.add(l)
      for (const g of guarded) {
        if (g.event !== e.event || !e.from.some(l => under(l, g.source))) continue
        const took = e.taken.some(t => t.source === g.source && t.target === (g.target ?? g.source))
        branches.add(`${label(g)} (${took ? 'allowed' : 'blocked'})`)
      }
    }
  }
  return {
    states: count(allStates(data.graph.root), states),
    transitions: count([...byKey.values()].flat(), taken),
    guards: count(
      guarded.flatMap(g => [`${label(g)} (allowed)`, `${label(g)} (blocked)`]),
      branches,
    ),
  }
}

function stateRow(
  state: string,
  screen: DesignData['screens'][string] | undefined,
  matches: DesignMatch[],
  reached: boolean,
  threshold: number,
): StateRow {
  if (screen === undefined)
    return { state, result: 'fail', note: 'the design gives this state no screen' }
  if (typeof screen !== 'string')
    return { state, why: screen.why, result: reached ? 'reached' : 'not-reached' }
  const own = matches.filter(m => names(m.ref, screen))
  if (!own.length)
    return {
      state,
      ref: screen,
      result: reached ? 'not-compared' : 'not-reached',
      ...(reached ? { note: 'no test compared this screen with its design' } : {}),
    }
  const ratio = Math.max(...own.map(m => m.ratio))
  const failed = own.find(m => !m.pass)
  const loose = own.find(m => (m.threshold ?? threshold) > threshold)
  if (failed)
    return { state, ref: screen, result: 'fail', ratio, note: failed.message?.split('\n')[0] }
  if (loose)
    return {
      state,
      ref: screen,
      result: 'fail',
      ratio,
      note: `the test allowed ${pct(loose.threshold!)}, the limit is ${pct(threshold)}`,
    }
  return { state, ref: screen, result: 'pass', ratio }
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
    stateRow(leaf, data.screens[leaf], run.matches, reached.has(leaf), threshold),
  )
  return { path, name: data.name, rows, ...cov }
}

/** "a, b, c and 2 more". */
const firstOf = (files: string[]) =>
  files.length > 3
    ? `${files.slice(0, 3).join(', ')} and ${files.length - 3} more`
    : files.join(', ')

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
  const passed = run.tests.filter(t => t.status === 'pass').length
  const failedTests = run.tests.filter(t => t.status === 'fail')
  const skipped = run.tests.filter(t => t.status === 'skip').length
  const verdicts = designs.map(d => verifyDesign(d.path, d.data, run, threshold))
  const known = (ref: string) =>
    designs.some(d =>
      Object.values(d.data.screens).some(s => typeof s === 'string' && names(ref, s)),
    )
  const loose = run.matches
    .filter(m => !known(m.ref) && (!m.pass || (m.threshold ?? threshold) > threshold))
    .map(m =>
      m.pass
        ? `${m.ref}: the test allowed ${pct(m.threshold!)}, the limit is ${pct(threshold)}`
        : `${m.ref}: ${m.message?.split('\n')[0] ?? 'does not match'}`,
    )
  const gaps: string[] = []
  if (!run.tests.length) gaps.push('the report has no tests')
  if (failedTests.length) gaps.push(`${failedTests.length} test(s) failed`)
  gaps.push(...loose.map(l => `design ${l}`))
  if (screens.length && !designs.length && !run.matches.length)
    gaps.push(`no test compared a changed screen with a design: ${firstOf(screens)}`)
  for (const v of verdicts) {
    const by = (r: StateResult) => v.rows.filter(row => row.result === r)
    const named = (rows: StateRow[]) => rows.map(r => r.state).join(', ')
    if (by('fail').length) gaps.push(`${v.name}: screens that fail: ${named(by('fail'))}`)
    if (by('not-compared').length)
      gaps.push(`${v.name}: screens no test compared: ${named(by('not-compared'))}`)
    if (v.states.missing.length)
      gaps.push(`${v.name}: states no test reached: ${v.states.missing.join(', ')}`)
    if (v.transitions.missing.length)
      gaps.push(`${v.name}: transitions no test took: ${v.transitions.missing.join('; ')}`)
    if (v.guards.missing.length)
      gaps.push(`${v.name}: guard branches no test ran: ${v.guards.missing.join('; ')}`)
  }
  return {
    threshold,
    tests: {
      passed,
      failed: failedTests.length,
      skipped,
      failures: failedTests.map(t =>
        t.message ? `${t.title}: ${t.message.split('\n')[0]}` : t.title,
      ),
    },
    loose,
    designs: verdicts,
    gaps,
  }
}

const MARK: Record<StateResult, string> = {
  pass: '✓',
  fail: '✗',
  reached: '·',
  'not-compared': '!',
  'not-reached': '!',
}

/** The text of a verdict, one line for each state. */
export function formatVerdict(v: Verdict): string[] {
  const t = v.tests
  const lines = [
    `Threshold  ${pct(v.threshold)} per region`,
    `Tests      ${t.passed} passed, ${t.failed} failed, ${t.skipped} skipped`,
    ...t.failures.map(f => `  ✗ ${f}`),
  ]
  for (const d of v.designs) {
    lines.push('', `Design     ${d.path} (${d.name})`)
    const width = Math.max(...d.rows.map(r => r.state.length))
    for (const r of d.rows) {
      const what =
        r.result === 'pass'
          ? `design ${pct(r.ratio ?? 0)}`
          : r.result === 'fail'
            ? `${r.ratio === undefined ? '' : `design ${pct(r.ratio)}  `}${r.note ?? ''}`
            : r.result === 'reached'
              ? `no UI: ${r.why}`
              : r.result === 'not-compared'
                ? 'no test compared this screen with its design'
                : 'no test reached this state'
      lines.push(`${MARK[r.result]} ${r.state.padEnd(width)}  ${what}`.trimEnd())
    }
    lines.push(
      `States ${d.states.covered}/${d.states.total}  Transitions ${d.transitions.covered}/${d.transitions.total}  Guards ${d.guards.covered}/${d.guards.total}`,
    )
  }
  lines.push('', v.gaps.length ? 'Not ready:' : 'Ready: each state is proved.')
  lines.push(...v.gaps.map(g => `  ${g}`))
  return lines
}
