// `gates run`: runs each gate command one time for the same code.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { treeOf } from '../../src/gates/tree'

let root: string
let outside: string

const git = (...args: string[]) =>
  execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    encoding: 'utf8',
  }).trim()
const write = (path: string, text: string) => writeFileSync(join(root, path), text)
const config = (value: object) => {
  mkdirSync(join(root, '.skillsaw'), { recursive: true })
  write('.skillsaw/config.json', JSON.stringify(value))
}

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'skillsaw-gates-'))
  root = join(dir, 'repo')
  outside = join(dir, 'count')
  mkdirSync(root)
  git('init', '-q')
  write('.gitignore', 'ignored/\nreport.json\n')
  write('a.txt', 'one\n')
  git('add', '-A')
  git('commit', '-qm', 'one')
})

/** A gate that counts its runs in a file outside the repo. */
const gate = (name: string, then = 'echo "3 passed"') => `echo ${name} >>"${outside}"; ${then}`
const runs = () => (existsSync(outside) ? readFileSync(outside, 'utf8').trim().split('\n') : [])

async function run(...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const io = { cwd: root, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
  const code = await main(['gates', ...argv], io)
  return { code, out: out.join('\n'), err: err.join('\n') }
}

describe('treeOf', () => {
  it('gives the same tree before and after the commit of the same files', () => {
    write('a.txt', 'two\n')
    write('new.txt', 'new\n')
    const before = treeOf(root)
    git('add', '-A')
    git('commit', '-qm', 'two')
    expect(treeOf(root)).toBe(before)
    expect(before).toBe(git('rev-parse', 'HEAD^{tree}'))
  })

  it('changes nothing in the repo: the index, the status and the objects', () => {
    write('a.txt', 'two\n')
    write('new.txt', 'new\n')
    const status = git('status', '--porcelain')
    const objects = git('count-objects')
    treeOf(root)
    expect(git('status', '--porcelain')).toBe(status)
    expect(git('count-objects')).toBe(objects)
  })

  it('does not see a file that git ignores', () => {
    const before = treeOf(root)
    mkdirSync(join(root, 'ignored'))
    write('ignored/x', 'x')
    expect(treeOf(root)).toBe(before)
  })

  it('gives nothing outside a git repo', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skillsaw-no-git-'))
    expect(treeOf(dir)).toBeUndefined()
  })

  it('gives nothing when a submodule has changes that git does not put in the tree', () => {
    const sub = mkdtempSync(join(tmpdir(), 'skillsaw-sub-'))
    execFileSync('git', ['clone', '-q', root, join(sub, 'lib')])
    git('-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', join(sub, 'lib'), 'lib')
    git('commit', '-qm', 'lib')
    expect(treeOf(root)).toBeDefined()
    write('lib/a.txt', 'changed\n')
    expect(treeOf(root)).toBeUndefined()
  })
})

