import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { realRun, type Run } from '../../src/quality/run'

const here = dirname(fileURLToPath(import.meta.url))
export const fixture = (name: string) => readFileSync(join(here, 'fixtures', name), 'utf8')

export const BASE_PY = `from helper import helper


def simple(a):
    return helper(a) + 1


def tangled(a, b):
    if a > b:
        return "a"
    return "b"
`

const LIZARD_BASE = `================================================
  NLOC    CCN   token  PARAM  length   NS   location
------------------------------------------------
       2      1     12      1       2     0 simple@4-5@sample.py
       4      2     20      2       4     1 tangled@8-11@sample.py
       2      1      9      1       2     0 helper@1-2@helper.py
2 file analyzed.
==============================================================
NLOC    Avg.NLOC  AvgCCN  Avg.token  function_cnt    file
--------------------------------------------------------------
      7       3.0     1.5       16.0         2     sample.py
      2       2.0     1.0        9.0         1     helper.py
`

const git = (root: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args],
    { encoding: 'utf8' },
  )

/** A git repo with a `main` branch (the small sample) and a `feature/tangle` branch (the tangled sample, not committed). */
export function pyRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-q-'))
  git(root, 'init', '-q', '-b', 'main')
  writeFileSync(join(root, 'helper.py'), fixture('src/helper.py'))
  writeFileSync(join(root, 'sample.py'), BASE_PY)
  writeFileSync(join(root, 'README.md'), 'x\n')
  git(root, 'add', '-A')
  git(root, 'commit', '-q', '-m', 'base')
  git(root, 'checkout', '-q', '-b', 'feature/tangle')
  writeFileSync(join(root, 'sample.py'), fixture('src/sample.py'))
  writeFileSync(join(root, 'README.md'), 'y\n')
  return root
}

/** Runs git and tar for real. Each measuring tool gives its recorded output, or is absent. */
export function fakeRun(root: string, present = ['lizard', 'ruff']): Run & { calls: string[][] } {
  const calls: string[][] = []
  const run: Run = (cmd, args, opts) => {
    calls.push([cmd, ...args])
    if (cmd === 'git' || cmd === 'tar') return realRun(cmd, args, opts)
    if (!present.includes(cmd)) return null
    const atHead = !opts?.cwd || opts.cwd === root
    const out = (stdout: string) => ({ code: 0, stdout })
    if (args.includes('--version')) return out('1.0')
    if (cmd === 'lizard') return out(atHead ? fixture('out/lizard.txt') : LIZARD_BASE)
    if (cmd === 'ruff' && args[0] === 'check')
      return out(fixture('out/ruff.json').replaceAll('/repo/', root + '/'))
    if (cmd === 'ruff')
      return out(atHead ? fixture('out/ruff-graph.json') : '{"helper.py":[],"sample.py":[]}')
    return null
  }
  return Object.assign(run, { calls })
}

export function write(root: string, rel: string, text: string): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true })
  writeFileSync(join(root, rel), text)
}

/** A git repo with `base` on the branch `main`, then the files of `head`, not committed, on a branch. */
export function repoOf(base: Record<string, string>, head: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-q-'))
  git(root, 'init', '-q', '-b', 'main')
  for (const [file, text] of Object.entries(base)) write(root, file, text)
  git(root, 'add', '-A')
  git(root, 'commit', '-q', '-m', 'base')
  git(root, 'checkout', '-q', '-b', 'feature/x')
  for (const [file, text] of Object.entries(head)) write(root, file, text)
  return root
}

/** A folder with the given files, and no git. */
export function treeOf(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-q-'))
  for (const [file, text] of Object.entries(files)) write(root, file, text)
  return root
}
