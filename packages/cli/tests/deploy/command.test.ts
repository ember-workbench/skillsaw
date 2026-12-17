import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONFIG, SHA, SINCE, deploy, repo } from './helpers'

const SHORT = SHA.slice(0, 7)
const PASS = { ok: true }

/** The commands of the items of web that pass. */
const passing = {
  'test-clean': PASS,
  gate: PASS,
  build: PASS,
  push: PASS,
  health: PASS,
  record: PASS,
}

describe('deploy show', () => {
  it('lists each target with the changes since its last deploy', async () => {
    const r = await deploy(repo(), ['show'])
    expect(r.code).toBe(0)
    expect(r.out).toContain('web')
    expect(r.out).toContain('The web app at v1.4.0')
    expect(r.out).toContain(`since ${SINCE.slice(0, 7)}; 1 changed file`)
    expect(r.out).toContain('docs')
    expect(r.out).toContain('last deploy unknown')
  })

  it('prints the plan of a target with the skips, and runs no item', async () => {
    const r = await deploy(repo(), ['show', 'web', '--rung', 'fix'])
    expect(r.code).toBe(0)
    expect(r.out).toContain('web/app.ts')
    expect(r.out).toMatch(/flag-off\s+.*rung feature and up/)
    expect(r.out).toMatch(/db\s+.*no change triggers it/)
    expect(r.calls).not.toContain('gate ' + SHA)
    expect(r.calls).not.toContain('build ' + SHORT)
  })
})

describe('deploy check', () => {
  it('skips the local items with --ci, and an ask with no answer blocks', async () => {
    const r = await deploy(repo(), ['check', 'web', '--ci', '--json'], { rules: passing })
    expect(r.code).toBe(1)
    const report = JSON.parse(r.out)
    expect(report).toMatchObject({
      target: 'web',
      rung: 'feature',
      since: SINCE,
      changed: ['web/app.ts'],
      noChange: false,
      verdict: 'not ready',
    })
    expect(report.stages.deploy).toEqual([
      expect.objectContaining({ id: 'clean', state: 'n/a', detail: 'local only' }),
      expect.objectContaining({ id: 'gate-green', state: 'done', title: `CI passed on ${SHORT}` }),
      expect.objectContaining({ id: 'flag-off', state: 'no answer' }),
      expect.objectContaining({ id: 'db', state: 'n/a', detail: 'no change triggers it' }),
    ])
    expect(r.calls).not.toContain('test-clean')
  })

  it('is ready with the answer, and runs no step', async () => {
    const r = await deploy(repo(), ['check', 'web', '--answer', 'flag-off=done'], {
      rules: passing,
    })
    expect(r.code).toBe(0)
    expect(r.out).toContain('The deploy checklist is ready.')
    expect(r.calls.some(c => c.startsWith('build'))).toBe(false)
  })

  it('asks a person at the terminal', async () => {
    const r = await deploy(repo(), ['check', 'web'], { rules: passing, typed: ['done'] })
    expect(r.code).toBe(0)
    expect(r.questions).toEqual(['Is the flag of v1.4.0 off? [done/no/na]'])
  })

  it('prints no change when no file of the target changed, and exits 0', async () => {
    const r = await deploy(repo(), ['check', 'web', '--json'], {
      rules: { [`git diff --name-only ${SINCE} HEAD`]: { ok: true, out: 'README.md' } },
    })
    expect(r.code).toBe(0)
    expect(JSON.parse(r.out)).toMatchObject({ noChange: true, verdict: 'no change', changed: [] })
    const text = await deploy(repo(), ['check', 'web'], {
      rules: { [`git diff --name-only ${SINCE} HEAD`]: { ok: true, out: 'README.md' } },
    })
    expect(text.out).toBe(`No change for web since ${SINCE.slice(0, 7)}.`)
  })

  it('lets the owner accept a blocking item with a reason, and refuses another person', async () => {
    const failing = { ...passing, gate: { ok: false, out: 'pending' } }
    const argv = [
      'check',
      'web',
      '--ci',
      '--rung',
      'fix',
      '--accept',
      'gate-green',
      '--reason',
      'CI is down',
    ]
    const owner = await deploy(repo(), argv, { rules: failing, env: { GITHUB_ACTOR: 'sam' } })
    expect(owner.code).toBe(0)
    expect(owner.out).toMatch(/accepted\s+\* gate-green/)
    expect(owner.out).toContain('sam: CI is down')
    const other = await deploy(repo(), argv, { rules: failing, env: { GITHUB_ACTOR: 'ann' } })
    expect(other.code).toBe(3)
    expect(other.err).toContain('only the owner (sam)')
    const local = await deploy(
      repo(),
      argv.filter(a => a !== '--ci'),
      {
        rules: { ...failing, 'gh api user --jq .login': { ok: true, out: 'sam' } },
      },
    )
    expect(local.code).toBe(0)
    expect((await deploy(repo(), ['check', 'web', '--accept', 'gate-green'])).code).toBe(3)
  })

  it('finds the rung from the labels of the pull requests with --rung auto', async () => {
    const rules = {
      ...passing,
      [`git rev-list --max-count=101 ${SINCE}..HEAD`]: { ok: true, out: `${SHA}\n${SINCE}` },
      'gh api repos/acme/shop/commits': (cmd: string) => ({
        ok: true,
        out: cmd.includes(SHA)
          ? '[{"n": 4, "l": ["size:fix"]}]'
          : '[{"n": 3, "l": ["size:patch", "bug"]}]',
      }),
    }
    const r = await deploy(repo(), ['check', 'web', '--rung', 'auto', '--json'], { rules })
    expect(JSON.parse(r.out)).toMatchObject({ rung: 'fix', verdict: 'ready' })
  })
})

