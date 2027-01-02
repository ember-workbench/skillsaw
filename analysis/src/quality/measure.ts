// Measures the changed files of a branch. skillsaw has no measuring engine: lizard, the linter
// of each language and a dependency tool give the numbers, and this file joins them.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { qualityConfig } from '../core/config'
import { DEFAULT_EXEMPT, exemptConfig, tune, type ExemptConfig, type Exemption } from './exempt'
import { baseTree, changedFiles, changedRanges, git, resolveBase, treeWarning } from './git'
import { changeHealth, direction, fileHealth, FN_KEYS, fnHealth, limitsOf, type Fn } from './health'
import { graphs, nodeOf, type Graphs } from './graphs'
import { testCheck } from './product'
import { realRun, toolVersion, type Run } from './run'
import { hasNoTool, languageOf, loadSpec, thresholdsFor, type Spec, type Thresholds } from './spec'
import type { Broken, FileResult, FileSide, Measurement } from './measure-types'
import { fixOf, legendOf } from './legend'
import {
  KEY_ID,
  KEY_LABEL,
  lizard,
  LIZARD_METRICS,
  max,
  overallSide,
  round2,
  side,
  stats,
  touches,
  whole,
} from './measure-stats'
import { couplingOf } from './measure-coupling'
import { lintLanguage, makeEnv, type Env, type LintState, type Ranges } from './measure-lint'

type Lizard = ReturnType<typeof lizard>
type ScoredFns = { fn: Fn; t: Thresholds }[]

/** The state of every function and file that the file steps read and write. */
interface Body {
  env: Env
  thresholds: Record<string, Thresholds>
  inBase: (f: string) => boolean
  head: Lizard
  old: Lizard
  g: Graphs
  /** The nodes with a coupling check: a node can have more than one changed file. */
  checked: Set<string>
  st: LintState
  /** Each function of the changed product files, on each side: the two populations of the score. */
  scored: { base: ScoredFns; head: ScoredFns }
  deductions: Measurement['deductions']
  violations: Broken[]
}

function growthViolations(path: string, fn: Fn, baseFns: Fn[], all: Thresholds): Broken[] {
  const t = limitsOf(fn, all)
  return FN_KEYS.flatMap(key => {
    const was = max(baseFns.filter(b => b.name === fn.name).map(b => b[key]))
    if (fn.exempt?.includes(key) || fn[key] <= t[key] || fn[key] <= was) return []
    return [
      {
        id: KEY_ID[key],
        file: path,
        line: fn.line,
        name: fn.name,
        ...(fn.template ? { template: true as const } : {}),
        measured: `${KEY_LABEL[key]} ${fn[key]} > ${t[key]}`,
        detail: `\`${fn.name}\` has ${KEY_LABEL[key]} ${fn[key]}${was ? `, up from ${was}` : ''}. The limit is ${t[key]}.`,
      },
    ]
  })
}

function locViolations(
  path: string,
  before: FileSide | null,
  after: FileSide,
  t: Thresholds,
): Broken[] {
  if (after.loc === null || after.loc <= t.loc || (before?.loc ?? 0) > t.loc) return []
  return [
    {
      id: 'CQ-LOC',
      file: path,
      line: null,
      measured: `${after.loc} code lines > ${t.loc}`,
      detail: `The file grew past ${t.loc} code lines.`,
    },
  ]
}

/** The check of one module. In Go a module is a folder: its changed files give one violation. */
function couplingViolations(b: Body, path: string, t: Thresholds): Broken[] {
  const node = nodeOf(b.env, b.g, path)
  if (b.checked.has(node)) return []
  b.checked.add(node)
  const before = stats(b.g.base, node)
  const after = stats(b.g.head, node)
  if (!before || !after) return []
  const rise = round2(after.instability - before.instability)
  if (rise <= t.coupDelta || after.ca < t.coupImporters) return []
  return [
    {
      id: 'CQ-COUP',
      file: path,
      line: null,
      measured: `instability +${rise} > +${t.coupDelta}`,
      detail: `${after.ca} modules import this module, and its instability went from ${before.instability} to ${after.instability}.`,
    },
  ]
}

/** The deduction of a function that is not at 100, for "Where the points go". */
function deductionOf(path: string, fn: Fn, t: Thresholds): Measurement['deductions'] {
  const worst = fnHealth(fn, t)
  if (worst.health >= 100) return []
  return [
    {
      file: path,
      name: fn.name,
      line: fn.line,
      id: KEY_ID[worst.key],
      value: worst.value,
      limit: limitsOf(fn, t)[worst.key],
      health: Math.round(worst.health),
    },
  ]
}

/**
 * Records the functions and the deductions of a product file. Returns its violations.
 * The score reads each function of the file, so the score at the base does not change with the
 * head. The ratchet reads only the functions that the change touched.
 */
