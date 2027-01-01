import { mkdirSync, readdirSync, symlinkSync } from 'node:fs'
import { posix } from 'node:path'
import { foldersAbove, textOf } from '../sources'
import { codeAt, jsonOf } from './report'
import type { Job, Mutant, Result, Runner } from './types'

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

/** One copy of mutmut: its command, and the absolute path of the folder where it runs. */
interface Place {
  bin: string
  cwd: string
}

/** The lines that mutmut takes away and puts in, from its diff. */
function diffOf(job: Job, { bin, cwd }: Place, key: string) {
  const shown = job.run(bin, ['show', key], { cwd, timeout: 60_000 })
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
function mutantsOf(job: Job, place: Place, file: string, meta: Meta): Mutant[] {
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
    const shown = status === 'survived' ? diffOf(job, place, key) : undefined
    return [
      { file, lines: [line, endLine], status, mutator: 'mutmut', ...(shown ?? { from, to: '' }) },
    ]
  })
}

/**
 * mutmut keeps its results in `mutants/`, and runs each change that the arguments name again. It
 * fails when they name no change: then a file with no change to make has an empty result.
 */
function resultOf(job: Job, place: Place, code: number): Result | undefined {
  const metaOf = (file: string) => {
    const meta = jsonOf(join(place.cwd, 'mutants', `${relative(job.dir, file)}.meta`))
    return (meta as Meta | undefined)?.source_span_by_key && (meta as Meta)
  }
  const files = job.changed.map(({ file }) => ({ file, meta: metaOf(file) }))
  const isEmpty = (meta: Meta | undefined) =>
    meta !== undefined && !Object.keys(meta.exit_code_by_key).length
  if (code !== 0 && !files.every(f => isEmpty(f.meta))) return undefined
  return {
    mutants: files.flatMap(f => (f.meta ? mutantsOf(job, place, f.file, f.meta) : [])),
    notRead: files.filter(f => !f.meta).map(f => f.file),
  }
}

/** Makes the folder `to` with a link to each entry of `from`, but not to the entry `except`. */
function linkAll(from: string, to: string, except: string): void {
  mkdirSync(to, { recursive: true })
  for (const name of readdirSync(from).filter(n => n !== except))
    symlinkSync(join(from, name), join(to, name))
}

/**
 * A folder where a test of mutmut finds the files of the repo. mutmut runs the tests in `mutants/`,
 * one folder below the project, so `../../spec` of a test is a different folder there. Here,
 * `mutants` is a link to the place of the project in a copy of the folder tree. The copy has
 * links, and it is in the temporary folder, so a run that stops leaves nothing in the repo.
 */
function treeFor({ root, dir, tmp }: Job): string {
  const tree = join(tmp, 'tree')
  const cwd = join(tmp, 'project', dir)
  for (const above of foldersAbove(dir)) {
    const child = relative(above, dir).split('/')[0]!
    linkAll(join(root, above), join(tree, above), child)
  }
  mkdirSync(join(tree, dir), { recursive: true })
  linkAll(join(root, dir), cwd, 'mutants')
  symlinkSync(join(tree, dir), join(cwd, 'mutants'))
  return cwd
}

const argsOf = ({ dir, changed }: Job) => [
  'run',
  ...new Set(changed.flatMap(c => modulesOf(relative(dir, c.file)))),
]

/** mutmut, for Python. */
export const mutmut: Runner = {
  tool: 'mutmut',
  name: 'mutmut',
  reads: /\.py$/,
  isHome: names => ['pyproject.toml', 'setup.cfg', 'setup.py'].some(n => names.includes(n)),
  setup: 'mutmut runs in the folder of a pyproject.toml or a setup.cfg',
  work: 'mutants',
  start: job => ({ args: argsOf(job) }),
  /** A run that fails in a folder below the root gets a second run, in the folder of `treeFor`. */
  read(job, { code }, bin) {
    const first = resultOf(job, { bin, cwd: join(job.root, job.dir) }, code)
    if (first || job.dir === '.') return first
    const cwd = treeFor(job)
    const again = job.run(bin, argsOf(job), { cwd, timeout: 3_600_000 })
    const second = again && resultOf(job, { bin, cwd }, again.code)
    // The same command in the repo can stop for a different cause: the file that it does not find.
    const cause = /^(?:FAILED|ERROR) .+$/m.exec(again?.stdout ?? '')?.[0]
    return second ?? (cause === undefined ? undefined : { cause })
  },
}
