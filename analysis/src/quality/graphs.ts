// The coupling step of a measurement: the dependency graphs of the languages, on both sides.
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { goGraph } from './imports-go'
import { rustGraph } from './imports-rust'
import { solidityGraph } from './imports-solidity'
import { importGraph, OWN } from './imports'
import { named, toolGroups, type Env } from './measure-lint'
import { parseGraph, type Graph } from './parse'
import type { TestCheck } from './product'
import { languageOf, type Language } from './spec'

/** The languages whose imports skillsaw reads itself: the coupling then needs no tool. */
const READERS: Record<string, (root: string, isTest: TestCheck) => Graph> = {
  typescript: importGraph,
  go: goGraph,
  rust: rustGraph,
  solidity: solidityGraph,
}

/** The files to measure, their languages and the folder with the tree of the base. */
export interface GraphInput {
  files: string[]
  langs: string[]
  baseDir: string | undefined
}

export interface Graphs {
  head?: Graph
  base?: Graph
  /** The languages with a folder for each node. */
  folders: Set<string>
}

type Coupling = NonNullable<Language['coupling']>
type Sides = { [side in 'head' | 'base']?: Graph | undefined }

/** The graph with each node under `dir`, the folder where the tool ran. */
const under = (dir: string, { deps, byFolder }: Graph): Graph => ({
  byFolder,
  deps: Object.fromEntries(
    Object.entries(deps).map(([id, to]) => [join(dir, id), to.map(d => join(dir, d))]),
  ),
})

/** The graphs of one language: one for each folder that has its own copy of the tool. */
function sidesOf(env: Env, lang: string, c: Coupling, input: GraphInput): Sides[] {
  const { files, baseDir } = input
  if (c.tool === OWN) {
    const read = READERS[lang]!
    const graph = (root: string) => read(root, env.isTest)
    return [{ head: graph(env.root), base: baseDir ? graph(baseDir) : undefined }]
  }
  const mine = files.filter(f => languageOf(env.spec, f) === lang)
  return toolGroups(env, c.tool, mine).map(({ dir, bin }) => {
    if (!bin) {
      env.miss(lang, c.tool, ['CQ-COUP'])
      return {}
    }
    env.use(c.tool, dir, bin)
    const graph = (side: string | undefined) => {
      const cwd = side && join(side, dir)
      const r = cwd && existsSync(cwd) && env.run(bin, c.args, { cwd })
      const read = r ? parseGraph(c.format, r.stdout) : undefined
      return read && under(dir, read)
    }
    const head = graph(env.root)
    if (!head) env.unreadable(lang, c.tool, ['CQ-COUP'])
    return { head, base: graph(baseDir) }
  })
}

/** The node of a file: the file, or its folder in a language with a node for each folder. */
export const nodeOf = (env: Env, g: Graphs, file: string): string =>
  g.folders.has(languageOf(env.spec, file)!) ? dirname(file) : file

/** A file with no node has no coupling. The report says so: a metric with no value is not a 0. */
function missNodes(env: Env, lang: string, files: string[], g: Graphs): void {
  const out = files.filter(
    f =>
      languageOf(env.spec, f) === lang &&
      existsSync(join(env.root, f)) &&
      !env.isTest(f) &&
      !/\.d\.ts$/.test(f) &&
      !g.head?.deps[nodeOf(env, g, f)],
  )
  if (!out.length) return
  const { tool, missing } = env.spec.languages[lang]!.coupling!
  const why = missing ? `. ${missing}` : ''
  env.miss(lang, tool, ['CQ-COUP'], `no import graph has ${named(out)}${why}`)
}

/** Adds the graphs of one side of a language to the joined graph. */
function addSides(g: Graphs, lang: string, sides: Sides): void {
  for (const key of ['head', 'base'] as const) {
    const graph = sides[key]
    if (graph) g[key] = { byFolder: false, deps: { ...g[key]?.deps, ...graph.deps } }
  }
  if (sides.head?.byFolder) g.folders.add(lang)
}

/** The dependency graphs of the languages, joined into one graph for each side. */
export function graphs(env: Env, input: GraphInput): Graphs {
  const g: Graphs = { folders: new Set() }
  for (const lang of input.langs) {
    const c = env.spec.languages[lang]!.coupling
    if (!c) continue
    const all = sidesOf(env, lang, c, input)
    for (const sides of all) addSides(g, lang, sides)
    if (all.some(s => s.head)) missNodes(env, lang, input.files, g)
  }
  return g
}
