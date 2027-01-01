import { posix } from 'node:path'
import { textOf } from '../sources'
import { codeAt, fileOf, jsonOf, pathsOf, patternOf, type Span } from './report'
import type { Mutant, Runner } from './types'

interface Outcome {
  summary: string
  scenario:
    'Baseline' | { Mutant: { file: string; genre: string; span: Span; replacement: string } }
}

const STATUS: Record<string, Mutant['status']> = {
  CaughtMutant: 'seen',
  Timeout: 'seen',
  MissedMutant: 'survived',
}

/** cargo-mutants, for Rust. It does not tell a line that no test runs from one that no test checks. */
export const cargoMutants: Runner = {
  tool: 'cargo-mutants',
  name: 'cargo-mutants',
  reads: /\.rs$/,
  isHome: names => names.includes('Cargo.toml'),
  setup: 'cargo-mutants runs in the folder of a Cargo.toml',
  start(job) {
    // The tool reads a path from the root of the workspace, which can be above this folder.
    const files = pathsOf(job).flatMap(p => ['-f', `**/${patternOf(p)}`])
    return {
      args: ['mutants', ...files, '-o', job.tmp],
      cause: ['cargo mutants', ...files.map(f => (f === '-f' ? f : `'${f}'`))].join(' '),
    }
  },
  /** 0: each change was seen. 2: one was not. 3: the tests did not end for one. */
  read(job, { code }) {
    if (![0, 2, 3].includes(code)) return undefined
    const out = posix.join(job.tmp, 'mutants.out')
    const report = jsonOf(posix.join(out, 'outcomes.json')) as { outcomes?: Outcome[] } | undefined
    if (!report?.outcomes) {
      const all = jsonOf(posix.join(out, 'mutants.json'))
      return Array.isArray(all) && !all.length ? { mutants: [] } : undefined
    }
    const mutants = report.outcomes.flatMap(({ summary, scenario }): Mutant[] => {
      if (scenario === 'Baseline') return []
      const { genre, span, replacement, ...m } = scenario.Mutant
      const file = fileOf(job, m.file)
      if (!file) return []
      const from = codeAt(textOf(job.root, file), span)
      const status = STATUS[summary] ?? 'other'
      const lines: [number, number] = [span.start.line, span.end.line]
      return [{ file, lines, status, mutator: genre, from, to: replacement }]
    })
    return { mutants }
  },
}
