// The linter step of a measurement, and the state that each step shares.
import { existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { Range } from './git'
import { parseLint, parseLintConfig, type Hit } from './parse'
import { findTool, installHint, toolHome, type Run } from './run'
import { foldersAbove } from './sources'
import type { TestCheck } from './product'
import { languageOf, type Linter, type Spec } from './spec'
import type { Broken, Measurement } from './measure-types'
import { touches } from './measure-stats'

export type Ranges = Map<string, { base: Range[]; head: Range[] | null }>

/** What each step of a measurement needs: the repo, the runner, the tool finder and the miss log. */
export interface Env {
  spec: Spec
  root: string
  run: Run
  isTest: TestCheck
  tool: (id: string) => string | undefined
  /** Records metrics with no value. With `why`, the tool is present: there is no install command. */
  miss: (language: string, id: string, metrics: string[], why?: string) => void
  /** Records a tool that is present and whose output was not readable, with a warning. */
  unreadable: (language: string, id: string, metrics: string[]) => void
  notMeasured: Measurement['notMeasured']
  warnings: string[]
  /** Records a tool that is present and that runs. */
  use: (id: string, dir: string, bin: string) => void
  /** The recorded tools, one time for each folder where they run, in the order of their runs. */
  used: { tool: string; dir: string; bin: string }[]
}

/** A function that gives the value of `make` for a key, and makes it one time only. */
export function cached<T>(make: (id: string) => T): (id: string) => T {
  const found = new Map<string, T>()
  return id => {
    if (!found.has(id)) found.set(id, make(id))
    return found.get(id)!
  }
}

export function makeEnv(spec: Spec, root: string, run: Run, isTest: TestCheck): Env {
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
  const used: Env['used'] = []
  const use: Env['use'] = (id, dir, bin) => {
    if (!used.some(u => u.tool === id && u.dir === dir)) used.push({ tool: id, dir, bin })
  }
  return { spec, root, run, isTest, tool, miss, unreadable, notMeasured, warnings, use, used }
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
  violations: Broken[]
  ranges: Ranges
}

const lintArgs = (l: Linter, mine: string[]) =>
  l.scope === 'files' ? [...l.args, ...(l.join ? [mine.join(l.join)] : mine)] : l.args

/** One run of a linter: its command, and the folder where it runs. */
interface Place {
  bin: string
  cwd: string
}

/** The rules that the linter config of the repo enables for `file`, when the linter can print them. */
function repoRules(env: Env, l: Linter, { bin, cwd }: Place, file: string | undefined) {
  if (!l.config || !file) return undefined
  const r = env.run(bin, [...l.config.args, file], { cwd })
  return r ? parseLintConfig(l.config.format, r.stdout) : undefined
}

/** The metric ID of a rule of a linter, or `undefined` for a rule that no metric uses. */
export const metricOf = (l: Linter, rule: string): string | undefined =>
  Object.keys(l.rules).find(id => l.rules[id]!.some(start => rule.startsWith(start)))

/** True for a finding that counts: in a file that the linter read, on a changed line. */
const counts = (h: Hit, id: string, st: LintState) =>
  st.lint.get(h.file)?.[id] !== undefined && touches(h.line, h.end, st.ranges.get(h.file)!.head)

/** Records the findings. `enabled`: the rules of the repo, or `undefined` when they are not known. */
function recordHits(l: Linter, enabled: Set<string> | undefined, hits: Hit[], st: LintState) {
  for (const h of hits) {
    const id = metricOf(l, h.rule)
    if (!id || !counts(h, id, st)) continue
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

/** The names of the first files, and the count of the others. */
export const named = (files: string[]): string =>
  files.slice(0, 3).join(', ') + (files.length > 3 ? ` and ${files.length - 3} more` : '')

/** The folder where a `project` linter runs for a file, or `undefined` when no folder has the marker. */
function homeOf(root: string, file: string, home: NonNullable<Linter['home']>): string | undefined {
  const dirs = foldersAbove(file).filter(dir => existsSync(join(root, dir, home.file)))
  return home.pick === 'nearest' ? dirs[0] : dirs.at(-1)
}

/** One linter of one language. */
interface Job {
  lang: string
  l: Linter
}

/** The files of a `project` linter, in a group for each folder where it runs. */
function projectGroups(env: Env, { lang, l }: Job, files: string[]): ToolGroup[] {
  const bin = env.tool(l.tool)
  const { home } = l
  if (!bin || !home) return [{ dir: '.', bin, files }]
  const homes = new Map(files.map(f => [f, homeOf(env.root, f, home)]))
  const lost = files.filter(f => homes.get(f) === undefined)
  if (lost.length)
    env.miss(lang, l.tool, Object.keys(l.rules), `no ${home.file} is above ${named(lost)}`)
  const dirs = [...new Set(homes.values())].filter(dir => dir !== undefined)
  return dirs.map(dir => ({ dir, bin, files: files.filter(f => homes.get(f) === dir) }))
}

export function lintLanguage(env: Env, lang: string, files: string[], st: LintState): void {
  // A file can go away while the tools run. A linter stops when one of its files is absent.
  const mine = files.filter(f => languageOf(env.spec, f) === lang && existsSync(join(env.root, f)))
  if (!mine.length) return
  for (const l of env.spec.languages[lang]!.linters) {
    const job = { lang, l }
    const groups =
      l.scope === 'files' ? toolGroups(env, l.tool, mine) : projectGroups(env, job, mine)
    for (const g of groups) lintGroup(env, job, g, st)
  }
}

/** Runs a linter in the folder of a group. `undefined`: there is no output, or it is not readable. */
function runLinter(env: Env, l: Linter, bin: string, g: ToolGroup): Hit[] | undefined {
  // The linter runs in the folder of its copy, so it finds the config and the plugins there.
  const cwd = join(env.root, g.dir)
  const local = g.files.map(f => relative(cwd, join(env.root, f)))
  const r = env.run(bin, lintArgs(l, local), { cwd })
  const hits = r ? parseLint(l.format, r.stdout, cwd) : undefined
  // A linter that fails and gives no finding did not read the code. That is not a count of 0.
  // A JSON document is complete, but lines of text can also be the lines of an error.
  const byLine = /(?:jsonl|text)$/.test(l.format)
  if (!hits || (byLine && r!.code !== 0 && !hits.length)) return undefined
  return hits.map(h => ({ ...h, file: join(g.dir, h.file) }))
}

/** The files of the group that the linter did not read. A project that does not compile has no correct count. */
function unread(l: Linter, g: ToolGroup, hits: Hit[]): string[] {
  const failed = new Set(hits.filter(h => h.fatal).map(h => h.file))
  if (l.scope === 'project') return failed.size ? g.files : []
  return [...failed]
}

/** Records the files that the linter did not read as not measured. */
function missFailed(env: Env, { lang, l }: Job, failed: string[]): void {
  if (!failed.length) return
  const why =
    l.scope === 'project'
      ? `${l.tool} found code that does not compile`
      : `${l.tool} did not parse ${failed.length} file(s)`
  env.miss(lang, l.tool, Object.keys(l.rules), why)
}

function lintGroup(env: Env, job: Job, g: ToolGroup, st: LintState): void {
  const { lang, l } = job
  const ids = Object.keys(l.rules)
  const { bin } = g
  if (!bin) return env.miss(lang, l.tool, ids)
  env.use(l.tool, g.dir, bin)
  // On a machine with a high load, a linter can fail one time. A second try costs little.
  const hits = runLinter(env, l, bin, g) ?? runLinter(env, l, bin, g)
  if (!hits) return env.unreadable(lang, l.tool, ids)
  const failed = unread(l, g, hits)
  const zero = Object.fromEntries(ids.map(id => [id, 0]))
  for (const f of g.files) if (!failed.includes(f)) st.lint.set(f, { ...st.lint.get(f), ...zero })
  missFailed(env, job, failed)
  const cwd = join(env.root, g.dir)
  const first = g.files[0] && relative(cwd, join(env.root, g.files[0]))
  recordHits(
    l,
    repoRules(env, l, { bin, cwd }, first),
    mergeHits(hits.filter(h => !env.isTest(h.file))),
    st,
  )
}