function checkFile(
  b: Body,
  path: string,
  t: Thresholds,
  sides: { before: FileSide | null; after: FileSide },
): Broken[] {
  const r = b.st.ranges.get(path)!
  const headFns = b.head?.fns[path] ?? []
  const baseFns = b.old?.fns[path] ?? []
  b.scored.head.push(...headFns.map(fn => ({ fn, t })))
  b.scored.base.push(...baseFns.map(fn => ({ fn, t })))
  b.deductions.push(...headFns.flatMap(fn => deductionOf(path, fn, t)))
  return [
    ...headFns
      .filter(fn => touches(fn.line, fn.end, r.head))
      .flatMap(fn => growthViolations(path, fn, baseFns, t)),
    ...locViolations(path, sides.before, sides.after, t),
    ...b.st.violations.filter(v => v.file === path),
    ...couplingViolations(b, path, t),
  ]
}

function measureFile(b: Body, path: string): FileResult {
  const language = languageOf(b.env.spec, path)!
  const t = b.thresholds[language]!
  const test = b.env.isTest(path)
  const node = nodeOf(b.env, b.g, path)
  const before = b.inBase(path) ? side(b.old, path, stats(b.g.base, node)) : null
  const after = side(b.head, path, stats(b.g.head, node))
  const fileViolations = test ? [] : checkFile(b, path, t, { before, after })
  b.violations.push(...fileViolations)
  const health = {
    before: fileHealth(b.old?.fns[path], t),
    after: fileHealth(b.head?.fns[path], t),
  }
  return {
    path,
    language,
    test,
    added: before === null,
    direction: direction(before === null ? undefined : health.before, health.after),
    health: { before: before === null ? null : whole(health.before), after: whole(health.after) },
    base: before,
    head: after,
    lint: b.st.lint.get(path) ?? null,
  }
}

/** The files to measure, the base and the thresholds of one measurement. */
interface Input {
  files: string[]
  langs: string[]
  thresholds: Record<string, Thresholds>
  baseSha: string
  baseDir: string | undefined
  exempt?: ExemptConfig
}

/**
 * The corrections of `exempt.ts` for one side. The head side also records each exempt metric
 * and each warning; the base side has the same corrections, so the two scores compare.
 */
function tuner(env: Env, cfg: ExemptConfig, record?: Exemption[]) {
  return (file: string, source: string, fns: Fn[]) => {
    const out = tune({ file, language: languageOf(env.spec, file) ?? '', source, fns }, cfg)
    if (record) {
      record.push(...out.exemptions)
      env.warnings.push(...out.warnings)
    }
    return out.fns
  }
}

function missLizard(env: Env, langs: string[], bin: string | undefined) {
  for (const l of langs) (bin ? env.unreadable : env.miss)(l, 'lizard', LIZARD_METRICS)
}

/** The functions of the files on each side. `undefined` for a side with no numbers. */
function bothSides(env: Env, { files, baseDir, exempt }: Input, inBase: Body['inBase']) {
  const bin = env.tool('lizard')
  const cfg = exempt ?? DEFAULT_EXEMPT
  const exemptions: Exemption[] = []
  if (!bin) return { bin, exemptions, head: undefined, old: undefined }
  if (files.length) env.use('lizard', '.', bin)
  const head = files.length
    ? lizard(env.run, bin, env.root, files, tuner(env, cfg, exemptions))
    : undefined
  const old = baseDir
    ? lizard(env.run, bin, baseDir, files.filter(inBase), tuner(env, cfg))
    : undefined
  return { bin, exemptions, head, old }
}

/** The findings of the linter of each language, at the head only: the ratchet looks at changed lines. */
function lintAll(env: Env, { files, langs, baseSha }: Input, inBase: Body['inBase']): LintState {
  const rangesOf = (f: string) =>
    inBase(f) ? changedRanges(env.root, env.run, baseSha, f) : { base: [], head: null }
  const ranges: Ranges = new Map(files.map(f => [f, rangesOf(f)]))
  const st: LintState = { lint: new Map(), violations: [], ranges }
  for (const lang of langs) lintLanguage(env, lang, files, st)
  return st
}

function measureBody(env: Env, input: Input) {
  const { files, langs, baseDir } = input
  const inBase = (f: string) => baseDir !== undefined && existsSync(join(baseDir, f))
  const { bin, exemptions, head, old } = bothSides(env, input, inBase)
  if (!head) missLizard(env, langs, bin)
  const st = lintAll(env, input, inBase)
  const body: Body = {
    env,
    thresholds: input.thresholds,
    inBase,
    head,
    old,
    g: graphs(env, { files, langs, baseDir }),
    checked: new Set(),
    st,
    scored: { base: [], head: [] },
    deductions: [],
    violations: [],
  }
  const results = files.map(path => measureFile(body, path))
  return { body, results, exemptions }
}

