// Measures the changed files of a branch. skillsaw has no measuring engine: lizard, the linter
// of each language and a dependency tool give the numbers, and this file joins them.
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { loadConfig } from '../core/config'
import { DEFAULT_EXEMPT, exemptConfig, tune, type ExemptConfig, type Exemption } from './exempt'
import { baseTree, changedFiles, changedRanges, git, resolveBase, treeWarning } from './git'
import { changeHealth, direction, fileHealth, FN_KEYS, fnHealth, limitsOf, type Fn } from './health'
import { importGraph, OWN } from './imports'
import { parseGraph, type Graph } from './parse'
import { realRun, type Run } from './run'
import {
  hasNoTool,
  isTest,
  languageOf,
  loadSpec,
  thresholdsFor,
  type Spec,
  type Thresholds,
} from './spec'
import type { FileResult, FileSide, Measurement, Violation } from './measure-types'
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
import {
  lintLanguage,
  makeEnv,
  toolGroups,
  type Env,
  type LintState,
  type Ranges,
} from './measure-lint'

type Lizard = ReturnType<typeof lizard>
type ScoredFns = { fn: Fn; t: Thresholds }[]

/** The graph with each node under `dir`, the folder where the tool ran. */
const under = (dir: string, deps: Graph['deps']): Graph['deps'] =>
  Object.fromEntries(
    Object.entries(deps).map(([id, to]) => [join(dir, id), to.map(d => join(dir, d))]),
  )

/**
 * The dependency graphs of the languages, joined into one graph for each side. The tool runs in
 * each folder that has its own copy of it, for example the folder of an app in the repo.
 */
function graphs(env: Env, langs: string[], files: string[], baseDir: string | undefined) {
  const out = {
    head: undefined as Graph | undefined,
    base: undefined as Graph | undefined,
    folders: new Set<string>(),
    /** The languages whose tool is present. */
    found: new Set<string>(),
    /** The languages with a graph of the head. */
    measured: new Set<string>(),
  }
  for (const lang of langs) {
    const c = env.spec.languages[lang]!.coupling
    if (!c) continue
    if (c.tool === OWN) {
      // skillsaw reads the imports of the full project: the importers of a file can be in any folder.
      out.found.add(lang)
      out.measured.add(lang)
      out.head = { byFolder: false, deps: { ...out.head?.deps, ...importGraph(env.root).deps } }
      if (baseDir)
        out.base = { byFolder: false, deps: { ...out.base?.deps, ...importGraph(baseDir).deps } }
      continue
    }
    const mine = files.filter(f => languageOf(env.spec, f) === lang)
    for (const { dir, bin } of toolGroups(env, c.tool, mine)) {
      if (!bin) continue
      out.found.add(lang)
      for (const [key, side] of [
        ['head', env.root],
        ['base', baseDir],
      ] as const) {
        const cwd = side && join(side, dir)
        const r = cwd && existsSync(cwd) && env.run(bin, c.args, { cwd })
        const graph = r && parseGraph(c.format, r.stdout, cwd)
        if (!graph) continue
        out[key] = { byFolder: false, deps: { ...out[key]?.deps, ...under(dir, graph.deps) } }
        if (key === 'head') out.measured.add(lang)
        if (graph.byFolder) out.folders.add(lang)
      }
    }
  }
  return out
}

/** The state of every function and file that the file steps read and write. */
interface Body {
  env: Env
  thresholds: Record<string, Thresholds>
  inBase: (f: string) => boolean
  nodeOf: (f: string) => string
  head: Lizard
  old: Lizard
  g: ReturnType<typeof graphs>
  st: LintState
  /** Each function of the changed product files, on each side: the two populations of the score. */
  scored: { base: ScoredFns; head: ScoredFns }
  deductions: Measurement['deductions']
  violations: Violation[]
}

