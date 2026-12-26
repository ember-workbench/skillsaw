import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cliVersion } from '../../src/bundle/assets'
import { main } from '../../src/cli'

const RECORD = '.skillsaw/vendor.json'

function repo() {
  const root = mkdtempSync(join(tmpdir(), 'vendor-'))
  const path = (p: string) => join(root, p)
  return {
    root,
    has: (p: string) => existsSync(path(p)),
    read: (p: string) => readFileSync(path(p), 'utf8'),
    write(p: string, text: string) {
      mkdirSync(dirname(path(p)), { recursive: true })
      writeFileSync(path(p), text)
    },
    names: (p: string) => (existsSync(path(p)) ? readdirSync(path(p)).sort() : []),
    record: () => JSON.parse(readFileSync(path(RECORD), 'utf8')),
    async vendor(...argv: string[]) {
      const out: string[] = []
      const err: string[] = []
      const io = { cwd: root, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
      const code = await main(['vendor', ...argv], io)
      return { code, out: out.join('\n'), err: err.join('\n') }
    },
  }
}

describe('vendor', () => {
  it('copies only the named skills into .claude and .agents, with each file', async () => {
    const r = repo()
    expect((await r.vendor('adr', 'walkthrough')).code).toBe(0)
    for (const to of ['.claude/skills', '.agents/skills']) {
      expect(r.names(to)).toEqual(['adr', 'walkthrough'])
      expect(r.has(`${to}/adr/reference/interview.md`)).toBe(true)
    }
    expect(r.has('AGENTS.md')).toBe(false)
  })

  it('copies the rules and the procedures that the skill names, and no other', async () => {
    const r = repo()
    await r.vendor('adr')
    for (const to of ['.claude', '.agents']) {
      expect(r.names(`${to}/rules`)).toContain('simplified-technical-english.md')
      expect(r.names(`${to}/rules`)).not.toContain('enum-comparisons.md')
      expect(r.names(`${to}/procedures`)).toContain('skillsaw-interviews.md')
      expect(r.names(`${to}/procedures`)).not.toContain('changed-behaviour.md')
    }
    expect(r.names('.claude/agents')).toEqual([])
  })

  it('follows a rule to the rules that it names', async () => {
    const r = repo()
    await r.vendor('code-quality')
    // code-quality names state-machines.md, and only that rule names switchyard-state-machines.md.
    expect(r.names('.claude/rules')).toContain('switchyard-state-machines.md')
  })

  it('copies the agents that use the skill', async () => {
    const r = repo()
    await r.vendor('code-quality')
    expect(r.names('.claude/agents')).toEqual([
      'quality-coder.md',
      'quality-planner.md',
      'quality-reviewer.md',
    ])
    // Only an agent names this procedure.
    expect(r.names('.claude/procedures')).toContain('cross-lab-review.md')
  })

  it('records the skills with the version of the CLI, and adds the next names', async () => {
    const r = repo()
    await r.vendor('prd')
    await r.vendor('adr', 'prd')
    expect(r.record()).toMatchObject({ version: cliVersion(), skills: ['adr', 'prd'] })
    expect(r.record().files['.claude/skills/adr/SKILL.md']).toMatch(/^[0-9a-f]{64}$/)
  })

  it('updates the recorded set with no names', async () => {
    const r = repo()
    await r.vendor('adr')
    const file = '.claude/skills/adr/SKILL.md'
    const text = r.read(file)
    rmSync(join(r.root, file))
    r.write(RECORD, JSON.stringify({ ...r.record(), version: '0.0.1' }))
    const run = await r.vendor()
    expect(run.code).toBe(0)
    expect(run.out).toContain(`0.0.1 to ${cliVersion()}`)
    expect(r.read(file)).toBe(text)
    expect(r.record()).toMatchObject({ version: cliVersion(), skills: ['adr'] })
    expect(r.names('.claude/skills')).toEqual(['adr'])
  })

  it('refuses a name that is not a skill, lists the names, and writes nothing', async () => {
    const r = repo()
    // README.md is in skills/, but it is not a skill.
    for (const name of ['no-such', 'README.md', '../rules', 'constructor']) {
      const run = await r.vendor('adr', name)
      expect(run.code).toBe(2)
      expect(run.err).toContain(`no skill "${name}"`)
      expect(run.err).toMatch(/The skills are: adr, .*prd, .*walkthrough/)
    }
    expect(r.names('.')).toEqual([])
  })

  it('refuses a run with no names and no record', async () => {
    const run = await repo().vendor()
    expect(run.code).toBe(2)
    expect(run.err).toContain(RECORD)
    expect(run.err).toContain('The skills are: adr,')
  })

  it.each(['{', '[]', '{"skills":"adr"}', '{"skills":["adr"],"files":[]}'])(
    'refuses the record %s with a usage error',
    async text => {
      const r = repo()
      r.write(RECORD, text)
      const run = await r.vendor()
      expect(run.code).toBe(2)
      expect(run.err).toContain(RECORD)
    },
  )

  it('says that a recorded skill is not in this version', async () => {
    const r = repo()
    r.write(RECORD, JSON.stringify({ version: '0.0.1', skills: ['gone'], files: {} }))
    const run = await r.vendor()
    expect(run.code).toBe(2)
    expect(run.err).toContain(`${RECORD} has the skill "gone"`)
  })

  it('replaces a file that the user changed, as install does, and names it', async () => {
    const r = repo()
    const file = '.agents/skills/adr/SKILL.md'
    await r.vendor('adr')
    const text = r.read(file)
    expect((await r.vendor()).out).not.toContain('Replaced')

    r.write(file, 'mine')
    const dry = await r.vendor('--dry-run')
    expect(dry.out).toContain(`Would replace ${join(r.root, file)}: you changed it`)
    expect(r.read(file)).toBe('mine')

    const run = await r.vendor()
    expect(run.out).toContain(`Replaced ${join(r.root, file)}: you changed it`)
    expect(run.out.match(/Replaced/g)).toHaveLength(1)
    expect(r.read(file)).toBe(text)
  })

  it('names a file that was there before the first run and is different', async () => {
    const r = repo()
    r.write('.claude/skills/adr/SKILL.md', 'mine')
    const run = await r.vendor('adr')
    expect(run.out).toContain(`Replaced ${join(r.root, '.claude/skills/adr/SKILL.md')}`)
  })

  it('gives no message for an old file that the user did not change', async () => {
    const r = repo()
    const file = '.claude/skills/adr/SKILL.md'
    await r.vendor('adr')
    const { createHash } = await import('node:crypto')
    r.write(file, 'the old version')
    const record = r.record()
    record.files[file] = createHash('sha256').update('the old version').digest('hex')
    r.write(RECORD, JSON.stringify(record))
    expect((await r.vendor()).out).not.toContain('Replaced')
    expect(r.read(file)).not.toBe('the old version')
  })

  it('removes a file that the set no longer needs, and keeps one that the user changed', async () => {
    const r = repo()
    await r.vendor('adr', 'code-quality')
    const kept = '.claude/skills/code-quality/SKILL.md'
    const own = '.claude/rules/our-style.md'
    r.write(kept, 'mine')
    r.write(own, 'ours')
    r.write(RECORD, JSON.stringify({ ...r.record(), skills: ['adr'] }))

    const dry = await r.vendor('--dry-run')
    expect(dry.out).toContain(`Would remove ${join(r.root, '.claude/agents/quality-coder.md')}`)
    expect(r.has('.claude/agents/quality-coder.md')).toBe(true)

    const run = await r.vendor()
    expect(run.out).toContain(`Kept ${join(r.root, kept)}: you changed it`)
    expect(r.read(kept)).toBe('mine')
    expect(r.has(own)).toBe(true)
    expect(r.has('.claude/agents/quality-coder.md')).toBe(false)
    expect(r.has('.agents/skills/code-quality/SKILL.md')).toBe(false)
    expect(r.record().files[kept]).toBeUndefined()
  })

  it('never removes a recorded path that is outside the vendored folders', async () => {
    const r = repo()
    await r.vendor('adr')
    const { createHash } = await import('node:crypto')
    const hash = createHash('sha256').update('keep').digest('hex')
    const paths = ['src/app.ts', '.claude/skills/../../src/app.ts']
    r.write('src/app.ts', 'keep')
    const record = r.record()
    for (const p of paths) record.files[p] = hash
    r.write(RECORD, JSON.stringify(record))
    expect((await r.vendor()).code).toBe(0)
    expect(r.read('src/app.ts')).toBe('keep')
  })

  it('warns about a file of a skill that is not in the set', async () => {
    const r = repo()
    const run = await r.vendor('tickets')
    expect(run.out).toContain('tickets reads a file of the skill ticket')
    expect((await r.vendor('ticket')).out).not.toContain('reads a file of the skill')
  })

  it('writes nothing on a dry run', async () => {
    const r = repo()
    const run = await r.vendor('adr', '--dry-run')
    expect(run.code).toBe(0)
    expect(run.out).toContain(join(r.root, '.claude/skills/adr/SKILL.md'))
    expect(r.names('.')).toEqual([])
  })

  it('takes the repo from --repo', async () => {
    const [r, other] = [repo(), repo()]
    await r.vendor('adr', '--repo', other.root)
    expect(r.names('.')).toEqual([])
    expect(other.names('.claude/skills')).toEqual(['adr'])
  })
})
