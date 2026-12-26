// Advisory hints on the lines that an agent just changed. This never blocks: each error gives
// no hint, and the command always exits 0.
import { existsSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { loadConfig } from '../core/config'
import { exemptConfig, tune } from './exempt'
import { changedRanges, type Range } from './git'
import { FN_KEYS, limitsOf } from './health'
import { mergeHits, metricOf } from './measure-lint'
import { lizard as measureFns, type Tune } from './measure-stats'
import { parseLint, type Hit } from './parse'
import { findTool, toolHome, type Run } from './run'
import { isTest, languageOf, loadSpec, thresholdsFor, type Linter, type Thresholds } from './spec'

const ID = { cc: 'CQ-CC', floc: 'CQ-FLOC', param: 'CQ-PARAM', nest: 'CQ-NEST' } as const
const LABEL = { cc: 'CC', floc: 'code lines', param: 'parameters', nest: 'nesting' } as const
// A hook has about 30 seconds. Two git calls, lizard and one linter stay under that.
const TIMEOUT = 10_000

/** The changed lines of a file since HEAD. `null`: git does not track the file, so each line is new. */
function changedSinceHead(root: string, run: Run, file: string): Range[] | null {
  const tracked = run(
    'git',
    ['-C', root, 'ls-files', '--error-unmatch', '--', `:(literal)${file}`],
    { timeout: TIMEOUT },
  )
  return tracked?.code === 0 ? changedRanges(root, run, 'HEAD', file).head : null
}

type Touched = (first: number, last: number) => boolean

function ignoredByGit(root: string, file: string, run: Run): boolean {
  return (
    run('git', ['-C', root, 'check-ignore', '-q', '--', file], { timeout: TIMEOUT })?.code === 0
  )
}

/** The file to hint on, with the repo and the runner. */
interface Target {
  root: string
  file: string
  run: Run
}

function lizardHints({ root, file, run }: Target, t: Thresholds, touched: Touched): string[] {
  const lizard = findTool(loadSpec(), 'lizard', root, run)
  const quick: Run = (cmd, args, opts) => run(cmd, args, { ...opts, timeout: TIMEOUT })
  const cfg = exemptConfig(loadConfig(root).raw.quality)
  const language = languageOf(loadSpec(), file)!
  const corrected: Tune = (path, source, fns) =>
    tune({ file: path, language, source, fns }, cfg).fns
  const fns =
    (lizard ? measureFns(quick, lizard, root, [file], corrected)?.fns[file] : undefined) ?? []
  return fns
    .filter(fn => touched(fn.line, fn.end))
    .flatMap(fn => {
      const limits = limitsOf(fn, t)
      return FN_KEYS.filter(key => fn[key] > limits[key] && !fn.exempt?.includes(key)).map(
        key =>
          `${file}:${fn.line} ${ID[key]} ${fn.name}: ${LABEL[key]} ${fn[key]} > ${limits[key]}`,
      )
    })
}

/** The findings of a linter in one file, with paths from the repo root. */
function linterHits({ root, file, run }: Target, l: Linter): Hit[] {
  const spec = loadSpec()
  // The linter of the folder of an app, else the linter of the repo root.
  const home = toolHome(spec, l.tool, root, file) ?? {
    dir: '.',
    bin: findTool(spec, l.tool, root, run),
  }
  if (!home.bin) return []
  const cwd = join(root, home.dir)
  const args = [...l.args, relative(cwd, join(root, file))]
  const linted = run(home.bin, args, { cwd, timeout: TIMEOUT })
  const hits = (linted ? parseLint(l.format, linted.stdout, cwd) : undefined) ?? []
  return mergeHits(hits.map(x => ({ ...x, file: join(home.dir, x.file) })))
}

function linterHints(target: Target, l: Linter, touched: Touched): string[] {
  const { file } = target
  return linterHits(target, l).flatMap(h => {
    const id = metricOf(l, h.rule)
    const counts = id && !h.fatal && h.file === file && touched(h.line, h.end)
    return counts ? [`${file}:${h.line} ${id} ${h.rule} ${h.message}`] : []
  })
}

function lintHints(target: Target, lang: string, touched: Touched): string[] {
  // A linter that reads the full project is too slow for a hint after each edit.
  return loadSpec()
    .languages[lang]!.linters.filter(l => l.scope === 'files')
    .flatMap(l => linterHints(target, l, touched))
}

function fileHints(root: string, file: string, run: Run): string[] {
  const spec = loadSpec()
  const lang = languageOf(spec, file)
  if (!lang || isTest(file) || !existsSync(join(root, file))) return []
  if (ignoredByGit(root, file, run)) return []
  const ranges = changedSinceHead(root, run, file)
  const touched: Touched = (first, last) =>
    ranges === null || ranges.some(([a, b]) => first <= b && a <= last)
  const t = thresholdsFor(spec, lang, loadConfig(root).raw.quality)
  const target = { root, file, run }
  return [...lizardHints(target, t, touched), ...lintHints(target, lang, touched)]
}

/**
 * The hints for the files that the agent just edited, as text. An empty string: no hint.
 * A file outside the repo, a test file and a language that skillsaw does not know give no hint.
 */
export function hints(root: string, files: string[], run: Run): string {
  const lines = files.flatMap(given => {
    try {
      const file = relative(root, isAbsolute(given) ? given : resolve(root, given))
        .split(sep)
        .join('/')
      return file === '' || file.startsWith('..') || isAbsolute(file)
        ? []
        : fileHints(root, file, run)
    } catch {
      return [] // advice only: a failure gives no hint
    }
  })
  if (!lines.length) return ''
  return [
    'Structure hints (advisory) for the code that you just changed:',
    ...lines,
    'Make the code simpler if it then reads better: extract a function, return early, flatten a branch.',
    'If the complexity is part of the problem, keep the code and say why in the hand-off.',
  ].join('\n')
}

/**
 * The answer to a Claude Code PostToolUse event: the JSON with `additionalContext`, or an empty
 * string when there is no hint or the event is not readable.
 */
export function hookOutput(event: string, root: string, run: Run): string {
  try {
    const path = (JSON.parse(event) as { tool_input?: { file_path?: unknown } }).tool_input
      ?.file_path
    const context = typeof path === 'string' ? hints(root, [path], run) : ''
    return context
      ? JSON.stringify({
          hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: context },
        })
      : ''
  } catch {
    return ''
  }
}