describe('gates run', () => {
  it('runs each gate of polish.gates in the repo root and prints the end of its output', async () => {
    config({ polish: { gates: [gate('one', 'pwd'), gate('two')] } })
    const r = await run('run')
    expect(r.code).toBe(0)
    expect(runs()).toEqual(['one', 'two'])
    expect(r.out).toContain('3 passed')
    expect(r.out).toMatch(/passed in \d/)
  })

  it('does not run a gate again on the same code, also after the commit', async () => {
    write('a.txt', 'two\n')
    await run('run', '--cmd', gate('one'))
    git('commit', '-qam', 'two')
    const r = await run('run', '--cmd', gate('one'))
    expect(r.code).toBe(0)
    expect(runs()).toEqual(['one'])
    expect(r.out).toContain('passed before on the same code')
    expect(r.out).toContain('3 passed')
  })

  it('runs a gate again after a change, for a new command, and with --force', async () => {
    await run('run', '--cmd', gate('one'))
    write('new.txt', 'new\n')
    await run('run', '--cmd', gate('one'))
    expect(runs()).toEqual(['one', 'one'])
    await run('run', '--cmd', gate('two'))
    expect(runs()).toEqual(['one', 'one', 'two'])
    await run('run', '--cmd', gate('two'), '--force')
    expect(runs()).toEqual(['one', 'one', 'two', 'two'])
  })

  it('finds the earlier result when the code goes back to it', async () => {
    await run('run', '--cmd', gate('one'))
    write('a.txt', 'two\n')
    await run('run', '--cmd', gate('one'))
    write('a.txt', 'one\n')
    await run('run', '--cmd', gate('one'))
    expect(runs()).toEqual(['one', 'one'])
  })

  it('always runs a gate again that failed, and continues with the next gate', async () => {
    const bad = gate('bad', 'echo "1 failed" >&2; exit 3')
    for (let i = 0; i < 2; i++) {
      const r = await run('run', '--cmd', bad, '--cmd', gate('good'))
      expect(r.code).toBe(1)
      expect(r.out).toContain('1 failed')
      expect(r.out).toMatch(/failed with exit code 3/)
    }
    expect(runs()).toEqual(['bad', 'good', 'bad'])
  })

  it('keeps no result of a gate that changed the code', async () => {
    const formats = gate('one', 'echo more >>a.txt')
    await run('run', '--cmd', formats)
    write('a.txt', 'one\n')
    await run('run', '--cmd', formats)
    expect(runs()).toEqual(['one', 'one'])
  })

  it('runs a gate again after one day', async () => {
    await run('run', '--cmd', gate('one'))
    const file = join(root, '.git/skillsaw/gates.json')
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    saved[0].time = Date.now() - 25 * 3600_000
    writeFileSync(file, JSON.stringify(saved))
    await run('run', '--cmd', gate('one'))
    expect(runs()).toEqual(['one', 'one'])
  })

  it('runs again when the report of the gate is not the report of that run', async () => {
    config({ tests: { report: 'report.json' } })
    const e2e = gate('e2e', 'echo "{}" >report.json')
    await run('run', '--cmd', e2e)
    await run('run', '--cmd', e2e)
    expect(runs()).toEqual(['e2e'])
    write('report.json', '{"scoped": true}') // a scoped run wrote a different report
    await run('run', '--cmd', e2e)
    expect(runs()).toEqual(['e2e', 'e2e'])
    rmSync(join(root, 'report.json'))
    await run('run', '--cmd', e2e)
    expect(runs()).toEqual(['e2e', 'e2e', 'e2e'])
  })

  it('does not tie a gate to a report that it did not write', async () => {
    config({ tests: { report: 'report.json' } })
    write('report.json', '{}')
    await run('run', '--cmd', gate('types'))
    write('report.json', '{"other": true}')
    await run('run', '--cmd', gate('types'))
    expect(runs()).toEqual(['types'])
  })

  it('runs each gate each time outside a git repo', async () => {
    rmSync(join(root, '.git'), { recursive: true })
    await run('run', '--cmd', gate('one'))
    await run('run', '--cmd', gate('one'))
    expect(runs()).toEqual(['one', 'one'])
  })

  it('reads a damaged file of results as no results', async () => {
    await run('run', '--cmd', gate('one'))
    writeFileSync(join(root, '.git/skillsaw/gates.json'), '{ not JSON')
    expect((await run('run', '--cmd', gate('one'))).code).toBe(0)
    expect(runs()).toEqual(['one', 'one'])
  })

  it('prints the results as JSON, with the log of each run', async () => {
    const r = await run('run', '--cmd', gate('one', 'seq 1 200'), '--json')
    const [one] = JSON.parse(r.out)
    expect(one).toMatchObject({ status: 'passed', reused: false, code: 0 })
    expect(one.tail.split('\n').at(-1)).toBe('200')
    expect(one.tail.split('\n').length).toBeLessThan(60)
    expect(readFileSync(one.log, 'utf8').startsWith('1\n2\n')).toBe(true)
    expect(git('status', '--porcelain')).toBe('')
  })

  it('refuses a call with no command, and an unknown action', async () => {
    expect(await run('run')).toMatchObject({
      code: 2,
      err: expect.stringContaining('"gates"'),
    })
    config({ polish: { gates: 'pnpm test' } })
    expect(await run('run')).toMatchObject({ code: 2, err: expect.stringContaining('a list') })
    for (const argv of [['go'], ['run', '--cmd'], ['run', '--cmd', ' ']])
      expect((await run(...argv)).code, argv.join(' ')).toBe(2)
  })
})