describe('deploy run', () => {
  it('runs the checklist, the steps, the release checklist and the record, in order', async () => {
    const r = await deploy(repo(), ['run', 'web', '--yes', '--rung', 'fix'], { rules: passing })
    expect(r.code).toBe(0)
    const order = r.calls.filter(c => /^(test-clean|gate|build|push|health|record)/.test(c))
    expect(order).toEqual([
      'test-clean',
      `gate ${SHA}`,
      `build ${SHORT}`,
      'push v1.4.0',
      'health',
      `record web ${SHA}`,
    ])
    expect(r.out).toContain('The release checklist is done. The flag step can start.')
  })

  it('stops at a failed step with exit 2, and runs no release item', async () => {
    const r = await deploy(repo(), ['run', 'web', '--yes', '--rung', 'fix', '--json'], {
      rules: { ...passing, push: { ok: false, out: 'denied' } },
    })
    expect(r.code).toBe(2)
    expect(JSON.parse(r.out)).toMatchObject({ verdict: 'step failed' })
    expect(r.calls).not.toContain('health')
    expect(r.calls.some(c => c.startsWith('record'))).toBe(false)
  })

  it('tries an item again with its retry, and records nothing while the release is open', async () => {
    let n = 0
    const r = await deploy(repo(), ['run', 'web', '--yes', '--rung', 'fix'], {
      rules: { ...passing, health: () => ({ ok: ++n === 3 }) },
    })
    expect(r.code).toBe(0)
    expect(r.slept).toEqual([2000, 2000])
    const open = await deploy(repo(), ['release', 'web', '--rung', 'fix'], {
      rules: { ...passing, health: { ok: false, out: '503' } },
    })
    expect(open.code).toBe(1)
    expect(open.out).toContain('skillsaw deploy release web --rung fix')
    expect(open.calls.some(c => c.startsWith('record'))).toBe(false)
    expect(open.calls.some(c => c.startsWith('build'))).toBe(false)
  })

  it('prints the steps for --dry-run and runs none', async () => {
    const r = await deploy(repo(), ['run', 'web', '--dry-run', '--rung', 'fix'], { rules: passing })
    expect(r.code).toBe(0)
    expect(r.out).toContain(`build ${SHORT}`)
    expect(r.calls.some(c => c.startsWith('build'))).toBe(false)
  })

  it('needs --yes with no terminal, and a y at the terminal', async () => {
    const none = await deploy(repo(), ['run', 'web', '--rung', 'fix'], { rules: passing })
    expect(none.code).toBe(1)
    expect(none.err).toContain('--yes')
    const no = await deploy(repo(), ['run', 'web', '--rung', 'fix'], {
      rules: passing,
      typed: ['n'],
    })
    expect(no.code).toBe(1)
    expect(no.calls.some(c => c.startsWith('build'))).toBe(false)
  })

  it('exits 3 for a target that it does not know, and for a bad argument', async () => {
    const moon = await deploy(repo(), ['run', 'moon', '--yes'])
    expect(moon.code).toBe(3)
    expect(moon.err).toContain('no target moon')
    expect((await deploy(repo(), ['run', 'web', '--rung', 'huge'])).code).toBe(3)
    expect((await deploy(repo(), ['run', 'web', '--answer', 'x=maybe'])).code).toBe(3)
    expect((await deploy(repo(), ['check'])).code).toBe(3)
    expect((await deploy(repo(), ['nope'])).code).toBe(3)
    expect((await deploy(repo({ livery: { name: 'x', accent: '#475569' } }), ['show'])).code).toBe(
      3,
    )
  })
})

describe('deploy init', () => {
  it('writes a starter deploy key from the release checklists, and refuses a second time', async () => {
    const root = repo(
      { livery: { name: 'Acme', accent: '#e11d48' } },
      {
        '.skillsaw/release-checklists/web.md':
          '---\napp: web\npaths:\n  - "web/**"\n---\n\n# Release checklist: web\n\n## The release\n\n- [ ] Deploy to production.\n',
      },
    )
    const rules = {
      'gh api user --jq .login': { ok: true, out: 'sam' },
      'git symbolic-ref --short refs/remotes/origin/HEAD': { ok: true, out: 'origin/trunk' },
    }
    const r = await deploy(root, ['init'], { rules })
    expect(r.code).toBe(0)
    const config = JSON.parse(readFileSync(join(root, '.skillsaw/config.json'), 'utf8'))
    expect(config.livery.name).toBe('Acme')
    expect(config.deploy).toMatchObject({ owner: 'sam', repo: 'acme/shop' })
    expect(config.deploy.checklist.deploy.map((i: { id: string }) => i.id)).toEqual([
      'on-main',
      'clean',
      'in-sync',
      'gate-green',
    ])
    expect(config.deploy.checklist.deploy[0].run).toContain('trunk')
    expect(config.deploy.targets.web.checklistFile).toBe('.skillsaw/release-checklists/web.md')
    expect((await deploy(root, ['init'], { rules })).code).toBe(3)
    const shown = await deploy(root, ['show', 'web'], { rules })
    expect(shown.code).toBe(0)
    expect(shown.out).toContain('deploy-to-production')
  })

  it('writes one target app with an ask step when the repo has no release checklist', async () => {
    const root = repo({})
    expect((await deploy(root, ['init'])).code).toBe(0)
    const config = JSON.parse(readFileSync(join(root, '.skillsaw/config.json'), 'utf8'))
    expect(Object.keys(config.deploy.targets)).toEqual(['app'])
    expect(config.deploy.targets.app.steps[0].ask).toContain('Deploy {short}')
    expect(config.deploy.owner).toBe('')
  })
})

void CONFIG
