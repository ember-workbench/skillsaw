import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { localPaths } from '../../src/core/local'
import type { IO } from '../../src/core/command'

function gitRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), 'skillsaw-local-'))
  execFileSync('git', ['init', '-q'], { cwd: repo })
  return repo
}

const git = (repo: string, ...args: string[]) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8' })

async function run(repo: string, ...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const io: IO = { cwd: repo, out: l => out.push(l), err: l => err.push(l) }
  const code = await main(argv, io)
  return { code, out: out.join('\n'), err: err.join('\n') }
}

const exclude = (repo: string) => readFileSync(join(repo, '.git/info/exclude'), 'utf8')
const config = (repo: string) =>
  JSON.parse(readFileSync(join(repo, '.skillsaw/config.json'), 'utf8')) as Record<string, unknown>
/** The paths that git shows as new: none of them may come from skillsaw. */
const untracked = (repo: string) => git(repo, 'status', '--porcelain', '--untracked-files=all')

describe('localPaths', () => {
  it('lists the design chrome when the config has one', async () => {
    const repo = gitRepo()
    await run(repo, 'install', '--local')
    mkdirSync(join(repo, 'design'))
    writeFileSync(join(repo, 'design/chrome.html'), '<body><!-- skillsaw:content --></body>')
    expect((await run(repo, 'design', 'set', '--chrome', 'design/chrome.html')).code).toBe(0)
    expect(localPaths(repo)).toContain('design/chrome.html')
    expect(exclude(repo)).toMatch(/^\/design\/chrome\.html$/m)
  })
})

describe('install --local', () => {
  it('copies the skills, marks the repo local, and git shows none of the files', async () => {
    const repo = gitRepo()
    const res = await run(repo, 'install', '--local')
    expect(res.code).toBe(0)
    expect(existsSync(join(repo, '.claude/skills/prd/SKILL.md'))).toBe(true)
    expect(config(repo).local).toBe(true)
    expect(exclude(repo)).toContain('# skillsaw:local start')
    expect(exclude(repo)).toContain('/.claude/skills/prd/')
    expect(exclude(repo)).toContain('/.claude/procedures/skillsaw-interviews.md')
    expect(exclude(repo)).toContain('/.skillsaw/')
    expect(exclude(repo)).toContain('/docs/prd/')
    expect(untracked(repo)).toBe('')
    expect(res.out).toContain('configure')
  })

  it('keeps the other files of a shared folder visible to git', async () => {
    const repo = gitRepo()
    writeFileSync(join(repo, 'README.md'), '# app\n')
    await run(repo, 'install', '--local')
    expect(exclude(repo)).not.toMatch(/^\/\.claude\/$/m)
    expect(untracked(repo)).toBe('?? README.md\n')
  })

  it('does not change an AGENTS.md that git tracks', async () => {
    const repo = gitRepo()
    writeFileSync(join(repo, 'AGENTS.md'), '# Team rules\n')
    git(repo, 'add', 'AGENTS.md')
    const res = await run(repo, 'install', '--local')
    expect(readFileSync(join(repo, 'AGENTS.md'), 'utf8')).toBe('# Team rules\n')
    expect(res.out).toContain('AGENTS.md')
  })

  it('writes and hides an AGENTS.md that git does not track', async () => {
    const repo = gitRepo()
    await run(repo, 'install', '--local')
    expect(readFileSync(join(repo, 'AGENTS.md'), 'utf8')).toContain('skillsaw')
    expect(exclude(repo)).toMatch(/^\/AGENTS\.md$/m)
  })

  it('replaces its own block on a second run and keeps the lines of the user', async () => {
    const repo = gitRepo()
    writeFileSync(join(repo, '.git/info/exclude'), '# mine\n*.log\n')
    await run(repo, 'install', '--local')
    await run(repo, 'install', '--local')
    const text = exclude(repo)
    expect(text.startsWith('# mine\n*.log\n')).toBe(true)
    expect(text.match(/# skillsaw:local start/g)).toHaveLength(1)
  })

  it('keeps an old procedure that git tracks, and says so', async () => {
    const repo = gitRepo()
    const old = '.claude/rules/skillsaw-tests.md'
    mkdirSync(join(repo, '.claude/rules'), { recursive: true })
    writeFileSync(join(repo, old), '# old\n')
    git(repo, 'add', old)
    git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'rules')
    const res = await run(repo, 'install', '--local')
    expect(untracked(repo)).toBe('')
    expect(res.out).toContain(`Kept ${join(repo, old)}`)
  })

  it('hides the files of a newer version when the repo is local already', async () => {
    const repo = gitRepo()
    await run(repo, 'install', '--local')
    writeFileSync(
      join(repo, '.git/info/exclude'),
      exclude(repo).replace(/^.*\/procedures\/.*\n/gm, ''),
    )
    await run(repo, 'install')
    expect(untracked(repo)).toBe('')
  })

  it('refuses a folder that is not a git repo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'skillsaw-nogit-'))
    const res = await run(dir, 'install', '--local')
    expect(res.code).toBe(2)
    expect(res.err).toContain('git')
  })
})

describe('local', () => {
  it('marks a repo local without a copy, for an install as a plugin', async () => {
    const repo = gitRepo()
    expect((await run(repo, 'local')).code).toBe(0)
    expect(existsSync(join(repo, '.claude'))).toBe(false)
    expect(config(repo).local).toBe(true)
    expect(exclude(repo)).toContain('/.skillsaw/')
    expect(untracked(repo)).toBe('')
  })

  it('follows the configure step: docs set and livery set keep the list current', async () => {
    const repo = gitRepo()
    await run(repo, 'local')
    await run(repo, 'docs', 'set', '--adr', 'notes/adr')
    writeFileSync(join(repo, 'logo.svg'), '<svg/>')
    await run(repo, 'livery', 'set', '--name', 'Acme', '--accent', '#4f46e5', '--logo', 'logo.svg')
    expect(exclude(repo)).toContain('/notes/adr/')
    expect(exclude(repo)).toMatch(/^\/logo\.svg$/m)
    expect(untracked(repo)).toBe('')
  })

  it('--off removes the block and the mark, and keeps the files', async () => {
    const repo = gitRepo()
    await run(repo, 'install', '--local')
    expect((await run(repo, 'local', '--off')).code).toBe(0)
    expect(exclude(repo)).not.toContain('skillsaw:local')
    expect(config(repo).local).toBe(false)
    expect(existsSync(join(repo, '.claude/skills/prd/SKILL.md'))).toBe(true)
  })
})
