// The health gate: the health of each whole package against its minimum. `measure` looks at a
// change. The gate looks at all the code, so CI can refuse a package that goes below its minimum.
import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { UsageError } from '../core/command'
import { qualityConfig } from '../core/config'
import { exemptConfig, tune } from './exempt'
import { gateConfig, type GateConfig } from './gate-config'
import { git } from './git'
import { changeHealth, fnHealth, limitsOf, type Fn, type FnKey } from './health'
import { lizard, type Tune } from './measure-stats'
import { findTool, installHint, realRun, type Run } from './run'
import { testCheck, type TestCheck } from './product'
import { isTest, languageOf, loadSpec, thresholdsFor, type Spec, type Thresholds } from './spec'

export interface WorstFn {
  file: string
  line: number
  name: string
  metric: FnKey
  value: number
  limit: number
  health: number
}
export interface PackageHealth {
  path: string
  /** `null` for a package with no function. Such a package passes. */
  health: number | null
  min: number
  ok: boolean
  /** The functions that cost the package the most points. Empty when the package passes. */
  worst: WorstFn[]
}
export interface GateResult {
  ok: boolean
  margin: number
  packages: PackageHealth[]
  /** The packages that have the name of a test folder, such as `packages/test`. */
  notMeasured: string[]
}

const MANIFEST =
  /(^|\/)(package\.json|pyproject\.toml|setup\.py|[^/]+\.gemspec|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|[^/]+\.csproj)$/
const WORST = 5

/** The folder of each package, `.` for the root. A repo with packages has no root package. */
function packageFolders(tracked: string[]): Set<string> {
  const all = new Set(tracked.filter(f => MANIFEST.test(f)).map(f => posix.dirname(f)))
  if (all.size > 1) all.delete('.')
  return all.size ? all : new Set(['.'])
}

/** The nearest package at or above a file. */
function packageOf(folders: Set<string>, file: string): string | undefined {
  for (let dir = posix.dirname(file); ; dir = posix.dirname(dir)) {
    if (folders.has(dir)) return dir
    if (dir === '.') return undefined
  }
}

const ignored = (cfg: GateConfig, file: string) =>
  cfg.ignore.some(path => file === path || file.startsWith(`${path}/`))

/**
 * True for a test file. A package that the config names is product code, so the name of its folder
 * does not count: `packages/test/src/index.ts` is then not a test.
 */
function isTestOf(cfg: GateConfig, check: TestCheck, folder: string, file: string): boolean {
  return check(file) && (!cfg.packages.has(folder) || isTest(posix.relative(folder, file)))
}

/** Each file of product code, in the list of its package. */
function filesOf(root: string, tracked: string[], folders: Set<string>, cfg: GateConfig) {
  const check = testCheck(root, qualityConfig(root))
  const spec = loadSpec()
  const out = new Map<string, string[]>()
  for (const file of tracked) {
    const folder = packageOf(folders, file)
    if (folder === undefined || !languageOf(spec, file)) continue
    if (isTestOf(cfg, check, folder, file) || ignored(cfg, file) || !existsSync(join(root, file)))
      continue
    out.set(folder, [...(out.get(folder) ?? []), file])
  }
  return out
}

/** The packages whose own folder has the name of a test folder. A folder in a package is its tests. */
function testNamed(folders: Set<string>, cfg: GateConfig): string[] {
  return [...folders]
    .filter(f => isTest(`${f}/x`) && !isTest(`${posix.dirname(f)}/x`))
    .filter(f => !cfg.packages.has(f) && packageOf(folders, f) === undefined)
    .sort()
}

function functionsOf(root: string, run: Run, spec: Spec, files: string[], quality: unknown) {
  const bin = findTool(spec, 'lizard', root, run)
  if (!bin)
    throw new UsageError(
      `lizard is not here, so the gate cannot measure. Install: ${installHint(spec.tools.lizard!, run, root)}`,
    )
  const cfg = exemptConfig(quality)
  const correct: Tune = (file, source, fns) =>
    tune({ file, language: languageOf(spec, file) ?? '', source, fns }, cfg).fns
  const fns = lizard(run, bin, root, files, correct)?.fns
  if (!fns || !Object.values(fns).some(list => list.length))
    throw new UsageError('lizard gave no function, so the gate did not measure the packages')
  return fns
}

