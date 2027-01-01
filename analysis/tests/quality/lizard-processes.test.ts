// How many processes lizard gets, and the same result for each number of them.
import type * as Os from 'node:os'
import { describe, expect, it, vi } from 'vitest'
import { lizard } from '../../src/quality/measure-stats'
import type { Run } from '../../src/quality/run'

const cores = vi.hoisted(() => ({ count: 4 }))
vi.mock('node:os', async original => ({
  ...(await original<typeof Os>()),
  availableParallelism: () => cores.count,
}))

const names = (count: number) => Array.from({ length: count }, (_, i) => `f${i}.py`)
const text = (files: string[]) =>
  [
    ...files.map(f => `  3  2  10  1  4  1 fn@1-4@${f}`),
    `${files.length} file analyzed.`,
    ...files.map(f => `  3  3.0  2.0  10.0  1  ${f}`),
    '='.repeat(30),
  ].join('\n')

/** Records the arguments of each start, and answers with the files in the opposite order. */
function recorded(answer: (args: string[], files: string[]) => string | null) {
  const calls: string[][] = []
  const run: Run = (_, args) => {
    const files = args.filter(a => a.endsWith('.py'))
    calls.push(args.filter(a => !a.endsWith('.py')))
    const stdout = answer(args, files)
    return stdout === null ? null : { code: 0, stdout }
  }
  return { calls, run }
}

describe('lizard', () => {
  it.each([
    { files: 7, count: 8, args: ['-ENS'] },
    { files: 8, count: 1, args: ['-ENS'] },
    { files: 8, count: 8, args: ['-ENS', '-t', '2'] },
    { files: 40, count: 4, args: ['-ENS', '-t', '4'] },
    { files: 200, count: 64, args: ['-ENS', '-t', '8'] },
  ])('gets $args for $files files on $count cores', ({ files, count, args }) => {
    cores.count = count
    const { calls, run } = recorded((_, list) => text(list))
    lizard(run, 'lizard', '/r', names(files))
    expect(calls).toEqual([args])
  })

  it('gives the files in the order of the call: the processes end in any order', () => {
    cores.count = 4
    const files = names(12)
    const { run } = recorded((_, list) => text([...list].reverse()))
    const out = lizard(run, 'lizard', '/r', files)!
    expect(Object.keys(out.fns)).toEqual(files)
    expect(Object.keys(out.loc)).toEqual(files)
  })

  it('runs again in one process when the processes cannot start', () => {
    cores.count = 4
    const { calls, run } = recorded((args, list) =>
      args.includes('-t') ? 'NLOC CCN\n' : text(list),
    )
    const out = lizard(run, 'lizard', '/r', names(9))!
    expect(calls).toEqual([['-ENS', '-t', '2'], ['-ENS']])
    expect(Object.keys(out.fns)).toHaveLength(9)
  })

  it('does not run again when lizard does not end', () => {
    cores.count = 4
    const { calls, run } = recorded(() => null)
    expect(lizard(run, 'lizard', '/r', names(9))).toBeUndefined()
    expect(calls).toHaveLength(1)
  })
})
