import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { branchChange } from '../../src/ladder/diff'
import { matchesAny } from '../../src/ladder/glob'
import {
  countDiff,
  decide,
  decisionText,
  defaultLadder,
  readLadder,
  type Ladder,
} from '../../src/ladder/ladder'
import { realExec } from '../../src/polish/exec'

const LADDER: Ladder = readLadder({
  limits: { lines: 200, files: 10, ignore: ['**/tests/**', '**/*.test.*', 'pnpm-lock.yaml'] },
  rungs: {
    patch: { test: 'existing', polish: 'none' },
    fix: { test: 'repro', polish: 'once', level: 'medium' },
    win: { test: 'first', polish: 'once', level: 'medium', changeset: true },
    feature: { chain: ['idea', 'prd', 'tickets', 'pr', 'one-pager'] },
  },
  raise: [
    {
      id: 'database',
      to: 'win',
      why: 'A database migration',
      paths: ['db/migrations/**'],
      security: 'high',
    },
    { id: 'dependency', to: 'feature', why: 'A new dependency', paths: ['pnpm-lock.yaml'] },
    {
      id: 'decision',
      to: 'feature',
      why: 'A recorded decision',
      paths: ['docs/adr/**'],
      ask: 'Does the change go against an ADR?',
    },
    {
      id: 'process',
      to: 'feature',
      why: 'A business process',
      ask: 'Does the change make a business process different?',
    },
    { id: 'size', to: 'feature', why: 'Over the size limit', size: true },
  ],
  branch: '{rung}/{slug}',
  label: 'rung:{rung}',
})

const change = (files: [string, number][]) =>
  countDiff(
    files.map(([path, lines]) => ({ path, lines })),
    LADDER.limits.ignore,
  )

describe('the globs of the ladder', () => {
  it('match a folder, a file type and a single segment', () => {
    expect(matchesAny('db/migrations/0001.sql', ['db/migrations/**'])).toBe(true)
    expect(matchesAny('app/tests/a.ts', ['**/tests/**'])).toBe(true)
    expect(matchesAny('a.test.ts', ['**/*.test.*'])).toBe(true)
    expect(matchesAny('src/a.ts', ['src/*.ts'])).toBe(true)
    expect(matchesAny('src/x/a.ts', ['src/*.ts'])).toBe(false)
    expect(matchesAny('src/ab.ts', ['src/?b.ts', 'src/?.ts'])).toBe(true)
    expect(matchesAny('src/ab.ts', ['src/?.ts'])).toBe(false)
    expect(matchesAny('src//b', ['src/?b'])).toBe(false)
    expect(matchesAny('src/a/b.ts', ['src/**'])).toBe(true)
    expect(matchesAny('src/a', ['s**/a'])).toBe(true)
    expect(matchesAny('docs/indexXhtml', ['docs/index.html'])).toBe(false)
    expect(matchesAny('src/{a,b}.ts', ['src/{a,b}.ts'])).toBe(true)
    expect(matchesAny('src/a.ts', ['src/{a,b}.ts'])).toBe(false)
  })
})

describe('countDiff', () => {
  it('counts the lines and the files, and not the ignored ones', () => {
    const c = change([
      ['src/a.ts', 12],
      ['src/tests/a.test.ts', 400],
      ['pnpm-lock.yaml', 900],
    ])
    expect(c).toMatchObject({ lines: 12, counted: ['src/a.ts'] })
    expect(c.ignored).toEqual(['src/tests/a.test.ts', 'pnpm-lock.yaml'])
    expect(c.files).toEqual(['src/a.ts', 'src/tests/a.test.ts', 'pnpm-lock.yaml'])
  })
})

