import { describe, expect, it } from 'vitest'
import { parseChecklistFile } from '../../src/deploy/checklist-file'
import { blockers, planFor, readDeploy, rungOf, skipReason, type Item } from '../../src/deploy/plan'
import { CONFIG, repo } from './helpers'

const config = readDeploy(CONFIG.deploy)

describe('skipReason', () => {
  const ctx = { rung: 'fix' as const, changed: ['app/x.ts'], ci: false }
  it('skips by rung, by changed path, by command and by place', () => {
    const db: Item = { id: 'db', title: 'db', ask: '?', when: { paths: ['db/**'] } }
    expect(skipReason(db, ctx)).toBe('no change triggers it')
    expect(skipReason(db, { ...ctx, changed: ['db/1.sql'] })).toBeUndefined()
    expect(skipReason(db, { ...ctx, changed: null })).toBeUndefined()
    const flag: Item = { id: 'f', title: 'f', ask: '?', when: { rung: 'feature' } }
    expect(skipReason(flag, ctx)).toBe('rung feature and up')
    expect(skipReason(flag, { ...ctx, rung: 'feature' })).toBeUndefined()
    const local: Item = { id: 'l', title: 'l', run: 'x', local: true }
    expect(skipReason(local, { ...ctx, ci: true })).toBe('local only')
    expect(skipReason(local, ctx)).toBeUndefined()
    const both: Item = { id: 'b', title: 'b', ask: '?', when: { paths: ['db/**'], run: 'grep' } }
    expect(skipReason(both, ctx, true)).toBeUndefined()
    expect(skipReason(both, ctx, false)).toBe('no change triggers it')
  })
})

describe('blockers', () => {
  it('counts each blocking item that is not done', () => {
    const r = (state: string, blocking?: boolean) =>
      ({ item: { id: state, title: state, run: 'x', blocking }, state, detail: '' }) as never
    const results = [
      r('done'),
      r('n/a'),
      r('accepted'),
      r('not done', false),
      r('no answer'),
      r('not done'),
    ]
    expect(blockers(results).map((x: { state: string }) => x.state)).toEqual([
      'no answer',
      'not done',
    ])
  })
})

describe('rungOf', () => {
  it('is the highest rung label, and feature for no label', () => {
    expect(rungOf([['rung:fix'], ['rung:patch', 'bug']])).toBe('fix')
    expect(rungOf([['rung:win'], ['rung:fix']])).toBe('win')
    expect(rungOf([['rung:fix'], []])).toBe('feature')
    expect(rungOf([['rung:huge']])).toBe('feature')
    expect(rungOf([])).toBe('feature')
    expect(rungOf([['size:patch']], 'size:{rung}')).toBe('patch')
  })
})

describe('readDeploy and planFor', () => {
  it('joins the shared items and the items of the target', () => {
    const plan = planFor(config, 'web', repo())
    expect(plan.deploy.map(i => i.id)).toEqual(['clean', 'gate-green', 'flag-off', 'db'])
    expect(plan.steps.map(i => i.id)).toEqual(['build', 'push'])
    expect(plan.release.map(i => i.id)).toEqual(['health'])
    expect(plan.record).toEqual(['record {target} {sha}'])
    expect(planFor(config, 'docs', repo()).record).toEqual([])
    expect(() => planFor(config, 'moon', repo())).toThrow(
      /no target moon; the targets are web, docs/,
    )
  })

  it('refuses an item with no id, with run and ask, a bad rung and an id two times', () => {
    const bad = (item: unknown) => readDeploy({ targets: { web: { steps: [item] } } }) && undefined
    expect(() => bad({ title: 'x', run: 'x' })).toThrow(/targets\.web\.steps\[0\]\.id/)
    expect(() => bad({ id: 'x', title: 'x', run: 'x', ask: 'x' })).toThrow(/one of run or ask/)
    expect(() => bad({ id: 'x', title: 'x', run: 'x', when: { rung: 'huge' } })).toThrow(
      /when\.rung/,
    )
    expect(() => readDeploy({ targets: {} })).toThrow(/at least one target/)
    expect(() => readDeploy(undefined)).toThrow(/deploy init/)
    const twice = readDeploy({
      checklist: { deploy: [{ id: 'a', title: 'a', run: 'a' }] },
      targets: { web: { checklist: { deploy: [{ id: 'a', title: 'a', run: 'a' }] } } },
    })
    expect(() => planFor(twice, 'web', repo())).toThrow(/the id a two times/)
  })
})