/** `quality.base` of the config, when it is a text. */
export const configBase = (quality: { base?: unknown } | undefined) =>
  typeof quality?.base === 'string' ? quality.base : undefined

/**
 * Measures the files that changed against the base, and the same files at the base.
 * A tool that is absent gives "not measured" for its metrics, never an error.
 *
 * @throws UsageError when the base is not a git ref, or when no base is found.
 */
export function measure(root: string, opts: { base?: string; run?: Run } = {}): Measurement {
  const run = opts.run ?? realRun
  const spec = loadSpec()
  const quality = qualityConfig(root) as { base?: unknown } | undefined
  const base = resolveBase(root, run, opts.base, configBase(quality))
  // A link to a file that is not there is in the diff, but no tool can read it.
  const present = () => changedFiles(root, run, base.sha).filter(f => existsSync(join(root, f)))
  const all = present()
  const files = all.filter(f => languageOf(spec, f))
  const langs = [...new Set(files.map(f => languageOf(spec, f)!))]
  const thresholds = Object.fromEntries(langs.map(l => [l, thresholdsFor(spec, l, quality)]))
  const env = makeEnv(spec, root, run, testCheck(root, quality))

  const tree = baseTree(root, run, base.sha)
  try {
    const measured = measureBody(env, {
      files,
      langs,
      thresholds,
      baseSha: base.sha,
      baseDir: tree.dir,
      exempt: exemptConfig(quality),
    })
    env.warnings.push(...treeWarning(root, all, present()))
    return assemble({ run, root, base, spec, all, env, thresholds, ...measured })
  } finally {
    tree.remove()
  }
}

export type {
  Pair,
  FileSide,
  FileResult,
  Violation,
  CouplingNode,
  Measurement,
  Legend,
  UsedTool,
} from './measure-types'

/** What the last step of a measurement joins: the repo, the base, the files and the measured body. */
interface Joined extends ReturnType<typeof measureBody> {
  run: Run
  root: string
  base: ReturnType<typeof resolveBase>
  spec: Spec
  all: string[]
  env: Env
  thresholds: Record<string, Thresholds>
}

/** The health of the change on each side, and the way that it went. */
function scoreOf(scored: Body['scored']): Measurement['score'] {
  const before = changeHealth(scored.base)
  const after = changeHealth(scored.head)
  const known = before !== undefined && after !== undefined
  return {
    before: whole(before),
    after: whole(after),
    delta: known ? Math.round(after) - Math.round(before) : null,
    direction: direction(before, after),
  }
}

/** The values of all the files together. A change of new files only has no base. */
function overallOf(files: FileResult[]): Measurement['overall'] {
  const base = files.flatMap(r => (r.base ? [r.base] : []))
  return {
    base: base.length ? overallSide(base) : null,
    head: overallSide(files.map(r => r.head)),
  }
}

/** The names of the branch, the base and the head. */
function refsOf({ run, root, base }: Joined) {
  const name = (...args: string[]) => git(run, root, 'rev-parse', ...args, 'HEAD')?.trim()
  return {
    branch: name('--abbrev-ref') || 'HEAD',
    base: base.ref,
    baseSha: base.sha.slice(0, 9),
    head: name('--short=9') ?? '',
  }
}

function assemble(j: Joined): Measurement {
  const { root, spec, all, env, thresholds, body } = j
  const { head, base } = body.g
  const score = scoreOf(body.scored)
  // A file that went away while the tools ran has no correct numbers.
  const here = (f: string) => existsSync(join(root, f))
  const files = j.results.filter(r => here(r.path))
  const shown = new Set(files.map(r => nodeOf(env, body.g, r.path)))
  return {
    schema: 1,
    ...refsOf(j),
    score,
    files,
    overall: overallOf(files),
    violations: body.violations.filter(v => here(v.file)).map(v => ({ ...v, fix: fixOf(spec, v) })),
    deductions: body.deductions.sort((a, b) => a.health - b.health).slice(0, 5),
    exemptions: j.exemptions.filter(x => here(x.file)),
    notMeasured: env.notMeasured,
    warnings: env.warnings,
    skipped: all.filter(f => !languageOf(spec, f)),
    noTool: all.filter(f => hasNoTool(spec, f)),
    coupling: head ? couplingOf(head, base, shown) : null,
    thresholds,
    legend: legendOf(spec, Object.keys(thresholds)),
    tools: env.used.map(({ tool, dir, bin }) => ({
      tool,
      dir,
      version: toolVersion(spec, tool, bin, { cwd: join(root, dir), run: env.run }),
    })),
  }
}