describe('decide', () => {
  it('keeps the claim when no rule raises it', () => {
    const d = decide(LADDER, change([['src/a.ts', 12]]), {
      claim: 'fix',
      answers: { process: false, decision: false },
    })
    expect(d).toMatchObject({ rung: 'fix', computed: 'fix', raised: [], open: [] })
    expect(d.settings).toEqual({ test: 'repro', polish: 'once', level: 'medium' })
  })

  it('raises the rung for a path, with the highest security level', () => {
    const d = decide(LADDER, change([['db/migrations/0002.sql', 4]]), {
      claim: 'patch',
      answers: { process: false },
    })
    expect(d.rung).toBe('win')
    expect(d.raised).toEqual([
      expect.objectContaining({ id: 'database', to: 'win', by: 'paths', security: 'high' }),
    ])
    expect(d.raised[0]!.files).toEqual(['db/migrations/0002.sql'])
    expect(d.security).toBe('high')
  })

  it('raises the rung to feature when the change is over a limit', () => {
    const files = Array.from({ length: 11 }, (_, i) => [`src/f${i}.ts`, 1] as [string, number])
    expect(decide(LADDER, change(files), { claim: 'fix', answers: {} }).rung).toBe('feature')
    const big = decide(LADDER, change([['src/a.ts', 201]]), { claim: 'fix', answers: {} })
    expect(big.raised.map(r => [r.id, r.by])).toEqual([['size', 'size']])
    expect(big.size).toMatchObject({ lines: 201, files: 1, overLines: true, overFiles: false })
  })

  it('lists an open question only when a yes can raise the rung', () => {
    const d = decide(LADDER, change([['src/a.ts', 3]]), { claim: 'fix', answers: {} })
    expect(d.open.map(o => o.id)).toEqual(['decision', 'process'])
    const yes = decide(LADDER, change([['src/a.ts', 3]]), {
      claim: 'fix',
      answers: { process: true, decision: false },
    })
    expect(yes).toMatchObject({ rung: 'feature', open: [] })
    expect(yes.raised.map(r => [r.id, r.by])).toEqual([['process', 'ask']])
    // A path already raised the rung to feature: no question can raise it more.
    const lock = decide(LADDER, change([['pnpm-lock.yaml', 3]]), { claim: 'fix', answers: {} })
    expect(lock).toMatchObject({ rung: 'feature', open: [] })
    // A path of the rule fires it: its question goes away.
    const adr = decide(LADDER, change([['docs/adr/0001.html', 3]]), {
      claim: 'fix',
      answers: {},
    })
    expect(adr.raised.map(r => r.id)).toEqual(['decision'])
  })

  it('keeps a lower rung only with a reason, and shows the override', () => {
    const files = change([['db/migrations/0002.sql', 4]])
    const answers = { process: false, decision: false }
    expect(() => decide(LADDER, files, { claim: 'fix', answers, keep: 'fix' })).toThrow(/reason/)
    const kept = decide(LADDER, files, {
      claim: 'fix',
      answers,
      keep: 'fix',
      reason: 'The migration only adds an index.',
    })
    expect(kept).toMatchObject({
      rung: 'fix',
      computed: 'win',
      override: { from: 'win', to: 'fix', reason: 'The migration only adds an index.' },
    })
    expect(decide(LADDER, files, { claim: 'fix', answers, keep: 'feature' })).toMatchObject({
      rung: 'feature',
      override: undefined,
    })
  })

  it('refuses an answer for a rule with no question', () => {
    expect(() =>
      decide(LADDER, change([['src/a.ts', 3]]), { claim: 'fix', answers: { size: true } }),
    ).toThrow(/size/)
  })
})

describe('readLadder', () => {
  it('refuses a bad rung, a rule with no trigger and a bad limit', () => {
    const base = defaultLadder({ adr: 'docs/adr', prd: 'docs/prd' })
    expect(() =>
      readLadder({ ...base, raise: [{ id: 'x', to: 'huge', why: 'x', size: true }] }),
    ).toThrow(/raise\[0\]\.to/)
    expect(() => readLadder({ ...base, raise: [{ id: 'x', to: 'win', why: 'x' }] })).toThrow(
      /raise\[0\]/,
    )
    expect(() => readLadder({ ...base, limits: { lines: 'many', files: 1, ignore: [] } })).toThrow(
      /limits\.lines/,
    )
    expect(() => readLadder(undefined)).toThrow(/ladder init/)
  })

  it('the default ladder uses the folders of the ADRs and the PRDs', () => {
    const d = defaultLadder({ adr: 'decisions', prd: 'docs/prd' })
    expect(readLadder(d).raise.find(r => r.id === 'decision')?.paths).toEqual([
      'decisions/**',
      'docs/prd/**',
    ])
  })

  it('the default chain of a Feature builds each ticket with implement, before the pull request', () => {
    const d = readLadder(defaultLadder({ adr: 'docs/adr', prd: 'docs/prd' }))
    expect(d.rungs.feature.chain).toEqual([
      'idea',
      'prd',
      'tickets',
      'implement',
      'pr',
      'one-pager',
    ])
  })
})

// The command runs git in a real repo in a temporary folder. It calls no network.
function git(root: string, ...args: string[]): string {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' })
}

