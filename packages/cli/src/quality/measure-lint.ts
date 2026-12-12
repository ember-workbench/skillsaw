// The linter step of a measurement, and the state that each step shares.
import { existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { Range } from './git'
import { parseLint, parseLintConfig, type Hit } from './parse'
import { findTool, installHint, toolHome, type Run } from './run'
import { isTest, languageOf, type Spec } from './spec'
import type { Measurement, Violation } from './measure-types'
import { touches } from './measure-stats'

type Linter = Spec['languages'][string]['linter']
export type Ranges = Map<string, { base: Range[]; head: Range[] | null }>

/** What each step of a measurement needs: the repo, the runner, the tool finder and the miss log. */
export interface Env {
  spec: Spec
  root: string
  run: Run
  tool: (id: string) => string | undefined
  /** Records metrics with no value. With `why`, the tool is present: there is no install command. */
  miss: (language: string, id: string, metrics: string[], why?: string) => void
  /** Records a tool that is present and whose output was not readable, with a warning. */
  unreadable: (language: string, id: string, metrics: string[]) => void
  notMeasured: Measurement['notMeasured']
  warnings: string[]
}

/** A function that gives the value of `make` for a key, and makes it one time only. */
function cached<T>(make: (id: string) => T): (id: string) => T {
  const found = new Map<string, T>()
  return id => {
    if (!found.has(id)) found.set(id, make(id))
    return found.get(id)!
  }
}

export function makeEnv(spec: Spec, root: string, run: Run): Env {
  const tool = cached(id => findTool(spec, id, root, run))
  const install = cached(id => installHint(spec.tools[id]!, run, root))
  const notMeasured: Measurement['notMeasured'] = []
  const warnings: string[] = []
  const miss: Env['miss'] = (language, id, metrics, why) => {
    const same = notMeasured.find(n => n.language === language && n.tool === id)
    if (same) same.metrics.push(...metrics.filter(m => !same.metrics.includes(m)))
    else
      notMeasured.push({
        language,
        tool: id,
        metrics,
        ...(why ? { why } : { install: install(id) }),
      })
  }
  const unreadable: Env['unreadable'] = (language, id, metrics) => {
    miss(language, id, metrics, `the output of ${id} was not readable`)
    warnings.push(
      `The output of ${id} was not readable: ${metrics.join(', ')} are not measured (${language}).`,
    )
  }
  return { spec, root, run, tool, miss, unreadable, notMeasured, warnings }
}

/**
 * One finding for the findings of one rule on lines that overlap, in one file. A chain of nested
 * ternaries gives one linter finding for each level: that is one problem, not four.
 */
export function mergeHits(hits: Hit[]): Hit[] {
  const out: { hit: Hit; n: number }[] = []
  for (const h of [...hits].sort((a, b) => a.line - b.line)) {
    const same = out.find(
      ({ hit }) =>
        !h.fatal && !hit.fatal && hit.file === h.file && hit.rule === h.rule && h.line <= hit.end,
    )
    if (same) {
      same.hit = { ...same.hit, end: Math.max(same.hit.end, h.end) }
      same.n++
    } else out.push({ hit: h, n: 1 })
  }
  return out.map(({ hit, n }) =>
    n > 1
      ? { ...hit, message: `${hit.message} (${n} findings of this rule in one statement)` }
      : hit,
  )
}

/** The files that one copy of a tool reads. `dir` is the folder of the copy, from the repo root. */
export interface ToolGroup {
  dir: string
  bin: string | undefined
  files: string[]
}

/** The files, in a group for each folder that has its own copy of the tool. The other files use the tool of the repo root. */
export function toolGroups(env: Env, id: string, files: string[]): ToolGroup[] {
  const groups = new Map<string, ToolGroup>()
  for (const file of files) {
    const home = toolHome(env.spec, id, env.root, file) ?? { dir: '.', bin: env.tool(id) }
    if (!groups.has(home.dir)) groups.set(home.dir, { ...home, files: [] })
    groups.get(home.dir)!.files.push(file)
  }
  return [...groups.values()]
}

/** The linter findings that the linters of all languages gave, with the count for each file. */
export interface LintState {
  lint: Map<string, Record<string, number>>
  violations: Violation[]
  ranges: Ranges
}

const lintArgs = (l: Linter, mine: string[]) =>
  l.scope === 'files' ? [...l.args, ...(l.join ? [mine.join(l.join)] : mine)] : l.args

/** The linter of one language, its metric IDs, and the rules that the config of the repo enables. */
interface Rules {
  l: Linter
  ids: string[]
  /** `undefined`: skillsaw cannot read the config of the repo for this linter. */
  enabled: Set<string> | undefined
}

/** The rules that the linter config of the repo enables for `file`, when the linter can print them. */
function repoRules(env: Env, l: Linter, bin: string, cwd: string, file: string | undefined) {
  if (!l.config || !file) return undefined
  const r = env.run(bin, [...l.config.args, file], { cwd })
  return r ? parseLintConfig(l.config.format, r.stdout) : undefined
}

function recordHits({ l, ids, enabled }: Rules, hits: Hit[], st: LintState) {
  for (const h of hits) {
    const id = ids.find(i => l.rules[i]!.some(rule => h.rule.startsWith(rule)))
    if (
      !id ||
      !st.lint.has(h.file) ||
      isTest(h.file) ||
      !touches(h.line, h.end, st.ranges.get(h.file)!.head)
    )
      continue
    st.lint.get(h.file)![id]!++
    st.violations.push({
      id,
      file: h.file,
      line: h.line,
      measured: h.rule,
      detail: h.message,
      ...(enabled && !enabled.has(h.rule) ? { skillsawRule: true as const } : {}),
    })
  }
}

export function lintLanguage(env: Env, lang: string, files: string[], st: LintState): void {
  const l = env.spec.languages[lang]!.linter
  // A file can go away while the tools run. A linter stops when one of its files is absent.
  const mine = files.filter(f => languageOf(env.spec, f) === lang && existsSync(join(env.root, f)))
  if (l.scope === 'project' || !mine.length) {
    const bin = env.tool(l.tool)
    if (!bin) return env.miss(lang, l.tool, Object.keys(l.rules))
    if (l.scope === 'project') lintGroup(env, lang, { dir: '.', bin, files: mine }, st)
    return
  }
  for (const group of toolGroups(env, l.tool, mine)) lintGroup(env, lang, group, st)
}

function lintGroup(env: Env, lang: string, g: ToolGroup, st: LintState): void {
  const l = env.spec.languages[lang]!.linter
  const ids = Object.keys(l.rules)
  const { bin } = g
  if (!bin) return env.miss(lang, l.tool, ids)
  // The linter runs in the folder of its copy, so it finds the config and the plugins there.
  const cwd = join(env.root, g.dir)
  const local = g.files.map(f => relative(cwd, join(env.root, f)))
  const once = () => {
    const r = env.run(bin, lintArgs(l, local), { cwd })
    return r
      ? parseLint(l.format, r.stdout, cwd)?.map(h => ({ ...h, file: join(g.dir, h.file) }))
      : undefined
  }
  // On a machine with a high load, a linter can fail one time. A second try costs little.
  const hits = once() ?? once()
  if (!hits) return env.unreadable(lang, l.tool, ids)
  for (const f of g.files) st.lint.set(f, Object.fromEntries(ids.map(id => [id, 0])))
  const failed = new Set(hits.filter(h => h.fatal).map(h => h.file))
  for (const f of failed) st.lint.delete(f)
  if (failed.size) env.miss(lang, l.tool, ids, `${l.tool} did not parse ${failed.size} file(s)`)
  recordHits({ l, ids, enabled: repoRules(env, l, bin, cwd, local[0]) }, mergeHits(hits), st)
}
