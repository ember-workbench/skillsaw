import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { command } from '../../src/commands/build'

const git = (root: string, ...args: string[]) =>
  execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()

function commit(root: string, file: string, text = `${file}\n`) {
  writeFileSync(join(root, file), text)
  git(root, 'add', file)
  git(root, 'commit', '-qm', `add ${file}`)
}

/** A repo with the branch `base` on main: the top of the stack before the wave. */
function repo() {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-join-'))
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'config', 'user.email', 'a@example.com')
  git(root, 'config', 'user.name', 'A')
  commit(root, 'main.txt')
  git(root, 'checkout', '-qb', 'base')
  commit(root, 'base.txt')
  return root
}

/** Three branches from `base`, each in its own worktree with a space in its path. */
function wave(root: string) {
  const dir = mkdtempSync(join(tmpdir(), 'skillsaw wave '))
  for (const b of ['wi-1', 'wi-2', 'wi-3']) {
    git(root, 'worktree', 'add', '-q', '-b', b, join(dir, b), 'base')
    commit(join(dir, b), `${b}.txt`)
  }
  return dir
}

async function run(root: string, ...argv: string[]) {
  const out: string[] = []
  const io = { cwd: root, out: (l: string) => void out.push(l), err: () => {} }
  const code = await command.run(['join', ...argv], io)
  return { code, out }
}
const WAVE = ['--top', 'base', 'wi-1', 'wi-2', 'wi-3']
const commands = (out: string[], name: string) =>
  out.filter(l => l.startsWith(`${name}: `)).map(l => l.slice(name.length + 2))
const sh = (root: string, text: string) =>
  execFileSync('sh', ['-c', text], { cwd: root, stdio: 'pipe' })

describe('build join', () => {
  it('joins a wave, and the top has the same tree as a build with one ticket at a time', async () => {
    const root = repo()
    const dir = wave(root)
    const first = await run(root, ...WAVE)
    expect(commands(first.out, 'Join')).toHaveLength(2)
    expect(first.out.join('\n')).not.toContain('Joined')
    for (const c of commands(first.out, 'Join')) sh(root, c)

    const after = await run(root, ...WAVE)
    expect(after.out[0]).toBe('Joined. The top is wi-3.')
    for (const c of commands(after.out, 'Clean')) sh(root, c)
    expect(existsSync(join(dir, 'wi-1'))).toBe(false)
    expect(git(root, 'log', '--format=%s', 'base..wi-3').split('\n')).toEqual([
      'add wi-3.txt',
      'add wi-2.txt',
      'add wi-1.txt',
    ])

    git(root, 'checkout', '-qb', 'serial', 'base')
    for (const b of ['wi-1', 'wi-2', 'wi-3']) commit(root, `${b}.txt`)
    expect(git(root, 'rev-parse', 'wi-3^{tree}')).toBe(git(root, 'rev-parse', 'serial^{tree}'))
  })

  it('gives only the commands that are left after a stop', async () => {
    const root = repo()
    wave(root)
    const [first] = commands((await run(root, ...WAVE)).out, 'Join')
    sh(root, first!)
    const rest = commands((await run(root, ...WAVE)).out, 'Join')
    expect(rest).toHaveLength(1)
    expect(rest[0]).toMatch(/wi-3' rebase --onto wi-2 [0-9a-f]{12}$/)
  })

  it('moves each branch above a branch that got a fix after the join', async () => {
    const root = repo()
    const dir = wave(root)
    for (const c of commands((await run(root, ...WAVE)).out, 'Join')) sh(root, c)
    commit(join(dir, 'wi-1'), 'fix.txt')
    for (const c of commands((await run(root, ...WAVE)).out, 'Join')) sh(root, c)
    expect((await run(root, ...WAVE)).out[0]).toBe('Joined. The top is wi-3.')
    expect(git(root, 'log', '--format=%s', 'base..wi-3').split('\n')).toEqual([
      'add wi-3.txt',
      'add wi-2.txt',
      'add fix.txt',
      'add wi-1.txt',
    ])
  })

  it('names the branch in the command when no worktree has it', async () => {
    const root = repo()
    for (const b of ['a', 'b']) {
      git(root, 'checkout', '-qb', b, 'base')
      commit(root, `${b}.txt`)
    }
    const r = await run(root, '--top', 'base', 'a', 'b')
    expect(commands(r.out, 'Join')[0]).toMatch(/^git rebase --onto a [0-9a-f]{12} b$/)
  })

  it('has nothing to do for a wave of one ticket, and gives the data as JSON', async () => {
    const root = repo()
    git(root, 'checkout', '-qb', 'a', 'base')
    commit(root, 'a.txt')
    const r = await run(root, '--top', 'base', 'a', '--json')
    expect(JSON.parse(r.out.join('\n'))).toEqual({
      joined: true,
      commands: [],
      clean: [],
      top: 'a',
    })
  })

  it('refuses a branch that is absent, that is there two times or that has a different start', async () => {
    const root = repo()
    git(root, 'checkout', '-qb', 'a', 'base')
    git(root, 'branch', 'other', 'main')
    await expect(run(root, '--top', 'base', 'a', 'gone')).rejects.toThrow(/gone is not in/)
    await expect(run(root, '--top', 'base', 'a', 'a')).rejects.toThrow(/two times/)
    await expect(run(root, '--top', 'base', 'a', 'base')).rejects.toThrow(/two times/)
    await expect(run(root, '--top', 'base', 'other')).rejects.toThrow(
      /other does not start from base/,
    )
    await expect(run(root, '--top', 'base')).rejects.toThrow(/give the branches/)
    await expect(run(root, 'a')).rejects.toThrow(/--top is necessary/)
  })
})