function repo(config?: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-ladder-'))
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'config', 'user.name', 'Sam')
  git(root, 'config', 'user.email', 'sam@example.com')
  write(root, 'README.md', 'A repo.\n')
  if (config) write(root, '.skillsaw/config.json', JSON.stringify(config, null, 2))
  git(root, 'add', '-A')
  git(root, 'commit', '-q', '-m', 'start')
  git(root, 'checkout', '-q', '-b', 'fix/hold-queue')
  return root
}

function write(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

async function run(root: string, ...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const code = await main(argv, { cwd: root, out: l => out.push(l), err: l => err.push(l) })
  return { code, out: out.join('\n'), err: err.join('\n') }
}

const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i}`).join('\n') + '\n'

describe('each error of readLadder', () => {
  const rule = { id: 'a', to: 'fix', why: 'A', size: true }
  const good = { limits: { lines: 1, files: 1 }, rungs: {} }
  const KEY = '.skillsaw/config.json: ladder'

  it.each([
    [3, ' must be an object'],
    [{ ...good, limits: [] }, '.limits must be an object'],
    [{ ...good, limits: { lines: 1, files: -1 } }, '.limits.files must be a number'],
    [
      { ...good, limits: { lines: 1, files: 1, ignore: [2] } },
      '.limits.ignore must be a list of globs',
    ],
    [{ ...good, rungs: null }, '.rungs must be an object'],
    [{ ...good, rungs: { win: 'x' } }, '.rungs.win must be an object'],
    [{ ...good, raise: {} }, '.raise must be a list of rules'],
    [{ ...good, raise: [rule, null] }, '.raise[1] must be an object'],
    [{ ...good, raise: [{ ...rule, id: '' }] }, '.raise[0].id must be text'],
    [{ ...good, raise: [{ ...rule, id: 4 }] }, '.raise[0].id must be text'],
    [{ ...good, raise: [{ ...rule, why: undefined }] }, '.raise[0].why must be text'],
    [{ ...good, raise: [{ ...rule, paths: 'a' }] }, '.raise[0].paths must be a list of globs'],
    [{ ...good, raise: [{ ...rule, ask: 1 }] }, '.raise[0].ask must be text'],
    [{ ...good, raise: [{ ...rule, size: 1 }] }, '.raise[0].size must be true or false'],
    [{ ...good, raise: [{ ...rule, security: 1 }] }, '.raise[0].security must be text'],
    [
      { ...good, raise: [{ ...rule, size: false, paths: [], ask: '' }] },
      '.raise[0] needs a trigger: paths, ask or size',
    ],
    [{ ...good, raise: [rule, rule] }, '.raise has the id a two times'],
    [{ ...good, branch: 1 }, '.branch must be text'],
    [{ ...good, label: null }, '.label must be text'],
    // The first bad key gives the error.
    [{ ...good, raise: [{ to: 'x', paths: 1 }], label: 1 }, '.raise[0].id must be text'],
  ])('%j', (value, message) => {
    expect(() => readLadder(value)).toThrow(new Error(`${KEY}${message}`))
  })

  it('gives a default for each key that is not there', () => {
    expect(readLadder({ ...good, raise: [rule] })).toEqual({
      limits: { lines: 1, files: 1, ignore: [] },
      rungs: { patch: {}, fix: {}, win: {}, feature: {} },
      raise: [rule],
      branch: '{rung}/{slug}',
      label: 'rung:{rung}',
    })
  })
})

describe('the default ladder', () => {
  it('is a new value for each call', () => {
    const docs = { adr: 'docs/adr', prd: 'docs/prd' }
    const [a, b] = [defaultLadder(docs), defaultLadder(docs)]
    expect(a).toEqual(b)
    expect(readLadder(JSON.parse(JSON.stringify(a)))).toEqual(a)
    expect(a.limits.ignore).not.toBe(b.limits.ignore)
    expect(a.rungs.patch).not.toBe(b.rungs.patch)
    expect(a.raise[0]).not.toBe(b.raise[0])
  })
})

describe('the security level and the text of a decision', () => {
  const rules = (levels: (string | undefined)[]) =>
    readLadder({
      limits: { lines: 5, files: 1 },
      rungs: { win: { retries: 3, changeset: false, chain: ['a', 'b'] } },
      raise: levels.map((security, i) => ({
        id: `r${i}`,
        to: i ? 'fix' : 'win',
        why: `Rule ${i}`,
        paths: ['a.ts'],
        security,
      })),
      branch: '{rung}/{slug}-{other}',
    })
  const one = countDiff([{ path: 'a.ts', lines: 1 }], [])

  it('takes the highest level, and puts a level that it does not know last', () => {
    const level = (...levels: (string | undefined)[]) =>
      decide(rules(levels), one, { claim: 'patch', answers: {} }).security
    expect(level('low', 'max', 'high')).toBe('max')
    expect(level('odd', 'low')).toBe('low')
    expect(level('odd')).toBe('odd')
    expect(level(undefined)).toBe(undefined)
  })

  it('gives each line in order', () => {
    const ladder = readLadder({
      ...rules(['high', undefined]),
      raise: [
        ...rules(['high', undefined]).raise,
        { id: 'asked', to: 'fix', why: 'Asked', ask: 'Yes?' },
        { id: 'big', to: 'fix', why: 'Big', size: true },
        { id: 'open', to: 'feature', why: 'Open', ask: 'Really?' },
        { id: 'low', to: 'fix', why: 'Low', ask: 'Not shown?' },
      ],
    })
    const change = countDiff(
      ['a.ts', 'b.ts', 'c.md'].map(path => ({ path, lines: 1 })),
      ['*.md'],
    )
    const d = decide(ladder, change, { claim: 'patch', answers: { asked: true } })
    expect(d.size).toEqual({ lines: 2, files: 2, overLines: false, overFiles: true })
    expect(decisionText(ladder, d, change, 'x')).toEqual([
      'Rung: win',
      'Claim: patch',
      'Size: 2 lines in 2 files. Limits: 5 lines, 1 file. Not counted: 1 file.',
      'Raised to win by r0: Rule 0. Files: a.ts.',
      'Raised to fix by r1: Rule 1. Files: a.ts.',
      'Raised to fix by asked: Asked. The person answered yes.',
      'Raised to fix by big: Big.',
      'Security pass: high.',
      'Settings of win: retries 3, changeset no, chain a → b.',
      'Branch: win/x-{other}',
      'Label: rung:win',
      'Open question (open): Really?',
      '  A yes raises the change to feature. Run again with --answer open=yes or --answer open=no.',
    ])
    const kept = decide(ladder, one, { claim: 'win', answers: {}, keep: 'fix', reason: ' small ' })
    expect(
      decisionText(ladder, kept, one, undefined).filter(l => /^(Over|Bran|Sett)/.test(l)),
    ).toEqual(['Override: the rung stays at fix, not win. Reason: small', 'Settings of fix: none.'])
    const higher = decide(ladder, one, { claim: 'win', answers: {}, keep: 'feature' })
    expect([higher.rung, higher.override]).toEqual(['feature', undefined])
  })
})

describe('branchChange', () => {
  it('counts the lines of each kind of new file, and a deleted and a binary file', () => {
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-ladder-'))
    git(root, 'init', '-q', '-b', 'main')
    git(root, 'config', 'user.name', 'Sam')
    git(root, 'config', 'user.email', 'sam@example.com')
    writeFileSync(join(root, 'old.txt'), 'a\nb\n')
    writeFileSync(join(root, 'image.bin'), 'a\0b')
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'start')
    rmSync(join(root, 'old.txt'))
    writeFileSync(join(root, 'image.bin'), 'a\0c')
    writeFileSync(join(root, 'tab\tname.txt'), 'x\n')
    git(root, 'add', '-A')
    writeFileSync(join(root, 'empty.txt'), '')
    writeFileSync(join(root, 'new.bin'), 'a\0\n\n')
    writeFileSync(join(root, 'no-newline.txt'), 'a\nb')
    writeFileSync(join(root, 'z.txt'), 'a\nb\n')
    symlinkSync('nowhere', join(root, 'link'))
    expect(branchChange(realExec, root, 'HEAD')).toEqual([
      { path: 'empty.txt', lines: 0 },
      { path: 'image.bin', lines: 0 },
      { path: 'link', lines: 0 },
      { path: 'new.bin', lines: 0 },
      { path: 'no-newline.txt', lines: 2 },
      { path: 'old.txt', lines: 2 },
      { path: 'tab\tname.txt', lines: 1 },
      { path: 'z.txt', lines: 2 },
    ])
    expect(() => branchChange(realExec, root, 'nothing')).toThrow(
      'git cannot compare nothing with the working tree',
    )
  })
})

describe('skillsaw ladder check', () => {
  it('counts the committed, the changed and the new files against the base', async () => {
    const root = repo({ ladder: LADDER })
    write(root, 'src/a.ts', lines(5))
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'a')
    write(root, 'src/a.ts', lines(7)) // two more lines, not committed
    write(root, 'src/b.ts', lines(3)) // a new file, not in git
    write(root, 'src/tests/b.test.ts', lines(50))
    const r = await run(
      root,
      'ladder',
      'check',
      '--json',
      '--answer',
      'process=no',
      '--answer',
      'decision=no',
    )
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    const d = JSON.parse(r.out)
    expect(d).toMatchObject({ rung: 'fix', claim: 'fix', size: { lines: 10, files: 2 } })
    expect(d.files).toEqual(['src/a.ts', 'src/b.ts', 'src/tests/b.test.ts'])
  })

  it('prints the rung, the reason, the settings, the branch and the label', async () => {
    const root = repo({ ladder: LADDER })
    write(root, 'db/migrations/0002.sql', lines(4))
    const r = await run(
      root,
      'ladder',
      'check',
      '--claim',
      'patch',
      '--slug',
      'hold-queue',
      '--answer',
      'process=no',
      '--answer',
      'decision=no',
    )
    expect(r.code).toBe(0)
    expect(r.out).toContain('Rung: win')
    expect(r.out).toContain('Raised to win by database: A database migration.')
    expect(r.out).toContain('Security pass: high.')
    expect(r.out).toContain(
      'Settings of win: test first, polish once, level medium, changeset yes.',
    )
    expect(r.out).toContain('Branch: win/hold-queue')
    expect(r.out).toContain('Label: rung:win')
  })

  it('exits 1 with each open question, and shows how to answer it', async () => {
    const root = repo({ ladder: LADDER })
    write(root, 'src/a.ts', lines(2))
    const r = await run(root, 'ladder', 'check')
    expect(r.code).toBe(1)
    expect(r.out).toContain(
      'Open question (process): Does the change make a business process different?',
    )
    expect(r.out).toContain('--answer process=yes')
  })

  it('prints the override of --keep, and refuses --keep with no reason', async () => {
    const root = repo({ ladder: LADDER })
    write(root, 'db/migrations/0002.sql', lines(4))
    const answers = ['--answer', 'process=no', '--answer', 'decision=no']
    const refused = await run(root, 'ladder', 'check', '--keep', 'fix', ...answers)
    expect(refused.code).toBe(3)
    expect(refused.err).toContain('--reason')
    const kept = await run(
      root,
      'ladder',
      'check',
      '--keep',
      'fix',
      '--reason',
      'The migration only adds an index.',
      ...answers,
    )
    expect(kept.code).toBe(0)
    expect(kept.out).toContain('Rung: fix')
    expect(kept.out).toContain(
      'Override: the rung stays at fix, not win. Reason: The migration only adds an index.',
    )
  })

  it('exits 3 with no ladder, a bad rung or a bad answer', async () => {
    const bare = repo()
    expect((await run(bare, 'ladder', 'check')).code).toBe(3)
    const root = repo({ ladder: LADDER })
    expect((await run(root, 'ladder', 'check', '--claim', 'huge')).code).toBe(3)
    expect((await run(root, 'ladder', 'check', '--answer', 'process=maybe')).code).toBe(3)
    expect((await run(root, 'ladder', 'nope')).code).toBe(3)
  })

  it('uses --base when the repo has no main', async () => {
    const root = repo({ ladder: LADDER })
    git(root, 'branch', '-m', 'main', 'trunk')
    write(root, 'src/a.ts', lines(2))
    expect((await run(root, 'ladder', 'check')).err).toContain('--base')
    const r = await run(root, 'ladder', 'check', '--base', 'trunk', '--json')
    expect(JSON.parse(r.out).size).toMatchObject({ lines: 2, files: 1 })
  })
})

describe('skillsaw ladder init and show', () => {
  it('writes the default ladder, keeps the other keys, and refuses to write it again', async () => {
    const root = repo({ livery: { name: 'Acme', accent: '#e11d48' } })
    const r = await run(root, 'ladder', 'init')
    expect(r.code).toBe(0)
    const config = JSON.parse(readFileSync(join(root, '.skillsaw/config.json'), 'utf8'))
    expect(config.livery.name).toBe('Acme')
    expect(config.ladder.raise.map((x: { id: string }) => x.id)).toEqual([
      'database',
      'auth',
      'dependency',
      'decision',
      'business-process',
      'size',
    ])
    expect((await run(root, 'ladder', 'init')).code).toBe(3)
    const shown = await run(root, 'ladder', 'show')
    expect(shown.code).toBe(0)
    expect(JSON.parse(shown.out).limits.lines).toBe(200)
  })

  it('show exits 1 when the repo has no ladder, so a skill knows to interview', async () => {
    expect((await run(repo(), 'ladder', 'show')).code).toBe(1)
  })
})
