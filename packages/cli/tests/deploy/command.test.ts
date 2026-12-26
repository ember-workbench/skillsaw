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

describe('the output of deploy', () => {
  const since = `since ${SINCE.slice(0, 7)}`
  /** The config with a change to the web target. */
  const withWeb = (over: Record<string, unknown>, top: Record<string, unknown> = {}) => ({
    ...CONFIG,
    deploy: {
      ...CONFIG.deploy,
      ...top,
      targets: { ...CONFIG.deploy.targets, web: { ...CONFIG.deploy.targets.web, ...over } },
    },
  })

  it('lists the targets as text and as JSON', async () => {
    const text = await deploy(repo(), ['show'])
    expect(text.out.split('\n')).toEqual([
      'web        The web app at v1.4.0',
      `           ${since}; 1 changed file`,
      'docs       The docs',
      '           last deploy unknown',
    ])
    const none = await deploy(repo(withWeb({ title: undefined, paths: ['x'] })), ['show'])
    expect(none.out.split('\n').slice(0, 2)).toEqual([
      'web        web',
      `           ${since}; no change`,
    ])
    expect(JSON.parse((await deploy(repo(), ['show', '--json'])).out)).toEqual([
      { name: 'web', title: 'The web app at v1.4.0', since: SINCE, changed: ['web/app.ts'] },
      { name: 'docs', title: 'The docs', since: null, changed: null },
    ])
  })

  it('shows the plan of a target as text and as JSON', async () => {
    const files = Array.from({ length: 22 }, (_, i) => `web/${i}.ts`)
    const rules = { [`git diff --name-only ${SINCE} HEAD`]: { ok: true, out: files.join('\n') } }
    const steps = [
      { id: 'build', title: 'Build {short}', run: 'b', blocking: false },
      { id: 'tag', title: 'Tag', run: 't', when: { run: 'is-tag {tag}' } },
    ]
    const root = repo(
      withWeb({ steps, checklist: undefined, record: [] }, { checklist: undefined }),
    )
    const text = await deploy(root, ['show', 'web'], { rules })
    expect(text.out.split('\n')).toEqual([
      `deploy web at ${SHORT}, rung feature, ${since}`,
      'Changed: 22 files of the target.',
      ...files.slice(0, 20).map(f => `  ${f}`),
      '  and 2 more',
      '',
      '== Deploy checklist',
      '',
      '== Deploy steps',
      `run   build                  Build ${SHORT}`,
      'run * tag                    Tag  (skip: no change triggers it)',
      '',
      '== Release checklist',
      '',
      'Record: none',
    ])
    expect(text.calls).toContain('is-tag v1.4.0')
    const json = JSON.parse((await deploy(repo(), ['show', 'docs', '--json'])).out)
    expect(json).toMatchObject({ target: 'docs', sha: SHA, since: null, changed: null, record: [] })
    expect(json.plan.steps).toEqual([
      { id: 'publish', title: 'Publish', kind: 'run', blocking: true },
    ])
    expect(json.plan.deploy[0]).toMatchObject({ id: 'clean', kind: 'run', blocking: true })
  })

  it('prints a full run, line by line', async () => {
    const deployItems = [{ id: 'note', title: 'A note', run: 'note', blocking: false }]
    const root = repo(withWeb({ checklist: { deploy: deployItems } }, { checklist: undefined }))
    const r = await deploy(root, ['run', 'web', '--yes', '--rung', 'fix'], {
      rules: { ...passing, note: { ok: false, out: 'a\nb\nc\nd\n' } },
    })
    expect(r.out.split('\n')).toEqual([
      `deploy web at ${SHORT}, rung fix, ${since}`,
      '',
      '== Deploy checklist',
      'not done   note                   A note',
      '                                  b | c | d',
      '',
      '== Deploy steps',
      `done     * build                  Build ${SHORT}`,
      'done     * push                   Push v1.4.0',
      '',
      '== Release checklist',
      '',
      '== Record',
      `done     * record                 record web ${SHA}`,
      '',
      'The release checklist is done. The flag step can start.',
    ])
  })

  it('runs no step after the first step that fails', async () => {
    const r = await deploy(repo(), ['run', 'web', '--yes', '--rung', 'fix'], {
      rules: { ...passing, build: { ok: false, out: 'broken' } },
    })
    expect(r.code).toBe(2)
    expect(r.out).toContain('The step build failed.')
    expect(r.calls).not.toContain('push v1.4.0')
  })

  it('shows and runs each record command', async () => {
    const root = repo(withWeb({ record: ['rec {tag}', 'rec two'] }))
    expect((await deploy(root, ['show', 'web'])).out).toContain('\nRecord: rec v1.4.0; rec two')
    const r = await deploy(root, ['release', 'web', '--rung', 'fix'], {
      rules: { ...passing, rec: PASS },
    })
    expect(r.calls.slice(-2)).toEqual(['rec v1.4.0', 'rec two'])
  })

  it('stops with exit 2 when a record command fails, and runs no command after it', async () => {
    const root = repo(withWeb({ record: ['rec one', 'rec two'] }))
    const r = await deploy(root, ['release', 'web', '--rung', 'fix'], {
      rules: { ...passing, 'rec one': { ok: false, out: 'denied' } },
    })
    expect(r.code).toBe(2)
    expect(r.out).toContain('but the record command failed.')
    expect(r.calls).not.toContain('rec two')
  })

  it('gives the verdict of each end as JSON', async () => {
    const verdict = async (argv: string[], rules: object = {}, typed?: string[]) => {
      const args = [...argv, '--rung', 'fix', '--json']
      const r = await deploy(repo(), args, { rules: { ...passing, ...rules }, typed })
      const report = JSON.parse(r.out) as { verdict: string; stages: object }
      return [r.code, report.verdict, Object.keys(report.stages)]
    }
    const run = ['run', 'web']
    expect(await verdict([...run, '--dry-run'])).toEqual([0, 'dry run', ['deploy']])
    expect(await verdict(run, {}, ['n'])).toEqual([1, 'cancelled', ['deploy']])
    expect(await verdict(run, {}, [' Y '])).toEqual([
      0,
      'done',
      ['deploy', 'steps', 'release', 'record'],
    ])
    expect(await verdict(run, { health: { ok: false } }, ['y'])).toEqual([
      1,
      'open',
      ['deploy', 'steps', 'release'],
    ])
    expect(await verdict(['release', 'web'], { record: { ok: false } })).toEqual([
      2,
      'record failed',
      ['release', 'record'],
    ])
  })

  it('leaves out a step that does not apply, and shows the question of an ask step', async () => {
    const steps = [
      { id: 'skip', title: 'S', run: 's', when: { run: 'no' } },
      { id: 'take', title: 'T', run: 't {short}', when: { run: 'yes' } },
      { id: 'say', title: 'Say', ask: 'Tell {tag}?' },
    ]
    const rules = { ...passing, yes: PASS, t: PASS }
    const root = repo(withWeb({ steps }))
    const dry = await deploy(root, ['run', 'web', '--dry-run', '--rung', 'fix'], { rules })
    expect(dry.out.split('\n').slice(-3)).toEqual([
      '== Deploy steps (dry run)',
      `  t ${SHORT}`,
      '  ask: Tell v1.4.0?',
    ])
    const r = await deploy(root, ['run', 'web', '--rung', 'fix'], { rules, typed: ['y', 'na'] })
    expect(r.questions).toEqual(['Run 2 deploy steps of web? [y/N]', 'Tell v1.4.0? [done/no/na]'])
    expect(r.out).toContain('n/a      * say                    Say')
    expect(r.out).toContain('a person answered')
    expect(r.code).toBe(0)
  })
})

