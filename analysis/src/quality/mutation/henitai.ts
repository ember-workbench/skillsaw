import { writeFileSync } from 'node:fs'
import { posix } from 'node:path'
import { textOf } from '../sources'
import { pathsOf, readElements } from './report'
import type { Runner } from './types'

const { dirname, join } = posix

/** henitai, for Ruby. */
export const henitai: Runner = {
  tool: 'henitai',
  name: 'henitai',
  reads: /\.rb$/,
  isHome: names => names.some(n => n === '.henitai.yml' || n === 'Gemfile' || n === 'gems.rb'),
  setup: 'henitai runs in the folder of a Gemfile',
  /**
   * The config of the repo, with the folders of the changed files and a new place for the report.
   * In YAML of Ruby, the last of two equal keys applies. JSON is YAML, so each value is safe.
   */
  start(job) {
    const config = join(job.tmp, 'henitai.yml')
    const own = {
      includes: [...new Set(pathsOf(job).map(dirname))],
      reporters: ['json'],
      reports_dir: job.tmp,
    }
    const lines = Object.entries(own).map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    const repo = textOf(job.root, join(job.dir, '.henitai.yml'))
    writeFileSync(config, `${repo}\n${lines.join('\n')}\n`)
    return {
      args: ['exec', 'henitai', 'run', '--since', job.sha, '--config', config],
      cause: 'bundle exec henitai run',
    }
  },
  /** 0 and 1 are the two sides of the score limit of the repo. 2 is an error. */
  read(job, { code }) {
    if (code > 1) return undefined
    const mutants = readElements(job, join(job.tmp, 'mutation-report.json'))
    return mutants && { mutants }
  },
}
