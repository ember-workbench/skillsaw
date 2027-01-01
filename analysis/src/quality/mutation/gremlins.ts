import { posix } from 'node:path'
import { fileOf, jsonOf } from './report'
import type { Mutant, Runner } from './types'

interface Gremlin {
  type: string
  status: string
  line: number
  end_line?: number
  /** The full line, before and after. Absent for a line that no test runs. */
  original?: string
  mutated?: string
}
interface Report {
  files?: { file_name: string; mutations: Gremlin[] }[] | null
}

const STATUS: Record<string, Mutant['status']> = {
  KILLED: 'seen',
  'TIMED OUT': 'seen',
  LIVED: 'survived',
  'NOT COVERED': 'noCoverage',
}

/** gremlins, for Go. */
export const gremlins: Runner = {
  tool: 'gremlins',
  name: 'gremlins',
  reads: /\.go$/,
  isHome: names => names.includes('go.mod'),
  setup: 'gremlins runs in the folder of a go.mod',
  start: ({ sha, tmp }) => ({
    args: ['unleash', '--diff', sha, '-o', posix.join(tmp, 'report.json')],
    cause: `gremlins unleash --diff ${sha}`,
  }),
  /** The exit code is 1 below the score limit of the repo. With no report, the run failed. */
  read(job) {
    const report = jsonOf(posix.join(job.tmp, 'report.json')) as Report | undefined
    if (!report) return undefined
    const mutants = (report.files ?? []).flatMap(({ file_name, mutations }) => {
      const file = fileOf(job, file_name)
      if (!file) return []
      return mutations.map((m): Mutant => ({
        file,
        lines: [m.line, m.end_line ?? m.line],
        status: STATUS[m.status] ?? 'other',
        mutator: m.type,
        from: m.original ?? '',
        to: m.mutated ?? '',
      }))
    })
    return { mutants }
  },
}
