import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { install, payloadDir } from '../../src/core/install'

describe('install', () => {
  it('finds the payload at the repo root in development', () => {
    expect(existsSync(join(payloadDir(), 'rules', 'simplified-technical-english.md'))).toBe(true)
  })

  it('copies skills and rules into .claude and the portable copy into .agents', () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    const written = install(repo)
    expect(written.length).toBeGreaterThan(0)
    expect(existsSync(join(repo, '.claude/rules/simplified-technical-english.md'))).toBe(true)
    expect(existsSync(join(repo, '.agents/rules/simplified-technical-english.md'))).toBe(true)
    expect(readFileSync(join(repo, 'AGENTS.md'), 'utf8')).toContain('.agents/skills')
  })

  it('copies only the skill folders: a file at the top of skills/ is not a skill', () => {
    expect(existsSync(join(payloadDir(), 'skills', 'README.md'))).toBe(true)
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    const written = install(repo)
    for (const to of ['.claude/skills', '.agents/skills']) {
      expect(existsSync(join(repo, to, 'prd/SKILL.md'))).toBe(true)
      expect(existsSync(join(repo, to, 'prd/reference/interview.md'))).toBe(true)
      expect(existsSync(join(repo, to, 'README.md'))).toBe(false)
      expect(written).not.toContain(join(repo, to, 'README.md'))
    }
  })

  it('installs the configure, ticket and tickets skills, and AGENTS.md names configure', () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    install(repo)
    for (const skill of ['configure', 'ticket', 'tickets'])
      expect(existsSync(join(repo, '.agents/skills', skill, 'reference/interview.md'))).toBe(true)
    expect(readFileSync(join(repo, 'AGENTS.md'), 'utf8')).toContain(
      '.agents/skills/configure/SKILL.md',
    )
  })

  it('tells the user to run the configure skill next', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    const out: string[] = []
    await main(['install', '--repo', repo], { cwd: repo, out: l => out.push(l), err: () => {} })
    expect(out.at(-1)).toMatch(/configure/)
  })

  it('copies the procedures out of the rules folders, which an agent loads in each session', () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    install(repo)
    for (const to of ['.claude', '.agents']) {
      expect(existsSync(join(repo, to, 'procedures/skillsaw-interviews.md'))).toBe(true)
      expect(existsSync(join(repo, to, 'rules/skillsaw-interviews.md'))).toBe(false)
    }
    expect(readFileSync(join(repo, 'AGENTS.md'), 'utf8')).toContain('.agents/procedures')
  })

  it('removes a procedure that an older install put in the rules, and no other rule', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    const old = ['.claude/rules/skillsaw-interviews.md', '.agents/rules/cross-lab-review.md']
    const own = '.claude/rules/our-style.md'
    for (const dir of ['.claude/rules', '.agents/rules'])
      mkdirSync(join(repo, dir), { recursive: true })
    for (const path of [...old, own]) writeFileSync(join(repo, path), '# old\n')
    const out: string[] = []
    const io = { cwd: repo, out: (l: string) => out.push(l), err: () => {} }

    await main(['install', '--repo', repo, '--dry-run'], io)
    for (const path of old) {
      expect(existsSync(join(repo, path))).toBe(true)
      expect(out).toContain(`Would remove ${join(repo, path)}`)
    }

    await main(['install', '--repo', repo], io)
    for (const path of old) {
      expect(existsSync(join(repo, path))).toBe(false)
      expect(out).toContain(`Removed ${join(repo, path)}`)
    }
    expect(existsSync(join(repo, own))).toBe(true)
  })

  it('removes an old procedure one time when the two rules folders are the same folder', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    mkdirSync(join(repo, '.agents/rules'), { recursive: true })
    mkdirSync(join(repo, '.claude'))
    symlinkSync('../.agents/rules', join(repo, '.claude/rules'))
    writeFileSync(join(repo, '.agents/rules/skillsaw-interviews.md'), '# old\n')
    const io = { cwd: repo, out: () => {}, err: () => {} }
    expect(await main(['install', '--repo', repo], io)).toBe(0)
    expect(existsSync(join(repo, '.agents/rules/skillsaw-interviews.md'))).toBe(false)
  })

  it('writes nothing on a dry run', () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    expect(install(repo, { dryRun: true }).length).toBeGreaterThan(0)
    expect(existsSync(join(repo, '.claude'))).toBe(false)
    expect(existsSync(join(repo, 'AGENTS.md'))).toBe(false)
  })

  it('replaces its old block in AGENTS.md, and leaves the text around it', () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    const file = join(repo, 'AGENTS.md')
    const old = '<!-- skillsaw:start -->old<!-- skillsaw:end -->'
    writeFileSync(file, `Before\n${old}\nAfter\n`)
    expect(install(repo).at(-1)).toBe(file)
    expect(readFileSync(file, 'utf8')).toMatch(/^Before\n<!-- skillsaw:start -->\n## skillsaw/)
    expect(readFileSync(file, 'utf8').endsWith('<!-- skillsaw:end -->\nAfter\n')).toBe(true)
    writeFileSync(file, 'Mine')
    install(repo)
    expect(readFileSync(file, 'utf8')).toMatch(/^Mine\n\n<!-- skillsaw:start -->/)
    expect(install(repo, { keepAgents: true })).not.toContain(file)
  })

  it('adds its AGENTS.md block one time only and keeps the text of the user', () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    install(repo)
    install(repo)
    const text = readFileSync(join(repo, 'AGENTS.md'), 'utf8')
    expect(text.match(/skillsaw:start/g)).toHaveLength(1)
  })
})