describe('what deploy reads', () => {
  const rungOf = async (rules: object, config: unknown = CONFIG) => {
    const argv = ['check', 'web', '--rung', 'auto', '--json', '--ci']
    const r = await deploy(repo(config), argv, { rules: { ...passing, ...rules } })
    return (JSON.parse(r.out) as { rung: string }).rung
  }
  const list = `git rev-list --max-count=101 ${SINCE}..HEAD`

  it('takes the rung feature when a commit or its pull request is not known', async () => {
    expect(await rungOf({ [list]: { ok: false } })).toBe('feature')
    expect(await rungOf({ [list]: { ok: true, out: 'a\n'.repeat(101) } })).toBe('feature')
    const commits = { [list]: { ok: true, out: 'a\nb' } }
    const pulls = 'gh api repos/acme/shop/commits'
    const one = (out: string) => (cmd: string) => ({
      ok: true,
      out: cmd.includes('/a/') ? '[{"n":1,"l":["size:fix"]}]' : out,
    })
    expect(await rungOf({ ...commits, [pulls]: one('[{"n":1,"l":["size:fix"]}]') })).toBe('fix')
    for (const out of ['', '[]', 'no json']) {
      expect(await rungOf({ ...commits, [pulls]: one(out) }), out).toBe('feature')
    }
    expect(await rungOf({ ...commits, [pulls]: { ok: false } })).toBe('feature')
    expect(await rungOf({ 'last-deploy web': { ok: true, out: 'null' } })).toBe('feature')
  })

  it('fetches a commit that is not here, and does not know the files when git cannot compare', async () => {
    const r = await deploy(repo(), ['show', 'web', '--json'], {
      rules: {
        [`git cat-file -e ${SINCE}^{commit}`]: { ok: false },
        [`git diff --name-only ${SINCE} HEAD`]: { ok: false },
      },
    })
    expect(r.calls).toContain(`git fetch -q origin ${SINCE}`)
    expect(JSON.parse(r.out)).toMatchObject({ since: SINCE, changed: null })
    const odd = await deploy(repo(), ['show', 'web', '--json'], {
      rules: { 'last-deploy web': { ok: true, out: 'a; rm x' } },
    })
    expect(JSON.parse(odd.out).since).toBe(null)
  })

  it('reads the repo from the remote and the version from a text file', async () => {
    const config = {
      deploy: {
        version: 'VERSION',
        targets: { web: { title: '{repo} {tag} {version}' } },
      },
    }
    const title = async (version: string, remote?: string) => {
      const rules = {
        'git remote get-url origin': { ok: true, out: remote ?? 'git@github.com:acme/shop.git' },
      }
      return (await deploy(repo(config, { VERSION: version }), ['show'], { rules })).out
        .split('\n')[0]!
        .slice(11)
    }
    expect(await title(' 2.0 \n')).toBe('acme/shop v2.0 2.0')
    expect(await title('', 'https://github.com/a/b')).toBe('a/b {tag} {version}')
    expect(await title('1', 'git@x.test:a/b.git')).toBe(' v1 1')
    const gone = await deploy(repo(config), ['show'])
    expect(gone.err).toContain('cannot read the version file VERSION')
  })

  it('refuses a version file that is not JSON, and takes no version from other JSON', async () => {
    const show = (text: string) => deploy(repo(CONFIG, { 'package.json': text }), ['show'])
    const bad = await show('{"version": 1.4.0}')
    expect([bad.code, bad.err]).toEqual([3, 'error: the version file package.json is not JSON'])
    for (const text of ['null', '3', '{}', '{"version": 2}'])
      expect((await show(text)).out).toContain('The web app at {tag}')
  })

  it('takes a typed answer in capital letters', async () => {
    for (const [answer, code] of [
      [' Done ', 0],
      ['NA', 0],
      ['No', 1],
      ['constructor', 1],
    ] as const) {
      const r = await deploy(repo(), ['check', 'web'], { rules: passing, typed: [answer] })
      expect(r.code, answer).toBe(code)
    }
  })

  it('refuses an accept with no owner, and says who the user is', async () => {
    const argv = ['check', 'web', '--accept', 'x', '--reason', 'r']
    const { owner: _owner, ...rest } = CONFIG.deploy
    expect((await deploy(repo({ deploy: rest }), argv)).err).toContain('deploy.owner is not set')
    expect((await deploy(repo(), argv)).err).toContain('you are unknown')
    // In CI the gh login is not the user, because it can be the login of a bot.
    const rules = { ...passing, 'gh api user --jq .login': { ok: true, out: 'sam' } }
    expect((await deploy(repo(), argv, { rules })).err).toBe('')
    expect((await deploy(repo(), argv, { rules, env: { CI: '1' } })).err).toContain(
      'you are unknown',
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
