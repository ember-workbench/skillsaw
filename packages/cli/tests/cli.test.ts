import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMMANDS, main } from '../src/cli'
import { UsageError } from '../src/core/command'

function run(argv: string[], cwd = mkdtempSync(join(tmpdir(), 'skillsaw-'))) {
  const out: string[] = []
  const err: string[] = []
  const code = main(argv, { cwd, out: l => out.push(l), err: l => err.push(l) })
  return { code, out, err, cwd }
}

describe('skillsaw', () => {
  it('prints each command in the help', async () => {
    const r = run(['help'])
    expect(await r.code).toBe(0)
    for (const name of [
      'install',
      'livery',
      'docs',
      'index',
      'adr',
      'prd',
      'one-pager',
      'quality',
      'hints',
      'walkthrough',
      'review',
      'polish',
    ]) {
      expect(r.out.join('\n')).toMatch(new RegExp(`^  ${name}\\s`, 'm'))
    }
  })

  it('prints the usage of each command for --help and -h, with code 0', async () => {
    for (const c of COMMANDS) {
      expect(c.usage, c.name).toBeTruthy()
      for (const flag of ['--help', '-h']) {
        const r = run([c.name, flag])
        expect(await r.code, c.name).toBe(0)
        expect(r.out.join('\n'), c.name).toBe(c.usage)
        expect(r.out.join('\n'), c.name).toContain(`skillsaw ${c.name}`)
        expect(r.err, c.name).toEqual([])
      }
    }
  })

  it('prints the summary for --help when a command has no usage', async () => {
    COMMANDS.push({ name: 'bare', summary: 'A command with no usage.', run: () => 1 })
    try {
      const r = run(['bare', 'x', '--help'])
      expect(await r.code).toBe(0)
      expect(r.out).toEqual(['A command with no usage.'])
    } finally {
      COMMANDS.pop()
    }
  })

  it('prints the help for no command, help, --help and -h', async () => {
    const help = run(['help'])
    expect(await help.code).toBe(0)
    for (const argv of [[], [''], ['--help'], ['-h'], ['help', 'x']]) {
      const r = run(argv)
      expect(await r.code).toBe(0)
      expect(r.out).toEqual(help.out)
    }
  })

  it('gives a defect of a command to the caller, and an error of the user to stderr', async () => {
    const errors = [new Error('a defect'), new UsageError('a wrong flag')]
    COMMANDS.push({
      name: 'throws',
      summary: '',
      run: () => {
        throw errors.shift()!
      },
    })
    try {
      await expect(run(['throws']).code).rejects.toThrow('a defect')
      const user = run(['throws'])
      expect(await user.code).toBe(2)
      expect(user.err).toEqual(['error: a wrong flag'])
    } finally {
      COMMANDS.pop()
    }
  })

  it('docs set writes the folders, and docs show prints the folder of each kind', async () => {
    const r = run(['docs', 'set', '--adr', 'decisions', '--one-pager', 'plans'])
    expect(await r.code).toBe(0)
    expect(JSON.parse(readFileSync(join(r.cwd, '.skillsaw/config.json'), 'utf8')).docs).toEqual({
      adr: 'decisions',
      'one-pager': 'plans',
    })
    const shown = run(['docs', 'show'], r.cwd)
    expect(await shown.code).toBe(0)
    expect(JSON.parse(shown.out.join('\n'))).toEqual({
      idea: 'docs/ideas',
      adr: 'decisions',
      prd: 'docs/prd',
      'one-pager': 'plans',
      walkthrough: 'docs/walkthroughs',
      quality: 'docs/quality',
      'design-review': 'docs/design-reviews',
      triage: 'docs/triage',
      note: 'docs/notes',
      'qa-steps': 'docs/qa-steps',
      bug: 'docs/bugs',
      tree: 'docs',
      target: 'claude',
    })
    expect(shown.err.join('\n')).toContain('adr: decisions (config)')
    expect(shown.err.join('\n')).toContain('tree: docs (default)')
    expect(shown.err.join('\n')).toContain('prd: docs/prd (default)')
    const nested = run(['docs', 'set', '--adr', 'skillsaw/adr'])
    expect(await nested.code).toBe(0)
    expect(nested.err.join('\n')).toContain(
      'design-review: skillsaw/design-reviews (the folder of the other kinds)',
    )
    expect(nested.err.join('\n')).toContain(
      'triage: skillsaw/triage (the folder of the other kinds)',
    )
    expect(nested.err.join('\n')).toContain('note: skillsaw/notes (the folder of the other kinds)')
    const triage = run(['docs', 'set', '--triage', 'plans/triage'], r.cwd)
    expect(await triage.code).toBe(0)
    expect(triage.err.join('\n')).toContain('triage: plans/triage (config)')
  })

  it('docs set refuses a path that leaves the repo, no flag and an action it does not know', async () => {
    const out = run(['docs', 'set', '--prd', '../outside'])
    expect(await out.code).toBe(2)
    expect(existsSync(join(out.cwd, '.skillsaw/config.json'))).toBe(false)
    expect(await run(['docs', 'set']).code).toBe(2)
    expect(await run(['docs', 'nope']).code).toBe(2)
  })

  it('fails with code 2 for a command it does not know', async () => {
    const r = run(['nope'])
    expect(await r.code).toBe(2)
    expect(r.err.join('\n')).toContain('nope')
  })

  it('install copies the rules into the repo', async () => {
    const r = run(['install'])
    expect(await r.code).toBe(0)
    expect(existsSync(join(r.cwd, '.claude/rules/simplified-technical-english.md'))).toBe(true)
  })

  it('livery set writes the config, and livery show prints it', async () => {
    const r = run(['livery', 'set', '--name', 'Acme', '--accent', '#e11d48'])
    expect(await r.code).toBe(0)
    expect(JSON.parse(readFileSync(join(r.cwd, '.skillsaw/config.json'), 'utf8')).livery).toEqual({
      name: 'Acme',
      accent: '#e11d48',
    })
    const shown = run(['livery', 'show'], r.cwd)
    expect(await shown.code).toBe(0)
    expect(JSON.parse(shown.out.join('\n')).name).toBe('Acme')
  })

  it('livery set refuses a bad colour with code 2 and writes nothing', async () => {
    const r = run(['livery', 'set', '--accent', 'red'])
    expect(await r.code).toBe(2)
    expect(r.err.join('\n')).toContain('accent')
    expect(existsSync(join(r.cwd, '.skillsaw/config.json'))).toBe(false)
  })

  it('livery show exits 1 when the repo has no livery, so a skill knows to interview', async () => {
    expect(await run(['livery', 'show']).code).toBe(1)
  })

  it('index writes the index of one kind, and of all kinds', async () => {
    const r = run(['index', 'adr'])
    expect(await r.code).toBe(0)
    expect(existsSync(join(r.cwd, 'docs/adr/index.html'))).toBe(true)
    mkdirSync(join(r.cwd, 'docs/prd/2026-01-01-x'), { recursive: true })
    writeFileSync(join(r.cwd, 'docs/prd/2026-01-01-x/index.html'), '<p>not a page</p>')
    const all = run(['index', 'all'], r.cwd)
    expect(await all.code).toBe(0)
    expect(existsSync(join(r.cwd, 'docs/prd/index.html'))).toBe(true)
    expect(all.err.join('\n')).toContain('2026-01-01-x')
    // `all` writes an index only for a kind that has pages, or that has an index already.
    expect(existsSync(join(r.cwd, 'docs/adr/index.html'))).toBe(true)
    expect(existsSync(join(r.cwd, 'docs/quality'))).toBe(false)
    expect(existsSync(join(r.cwd, 'docs/walkthroughs'))).toBe(false)
    expect(all.out.join('\n')).toMatch(/docs\/quality: no pages, no index/)
    // `index <kind>` always writes.
    expect(await run(['index', 'quality'], r.cwd).code).toBe(0)
    expect(existsSync(join(r.cwd, 'docs/quality/index.html'))).toBe(true)
  })
})
