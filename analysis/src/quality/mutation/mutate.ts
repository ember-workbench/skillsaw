// `quality mutate`: a mutation tool makes one small change at a time in the lines that changed, and
// runs the tests. A change that no test sees is a line that the tests do not check.
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { posix } from 'node:path'
import { UsageError } from '../../core/command'
import { qualityConfig } from '../../core/config'
import { changedFiles, changedRanges, git, resolveBase } from '../git'
import { configBase } from '../measure'
import { installHint, toolHome, type Run } from '../run'
import { foldersAbove } from '../sources'
import { testCheck, type TestCheck } from '../product'
import { hasNoTool, languageOf, loadSpec, type Spec } from '../spec'
import { cargoMutants } from './cargo-mutants'
import { forge } from './forge'
import { gremlins } from './gremlins'
import { henitai } from './henitai'
import { mutmut } from './mutmut'
import { pitGradle, pitMaven } from './pit'
import { stryker } from './stryker'
import { strykerNet } from './stryker-net'
import type { Changed, Job, Mutant, Result, Runner } from './types'

const { join } = posix

const RUNNERS = [
  ...[stryker, mutmut, henitai, gremlins, cargoMutants],
  ...[strykerNet, pitMaven, pitGradle, forge],
]

/** A change that no test sees. */
export interface Survivor {
  file: string
  line: number
  endLine: number
  /** True: the tests run the line, and none fails. False: no test runs the line. */
  tested: boolean
  /** The name that the tool gives to this kind of change. */
  mutator: string
  /** The code, and what the tool put in its place. */
  from: string
  to: string
}

/** Changed source files with no result, and the reason. */
export interface NotChecked {
  why: string
  files: string[]
  /** True: a tool started and gave no result. */
  failed: boolean
}

export interface Mutation {
  schema: 1
  base: string
  /** The files that a tool changed. */
  files: string[]
  /** `seen`: a test failed, or the tests did not end. */
  counts: { seen: number; survived: number; noCoverage: number }
  survivors: Survivor[]
  /** The files of a package where no test reads a changed file. */
  untested: string[]
  notChecked: NotChecked[]
  notes: string[]
}

/** The files with no product code: declarations, the config of a tool, and scripts of a build. */
const NO_PRODUCT =
  /\.d\.[cm]?ts$|(^|[./])(config|conf)\.[cm]?[jt]s$|(^|\/)(conftest|setup)\.py$|(^|\/)build\.rs$|\.s\.sol$/

/** Folders that only a mutation tool writes. A run that stops leaves its folder on the disk. */
const WORK = /(^|\/)(\.stryker-tmp|StrykerOutput|mutants\.out(\.old)?)\//

/** True for a file that a mutation tool wrote: a copy of product code, or a report. */
function isWork(root: string, file: string): boolean {
  const wrote = (dir: string) =>
    RUNNERS.some(
      ({ work, isHome }) =>
        work && file.startsWith(`${join(dir, work)}/`) && isHome(readdirSync(join(root, dir))),
    )
  return WORK.test(file) || foldersAbove(file).some(wrote)
}

/** The changed lines of each file. A file with only removed lines has none, so it is not here. */
function changedLines(root: string, run: Run, sha: string, files: string[]): Changed[] {
  return files.flatMap((file): Changed[] => {
    if (git(run, root, 'cat-file', '-e', `${sha}:${file}`) === undefined)
      return [{ file, lines: null }]
    const lines = changedRanges(root, run, sha, file).head
    return lines.length ? [{ file, lines }] : []
  })
}

const runnersFor = (file: string) => RUNNERS.filter(r => r.reads.test(file))

/** The nearest folder above a file where one of its tools can run. */
function homeOf(root: string, file: string): { runner: Runner; dir: string } | undefined {
  for (const dir of foldersAbove(file)) {
    const names = readdirSync(join(root, dir))
    const runner = runnersFor(file).find(r => r.isHome(names))
    if (runner) return { runner, dir }
  }
  return undefined
}

