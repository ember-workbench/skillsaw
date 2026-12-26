import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { main } from '../../src/cli'

const DIR = 'docs/walkthroughs/2026-01-02-sign-in'
const step = (id: string) => ({ id, title: id, actions: [{ goto: `/${id}` }] })

function write(root: string, path: string, text: string) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

async function run(cwd: string, ...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const io = { cwd, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
  const code = await main(['walkthrough', ...argv], io)
  return { code, out: out.join('\n'), err: err.join('\n') }
}

/** Playwright with no browser: each call of a context or a page goes to `calls.log`, as one line. */
const FAKE = `const fs = require('node:fs'), path = require('node:path')
const log = (...a) => fs.appendFileSync(path.join(__dirname, 'calls.log'), a.join(' ') + '\\n')
const page = {
  on() {}, video: () => null, keyboard: {},
  goto: async url => { log('goto', url); if (url.endsWith('/bad')) throw new Error('no answer') },
  waitForLoadState: async () => {}, waitForTimeout: async () => {}, evaluate: async () => ({ links: [], sheets: [] }),
  screenshot: async o => { fs.mkdirSync(path.dirname(o.path), { recursive: true }); fs.writeFileSync(o.path, 'png'); log('shot', o.path.split('/shots/')[1]) },
}
const context = {
  setDefaultTimeout: t => log('timeout', t), setDefaultNavigationTimeout: t => log('navigation', t),
  newPage: async () => page, close: async () => {},
  storageState: async o => { fs.writeFileSync(o.path, '{}'); log('state') },
}
exports.chromium = { launch: async o => {
  log('launch', JSON.stringify(o))
  return { newContext: async c => { log('context', JSON.stringify(c)); return context }, close: async () => log('close') }
} }
`

/** A repo with the two steps, a profile and the fake Playwright. */
async function repo(steps: object = { audience: 'both', steps: [step('a'), step('b')] }) {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-wt-edges-'))
  const words = ['--title', 'Sign in', '--owner', 'Joe', '--date', '2026-01-02']
  await run(root, 'new', 'sign-in', ...words)
  write(root, `${DIR}/steps.json`, JSON.stringify(steps))
  await run(root, 'profile', 'set', '--base-url', 'http://localhost:4000', '--settle', '0')
  write(root, 'node_modules/playwright/package.json', '{"name":"playwright","main":"index.js"}')
  write(root, 'node_modules/playwright/index.js', FAKE)
  vi.stubEnv('SKILLSAW_PLAYWRIGHT_FROM', root)
  const log = join(root, 'node_modules/playwright/calls.log')
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [])
  return { root, calls }
}
afterEach(() => vi.unstubAllEnvs())

describe('a bad call of walkthrough', () => {
  it.each([
    ['build', 'walkthrough build needs the folder or the page of the walkthrough'],
    ['check nope', 'nope is not there'],
    ['new', 'walkthrough new needs a slug'],
    ['new a', '--title is necessary'],
    ['new a --title T --owner=', '--owner is necessary'],
    ['profile', 'use `walkthrough profile show` or `walkthrough profile set`'],
    ['profile set', 'walkthrough profile set needs one flag or more'],
    ['profile set --viewport big', '--viewport must be WIDTHxHEIGHT'],
    ['profile set --scale 1.5', '--scale must be a whole number'],
    ['profile set --start-command [x', '--start-command must be words, or a JSON list'],
    ['profile set --sign-in x', 'signIn must be one of none, steps, storage-state'],
    [
      'constructor',
      'walkthrough has no action "constructor". Use profile, new, capture, build, check',
    ],
  ])('%s: %s', async (line, message) => {
    const r = await run(mkdtempSync(join(tmpdir(), 'skillsaw-wt-edges-')), ...line.split(' '))
    expect(r.err).toContain(message)
    expect(r).toMatchObject({ code: 2, out: '' })
  })

  it('prints the usage with no action, with code 2', async () => {
    const r = await run(tmpdir())
    expect(r.code).toBe(2)
    expect(r.out).toMatch(/^skillsaw walkthrough/)
    expect((await run(tmpdir(), 'help')).code).toBe(0)
  })
})

