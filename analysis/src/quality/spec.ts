import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { UsageError } from '../core/command'
import { assetDir } from '../core/paths'

/** The limits of one language. `assets/metrics.json` gives the defaults. */
export interface Thresholds {
  cc: number
  floc: number
  /** The code lines of a `<template>` of a `.gts` or `.gjs` file. */
  tfloc: number
  param: number
  nest: number
  loc: number
  coupDelta: number
  coupImporters: number
}

export interface Metric {
  id: string
  /** The key in `Thresholds`, for a metric that lizard measures. */
  key?: keyof Thresholds
  name: string
  /** The limit as text, with `{cc}` for a number from `Thresholds`. */
  threshold: string
  measuredBy: string
  description: string
  fix?: string
}

export interface Tool {
  /** The commands to try, in order. A name with `/` is a path in the repo. */
  bin: string[]
  check: string[]
  /** The exit code of `check` when the tool is present. Default: 0. */
  checkCode?: number
  install: string
  /** The name of the Python package. `installHint` then gives a command for the installer that is present. */
  pip?: string
  url: string
}

export interface Linter {
  tool: string
  /** `files`: the tool gets the changed files. `project`: the tool reads the project. */
  scope: 'files' | 'project'
  /**
   * The file that marks the folder where a `project` tool runs, such as `go.mod`. `nearest`: the
   * first folder above a changed file that has it. `top`: the last one, the root of a workspace.
   */
  home?: { file: string; pick: 'nearest' | 'top' }
  /** Joins the files into one argument with this separator. */
  join?: string
  format: string
  args: string[]
  /** Metric ID to the rule names. A name matches each rule that starts with it. */
  rules: Record<string, string[]>
  /** The command that prints the rules that the config of the repo enables, for one file. */
  config?: { format: string; args: string[] }
  /**
   * The arguments of a hint in a repo with one of these config files. One run then gives the
   * metric rules and the rules of the repo. Absent: `args` gives the rules of the repo too.
   */
  repo?: { files: RepoFile[]; args: string[] }
}

/** A file that shows that a repo uses a tool. With `text`, a regular expression that the file must match. */
export interface RepoFile {
  file: string
  text?: string
}

/** A different linter with the same rules. A repo needs only one of the two. */
export interface OtherLinter {
  tool: string
  /** The name for a person. */
  name: string
  // shortcut: the text of the config file shows the rules. A config that gets them from a file of
  // its own does not count. Ask the linter for the config of each package when a repo needs that.
  has: RepoFile[]
  config: { format: string; args: string[] }
  /** The text before the name of each rule: `ember/template-` for `ember/template-no-invalid-role`. */
  prefix: string
  install: string
}

/** A linter that a team must have for a language, with the rules of a review guide that it checks. */
export interface Standard {
  tool: string
  ext: string[]
  /** The review guide with the rules. Absent: no guide names a rule of the linter. */
  guide?: string
  rules: string[]
  /** The framework that needs the linter: a file of the repo that names it. */
  when?: RepoFile
  /** A framework with its own entry for the linter. */
  unless?: RepoFile
  /** The files that show that the repo has the linter: its config, or a manifest that names it. */
  has: RepoFile[]
  /** The manifest of a package, such as `package.json`. */
  home: string
  /** True for a linter that `doctor --check` does not demand. */
  optional?: true
  /** The command that prints the enabled rules. `{file}` is a file of the repo, and `{rules}` is `rules`. */
  config?: { format: string; args: string[] }
  /** The package with the rules, when the linter itself does not have them. */
  plugin?: string
  /** The linter to recommend first. A repo that has it does not need `tool`. */
  or?: OtherLinter
  note?: string
  /** The hook runs the linter in a repo with one of these config files. */
  hint?: { files: RepoFile[]; format: string; args: string[] }
}

/** A check that a scanner makes on the full repo. The scanner writes SARIF 2.1.0. */
export interface Check {
  id: string
  name: string
  tool: string
  /** A regular expression: the repo needs the check when the path of a file matches it. */
  files: string
  args: string[]
  description: string
  fix: string
}

export interface Language {
  name: string
  ext: string[]
  thresholds: Partial<Thresholds>
  linters: Linter[]
  /** Why a language has no linter. */
  linterNote?: string
  /** `missing` tells how a file gets into the graph, for a file that is not in it. */
  coupling?: { tool: string; format: string; args: string[]; missing?: string }
  couplingNote?: string
}

export interface Spec {
  defaults: Thresholds
  healthy: number
  metrics: Metric[]
  tools: Record<string, Tool>
  languages: Record<string, Language>
  standard: Standard[]
  checks: Check[]
}