interface Group {
  runner: Runner
  dir: string
  changed: Changed[]
}

/** The changed files of each folder where a tool runs, and the files with no such folder. */
function groupsOf(root: string, changed: Changed[]): { groups: Group[]; homeless: NotChecked[] } {
  const groups = new Map<string, Group>()
  const homeless = new Map<string, string[]>()
  for (const c of changed) {
    const home = homeOf(root, c.file)
    if (!home) {
      const { name, setup } = runnersFor(c.file)[0]!
      const why = `No folder above has the config of ${name}. ${setup}`
      homeless.set(why, [...(homeless.get(why) ?? []), c.file])
      continue
    }
    const key = `${home.runner.tool} ${home.dir}`
    groups.set(key, { ...home, changed: [...(groups.get(key)?.changed ?? []), c] })
  }
  return {
    groups: [...groups.values()],
    homeless: [...homeless].map(([why, files]) => ({ why, files, failed: false })),
  }
}

/** The command of a tool in a folder: the copy of the repo, else the one of the machine. */
function commandOf(spec: Spec, root: string, run: Run, { runner, dir }: Group): string | undefined {
  const tool = spec.tools[runner.tool]!
  const own = toolHome(spec, runner.tool, root, join(dir, 'x'))
  const works = (bin: string) =>
    run(bin, tool.check, { cwd: join(root, dir), timeout: 60_000 })?.code === 0
  return own?.bin ?? tool.bin.find(b => !b.includes('/') && works(b))
}

