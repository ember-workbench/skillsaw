import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { copies, copyExt, templateFns } from './embedded'
import { type Range } from './git'
import { type Fn, type FnKey } from './health'
import { parseLizard, type Graph } from './parse'
import { type Run } from './run'
import type { FileSide } from './measure-types'

export const KEY_ID: Record<FnKey, string> = {
  cc: 'CQ-CC',
  floc: 'CQ-FLOC',
  param: 'CQ-PARAM',
  nest: 'CQ-NEST',
}
export const KEY_LABEL: Record<FnKey, string> = {
  cc: 'CC',
  floc: 'code lines',
  param: 'parameters',
  nest: 'nesting',
}
export const LIZARD_METRICS = ['CQ-HEALTH', 'CQ-CC', 'CQ-FLOC', 'CQ-PARAM', 'CQ-NEST', 'CQ-LOC']

export const touches = (first: number, last: number, ranges: Range[] | null) =>
  ranges === null || ranges.some(([a, b]) => first <= b && a <= last)
export const max = (values: number[]) => (values.length ? Math.max(...values) : 0)
export const round2 = (n: number) => Math.round(n * 100) / 100
export const whole = (n: number | undefined) => (n === undefined ? null : Math.round(n))

/** Corrects the functions of one file from its source text. `exempt.ts` gives the corrections. */
export type Tune = (file: string, source: string, fns: Fn[]) => Fn[]

function sourceOf(cwd: string, file: string): string | undefined {
  try {
    return readFileSync(join(cwd, file), 'utf8')
  } catch {
    return undefined
  }
}

/** The functions of each file, after `tune`. A file that is not readable keeps its functions. */
function tuned(cwd: string, fns: Record<string, Fn[]>, tune: Tune | undefined): void {
  if (!tune) return
  for (const [file, list] of Object.entries(fns)) {
    const source = sourceOf(cwd, file)
    if (source !== undefined) fns[file] = tune(file, source, list)
  }
}

interface Lizard {
  fns: Record<string, Fn[]>
  loc: Record<string, number>
}

/** How one side of a measurement runs lizard. */
interface Setup {
  run: Run
  bin: string
  cwd: string
  tune: Tune | undefined
}

/** Runs lizard on a copy of each file with no template, and counts the templates here. */
function embeddedFns({ run, bin, cwd, tune }: Setup, files: string[]): Lizard | undefined {
  const c = copies(cwd, files)
  const list = Object.keys(c.sources).map(f => f + copyExt(f))
  const part = lizardRun(run, bin, c.dir, list)
  c.done()
  if (!part) return undefined
  const out: Lizard = { fns: {}, loc: {} }
  for (const [file, source] of Object.entries(c.sources)) {
    const copy = file + copyExt(file)
    const templates = templateFns(source)
    const own = part.fns[copy] ?? []
    out.fns[file] = [...(tune ? tune(file, source, own) : own), ...templates]
    out.loc[file] = (part.loc[copy] ?? 0) + templates.reduce((sum, t) => sum + t.floc, 0)
  }
  return out
}

/** Runs lizard on the files, in `cwd`. `undefined` when lizard gives no output. */
// skillsaw-exempt CQ-PARAM: a public function; a change of its parameters breaks each caller
export function lizard(run: Run, bin: string, cwd: string, files: string[], tune?: Tune) {
  const embedded = files.filter(copyExt)
  const plain = embedded.length ? files.filter(f => !copyExt(f)) : files
  const out = lizardRun(run, bin, cwd, plain)
  if (!out) return undefined
  tuned(cwd, out.fns, tune)
  if (!embedded.length) return out
  const part = embeddedFns({ run, bin, cwd, tune }, embedded)
  if (!part) return undefined
  Object.assign(out.fns, part.fns)
  Object.assign(out.loc, part.loc)
  return out
}

// The start of a process takes about as long as the measurement of 4 files.
const FILES_PER_PROCESS = 4
const MAX_PROCESSES = 8

/** The text of lizard for one group of files, with a process for each core. */
function lizardText(run: Run, bin: string, cwd: string, files: string[]): string | undefined {
  const cores = Math.min(availableParallelism(), MAX_PROCESSES)
  const processes = Math.min(cores, Math.floor(files.length / FILES_PER_PROCESS))
  if (processes > 1) {
    const r = run(bin, ['-ENS', '-t', `${processes}`, ...files], { cwd })
    // A sandbox can refuse the processes. Lizard then stops before this line, so one process does the work.
    if (!r || /^\d+ file analyzed/m.test(r.stdout)) return r?.stdout
  }
  return run(bin, ['-ENS', ...files], { cwd })?.stdout
}

function lizardRun(run: Run, bin: string, cwd: string, files: string[]) {
  const out: Lizard = { fns: {}, loc: {} }
  for (let i = 0; i < files.length; i += 200) {
    const group = files.slice(i, i + 200)
    const text = lizardText(run, bin, cwd, group)
    if (text === undefined) return undefined
    const part = parseLizard(text)
    // The processes end in any order. The result has the order of the files.
    for (const file of new Set([...group, ...Object.keys(part.loc), ...Object.keys(part.fns)])) {
      if (part.fns[file]) out.fns[file] = part.fns[file]
      if (part.loc[file] !== undefined) out.loc[file] = part.loc[file]
    }
  }
  return out
}

export interface Stats {
  ce: number
  ca: number
  instability: number
}

export function stats(graph: Graph | undefined, node: string): Stats | null {
  if (!graph || !graph.deps[node]) return null
  const ce = new Set(graph.deps[node]!.filter(d => d !== node)).size
  const ca = Object.entries(graph.deps).filter(
    ([id, deps]) => id !== node && deps.includes(node),
  ).length
  return { ce, ca, instability: instabilityOf(ce, ca) }
}

const NO_STATS = { ce: null, ca: null, instability: null }

export function side(m: ReturnType<typeof lizard>, file: string, s: Stats | null): FileSide {
  const fns = m?.fns[file]
  const loc = m?.loc[file]
  const measured = fns !== undefined || loc !== undefined
  const list = fns ?? []
  const top = (key: FnKey) => (measured ? max(list.map(f => f[key])) : null)
  const { ce, ca, instability } = s ?? NO_STATS
  return {
    loc: loc ?? null,
    functions: measured ? list.length : null,
    cc: top('cc'),
    floc: top('floc'),
    param: top('param'),
    nest: top('nest'),
    ce,
    ca,
    instability,
  }
}

/** The instability of a module with `ce` imports and `ca` importers. */
const instabilityOf = (ce: number, ca: number) => (ce + ca ? round2(ce / (ce + ca)) : 0)

export function overallSide(sides: FileSide[]): FileSide {
  const of = (key: keyof FileSide, join: (v: number[]) => number) => {
    const values = sides.map(s => s[key]).filter((v): v is number => v !== null)
    return values.length ? join(values) : null
  }
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0)
  const ce = of('ce', sum)
  const ca = of('ca', sum)
  return {
    loc: of('loc', sum),
    functions: of('functions', sum),
    cc: of('cc', max),
    floc: of('floc', max),
    param: of('param', max),
    nest: of('nest', max),
    ce,
    ca,
    instability: ce === null || ca === null ? null : instabilityOf(ce, ca),
  }
}