describe('each error of readDeploy', () => {
  const KEY = '.skillsaw/config.json: deploy'
  const item = { id: 'a', title: 'A', run: 'a' }
  const step = (over: Record<string, unknown>) => ({
    targets: { web: { steps: [{ ...item, ...over }] } },
  })
  const web = (over: Record<string, unknown>) => ({ targets: { web: over } })

  it.each<[unknown, string]>([
    [[], ' must be an object'],
    [{ owner: 1 }, '.owner must be text'],
    [{ version: 1, repo: 'x' }, '.version must be text'],
    [{ repo: 'x' }, '.repo must be owner/name'],
    [{ version: '/etc/x', targets: 1 }, '.version must be a path in the repo'],
    [{ version: 'a/../..' }, '.version must be a path in the repo'],
    [{ targets: [] }, '.targets must have at least one target'],
    [{ targets: { 'a b': {} } }, '.targets.a b must have a name of letters, digits and hyphens'],
    [{ targets: { web: 1 } }, '.targets.web must be an object'],
    [web({ title: 1 }), '.targets.web.title must be text'],
    [web({ paths: 'x' }), '.targets.web.paths must be a list of globs'],
    [web({ since: 1 }), '.targets.web.since must be a command'],
    [web({ checklistFile: 1 }), '.targets.web.checklistFile must be a path'],
    [web({ vars: { a: 1 } }), '.targets.web.vars must be an object of text values'],
    [web({ vars: [] }), '.targets.web.vars must be an object of text values'],
    [web({ checklist: 1 }), '.targets.web.checklist must be an object with deploy and release'],
    [web({ checklist: { deploy: 1 } }), '.targets.web.checklist.deploy must be a list of items'],
    [web({ record: 'x' }), '.targets.web.record must be a list of commands'],
    [web({ steps: [1] }), '.targets.web.steps[0] must be an object'],
    [step({ title: 1 }), '.targets.web.steps[0].title must be text'],
    [step({ run: 1 }), '.targets.web.steps[0] must have one of run or ask, as text'],
    [step({ blocking: 1 }), '.targets.web.steps[0].blocking must be true or false'],
    [step({ local: 1 }), '.targets.web.steps[0].local must be true or false'],
    [
      step({ retry: { times: '1' } }),
      '.targets.web.steps[0].retry must be an object with the numbers times and every',
    ],
    [
      step({ retry: { every: -1 } }),
      '.targets.web.steps[0].retry must be an object with the numbers times and every',
    ],
    [
      step({ retry: null }),
      '.targets.web.steps[0].retry must be an object with the numbers times and every',
    ],
    [step({ when: 1 }), '.targets.web.steps[0].when must be an object'],
    [step({ when: { paths: 1 } }), '.targets.web.steps[0].when.paths must be a list of globs'],
    [step({ when: { run: 1 } }), '.targets.web.steps[0].when.run must be text'],
    [{ targets: { web: {} }, vars: 1 }, '.vars must be an object of text values'],
    [{ targets: { web: {} }, record: 1 }, '.record must be a list of commands'],
    [
      { targets: { web: {} }, checklist: { release: [{}] } },
      '.checklist.release[0].id must be a word with letters, digits and hyphens',
    ],
  ])('%j', (value, message) => {
    expect(() => readDeploy(value)).toThrow(new Error(`${KEY}${message}`))
  })

  it('keeps the values of a good key', () => {
    const steps = [{ ...item, retry: { times: 2 }, when: { rung: 'fix', paths: ['a'], run: 'b' } }]
    const good = { owner: 'sam', vars: { a: 'b' }, targets: { web: { title: 'W', steps } } }
    expect(readDeploy(good)).toEqual(good)
    const empty = readDeploy({ targets: { web: {} } })
    expect(planFor(empty, 'web', repo())).toEqual({
      name: 'web',
      target: { vars: undefined },
      paths: ['**'],
      deploy: [],
      steps: [],
      release: [],
      record: [],
    })
  })
})

