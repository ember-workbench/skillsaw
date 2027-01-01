import { posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { patternOf, readElements } from './report'
import type { Changed, Runner } from './types'

const CONFIG = /^\.?stryker\.(conf|config)\.(json|js|mjs|cjs)$/

/** The argument for one file. Stryker takes no lines for a path that is a pattern. */
function patternsOf(dir: string, { file, lines }: Changed): string[] {
  const path = posix.relative(dir, file)
  const pattern = patternOf(path)
  return lines && pattern === path ? lines.map(([a, b]) => `${path}:${a}-${b}`) : [pattern]
}

/** Stryker, for TypeScript and JavaScript. */
export const stryker: Runner = {
  tool: 'stryker',
  name: 'Stryker',
  reads: /\.[cm]?[jt]sx?$/,
  isHome: names => names.some(n => CONFIG.test(n)),
  setup:
    'Make a stryker.config.json with your test runner and its package, for example ' +
    '{"testRunner":"vitest","plugins":["@stryker-mutator/vitest-runner"]}',
  start: ({ dir, changed }) => ({
    args: [
      ...['run', '--mutate', changed.flatMap(c => patternsOf(dir, c)).join(',')],
      // `--allowEmpty`: with no test, Stryker must say so and not fail. The log level of the repo
      // can hide the lines that `read` needs.
      ...['--reporters', 'json', '--allowEmpty', '--logLevel', 'info'],
    ],
  }),
  /**
   * Stryker has no argument for the path of the report, and it leaves the report of an earlier run
   * on the disk. It prints the path only after it wrote the report, so that line is the proof. An
   * exit code of 1 for the score limit of the repo is not a failure.
   */
  read(job, { stdout }) {
    const text = stripVTControlCharacters(stdout)
    const url = /Your report can be found at: (file:\S+)/.exec(text)?.[1]
    const mutants = url && readElements(job, fileURLToPath(url))
    if (mutants) return { mutants }
    if (url || !text.includes('No tests were found')) return undefined
    return /Instrumented \d+ source file\(s\) with 0 mutant/.test(text)
      ? { mutants: [] }
      : 'no tests'
  },
}
