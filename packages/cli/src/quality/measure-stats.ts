import { readFileSync } from 'node:fs'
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

/** Runs lizard on the files, in `cwd`. `undefined` when lizard gives no output. */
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

export function lizard(run: Run, bin: string, cwd: string, files: string[], tune?: Tune) {
  const embedded = files.filter(copyExt)
  const out = lizardRun(run, bin, cwd, embedded.length ? files.filter(f => !copyExt(f)) : files)
  if (out) tuned(cwd, out.fns, tune)
  if (!out || !embedded.length) return out
  // lizard reads a copy of each file with no template. The templates are counted here.
  const c = copies(cwd, embedded)
  const part = lizardRun(
    run,
    bin,
    c.dir,
    Object.keys(c.sources).map(f => f + copyExt(f)),
  )
  c.done()
  if (!part) return undefined
  for (const [file, source] of Object.entries(c.sources)) {
    const copy = file + copyExt(file)
    const templates = templateFns(source)
    const own = part.fns[copy] ?? []
    out.fns[file] = [...(tune ? tune(file, source, own) : own), ...templates]
    out.loc[file] = (part.loc[copy] ?? 0) + templates.reduce((sum, t) => sum + t.floc, 0)
  }
  return out
}

function lizardRun(run: Run, bin: string, cwd: string, files: string[]) {
  const out = { fns: {} as Record<string, Fn[]>, loc: {} as Record<string, number> }
  for (let i = 0; i < files.length; i += 200) {
    const r = run(bin, ['-ENS', ...files.slice(i, i + 200)], { cwd })
    if (!r) return undefined
    const part = parseLizard(r.stdout)
    Object.assign(out.fns, part.fns)
    Object.assign(out.loc, part.loc)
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
  return { ce, ca, instability: ce + ca ? round2(ce / (ce + ca)) : 0 }
}

export function side(m: ReturnType<typeof lizard>, file: string, s: Stats | null): FileSide {
  const fns = m?.fns[file]
  const measured = m !== undefined && (fns !== undefined || m.loc[file] !== undefined)
  const top = (key: FnKey) => (measured ? max((fns ?? []).map(f => f[key])) : null)
  return {
    loc: measured ? (m.loc[file] ?? null) : null,
    functions: measured ? (fns ?? []).length : null,
    cc: top('cc'),
    floc: top('floc'),
    param: top('param'),
    nest: top('nest'),
    ce: s?.ce ?? null,
    ca: s?.ca ?? null,
    instability: s?.instability ?? null,
  }
}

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
    instability: ce === null || ca === null ? null : ce + ca ? round2(ce / (ce + ca)) : 0,
  }
}
