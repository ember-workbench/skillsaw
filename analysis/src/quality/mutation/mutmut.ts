import { posix } from 'node:path'
import { textOf } from '../sources'
import { codeAt, jsonOf } from './report'
import type { Job, Mutant, Runner } from './types'

const { join, relative } = posix

interface Meta {
  exit_code_by_key: Record<string, number | null>
  /** The first line, its column from 0, the last line and its column. */
  source_span_by_key: Record<string, [number, number, number, number]>
}

/** What the exit code of the tests means. mutmut itself has the same list. */
function statusOf(code: number | null): Mutant['status'] {
  if (code === 0) return 'survived'
  if (code === 5 || code === 33) return 'noCoverage'
  return [1, 3, 24, 36, 152, 255, -24].includes(code ?? 0) ? 'seen' : 'other'
}

/** The names that the module of a file can have. The first folders can be a source folder. */
function modulesOf(path: string): string[] {
  const parts = path
    .replace(/\.py$/, '')
    .split('/')
    .filter((p, i, all) => p !== '__init__' || i < all.length - 1)
  return parts.map((_, i) => `${parts.slice(i).join('.')}.x*`)
}

/** The lines that mutmut takes away and puts in, from its diff. */
function diffOf(job: Job, bin: string, key: string): { from: string; to: string } | undefined {
  const shown = job.run(bin, ['show', key], { cwd: join(job.root, job.dir), timeout: 60_000 })
  if (shown?.code !== 0) return undefined
  const lines = (sign: string) =>
    shown.stdout
      .split('\n')
      .filter(l => l.startsWith(sign) && !l.startsWith(sign.repeat(3)))
      .map(l => l.slice(1))
      .join('\n')
  return { from: lines('-'), to: lines('+') }
}

/** The changes in one file. */
function mutantsOf(job: Job, bin: string, file: string, meta: Meta): Mutant[] {
  const source = textOf(job.root, file)
  return Object.entries(meta.exit_code_by_key).flatMap(([key, exit]): Mutant[] => {
    const at = meta.source_span_by_key[key]
    if (!at) return []
    const [line, column, endLine, endColumn] = at
    const status = statusOf(exit)
    const from = codeAt(source, {
      start: { line, column: column + 1 },
      end: { line: endLine, column: endColumn + 1 },
    })
    const shown = status === 'survived' ? diffOf(job, bin, key) : undefined
    return [
      { file, lines: [line, endLine], status, mutator: 'mutmut', ...(shown ?? { from, to: '' }) },
    ]
  })
}

/** mutmut, for Python. */
export const mutmut: Runner = {
  tool: 'mutmut',
  name: 'mutmut',
  reads: /\.py$/,
  isHome: names => ['pyproject.toml', 'setup.cfg', 'setup.py'].some(n => names.includes(n)),
  setup: 'mutmut runs in the folder of a pyproject.toml or a setup.cfg',
  start: ({ dir, changed }) => ({
    args: ['run', ...new Set(changed.flatMap(c => modulesOf(relative(dir, c.file))))],
  }),
  /**
   * mutmut keeps its results in `mutants/`, and runs each change that the arguments name again. It
   * fails when they name no change: then a file with no change to make has an empty result.
   */
  read(job, { code }, bin) {
    const metaOf = (file: string) => {
      const name = `${relative(job.dir, file)}.meta`
      const meta = jsonOf(join(job.root, job.dir, 'mutants', name)) as Meta | undefined
      return meta?.source_span_by_key && meta
    }
    const files = job.changed.map(({ file }) => ({ file, meta: metaOf(file) }))
    const isEmpty = (meta: Meta | undefined) =>
      meta !== undefined && !Object.keys(meta.exit_code_by_key).length
    if (code !== 0 && !files.every(f => isEmpty(f.meta))) return undefined
    return {
      mutants: files.flatMap(f => (f.meta ? mutantsOf(job, bin, f.file, f.meta) : [])),
      notRead: files.filter(f => !f.meta).map(f => f.file),
    }
  },
}
