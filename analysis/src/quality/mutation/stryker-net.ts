import { readdirSync } from 'node:fs'
import { posix } from 'node:path'
import { pathsOf, patternOf, readElements } from './report'
import type { Runner } from './types'

const CONFIG = /^stryker-config\.(json|ya?ml)$/
const SOLUTION = /\.slnx?$/

/** Stryker.NET, for C#. */
export const strykerNet: Runner = {
  tool: 'stryker-net',
  name: 'Stryker.NET',
  reads: /\.cs$/,
  isHome: names => names.some(n => CONFIG.test(n) || SOLUTION.test(n)),
  setup: 'Stryker.NET runs in the folder of a solution or of a stryker-config.json',
  start(job) {
    const names = readdirSync(posix.join(job.root, job.dir))
    // The config names the project. With no config, Stryker.NET finds the tests from the solution.
    const solution = names.some(n => CONFIG.test(n)) ? undefined : names.find(n => SOLUTION.test(n))
    const args = [
      'stryker',
      ...(solution ? ['-s', solution] : []),
      ...pathsOf(job).flatMap(p => ['-m', `**/${patternOf(p)}`]),
      ...['-r', 'json', '--skip-version-check'],
    ]
    return {
      args: [...args, '-O', job.tmp],
      cause: `dotnet stryker${solution ? ` -s ${solution}` : ''}`,
    }
  },
  /** The exit code is 1 below the score limit of the repo. With no report, the run failed. */
  read(job) {
    const mutants = readElements(job, posix.join(job.tmp, 'reports/mutation-report.json'))
    return mutants && { mutants }
  },
}
