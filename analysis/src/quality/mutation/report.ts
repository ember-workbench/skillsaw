// Readers that more than one mutation tool uses.
import { readFileSync } from 'node:fs'
import { isAbsolute, posix } from 'node:path'
import type { Changed, Job, Mutant } from './types'

const { join, relative } = posix

/** The JSON of a file, or `undefined` when it is absent or not readable. */
export function jsonOf(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown
  } catch {
    return undefined
  }
}

/** The path of a file as a pattern. Each character with a meaning in a pattern becomes `?`. */
export const patternOf = (path: string) => path.replace(/[^\w./ @+~#=%-]/g, '?')

/** The changed files of a job, from its folder. */
export const pathsOf = ({ dir, changed }: Job) => changed.map(c => relative(dir, c.file))

/**
 * The changed file that a report names, or `undefined` for a different file. A tool gives an
 * absolute path, a path from its folder, or a path from the root of a workspace above it.
 */
export function fileOf({ root, dir, changed }: Job, path: string): string | undefined {
  const file = isAbsolute(path) ? relative(root, path) : join(dir, path)
  const ends = (c: Changed) =>
    path.endsWith(`/${relative(dir, c.file)}`) || c.file.endsWith(`/${path}`)
  const same = changed.find(c => c.file === file)
  const near = changed.filter(ends)
  return (same ?? (near.length === 1 ? near[0] : undefined))?.file
}

interface Place {
  line: number
  column: number
}
export interface Span {
  start: Place
  end: Place
}

/** The code of a place in a source. The columns start at 1. */
export function codeAt(source: string, { start, end }: Span): string {
  const lines = source.split('\n').slice(start.line - 1, end.line)
  if (!lines.length) return ''
  lines.push(lines.pop()!.slice(0, end.column - 1))
  lines[0] = lines[0]!.slice(start.column - 1)
  return lines.join('\n')
}

interface Element {
  status: string
  mutatorName: string
  replacement?: string
  location: Span
}
type Elements = Record<string, { source?: string; mutants: Element[] }>

const STATUS: Record<string, Mutant['status']> = {
  Killed: 'seen',
  Timeout: 'seen',
  Survived: 'survived',
  NoCoverage: 'noCoverage',
}

/**
 * Reads the JSON format that Stryker, Stryker.NET and henitai share (mutation-testing-elements).
 * `undefined`: the file is absent or has a different format.
 */
export function readElements(job: Job, path: string): Mutant[] | undefined {
  const { files } = (jsonOf(path) ?? {}) as { files?: Elements }
  if (!files || !Object.values(files).every(f => Array.isArray(f.mutants))) return undefined
  return Object.entries(files).flatMap(([name, { source = '', mutants }]) => {
    const file = fileOf(job, name)
    if (!file) return []
    return mutants.map(({ status, mutatorName, replacement = '', location }): Mutant => ({
      file,
      lines: [location.start.line, location.end.line],
      status: STATUS[status] ?? 'other',
      mutator: mutatorName,
      from: codeAt(source, location),
      to: replacement,
    }))
  })
}
