import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lessonsCommand } from '../../src/commands/lessons'
import type { Exec } from '../../src/polish/exec'
import { fakeExec, record } from '../polish/helpers'

const put = (root: string, path: string, data: unknown) => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), typeof data === 'string' ? data : JSON.stringify(data))
}
const repo = () => mkdtempSync(join(tmpdir(), 'skillsaw-lessons-'))
const none = fakeExec(() => ({ code: 1 })).exec

async function run(root: string, argv: string[], exec: Exec = none) {
  const out: string[] = []
  const io = { cwd: root, out: (l: string) => void out.push(l), err: () => {} }
  const code = await lessonsCommand(exec).run(argv, io)
  return { code, out: out.join('\n'), json: () => JSON.parse(out.join('\n')) }
}

const [base] = record().findings
const finding = (over: Record<string, unknown>) => ({ ...base, ...over })
const round = (root: string, branch: string, n: number, findings: unknown[]) =>
  put(root, `.skillsaw/polish/${branch}/round-${n}.record.json`, { ...record(), findings })

const RETRY = 'The retry count does not go back to zero after a success.'

describe('lessons find', () => {
  it('puts together the same metric and the same guide of two changes', async () => {
    const root = repo()
    const cc = (file: string) => finding({ pass: 'Code quality', id: 'CQ-CC', file })
    const guide = (file: string) =>
      finding({ pass: 'Guide: jobs (repo)', file, finding: `A job in ${file} has no limit.` })
    round(root, 'feat-a', 1, [cc('src/a.ts'), cc('src/b.ts'), guide('src/a.ts')])
    round(root, 'feat-b', 1, [cc('src/c.ts'), guide('src/c.ts'), finding({})])
    const found = (await run(root, ['find', '--json'])).json()
    expect(
      found.groups.map((g: { rule: string; changes: string[] }) => [g.rule, g.changes]),
    ).toEqual([
      ['CQ-CC', ['feat-a', 'feat-b']],
      ['Guide: jobs', ['feat-a', 'feat-b']],
    ])
    expect(found.groups[0].mistakes).toHaveLength(3)
    expect(found.rest.map((m: { text: string }) => m.text)).toEqual([RETRY])
  })

  it('counts a finding that stays open in two rounds one time', async () => {
    const root = repo()
    for (const n of [1, 2]) round(root, 'feat-a', n, [finding({ id: 'CQ-CC' })])
    const found = (await run(root, ['find', '--json', '--min', '1'])).json()
    expect(found.groups[0].mistakes).toHaveLength(1)
    expect((await run(root, ['find', '--json'])).json().groups).toEqual([])
  })

  it('reads the ladders of tree.json, and counts a round that is also a record one time', async () => {
    const root = repo()
    const short = { pass: 'Code review', severity: 'Important', file: base!.file, line: 42 }
    const rung = (findings: unknown[]) => ({
      round: 1,
      date: '2026-12-02',
      author: 'Dana',
      url: 'https://claude.ai/artifact/r1',
      head: '3f9c2ab',
      health: [71, 74],
      open: {},
      findings,
    })
    const ladder = (branch: string) => ({
      title: branch,
      branch,
      state: 'merged',
      rungs: [rung([{ ...short, state: 'fixed', finding: RETRY }])],
    })
    put(root, 'docs/tree.json', {
      artifacts: { 'polish/feat-a': ladder('feat/a'), 'polish/feat-b': ladder('feat/b') },
    })
    round(root, 'feat-a', 1, [finding({})])
    const { rest } = (await run(root, ['find', '--json'])).json()
    expect(rest.map((m: { change: string }) => m.change)).toEqual(['feat-a', 'feat-b'])
  })

  it('leaves out a record that is not good', async () => {
    const root = repo()
    put(root, '.skillsaw/polish/feat-a/round-1.record.json', '{')
    put(root, '.skillsaw/polish/feat-a/accepted.json', '{}')
    expect((await run(root, ['find'])).out).toBe('no mistake is in the records')
  })

  it('reads the comments of people, and leaves out the replies and the comments of skillsaw', async () => {
    const root = repo()
    const comment = (id: number, body: string, over = {}) => ({
      id,
      user: { login: 'dana' },
      body,
      path: 'src/a.ts',
      line: id,
      html_url: `https://github.com/acme/widget/pull/${id}#discussion_r${id}`,
      ...over,
    })
    const { exec, calls } = fakeExec(c =>
      c.cmd === 'gh'
        ? {
            stdout: JSON.stringify([
              comment(7, 'Use the clock helper.\n\nNot `new Date()`.'),
              comment(8, 'Done.', { in_reply_to_id: 7 }),
              comment(9, '🟠 **Important** · 🔍 Code review · finding 1 of 3'),
              comment(10, 'x <!-- skillsaw:review {} -->'),
            ]),
          }
        : undefined,
    )
    const argv = ['find', '--json', '--comments', '50', '--repo', 'acme/widget']
    const { rest } = (await run(root, argv, exec)).json()
    expect(rest).toEqual([
      {
        change: '#7',
        from: 'comment',
        file: 'src/a.ts',
        line: 7,
        text: 'Use the clock helper. Not `new Date()`.',
        url: 'https://github.com/acme/widget/pull/7#discussion_r7',
      },
    ])
    expect(calls.filter(c => c.cmd === 'gh')).toHaveLength(1)
    await expect(run(root, ['find', '--comments', '5'])).rejects.toThrow(/give --repo/)
    await expect(run(root, ['find', '--min', '0'])).rejects.toThrow(/--min must be/)
  })

  it('prints each group and the rest as text', async () => {
    const root = repo()
    round(root, 'feat-a', 1, [finding({ id: 'CQ-CC' })])
    round(root, 'feat-b', 1, [finding({ id: 'CQ-CC' }), finding({})])
    const { out } = await run(root, ['find'])
    expect(out).toContain('CQ-CC: in 2 changes\n  feat-a  src/jobs/retry.ts:42  Important: ')
    expect(out).toContain('Other mistakes (1)')
  })
})

