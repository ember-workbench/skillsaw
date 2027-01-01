// `quality mutate`: Stryker makes one small change at a time in the lines that changed, and runs
// the tests. A change that no test sees is a line that the tests do not check.
import { existsSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { UsageError } from '../core/command'
import { qualityConfig } from '../core/config'
import { changedFiles, changedRanges, git, resolveBase, type Range } from './git'
import { configBase } from './measure'
import { installHint, toolHome, type Run } from './run'
import { foldersAbove } from './sources'
import { hasNoTool, isTest, languageOf, loadSpec, type Spec } from './spec'

const { join, relative } = posix

/** A change that no test sees. */
export interface Survivor {
  file: string
  line: number
  endLine: number
  /** True: the tests run the line, and none fails. False: no test runs the line. */
  tested: boolean
  /** The name that Stryker gives to this kind of change. */
  mutator: string
  /** The code, and what Stryker put in its place. */
  from: string
  to: string
}

export interface Mutation {
  schema: 1
  base: string
  /** The files that Stryker changed. */
  files: string[]
  /** `seen`: a test failed, or the tests did not end. */
  counts: { seen: number; survived: number; noCoverage: number }
  survivors: Survivor[]
  /** The files of a package where no test reads a changed file. */
  untested: string[]
  /** The changed source files with no Stryker config above them. */
  noConfig: string[]
  /** The changed source files of a language that Stryker does not read. */
  notRead: string[]
}

interface Mutant {
  status: string
  mutatorName: string
  replacement?: string
  location: { start: Place; end: Place }
}
interface Place {
  line: number
  column: number
}
type Report = Record<string, { source?: string; mutants: Mutant[] }>

/** A changed file. `lines`: the changed lines, or `null` for a new file. */
interface Changed {
  file: string
  lines: Range[] | null
}

const READS = /\.[cm]?[jt]sx?$/
// A declaration has no code that runs, and no test reads the config of a tool.
const NO_PRODUCT = /\.d\.[cm]?ts$|(^|[./])(config|conf)\.[cm]?[jt]s$/
const CONFIGS = ['', '.'].flatMap(dot =>
  ['conf', 'config'].flatMap(name =>
    ['json', 'js', 'mjs', 'cjs'].map(ext => `${dot}stryker.${name}.${ext}`),
  ),
)
/** The characters with a meaning in a pattern of Stryker, or in its list of files. */
const SPECIAL = /[^\w./ @+~#=%-]/g

/** The changed lines of each file. A file with only removed lines has none, so it is not here. */
function changedLines(root: string, run: Run, sha: string, files: string[]): Changed[] {
  return files.flatMap((file): Changed[] => {
    if (git(run, root, 'cat-file', '-e', `${sha}:${file}`) === undefined)
      return [{ file, lines: null }]
    const lines = changedRanges(root, run, sha, file).head
    return lines.length ? [{ file, lines }] : []
  })
}

/** The argument of Stryker for one file. Stryker takes no lines for a path that is a pattern. */
function patternsOf(dir: string, { file, lines }: Changed): string[] {
  const path = relative(dir, file)
  const pattern = path.replace(SPECIAL, '?')
  return lines && pattern === path ? lines.map(([a, b]) => `${path}:${a}-${b}`) : [pattern]
}

/**
 * The changed files of each folder with a Stryker config, and the files with no config above them.
 *
 * @throws UsageError when there are changed files, and none has a config.
 */
function byConfig(root: string, changed: Changed[]): { groups: Group[]; noConfig: string[] } {
  const hasConfig = (dir: string) => CONFIGS.some(c => existsSync(join(root, dir, c)))
  const placed = changed.map(c => ({ c, dir: foldersAbove(c.file).find(hasConfig) }))
  const dirs = [...new Set(placed.flatMap(({ dir }) => dir ?? []))]
  const noConfig = placed.filter(p => p.dir === undefined).map(p => p.c.file)
  if (noConfig.length && !dirs.length)
    throw new UsageError(
      `No Stryker config is above ${noConfig[0]}. Make a stryker.config.json with your test runner and its ` +
        'package, for example {"testRunner":"vitest","plugins":["@stryker-mutator/vitest-runner"]}',
    )
  const groups = dirs.map(dir => ({
    dir,
    changed: placed.filter(p => p.dir === dir).map(p => p.c),
  }))
  return { groups, noConfig }
}

const quoted = (arg: string) =>
  /^[\w./:,-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`

/** The report that Stryker wrote in this run, or `undefined`. */
function readReport(path: string): Report | undefined {
  try {
    const { files } = JSON.parse(readFileSync(path, 'utf8')) as { files?: Report }
    return files && Object.values(files).every(f => Array.isArray(f.mutants)) ? files : undefined
  } catch {
    return undefined
  }
}

/**
 * What one run of Stryker gives: a report, or the reason for no report.
 *
 * Stryker prints the path of the report only after it wrote it. So a report of an earlier run is
 * never the result, and an exit code of 1 for the score limit of the repo is not a failure.
 */
function resultOf(stdout: string): Report | 'no tests' | 'no changes' | undefined {
  const text = stripVTControlCharacters(stdout)
  const url = /Your report can be found at: (file:\S+)/.exec(text)?.[1]
  if (url) return readReport(fileURLToPath(url))
  if (!text.includes('No tests were found')) return undefined
  return /Instrumented \d+ source file\(s\) with 0 mutant/.test(text) ? 'no changes' : 'no tests'
}

/** The folder of a Stryker config, with the changed files that it applies to. */
interface Group {
  dir: string
  changed: Changed[]
}

/** @throws UsageError when Stryker is absent or gives no result. Such a run must not show zero findings. */
function runStryker(spec: Spec, root: string, run: Run, { dir, changed }: Group) {
  const bin = toolHome(spec, 'stryker', root, join(dir, 'x'))?.bin
  if (!bin)
    throw new UsageError(
      `Stryker is not here. Install: ${installHint(spec.tools.stryker!, run, root)}`,
    )
  const args = ['run', '--mutate', changed.flatMap(c => patternsOf(dir, c)).join(',')]
  // `--allowEmpty`: with no test, Stryker must say so and not fail. The log level of the repo can
  // hide the lines that `resultOf` reads.
  args.push('--reporters', 'json', '--allowEmpty', '--logLevel', 'info')
  const printed = run(bin, args, { cwd: join(root, dir), timeout: 3_600_000 })
  const result = printed ? resultOf(printed.stdout) : undefined
  if (!result)
    throw new UsageError(
      `Stryker gave no report that skillsaw can read. Run it in ${dir === '.' ? 'the root of the repo' : dir} ` +
        `to see the cause: stryker ${args.map(quoted).join(' ')}`,
    )
  return result
}

/** The code of a place in the source. */
function codeAt(source: string, { start, end }: Mutant['location']): string {
  const lines = source.split('\n').slice(start.line - 1, end.line)
  if (!lines.length) return ''
  lines.push(lines.pop()!.slice(0, end.column - 1))
  lines[0] = lines[0]!.slice(start.column - 1)
  return lines.join('\n')
}

const inLines = (lines: Range[] | null, { start, end }: Mutant['location']) =>
  !lines || lines.some(([a, b]) => start.line >= a && end.line <= b)

/** The changes of a report in the changed lines, with the path of each file from the root. */
function mutantsOf({ dir, changed }: Group, report: Report) {
  return changed.flatMap(({ file, lines }) => {
    const { source = '', mutants = [] } = report[relative(dir, file)] ?? {}
    return mutants.filter(m => inLines(lines, m.location)).map(m => ({ file, source, ...m }))
  })
}

type Made = ReturnType<typeof mutantsOf>[number]

const survivorOf = (m: Made): Survivor => ({
  file: m.file,
  line: m.location.start.line,
  endLine: m.location.end.line,
  tested: m.status === 'Survived',
  mutator: m.mutatorName,
  from: codeAt(m.source, m.location),
  to: m.replacement ?? '',
})

const inOrder = (a: Survivor, b: Survivor) => a.file.localeCompare(b.file) || a.line - b.line

/** The count of each result, and the changes that no test sees. */
function resultsOf(made: Made[]): Pick<Mutation, 'counts' | 'survivors'> {
  const of = (...status: string[]) => made.filter(m => status.includes(m.status))
  return {
    counts: {
      seen: of('Killed', 'Timeout').length,
      survived: of('Survived').length,
      noCoverage: of('NoCoverage').length,
    },
    survivors: of('Survived', 'NoCoverage').map(survivorOf).sort(inOrder),
  }
}

/** The changed files that Stryker can change, and the changed source files that it does not read. */
function productFiles(spec: Spec, files: string[]): { reads: string[]; notRead: string[] } {
  const isSource = (f: string) => !isTest(f) && Boolean(languageOf(spec, f) ?? hasNoTool(spec, f))
  return {
    reads: files.filter(f => READS.test(f) && !isTest(f) && !NO_PRODUCT.test(f)),
    notRead: files.filter(f => isSource(f) && !READS.test(f)),
  }
}

/**
 * Runs Stryker on the changed lines of the product code, in each folder with a Stryker config.
 * `started` gets the number of files before the first run, because a run can take minutes.
 *
 * @throws UsageError when Stryker or its config is absent, or when Stryker gives no report.
 */
export function mutate(
  root: string,
  run: Run,
  opts: { base?: string; started?: (files: number) => void } = {},
): Mutation {
  const spec = loadSpec()
  const quality = qualityConfig(root) as { base?: unknown } | undefined
  const base = resolveBase(root, run, opts.base, configBase(quality))
  const present = changedFiles(root, run, base.sha).filter(f => existsSync(join(root, f)))
  const { reads, notRead } = productFiles(spec, present)
  const { groups, noConfig } = byConfig(root, changedLines(root, run, base.sha, reads))
  const files = groups.flatMap(g => g.changed.map(c => c.file))
  if (files.length) opts.started?.(files.length)

  const made: Made[] = []
  const untested: string[] = []
  for (const group of groups) {
    const result = runStryker(spec, root, run, group)
    if (result === 'no tests') untested.push(...group.changed.map(c => c.file))
    else if (result !== 'no changes') made.push(...mutantsOf(group, result))
  }
  return { schema: 1, base: base.ref, files, ...resultsOf(made), untested, noConfig, notRead }
}

/** The code in one short line. */
function short(code: string): string {
  const line = code.replace(/\s+/g, ' ').trim()
  return line.length > 60 ? `${line.slice(0, 60)}…` : line
}

/** A title with its lines, after an empty line. No lines: nothing. */
const section = (title: string, lines: string[]) => (lines.length ? ['', title, ...lines] : [])

/** The lines of the survivors of one file as text, such as `2-5, 9`. They are in order. */
function rangesText(survivors: Survivor[]): string {
  const ranges: Range[] = []
  for (const { line, endLine } of survivors) {
    const last = ranges.at(-1)
    if (last && line <= last[1] + 1) last[1] = Math.max(last[1], endLine)
    else ranges.push([line, endLine])
  }
  return ranges.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ')
}

/** One line for each file. Each change of a line that no test runs has the same cause. */
const noTestLines = (survivors: Survivor[]) =>
  [...new Set(survivors.map(s => s.file))].map(
    file => `  ${file}: ${rangesText(survivors.filter(s => s.file === file))}`,
  )

const survivorLine = (s: Survivor) => `  ${s.file}:${s.line}  ${short(s.from)} → ${short(s.to)}`

/** The first line: how many changes had a test that failed. */
function firstLine({ base, files, counts, untested }: Mutation): string {
  const open = counts.survived + counts.noCoverage
  const all = open + counts.seen
  const title = `Mutation of the lines that changed against ${base}:`
  if (!files.length) return 'No changed line is code that Stryker can read.'
  if (open) return `${title} ${open} of ${all} change${all > 1 ? 's' : ''} had no test that failed.`
  if (all) return `${title} a test failed for each of the ${all} changes.`
  return untested.length
    ? `${title} no test ran.`
    : `The lines that changed against ${base} have nothing that Stryker can change.`
}

/** The result as text. */
export function mutationLines(m: Mutation): string[] {
  const of = (tested: boolean) => m.survivors.filter(s => s.tested === tested)
  const files = (title: string, names: string[]) =>
    names.length ? ['', `${title}: ${names.join(', ')}`] : []
  return [
    firstLine(m),
    ...section('The tests run these lines, and no test failed:', of(true).map(survivorLine)),
    ...section('No test in the same package runs these lines:', noTestLines(of(false))),
    ...section(
      'No test in the same package reads these files:',
      m.untested.map(f => `  ${f}`),
    ),
    ...files('No Stryker config is above these changed files', m.noConfig),
    ...files('Stryker does not read these changed files', m.notRead),
    ...(m.survivors.length
      ? ['', 'This is advice. Some changes do not matter: read each line before you write a test.']
      : []),
  ]
}
