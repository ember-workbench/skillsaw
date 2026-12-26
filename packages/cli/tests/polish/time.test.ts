import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { polishCommand } from '../../src/commands/polish'
import { realAppDeps } from '../../src/polish/app'
import { realExec } from '../../src/polish/exec'
import { readRecord } from '../../src/polish/record'
import { buildPlan } from '../../src/polish/review'
import { roundSection } from '../../src/polish/round-section'
import { record } from './helpers'

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()

function repo() {
  const root = mkdtempSync(join(tmpdir(), 'polish-time-'))
  git(root, 'init', '-q')
  git(root, 'config', 'user.email', 'a@example.com')
  git(root, 'config', 'user.name', 'A')
  git(root, 'commit', '-q', '--allow-empty', '-m', 'one')
  return root
}

let root: string
let seconds: number
beforeEach(() => {
  root = repo()
  seconds = 1_000
})

/** Runs `polish time` at the current second of the test clock. */
async function time(args: string[], cwd = root) {
  const out: string[] = []
  const command = polishCommand(realExec, { ...realAppDeps(), now: () => seconds * 1_000 })
  const code = await command.run(['time', ...args], {
    cwd,
    out: s => out.push(s),
    err: s => out.push(s),
  })
  return { code, text: out.join('\n') }
}

/** Runs each step for the given number of seconds. */
async function steps(list: [string, number][], cwd = root) {
  for (const [step, took] of list) {
    await time([step], cwd)
    seconds += took
  }
}

const write = (value: object, dir = root) => {
  const file = join(dir, 'round.json')
  writeFileSync(file, JSON.stringify(value))
  return file
}
const timesOf = (file: string) =>
  (JSON.parse(readFileSync(file, 'utf8')) as { times?: object }).times

describe('polish time', () => {
  it('writes the seconds of each step into the record, and keeps the other fields', async () => {
    await steps([
      ['simplify', 63],
      ['quality', 120],
      ['gates', 242],
    ])
    const file = write({ ...record(), extra: 'stays' })
    const r = await time(['--record', file])
    expect(r).toEqual({
      code: 0,
      text: 'Time: 7 min 5 s. Simplify 1 min 3 s · Code quality 2 min · Gates 4 min 2 s',
    })
    expect(timesOf(file)).toEqual([
      { step: 'Simplify', seconds: 63 },
      { step: 'Code quality', seconds: 120 },
      { step: 'Gates', seconds: 242 },
    ])
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ ...record(), extra: 'stays' })
  })

  it('adds the parts of a step that ran two times, in the order of a round', async () => {
    await steps([
      ['simplify', 10],
      ['review', 20],
      ['gates', 30],
      ['verify', 5],
      ['review', 7],
      ['gates', 30],
    ])
    const file = write(record())
    await time(['--record', file])
    expect(timesOf(file)).toEqual([
      { step: 'Simplify', seconds: 10 },
      { step: 'Code review', seconds: 27 },
      { step: 'Gates', seconds: 60 },
      { step: 'Verify', seconds: 5 },
    ])
  })

  it('starts again at the first step: a round that stopped has no effect on the next one', async () => {
    await steps([
      ['simplify', 10],
      ['security', 9_000],
      ['simplify', 11],
    ])
    const file = write(record())
    await time(['--record', file])
    expect(timesOf(file)).toEqual([{ step: 'Simplify', seconds: 11 }])
  })

  it('says so and changes nothing when no step started', async () => {
    const file = write(record())
    const before = readFileSync(file, 'utf8')
    const r = await time(['--record', file])
    expect(r.code).toBe(0)
    expect(r.text).toContain('No step has a time')
    expect(readFileSync(file, 'utf8')).toBe(before)
    // The record takes the clock, so a second call has none.
    await steps([['simplify', 4]])
    await time(['--record', file])
    expect((await time(['--record', file])).text).toContain('No step has a time')
    expect(timesOf(file)).toEqual([{ step: 'Simplify', seconds: 4 }])
  })

  it('has one clock for each worktree, and no file that git shows', async () => {
    const other = join(root, '..', `${root.split('/').at(-1)}-tree`)
    git(root, 'worktree', 'add', '-q', other)
    await steps([['simplify', 5]])
    await steps([['simplify', 8]], other)
    expect(git(root, 'status', '--short')).toBe('')
    const [a, b] = [write(record()), write(record(), other)]
    await time(['--record', a])
    await time(['--record', b], other)
    // The clock of the first tree ran on while the second one worked.
    expect(timesOf(a)).toEqual([{ step: 'Simplify', seconds: 13 }])
    expect(timesOf(b)).toEqual([{ step: 'Simplify', seconds: 8 }])
  })

  it('ignores a clock file that is not readable', async () => {
    await time(['simplify'])
    writeFileSync(join(root, '.git/skillsaw-polish-clock.json'), '{ no')
    await steps([['gates', 6]])
    const file = write(record())
    await time(['--record', file])
    expect(timesOf(file)).toEqual([{ step: 'Gates', seconds: 6 }])
  })

  it.each([
    [['lunch'], /simplify, quality, review, areas, security, gates or verify/],
    [[], /simplify, quality/],
    [['gates', '--record', 'round.json'], /one of the two/],
  ])('refuses %j', async (args, message) => {
    await expect(async () => time(args)).rejects.toThrow(message)
  })

  it('needs a git repo', async () => {
    const plain = mkdtempSync(join(tmpdir(), 'polish-time-plain-'))
    await expect(async () => time(['simplify'], plain)).rejects.toThrow(/git/)
  })
})

describe('the times of a record', () => {
  const times = [
    { step: 'Simplify', seconds: 45 },
    { step: 'Gates', seconds: 3_700 },
  ]
  const line = '1 h 2 min. Simplify 45 s · Gates 1 h 1 min'
  const plan = (value: object) =>
    buildPlan(readRecord(write(value)), { repo: 'acme/shop', lines: new Map() }).review.body

  it('are one line below the passes of the review, and a part of the report', () => {
    expect(plan({ ...record(), times })).toContain(`\n\n**Time:** ${line}\n\n`)
    expect(roundSection(readRecord(write({ ...record(), times })))).toContain(
      `<h3>Time</h3>\n<p>${line}</p>`,
    )
  })

  it('are optional', () => {
    expect(plan(record())).not.toContain('**Time:**')
    expect(roundSection(readRecord(write(record())))).not.toContain('<h3>Time</h3>')
  })

  it.each([
    { bad: 'soon' },
    { bad: [{ step: 'Lunch', seconds: 3 }] },
    { bad: [{ step: 'Gates', seconds: -1 }] },
    { bad: [{ step: 'Gates', seconds: 1.5 }] },
    { bad: [null] },
  ])('refuses $bad', ({ bad }) => {
    expect(() => readRecord(write({ ...record(), times: bad }))).toThrow(/"times" must be a list/)
  })
})