function growthViolations(path: string, fn: Fn, baseFns: Fn[], all: Thresholds): Violation[] {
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
): Violation[] {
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

function couplingViolations(
  path: string,
  before: FileSide | null,
  after: FileSide,
  t: Thresholds,
): Violation[] {
  const rise =
    after.instability !== null && before?.instability != null
      ? round2(after.instability - before.instability)
      : 0
  if (rise <= t.coupDelta || (after.ca ?? 0) < t.coupImporters) return []
  return [
    {
      id: 'CQ-COUP',
      file: path,
      line: null,
      measured: `instability +${rise} > +${t.coupDelta}`,
      detail: `${after.ca} modules import this module, and its instability went from ${before!.instability} to ${after.instability}.`,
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
): Violation[] {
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
    ...couplingViolations(path, sides.before, sides.after, t),
  ]
}

function measureFile(b: Body, path: string): FileResult {
  const language = languageOf(b.env.spec, path)!
  const t = b.thresholds[language]!
  const test = isTest(path)
  const node = b.nodeOf(path)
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

function missCoupling(env: Env, langs: string[], found: Set<string>) {
  for (const lang of langs) {
    const c = env.spec.languages[lang]!.coupling
    if (c) (found.has(lang) ? env.unreadable : env.miss)(lang, c.tool, ['CQ-COUP'])
  }
}

function measureBody(env: Env, input: Input) {
  const { files, langs, baseDir } = input
  const inBase = (f: string) => baseDir !== undefined && existsSync(join(baseDir, f))
  const liz = env.tool('lizard')
  const cfg = input.exempt ?? DEFAULT_EXEMPT
  const exemptions: Exemption[] = []
  const head =
    liz && files.length
      ? lizard(env.run, liz, env.root, files, tuner(env, cfg, exemptions))
      : undefined
  const old =
    liz && baseDir
      ? lizard(env.run, liz, baseDir, files.filter(inBase), tuner(env, cfg))
      : undefined
  if (!head) missLizard(env, langs, liz)

  // The linter of each language, at the head only: the ratchet looks at changed lines.
  const ranges: Ranges = new Map(
    files.map(f => [
      f,
      inBase(f) ? changedRanges(env.root, env.run, input.baseSha, f) : { base: [], head: null },
    ]),
  )
  const st: LintState = { lint: new Map(), violations: [], ranges }
  for (const lang of langs) lintLanguage(env, lang, files, st)

  const g = graphs(env, langs, files, baseDir)
  missCoupling(
    env,
    langs.filter(l => !g.measured.has(l)),
    g.found,
  )
  const nodeOf = (f: string) => (g.folders.has(languageOf(env.spec, f)!) ? dirname(f) : f)
  const body: Body = {
    env,
    thresholds: input.thresholds,
    inBase,
    nodeOf,
    head,
    old,
    g,
    st,
    scored: { base: [], head: [] },
    deductions: [],
    violations: [],
  }
  const results = files.map(path => measureFile(body, path))
  return { body, results, exemptions }
}

/**
 * Measures the files that changed against the base, and the same files at the base.
 * A tool that is absent gives "not measured" for its metrics, never an error.
 *
 * @throws UsageError when the base is not a git ref, or when no base is found.
 */
export function measure(root: string, opts: { base?: string; run?: Run } = {}): Measurement {
  const run = opts.run ?? realRun
  const spec = loadSpec()
  const quality = loadConfig(root).raw.quality as { base?: unknown } | undefined
  const base = resolveBase(
    root,
    run,
    opts.base,
    typeof quality?.base === 'string' ? quality.base : undefined,
  )
  const all = changedFiles(root, run, base.sha).filter(f => existsSync(join(root, f)))
  const files = all.filter(f => languageOf(spec, f))
  const langs = [...new Set(files.map(f => languageOf(spec, f)!))]
  const thresholds = Object.fromEntries(langs.map(l => [l, thresholdsFor(spec, l, quality)]))
  const env = makeEnv(spec, root, run)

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
    env.warnings.push(...treeWarning(root, all, changedFiles(root, run, base.sha)))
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

function assemble(j: Joined): Measurement {
  const { run, root, base, spec, all, env, thresholds, body } = j
  const before = changeHealth(body.scored.base)
  const after = changeHealth(body.scored.head)
  // A file that went away while the tools ran has no correct numbers.
  const here = (f: string) => existsSync(join(root, f))
  const files = j.results.filter(r => here(r.path))
  const shown = new Set(files.map(r => body.nodeOf(r.path)))
  return {
    schema: 1,
    branch: git(run, root, 'rev-parse', '--abbrev-ref', 'HEAD')?.trim() || 'HEAD',
    base: base.ref,
    baseSha: base.sha.slice(0, 9),
    head: git(run, root, 'rev-parse', '--short=9', 'HEAD')?.trim() ?? '',
    score: {
      before: whole(before),
      after: whole(after),
      delta:
        before === undefined || after === undefined ? null : Math.round(after) - Math.round(before),
      direction: direction(before, after),
    },
    files,
    overall: {
      base: files.some(r => r.base)
        ? overallSide(files.flatMap(r => (r.base ? [r.base] : [])))
        : null,
      head: overallSide(files.map(r => r.head)),
    },
    violations: body.violations.filter(v => here(v.file)),
    deductions: body.deductions.sort((a, b) => a.health - b.health).slice(0, 5),
    exemptions: j.exemptions.filter(x => here(x.file)),
    notMeasured: env.notMeasured,
    warnings: env.warnings,
    skipped: all.filter(f => !languageOf(spec, f)),
    noTool: all.filter(f => hasNoTool(spec, f)),
    coupling: body.g.head ? couplingOf(body.g.head, body.g.base, shown) : null,
    thresholds,
  }
}
