import { fileOf, pathsOf } from './report'
import type { Mutant, Runner } from './types'

interface Report {
  summary?: { killed: number; timed_out: number }
  survived_mutants?: Record<
    string,
    { line: number; original: string; mutant: string }[] | undefined
  >
}

/** The JSON in the last line of the output. */
function reportOf(stdout: string): Report | undefined {
  try {
    return JSON.parse(stdout.trim().split('\n').at(-1) ?? '') as Report
  } catch {
    return undefined
  }
}

/** Foundry, for Solidity. */
export const forge: Runner = {
  tool: 'forge',
  name: 'forge',
  reads: /\.sol$/,
  isHome: names => names.includes('foundry.toml'),
  setup: 'forge runs in the folder of a foundry.toml',
  start: job => ({ args: ['test', '--mutate', ...pathsOf(job), '--json'] }),
  read(job, { code, stdout }) {
    const { summary, survived_mutants } = (code === 0 && reportOf(stdout)) || {}
    if (!summary || !survived_mutants) return undefined
    const survived = Object.entries(survived_mutants).flatMap(([path, list = []]) => {
      const file = fileOf(job, path)
      if (!file) return []
      return list.map(({ line, original, mutant }): Mutant => ({
        ...{ file, lines: [line, line], status: 'survived', mutator: 'forge' },
        ...{ from: original, to: mutant },
      }))
    })
    const seen = Array.from({ length: summary.killed + summary.timed_out }, (): Mutant => ({
      ...{ file: job.changed[0]!.file, lines: null, status: 'seen', mutator: 'forge' },
      ...{ from: '', to: '' },
    }))
    return {
      mutants: [...survived, ...seen],
      note: 'forge does not give the line of a change that a test saw. So the count has each such change of the full Solidity files.',
    }
  },
}