/** Reads `assets/metrics.json`: the one source of the metric IDs, the thresholds and the tools. */
export function loadSpec(): Spec {
  return JSON.parse(readFileSync(join(assetDir(), 'metrics.json'), 'utf8')) as Spec
}

/** The language of a file, from its extension. */
export function languageOf(spec: Spec, path: string): string | undefined {
  const ext = extname(path).toLowerCase()
  return Object.keys(spec.languages).find(id => spec.languages[id]!.ext.includes(ext))
}

// A broad list: a changed file with one of these extensions is source code. A language of
// `metrics.json` measures some of them. The others show as "not measured".
const CODE_EXT = new Set(
  (
    '.ts .tsx .mts .cts .js .jsx .mjs .cjs .gts .gjs .vue .svelte .astro .py .rb .erb .go .java .kt .kts ' +
    '.cs .fs .vb .rs .swift .m .mm .c .h .cc .cpp .hpp .php .scala .groovy .ex .exs .erl .dart .lua ' +
    '.sh .bash .zsh .pl .r .jl .hs .clj .cljs .elm .zig .nim .sql .sol .vy .cairo .move'
  ).split(' '),
)

/** True for a source file that no language of the spec measures, for example `.svelte` or `.vue`. */
export function hasNoTool(spec: Spec, path: string): boolean {
  return CODE_EXT.has(extname(path).toLowerCase()) && !languageOf(spec, path)
}

const TEST =
  /(^|\/)(tests?|specs?|__tests__|cypress|e2e)\/|(^|\/)test_[^/]*$|[._-](test|spec)\.[^/.]+$|_test\.[^/.]+$|Tests?\.(java|kt|cs)$|\.t\.sol$/

/** True for a test file. A test file is measured, but it is not in the score and breaks no limit. */
export function isTest(path: string): boolean {
  return TEST.test(path)
}

function putThreshold(
  spec: Spec,
  out: Thresholds,
  [key, value]: [string, unknown],
  where: string,
): void {
  if (!Object.hasOwn(spec.defaults, key)) {
    throw new UsageError(
      `.skillsaw/config.json: ${where}${key} is not a threshold. Use: ${Object.keys(spec.defaults).join(', ')}`,
    )
  }
  if (typeof value !== 'number' || !(value > 0)) {
    throw new UsageError(`.skillsaw/config.json: ${where}${key} must be a number more than 0`)
  }
  out[key as keyof Thresholds] = value
}

/**
 * The thresholds of a language: the defaults, then the values of the language, then the values of
 * the team. `quality` is the `quality` section of `.skillsaw/config.json`. In its `thresholds`, a
 * number applies to all languages, and an object with the name of a language applies to that one.
 */
export function thresholdsFor(spec: Spec, language: string, quality: unknown): Thresholds {
  const out = { ...spec.defaults, ...spec.languages[language]?.thresholds }
  const team = ((quality ?? {}) as { thresholds?: Record<string, unknown> }).thresholds ?? {}
  const entries = Object.entries(team)
  for (const entry of entries.filter(([, value]) => isScalar(value)))
    putThreshold(spec, out, entry, 'quality.thresholds.')
  for (const [key, value] of entries.filter(([, v]) => !isScalar(v))) {
    if (!Object.hasOwn(spec.languages, key))
      throw new UsageError(`.skillsaw/config.json: quality.thresholds.${key} is not a language`)
    if (key === language) putLanguageThresholds(spec, out, key, value as object)
  }
  return out
}

const isScalar = (v: unknown) => typeof v !== 'object' || v === null

function putLanguageThresholds(
  spec: Spec,
  out: Thresholds,
  language: string,
  values: object,
): void {
  for (const entry of Object.entries(values))
    putThreshold(spec, out, entry, `quality.thresholds.${language}.`)
}

/** The standard linters that read a file, from its extension. */
export function standardFor(spec: Spec, path: string): Standard[] {
  const ext = extname(path).toLowerCase()
  return spec.standard.filter(s => s.ext.includes(ext))
}

/** True when the folder `dir` has one of the files, with its text. */
export function hasFile(root: string, dir: string, files: RepoFile[]): boolean {
  return files.some(({ file, text }) => {
    const path = join(root, dir, file)
    if (!existsSync(path)) return false
    return text === undefined || new RegExp(text, 'm').test(readFileSync(path, 'utf8'))
  })
}

/** Fills `{cc}` and the other names in a threshold text. */
export function metricText(text: string, values: Record<string, number>): string {
  return text.replace(/\{(\w+)\}/g, (all, key: string) => String(values[key] ?? all))
}