describe('walkthrough profile set', () => {
  it('writes each flag into its key', async () => {
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-wt-edges-'))
    const flags = {
      'start-command': 'pnpm dev',
      viewport: '1000x700',
      'sign-in': 'steps',
      'base-url': 'http://localhost:1',
      seed: 'pnpm seed',
      locale: 'nl-NL',
      settle: '250',
      'start-timeout': '2000',
      'action-timeout': '3000',
      'navigation-timeout': '4000',
      scale: '1',
    }
    const r = await run(
      root,
      'profile',
      'set',
      ...Object.entries(flags).map(([k, v]) => `--${k}=${v}`),
    )
    expect(r).toMatchObject({ code: 0, err: '' })
    expect(JSON.parse(r.out)).toMatchObject({
      start: ['pnpm', 'dev'],
      viewportWidth: 1000,
      viewportHeight: 700,
      signIn: 'steps',
      baseUrl: 'http://localhost:1',
      seed: 'pnpm seed',
      locale: 'nl-NL',
      settle: 250,
      startTimeout: 2000,
      actionTimeout: 3000,
      navigationTimeout: 4000,
      deviceScale: 1,
    })
  })

  it('gives no warning about a storage state file that git ignores', async () => {
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-wt-edges-'))
    execFileSync('git', ['-C', root, 'init', '-q'])
    write(root, '.gitignore', 'state.json\n')
    const set = (path: string) => run(root, 'profile', 'set', '--storage-state', path)
    expect((await set('state.json')).err).toBe('')
    expect((await set('other.json')).err).toContain('warning: other.json has session cookies')
  })
})

describe('walkthrough capture with a browser that is a fake', () => {
  it('takes the desktop set and the phone set, at the sizes of the profile', async () => {
    const steps = { audience: 'both', phone: true, steps: [step('a')] }
    const { root, calls } = await repo(steps)
    const flags = ['--viewport', '1000x700', '--action-timeout', '3000', '--scale', '1']
    await run(root, 'profile', 'set', ...flags)
    expect(await run(root, 'capture', DIR)).toMatchObject({ code: 0, err: '' })
    const contexts = calls().filter(l => l.startsWith('context'))
    expect(contexts.map(l => JSON.parse(l.slice(8)))).toMatchObject([
      { viewport: { width: 1000, height: 700 }, deviceScaleFactor: 1, locale: 'en-US' },
      { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
    ])
    expect(contexts.join()).not.toContain('storageState')
    expect(calls().filter(l => l.startsWith('shot'))).toEqual([
      'shot 01-a.png',
      'shot phone/01-a.png',
    ])
    expect(calls()).toContain('timeout 3000')
    expect(calls()).toContain('launch {"headless":true}')
    expect(calls().filter(l => l === 'close')).toHaveLength(2)
  })

  it('takes one step of --step, with a window for --headed', async () => {
    const { root, calls } = await repo()
    expect((await run(root, 'capture', DIR, '--step', 'b', '--headed')).code).toBe(0)
    expect(calls().filter(l => l.startsWith('shot'))).toEqual(['shot 02-b.png'])
    expect(calls()).toContain('launch {"headless":false}')
  })

  it('exits 1 at a step that fails, and closes the browser', async () => {
    const { root, calls } = await repo({ audience: 'both', steps: [step('bad')] })
    const r = await run(root, 'capture', DIR)
    expect(r.code).toBe(1)
    expect(r.err).toContain('no answer')
    expect(calls().at(-1)).toBe('close')
  })

  it('saves the session of the desktop set one time, and loads it in the next capture', async () => {
    const { root, calls } = await repo({ audience: 'both', phone: true, steps: [step('a')] })
    const state = ['--sign-in', 'storage-state', '--storage-state', '.skillsaw/s/state.json']
    await run(root, 'profile', 'set', ...state)
    const none = await run(root, 'capture', DIR)
    expect(none.code).toBe(2)
    expect(none.err).toContain('the storage state file .skillsaw/s/state.json is not there')
    const saved = await run(root, 'capture', DIR, '--save-state')
    expect(saved.out).toContain('saved the session to .skillsaw/s/state.json')
    expect(calls().filter(l => l === 'state')).toHaveLength(1)
    expect(calls().join('\n')).not.toContain('storageState')
    expect((await run(root, 'capture', DIR)).code).toBe(0)
    expect(calls().join('\n')).toContain(join(root, '.skillsaw/s/state.json'))
  })

  it('refuses the flags that cannot work', async () => {
    const { root, calls } = await repo()
    expect((await run(root, 'capture', DIR, '--save-state')).err).toContain(
      '--save-state needs a path',
    )
    const video = await run(root, 'capture', DIR, '--video', '--step', 'a')
    expect(video.err).toContain('--video records all the steps')
    expect(calls()).toEqual([])
  })

  it('stops the app of --start when the browser cannot start', async () => {
    const { root } = await repo()
    write(
      root,
      'node_modules/playwright/index.js',
      "exports.chromium = { launch: async () => { throw new Error('no browser') } }",
    )
    write(
      root,
      'app.js',
      "const s = require('node:http').createServer((q, r) => r.end('x')); s.listen(+process.argv[2], '127.0.0.1')",
    )
    const port = 20000 + (process.pid % 20000)
    const url = `http://127.0.0.1:${port}`
    await run(root, 'profile', 'set', '--base-url', url, '--start-command', `node app.js ${port}`)
    expect((await run(root, 'capture', DIR, '--start')).err).toContain('did not start Chromium')
    await expect(fetch(url)).rejects.toThrow()
  }, 30_000)
})