describe('the lessons of a repo', () => {
  const lesson = (over: Record<string, unknown> = {}) => ({
    rule: 'Read the time from the `clock` helper.',
    seen: [
      { change: 'feat-a', place: 'src/a.ts:4' },
      { change: '#7', place: 'src/b.ts:9' },
    ],
    level: 'lint',
    file: 'eslint.config.js',
    name: 'no-restricted-globals',
    why: 'A type cannot forbid a global of the language.',
    proof: { command: 'pnpm eslint src/a.ts', output: 'Use clock.now()' },
    ...over,
  })
  const withLint = () => {
    const root = repo()
    put(root, 'eslint.config.js', "export default { 'no-restricted-globals': ['error', 'Date'] }")
    put(root, '.claude/review-guides/jobs.md', '## The clock (Important)')
    return root
  }
  const add = (root: string, over = {}) => {
    put(root, 'lesson.json', lesson(over))
    return run(root, ['add', '--record', 'lesson.json'])
  }

  it('adds a lesson, lists it, and checks that its file still enforces it', async () => {
    const root = withLint()
    expect((await add(root)).out).toBe('L-1: lint, eslint.config.js "no-restricted-globals"')
    expect((await add(root, { rule: 'Close each file.' })).out).toMatch(/^L-2/)
    expect((await run(root, ['list'])).out).toContain('L-1  lint  eslint.config.js')
    expect((await run(root, ['find', '--json'])).json().lessons).toHaveLength(2)
    expect((await run(root, ['check'])).code).toBe(0)
    put(root, 'eslint.config.js', 'export default {}')
    const check = await run(root, ['check'])
    expect(check.code).toBe(1)
    expect(check.out).toContain('L-1: eslint.config.js does not have "no-restricted-globals"')
  })

  it('moves a lesson that came back to a stronger level, and keeps each place', async () => {
    const root = withLint()
    await add(root, {
      level: 'guide',
      file: '.claude/review-guides/jobs.md',
      name: 'The clock',
      proof: undefined,
    })
    const seen = [
      { change: '#7', place: 'src/b.ts:9' },
      { change: '#9', place: 'src/c.ts:2' },
    ]
    await expect(
      add(root, { id: 'L-1', level: 'rule', file: 'lesson.json', name: 'rule' }),
    ).rejects.toThrow(/guide did not stop it. Use a stronger level: design, type, lint, test/)
    expect((await add(root, { id: 'L-1', seen })).out).toMatch(/^L-1: lint/)
    const saved = JSON.parse(readFileSync(join(root, '.skillsaw/lessons.json'), 'utf8'))
    expect(saved.lessons).toHaveLength(1)
    expect(saved.lessons[0].seen).toHaveLength(3)
  })

  it('refuses a lesson that is not complete, and writes nothing', async () => {
    const root = withLint()
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ rule: '' }, /"rule" is necessary/],
      [{ seen: [] }, /"seen" must be a list/],
      [{ level: 'docs' }, /"level" must be one of/],
      [{ file: '../x' }, /"file" must be the path/],
      [{ name: 'other-rule' }, /eslint\.config\.js does not have "other-rule"/],
      [{ why: undefined }, /"why" is necessary/],
      [{ proof: undefined }, /"proof" is necessary for a type, a lint or a test/],
      [{ id: 'L-9' }, /L-9 is not a lesson/],
      [{ rule: 'The clock helper should be utilized, in order to facilitate tests.' }, /rule/],
    ]
    for (const [over, why] of cases) await expect(add(root, over)).rejects.toThrow(why)
    expect(existsSync(join(root, '.skillsaw/lessons.json'))).toBe(false)
    await expect(run(root, ['learn'])).rejects.toThrow(/use `lessons find`/)
  })

  it('names a lesson of the file that is not complete', async () => {
    const root = withLint()
    put(root, '.skillsaw/lessons.json', { version: 1, lessons: [{ id: 'L-3', rule: 'x' }] })
    expect((await run(root, ['check'])).out).toContain('L-3: "seen" must be a list')
    put(root, '.skillsaw/lessons.json', { lessons: [] })
    await expect(run(root, ['check'])).rejects.toThrow(/must be \{"version": 1/)
  })

  it('passes with no lesson', async () => {
    expect((await run(repo(), ['check'])).code).toBe(0)
  })
})
