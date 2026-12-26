// The shell scripts of `hooks/`: which copy of the CLI they start, and for which files.
import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { isTest, languageOf, loadSpec } from '../../src/quality/spec'

const ROOT = resolve(import.meta.dirname, '../../../..')
const HOOKS = join(ROOT, 'hooks')

let repo: string
let bin: string
let data: string

/** Writes a program that prints its name, its arguments and its input, with the exit code 2. */
function program(path: string, name: string): string {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `#!/bin/sh\necho "${name}: $* <$(cat)>"\nexit 2\n`, { mode: 0o755 })
  return path
}

beforeEach(() => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'skillsaw-hooks-')))
  repo = join(dir, 'repo')
  bin = join(dir, 'bin')
  data = join(dir, 'data')
  for (const d of [repo, bin, data]) mkdirSync(d)
})

function sh(script: string, args: string[], input: string, env: Record<string, string> = {}) {
  const { CLAUDE_PLUGIN_DATA: _, ...rest } = process.env
  const r = spawnSync('sh', [join(HOOKS, script), ...args], {
    cwd: env.cwd ?? repo,
    input,
    encoding: 'utf8',
    env: { ...rest, PATH: `${bin}:${process.env.PATH}`, CLAUDE_PROJECT_DIR: repo, ...env },
  })
  return { code: r.status, out: r.stdout.trim() }
}

describe('hooks/cli.sh', () => {
  /** A fake npx. `-c 'command -v skillsaw'` prints the path of the copy in its cache. */
  function npx(cached: string) {
    writeFileSync(
      join(bin, 'npx'),
      `#!/bin/sh\necho "$*" >>"${bin}/npx.log"\ncase "$*" in *"command -v"*) echo "${cached}"; exit 0 ;; esac\necho "npx: $* <$(cat)>"\nexit 2\n`,
      { mode: 0o755 },
    )
  }
  const npxCalls = () => {
    try {
      return readFileSync(join(bin, 'npx.log'), 'utf8').trim().split('\n').length
    } catch {
      return 0
    }
  }

  it('starts the copy of the repo, also from a folder below it, and does not start npx', () => {
    npx('')
    program(join(repo, 'node_modules/.bin/skillsaw'), 'local')
    mkdirSync(join(repo, 'apps/web'), { recursive: true })
    const r = sh('cli.sh', ['prose', 'hook'], 'event', { cwd: join(repo, 'apps/web') })
    expect(r).toEqual({ code: 2, out: 'local: prose hook <event>' })
    expect(npxCalls()).toBe(0)
  })

  it('uses npx when there is no folder for the path of the copy', () => {
    npx('')
    const r = sh('cli.sh', ['prose', 'hook'], 'event')
    expect(r).toEqual({ code: 2, out: 'npx: @skillsaw/cli prose hook <event>' })
  })

  it('asks npx for the path of its copy one time, then starts the copy directly', () => {
    npx(program(join(repo, '../cache/skillsaw'), 'cached'))
    const env = { CLAUDE_PLUGIN_DATA: data }
    for (let i = 0; i < 2; i++)
      expect(sh('cli.sh', ['hints', '--hook'], 'event', env)).toEqual({
        code: 2,
        out: 'cached: hints --hook <event>',
      })
    expect(npxCalls()).toBe(1)
  })

  it('asks npx again after one day, and when the copy is not there', () => {
    npx(program(join(repo, '../cache/skillsaw'), 'cached'))
    const env = { CLAUDE_PLUGIN_DATA: data }
    const saved = join(data, 'cli-path')
    writeFileSync(saved, '/no/such/skillsaw\n')
    expect(sh('cli.sh', ['x'], '', env).out).toBe('cached: x <>')
    expect(npxCalls()).toBe(1)
    const old = Date.now() / 1000 - 3 * 24 * 3600
    utimesSync(saved, old, old)
    expect(sh('cli.sh', ['x'], '', env).out).toBe('cached: x <>')
    expect(npxCalls()).toBe(2)
  })

  it('uses npx when npx gives no path', () => {
    npx('')
    const r = sh('cli.sh', ['x'], 'event', { CLAUDE_PLUGIN_DATA: data })
    expect(r).toEqual({ code: 2, out: 'npx: @skillsaw/cli x <event>' })
  })
})

describe('hooks/hints.sh', () => {
  const event = (file_path: string, more: object = {}) =>
    JSON.stringify({ tool_name: 'Edit', tool_input: { file_path, ...more } })
  const starts = (path: string, more?: object) =>
    sh('hints.sh', [], event(path, more)).out.startsWith('local: hints --hook')

  beforeEach(() => void program(join(repo, 'node_modules/.bin/skillsaw'), 'local'))

  it('gives the event to the CLI, and its answer to the agent', () => {
    const e = event(join(repo, 'src/a.ts'))
    expect(sh('hints.sh', [], e).out).toBe(`local: hints --hook <${e}>`)
  })

  it('starts the CLI for each language that has hints', () => {
    const exts = Object.values(loadSpec().languages).flatMap(l => l.ext)
    expect(exts.length).toBeGreaterThan(10)
    for (const ext of exts) expect(starts(join(repo, `src/a${ext}`)), ext).toBe(true)
  })

  it('starts the CLI for exactly the files that can have a hint', () => {
    for (const file of [
      'README.md',
      'docs/prd/a/index.html',
      'package.json',
      'src/style.css',
      'Makefile',
      'src/a.test.ts',
      'src/a-spec.js',
      'src/a.test.d.ts',
      'src/latest.ts',
      'src/contest.py',
      'src/test_a.py',
      'pkg/a_test.go',
      'src/ATest.java',
      'src/ATests.kt',
      'src/Attest.rs',
      'contracts/A.t.sol',
      'contracts/A.sol',
      'tests/helper.ts',
      'spec/a.rb',
      'app/specs/a.rb',
      'src/__tests__/a.tsx',
      'cypress/a.ts',
      'e2e/steps/a.ts',
      'src/tested/a.ts',
      'src/with space.ts',
    ])
      expect(starts(join(repo, file)), file).toBe(
        languageOf(loadSpec(), file) !== undefined && !isTest(file),
      )
  })

  it('does not read a folder above the project as a test folder', () => {
    const project = join(repo, 'tests/app')
    mkdirSync(project, { recursive: true })
    const file = join(project, 'src/a.ts')
    const r = sh('hints.sh', [], event(file), { CLAUDE_PROJECT_DIR: project })
    expect(r.out).toContain('hints --hook')
  })

  it('reads the path of the tool input, not a path in the text of the edit', () => {
    expect(starts(join(repo, 'a.md'), { new_string: '{"file_path": "src/a.ts"}' })).toBe(false)
    expect(starts(join(repo, 'a.ts'), { new_string: '{"file_path": "a.md"}' })).toBe(true)
  })

  it('never fails the tool call', () => {
    for (const input of ['', 'not JSON', '{}'])
      expect(sh('hints.sh', [], input), input).toEqual({ code: 0, out: '' })
  })
})