const FILE = `---
app: web
paths:
  - 'apps/web/**'
  - "packages/ui/**"
owner: '@acme/web-team'
---

# Release checklist: web

## Before the release

- [ ] **Blocking.** CI passes on the release commit. Check: \`gh-ci-passed <sha>\`.
- [ ] **Blocking.** Each migration can go back. Only when: the release has a migration.
- [ ] The changelog has an entry for each change. Check: \`CHANGELOG.md\`.

## The release

- [ ] Deploy to staging, then run the smoke test.
- [ ] Deploy to production.

## After the release

- [ ] The error rate stays at its usual level for 30 minutes. Check: the error dashboard.
- [ ] Tell support what changed.
- [ ] Tell support what changed.
`

describe('parseChecklistFile', () => {
  it('reads the paths and turns each section into a stage', () => {
    const f = parseChecklistFile(FILE, '.skillsaw/release-checklists/web.md')
    expect(f.app).toBe('web')
    expect(f.paths).toEqual(['apps/web/**', 'packages/ui/**'])
    expect(f.deploy).toEqual([
      {
        id: 'ci-passes-on-the-release-commit',
        title: 'CI passes on the release commit.',
        run: 'gh-ci-passed {sha}',
        blocking: true,
      },
      {
        id: 'each-migration-can-go-back',
        title: 'Each migration can go back.',
        ask: 'Only when the release has a migration: Each migration can go back.',
        blocking: true,
      },
      {
        id: 'the-changelog-has-an-entry-for',
        title: 'The changelog has an entry for each change.',
        ask: 'The changelog has an entry for each change. Check: `CHANGELOG.md`.',
        blocking: false,
      },
    ])
    expect(f.steps.map(s => [s.id, s.ask, s.blocking])).toEqual([
      ['deploy-to-staging-then-run-the', 'Deploy to staging, then run the smoke test.', true],
      ['deploy-to-production', 'Deploy to production.', true],
    ])
    // After the release, each item counts for the verdict Done.
    expect(f.release.map(s => [s.id, s.blocking])).toEqual([
      ['the-error-rate-stays-at-its', true],
      ['tell-support-what-changed', true],
      ['tell-support-what-changed-2', true],
    ])
    expect(f.release[0]!.ask).toBe(
      'The error rate stays at its usual level for 30 minutes. Check: the error dashboard.',
    )
  })

  it('reads a file with no front matter, two marks in one line and a title with no letter', () => {
    const text =
      '# x\n- [ ] Not in a stage\n## Other\n- [ ] No\n## BEFORE the release\ntext\n' +
      '- [x] Tell them. Check: `run <tag> now`. Only when: it is late.\n- [ ] ***\n' +
      '- [ ] Look. Check: `one`\n- [ ] Run. Check: `do <version>`\n'
    const f = parseChecklistFile(text, 'x.md')
    expect([f.app, f.paths, f.steps, f.release]).toEqual([undefined, [], [], []])
    expect(f.deploy).toEqual([
      {
        id: 'tell-them',
        title: 'Tell them.',
        ask: 'Only when it is late: Tell them. Check: `run <tag> now`.',
        blocking: false,
      },
      { id: 'item', title: '***', ask: '***', blocking: false },
      { id: 'look', title: 'Look.', ask: 'Look. Check: `one`', blocking: false },
      { id: 'run', title: 'Run.', run: 'do {version}', blocking: false },
    ])
    const keys = '---\npaths:\n  - a\nowner:\n  - b\n\napp: "w"\n  - c\n---\n'
    expect(parseChecklistFile(keys, 'x.md')).toMatchObject({ app: 'w', paths: ['a'] })
  })

  it('adds the items of the file to the plan, and its paths when the target has none', () => {
    const root = repo(undefined, { '.skillsaw/release-checklists/web.md': FILE })
    const cfg = readDeploy({
      targets: {
        web: {
          checklistFile: '.skillsaw/release-checklists/web.md',
          steps: [{ id: 'tag', title: 'Tag', run: 'tag' }],
        },
      },
    })
    const plan = planFor(cfg, 'web', root)
    expect(plan.paths).toEqual(['apps/web/**', 'packages/ui/**'])
    expect(plan.deploy).toHaveLength(3)
    expect(plan.steps.map(s => s.id)).toEqual([
      'deploy-to-staging-then-run-the',
      'deploy-to-production',
      'tag',
    ])
    expect(plan.release).toHaveLength(3)
    const missing = readDeploy({ targets: { web: { checklistFile: 'nope.md' } } })
    expect(() => planFor(missing, 'web', root)).toThrow(/nope\.md/)
    expect(() => readDeploy({ targets: { web: { checklistFile: '../x.md' } } })).toThrow(
      /checklistFile/,
    )
  })
})
