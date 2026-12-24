import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { main } from '../../../src/cli'
import type { Engine } from '../../../src/walkthrough/video/engines'
import { call, type Deps } from '../../../src/walkthrough/video/run'
import { makeAudio } from '../../../src/walkthrough/video/voice'
import { pcmToWav } from '../../../src/walkthrough/video/wav'

const folder = () => mkdtempSync(join(tmpdir(), 'skillsaw-video-'))
function write(root: string, path: string, data: string | Buffer) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), data)
}
const WAV = pcmToWav(Buffer.alloc(1600), 8000)
const DIR = 'docs/walkthroughs/w'

/** Runs `walkthrough` in a repo, on a machine whose PATH has only a fake espeak-ng. */
async function run(cwd: string, ...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const io = { cwd, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
  const code = await main(['walkthrough', ...argv], io)
  return { code, out: out.join('\n'), err: err.join('\n') }
}
function repo(steps: object = {}) {
  const root = folder()
  write(root, 'voice.wav', WAV)
  // The arguments are: -v VOICE -w OUT -f INPUT.
  write(root, 'bin/espeak-ng', `#!/bin/sh\n/bin/cp ${join(root, 'voice.wav')} "$4"\n`)
  chmodSync(join(root, 'bin/espeak-ng'), 0o755)
  const step = { id: 'a', title: 'A', actions: [{ goto: '/' }], help: 'Select Save.' }
  write(root, `${DIR}/steps.json`, JSON.stringify({ audience: 'users', steps: [step], ...steps }))
  write(root, `${DIR}/index.html`, '<h1>W</h1>')
  vi.stubEnv('PATH', join(root, 'bin'))
  vi.stubEnv('SKILLSAW_PIPER', '')
  vi.stubEnv('SKILLSAW_PIPER_VOICES', join(root, 'piper'))
  return root
}
afterEach(() => vi.unstubAllEnvs())

const spoken = { kind: 'step' as const, index: 0, title: 'A', text: 'Select Save.' }

describe('the audio of a text', () => {
  it('does not keep an answer of the engine that is not a WAV file', async () => {
    const answers = [Buffer.from('{"error":"busy"}'), WAV]
    const engine = { name: 'openai', speak: async () => answers.shift()! } as unknown as Engine
    const cache = folder()
    const make = () =>
      makeAudio([spoken], { engine, voice: 'v', model: '', note: '' }, { cache, words: {} })
    await expect(make()).rejects.toThrow('the audio is not a WAV file')
    expect(readdirSync(cache)).toEqual([])
    expect(await make()).toMatchObject([{ made: true, seconds: 0.1 }])
  })
})

describe('the error of a call', () => {
  it('has no part of the key when the answer of the server is long', async () => {
    const d = { http: async () => new Response(`${'x'.repeat(296)}secret-key`, { status: 401 }) }
    const e = await call(d as unknown as Deps, 'https://api.dev/x', { secret: 'secret-key' }).catch(
      (x: Error) => x.message,
    )
    expect(e).toContain('api.dev answered 401: xxx')
    expect(e).not.toContain('sec')
  })
})

describe.skipIf(process.platform !== 'linux')('walkthrough voice samples', () => {
  it('takes the page, its folder and an absolute path, as each other action does', async () => {
    const root = repo()
    for (const path of [DIR, join(root, DIR), `${DIR}/index.html`]) {
      const r = await run(root, 'voice', 'samples', path)
      expect(r.err).toBe('')
      expect(r.out).toContain(`en-us\t${DIR}/video/samples/1-en-us.wav`)
      expect(existsSync(join(root, DIR, 'video/samples/1-en-us.wav'))).toBe(true)
    }
  })
})