const quoted = (arg: string) =>
  /^[\w./:,-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`

interface Env {
  spec: Spec
  root: string
  run: Run
  sha: string
}

/** Runs one tool in one folder. A tool that is absent or gives no result is never zero findings. */
function runGroup({ spec, root, run, sha }: Env, group: Group): Result | NotChecked {
  const { runner, dir, changed } = group
  const files = changed.map(c => c.file)
  const bin = commandOf(spec, root, run, group)
  if (!bin) {
    const install = installHint(spec.tools[runner.tool]!, run, root)
    return { why: `${runner.name} is not here. Install: ${install}`, files, failed: false }
  }
  const tmp = mkdtempSync(join(tmpdir(), 'skillsaw-mutate-'))
  try {
    const job: Job = { root, run, dir, changed, sha, tmp }
    const { args, cause } = runner.start(job)
    const printed = run(bin, args, { cwd: join(root, dir), timeout: 3_600_000 })
    const result = printed ? runner.read(job, printed, bin) : undefined
    const isFailure = typeof result === 'object' && 'cause' in result
    if (result && !isFailure) return result
    const noReport = `${runner.name} gave no report that skillsaw can read. `
    if (isFailure) return { why: `${noReport}The cause: ${result.cause}`, files, failed: true }
    const command = cause ?? [bin.split('/').at(-1)!, ...args].map(quoted).join(' ')
    const where = dir === '.' ? 'the root of the repo' : dir
    const why = `${noReport}Run it in ${where} to see the cause: ${command}`
    const advice = runner.advice?.(printed?.stdout ?? '')
    return { why: advice ? `${why}\n  ${advice}` : why, files, failed: true }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/** True for a change that is in the changed lines. */
function isInChange(changed: Changed[], { file, lines }: Mutant): boolean {
  const ranges = changed.find(c => c.file === file)?.lines
  return !ranges || !lines || ranges.some(([a, b]) => lines[0] >= a && lines[1] <= b)
}

function survivorOf({ file, lines, status, mutator, from, to }: Mutant): Survivor {
  const [line, endLine] = lines!
  return { file, line, endLine, tested: status === 'survived', mutator, from, to }
}

const inOrder = (a: Survivor, b: Survivor) => a.file.localeCompare(b.file) || a.line - b.line

/** The count of each result, and the changes that no test sees. */
function resultsOf(mutants: Mutant[]): Pick<Mutation, 'counts' | 'survivors'> {
  const of = (status: Mutant['status']) => mutants.filter(m => m.status === status)
  const survived = of('survived')
  const noCoverage = of('noCoverage')
  return {
    counts: {
      seen: of('seen').length,
      survived: survived.length,
      noCoverage: noCoverage.length,
    },
    survivors: [...survived, ...noCoverage].map(survivorOf).sort(inOrder),
  }
}

/** The changed product files that a tool reads, and the changed source files of other languages. */
function productFiles(spec: Spec, isTest: TestCheck, files: string[]) {
  const product = files.filter(f => !isTest(f) && !NO_PRODUCT.test(f))
  const isSource = (f: string) => Boolean(languageOf(spec, f) ?? hasNoTool(spec, f))
  return {
    reads: product.filter(f => runnersFor(f).length),
    other: product.filter(f => !runnersFor(f).length && isSource(f)),
  }
}

type Ran = Pick<Mutation, 'untested' | 'notChecked' | 'notes'> & { mutants: Mutant[] }

/** What the result of one tool adds: its changes in the changed lines, or why it has none. */
function partOf({ runner, changed }: Group, result: Result | NotChecked): Partial<Ran> {
  if (result === 'no tests') return { untested: changed.map(c => c.file) }
  if ('why' in result) return { notChecked: [result] }
  const { notRead: files = [], note } = result
  const why = `The config of ${runner.name} does not name these files`
  return {
    mutants: result.mutants.filter(m => isInChange(changed, m)),
    notes: note ? [note] : [],
    notChecked: files.length ? [{ why, files, failed: false }] : [],
  }
}

/** Runs each tool in turn: two test suites of one repo can use the same database. */
function runAll(env: Env, groups: Group[]): Ran {
  const parts = groups.map(g => partOf(g, runGroup(env, g)))
  return {
    mutants: parts.flatMap(p => p.mutants ?? []),
    untested: parts.flatMap(p => p.untested ?? []),
    notes: [...new Set(parts.flatMap(p => p.notes ?? []))],
    notChecked: parts.flatMap(p => p.notChecked ?? []),
  }
}

/**
 * Runs the mutation tool of each language on the changed lines of the product code. `started` gets
 * the number of files before the first run, because a run can take minutes.
 *
 * @throws UsageError when there is code to check, and no tool gave a result.
 */
export function mutate(
  root: string,
  run: Run,
  opts: { base?: string; started?: (files: number) => void } = {},
): Mutation {
  const spec = loadSpec()
  const quality = qualityConfig(root) as { base?: unknown } | undefined
  const base = resolveBase(root, run, opts.base, configBase(quality))
  const present = changedFiles(root, run, base.sha).filter(
    f => existsSync(join(root, f)) && !isWork(root, f),
  )
  const { reads, other } = productFiles(spec, testCheck(root, quality), present)
  const { groups, homeless } = groupsOf(root, changedLines(root, run, base.sha, reads))
  const files = groups.flatMap(g => g.changed.map(c => c.file))
  if (files.length) opts.started?.(files.length)

  const { mutants, untested, notes, ...rest } = runAll({ spec, root, run, sha: base.sha }, groups)
  const notChecked = [...homeless, ...rest.notChecked]
  const open = new Set(notChecked.flatMap(n => n.files))
  const checked = files.filter(f => !open.has(f))
  if (notChecked.length && !checked.length)
    throw new UsageError(notChecked.map(n => `${n.files[0]}: ${n.why}`).join('\n'))
  if (other.length)
    notChecked.push({ why: 'No mutation tool reads this language', files: other, failed: false })
  return {
    ...{ schema: 1, base: base.ref, files: checked, ...resultsOf(mutants) },
    ...{ untested, notChecked, notes },
  }
}
