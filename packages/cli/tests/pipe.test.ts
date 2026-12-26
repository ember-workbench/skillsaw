import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'tsup'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// A pipe holds 64 KB. These tests give more text to a reader that starts late or stops early. They
// run the bundled CLI, because only a process of its own has a pipe and an exit code.
const packageDir = resolve(import.meta.dirname, '..')
const LONG = 'a'.repeat(100_000)
let bundle: string
let root: string

beforeAll(async () => {
  // In node_modules of the package, so the bundle finds the dependencies and the assets.
  mkdirSync(join(packageDir, 'node_modules/.cache'), { recursive: true })
  bundle = mkdtempSync(join(packageDir, 'node_modules/.cache/pipe-'))
  const entry = [join(packageDir, 'src/cli.ts')]
  await build({ entry, outDir: bundle, format: ['esm'], config: false, silent: true })
  root = mkdtempSync(join(tmpdir(), 'skillsaw-pipe-'))
  mkdirSync(join(root, '.git'))
  // A CI runner has no git name, so the command needs an owner.
  expect(cli('cat', ['note', 'new', 'Long', '--owner', 'Ann']).code).toBe(0)
}, 60_000)

afterAll(() => {
  rmSync(bundle, { recursive: true, force: true })
  rmSync(root, { recursive: true, force: true })
})

/** Runs `skillsaw <args> | reader`. With `stream` 2, the reader gets stderr, not stdout. */
function cli(reader: string, args: string[], stream: 1 | 2 = 1) {
  const streams = stream === 1 ? '2> other' : '2>&1 > other'
  const run = spawnSync(
    'sh',
    ['-c', `{ "$@" ${streams}; echo $? > code; } | { ${reader}; }`, 'sh'].concat(
      process.execPath,
      join(bundle, 'cli.js'),
      args,
    ),
    { cwd: root, encoding: 'utf8', timeout: 15_000, maxBuffer: 10_000_000 },
  )
  return {
    /** The signal of the time limit, or null. */
    signal: run.signal,
    code: Number(readFileSync(join(root, 'code'), 'utf8')),
    text: run.stdout,
    other: readFileSync(join(root, 'other'), 'utf8'),
  }
}
const SLOW = 'sleep 0.5; cat'

/** The path of a page with more text than a pipe holds. */
function longPage(): string {
  const [dir] = readFileSync(join(root, 'docs/notes/index.html'), 'utf8').match(
    /\d{4}-\d\d-\d\d-long/,
  )!
  const path = `docs/notes/${dir}/index.html`
  const text = readFileSync(join(root, path), 'utf8')
  const section = `<section id="long"><h2>Long</h2><p>${'word '.repeat(60_000)}the end.</p></section>`
  if (!text.includes('id="long"'))
    writeFileSync(
      join(root, path),
      text.replace('<section id="changelog"', `${section}\n<section id="changelog"`),
    )
  return path
}

describe('the text of the CLI in a pipe', () => {
  it('goes to a slow reader of stdout in full, with the exit code 0', () => {
    const r = cli(SLOW, ['markdown', longPage()])
    expect(r.code).toBe(0)
    expect(r.text.length).toBeGreaterThan(300_000)
    expect(r.text.includes('word the end.')).toBe(true)
    expect(r.other).toBe('')
  })

  it('goes to a slow reader of stderr in full, with the exit code 2', () => {
    const r = cli(SLOW, [LONG], 2)
    expect(r.code).toBe(2)
    expect(r.text.length).toBeGreaterThan(LONG.length)
    expect(r.text.endsWith('Run `skillsaw help`.\n')).toBe(true)
  })

  it('goes to a slow reader in full for a defect, with the exit code 70', () => {
    const r = cli(SLOW, ['adr', 'new', LONG, '--title', 'Long', '--owner', 'Ann'], 2)
    expect(r.code).toBe(70)
    expect(r.text.startsWith('Error: ENAMETOOLONG')).toBe(true)
    // The last line of an error with fields.
    expect(r.text.endsWith('\n}\n')).toBe(true)
  })

  it('stops with no error when the reader of stdout stops early', () => {
    const r = cli('head -n 1', ['markdown', longPage()])
    expect(r).toMatchObject({ signal: null, code: 0, text: '# Long\n', other: '' })
    expect(cli('true', ['markdown', longPage()])).toMatchObject({
      signal: null,
      code: 0,
      other: '',
    })
  })

  it('keeps the exit code when a program closed its end of stdout, and the command prints none', async () => {
    const child = spawn(process.execPath, [join(bundle, 'cli.js'), 'nope'], { cwd: root })
    child.stdout.destroy()
    let text = ''
    child.stderr.on('data', part => (text += part))
    const code = await new Promise(done => child.on('close', done))
    expect({ code, text }).toEqual({
      code: 2,
      text: 'error: skillsaw has no command "nope". Run `skillsaw help`.\n',
    })
  })

  it('stops with the same exit code when the reader of stderr stops early', () => {
    for (const [args, code] of [
      [[LONG], 2],
      [['adr', 'new', LONG, '--title', 'Long', '--owner', 'Ann'], 70],
    ] as const)
      expect(cli('head -c 5', [...args], 2)).toMatchObject({ signal: null, code, other: '' })
  })
})