interface Scored {
  file: string
  fn: Fn
  t: Thresholds
}

/** The functions that cost the most points: the points below 100, for each code line. */
function worstOf(scored: Scored[]): WorstFn[] {
  return scored
    .map(({ file, fn, t }) => {
      const { health, key, value } = fnHealth(fn, t)
      const limit = limitsOf(fn, t)[key]
      const cost = (100 - health) * Math.max(1, fn.floc)
      return {
        cost,
        row: { file, line: fn.line, name: fn.name, metric: key, value, limit, health },
      }
    })
    .filter(w => w.cost > 0)
    .sort((a, b) => b.cost - a.cost)
    .slice(0, WORST)
    .map(w => w.row)
}

function judge(path: string, scored: Scored[], cfg: GateConfig): PackageHealth {
  const min = cfg.packages.get(path) ?? cfg.min
  const mean = changeHealth(scored)
  // The report and `measure` show a whole number. The gate compares the number that they show.
  const health = mean === undefined ? null : Math.round(mean)
  const ok = health === null || health >= min - cfg.margin
  return { path, health, min, ok, worst: ok ? [] : worstOf(scored) }
}

function checkNames(cfg: GateConfig, folders: Set<string>): void {
  for (const path of cfg.packages.keys())
    if (!folders.has(path))
      throw new UsageError(
        `.skillsaw/config.json: quality.gate.packages: ${path} is not a package of this repo`,
      )
}

/**
 * The health of each package of the repo against its minimum in `quality.gate`.
 *
 * @throws UsageError when the config is not correct, or when there is no measurement: a gate
 * that measures nothing must not pass.
 */
export function gate(root: string, run: Run = realRun): GateResult {
  const spec = loadSpec()
  const quality = qualityConfig(root)
  const cfg = gateConfig(quality)
  const tracked = (git(run, root, 'ls-files', '-z') ?? '').split('\0').filter(Boolean)
  const folders = packageFolders(tracked)
  checkNames(cfg, folders)

  const byPackage = filesOf(root, tracked, folders, cfg)
  const fns = functionsOf(root, run, spec, [...byPackage.values()].flat(), quality)
  const packages = [...byPackage]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, files]) => {
      const scored = files.flatMap(file => {
        const t = thresholdsFor(spec, languageOf(spec, file)!, quality)
        return (fns[file] ?? []).map(fn => ({ file, fn, t }))
      })
      return judge(path, scored, cfg)
    })
  return {
    ok: packages.every(p => p.ok),
    margin: cfg.margin,
    packages,
    notMeasured: testNamed(folders, cfg),
  }
}

const METRIC: Record<FnKey, string> = {
  cc: 'complexity',
  floc: 'code lines',
  param: 'parameters',
  nest: 'nesting',
}

const worstLine = (w: WorstFn) =>
  `  ${w.file}:${w.line} ${w.name}: ${METRIC[w.metric]} ${w.value}, limit ${w.limit} (score ${Math.round(w.health)})`

/** The result as text: one row for each package, then the worst functions of each failure. */
export function gateLines(r: GateResult): string[] {
  const width = Math.max(7, ...r.packages.map(p => p.path.length))
  const row = (path: string, health: string, min: string, state: string) =>
    `${path.padEnd(width)}  ${health.padStart(6)}  ${min.padStart(7)}  ${state}`
  const failed = r.packages.filter(p => !p.ok)
  return [
    row('Package', 'Health', 'Minimum', 'Result'),
    ...r.packages.map(p =>
      row(p.path, String(p.health ?? '-'), String(p.min), p.ok ? 'ok' : 'BELOW'),
    ),
    '',
    ...(r.notMeasured.length
      ? [
          'Not measured, because the folder has the name of a test folder:',
          ...r.notMeasured.map(p => `  ${p}`),
          'To measure one, give its minimum in "quality.gate.packages".',
          '',
        ]
      : []),
    ...failed.flatMap(p => [
      `${p.path}: health ${p.health}, minimum ${p.min}. Its worst functions:`,
      ...p.worst.map(worstLine),
      '',
    ]),
    failed.length
      ? `${failed.length} of ${r.packages.length} packages are below the minimum${r.margin ? ` (margin ${r.margin})` : ''}.`
      : `All ${r.packages.length} packages are at the minimum or above it${r.margin ? ` (margin ${r.margin})` : ''}.`,
  ]
}
