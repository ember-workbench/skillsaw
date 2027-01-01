import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { main } from '../../../src/cli'
import type { DriverOptions, Playwright } from '../../../src/walkthrough/playwright'
import { parseSteps } from '../../../src/walkthrough/steps'
import { doctorLines } from '../../../src/walkthrough/video/commands'
import type { Engine } from '../../../src/walkthrough/video/engines'
import { zoomFor } from '../../../src/walkthrough/video/filter'
import { narrationProblems } from '../../../src/walkthrough/video/narration'
import { prepareVideo, produceVideo, type VideoRun } from '../../../src/walkthrough/video/produce'
import { call, findProgram, runOrThrow, type Deps } from '../../../src/walkthrough/video/run'
import { loadVideo } from '../../../src/walkthrough/video/settings'
import { makeAudio } from '../../../src/walkthrough/video/voice'
import { pcmToWav, wavInfo } from '../../../src/walkthrough/video/wav'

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

describe('a bad call of the video commands', () => {
  it.each([
    ['voice', 'use walkthrough voice list | samples | set | install | consent | say | phonemes'],
    ['voice list --engine x', '--engine must be one of system, piper, elevenlabs, openai'],
    ['voice list --engine piper', 'Piper is not installed. Install it: '],
    ['voice list --engine elevenlabs', 'the environment variable ELEVENLABS_API_KEY has no value'],
    ['voice samples', 'walkthrough voice samples needs the folder of the walkthrough'],
    ['voice set', '--engine must be one of '],
    ['voice install', 'walkthrough voice install needs a Piper voice'],
    ['voice install x', '"x" is not a Piper voice name such as en_US-ryan-medium'],
    ['voice consent openai --who=', 'give the name of the person who gives consent'],
    ['voice consent x', '--engine must be one of '],
    ['voice say Lumen', 'walkthrough voice say needs a word and how to say it'],
    ['voice phonemes', 'walkthrough voice phonemes needs a text'],
    ['voice phonemes hi --engine openai', 'the openai engine cannot print phonemes'],
    ['video', 'use walkthrough video set'],
    ['video set', 'walkthrough video set needs --aids, --cards, --no-cards or --pause'],
    ['video set --aids x,bar,y', '--aids takes pointer, highlight, zoom, bar; not known: x, y'],
    ['video set --pause 1s', 'walkthrough.video.pause must be 0 to 5000 milliseconds'],
    ['video set --pause 5001', 'walkthrough.video.pause must be 0 to 5000 milliseconds'],
  ])('%s: %s', async (line, message) => {
    vi.stubEnv('ELEVENLABS_API_KEY', '')
    const r = await run(repo(), ...line.split(' '))
    expect(r.err).toContain(message)
    expect(r.code).toBe(2)
  })

  it('reports that the system engine cannot print phonemes', async () => {
    const root = repo()
    write(root, 'bin/say', '#!/bin/sh\nprintf "Alex en_US # A voice.\\n"\n')
    chmodSync(join(root, 'bin/say'), 0o755)
    const r = await run(root, 'voice', 'phonemes', 'hi')
    expect(r.err).toContain('the system engine cannot print phonemes')
    expect(r.code).toBe(2)
  })
})

describe('the video commands', () => {
  it('saves the engine, the voice, the consent and the words', async () => {
    const root = repo()
    const voice = (...argv: string[]) => run(root, 'voice', ...argv)
    expect((await voice('set', '--engine', 'openai', '--voice', 'ash', '--model', 'm')).out).toBe(
      'the video uses the openai engine, voice ash',
    )
    expect((await voice('set', '--engine', 'piper')).out).toBe('the video uses the piper engine')
    await voice('consent', 'openai', '--who', 'Ann')
    await voice('consent', 'openai', '--who', 'Bo')
    const consent = await voice('consent', 'elevenlabs', '--who', 'Bo')
    expect(consent.out).toContain('recorded: Bo agrees that the narration text')
    await voice('say', 'Lumen', 'Loo men')
    expect(loadVideo(root)).toMatchObject({
      engine: 'piper',
      voice: '',
      cloudConsent: [
        { engine: 'openai', who: 'Bo' },
        { engine: 'elevenlabs', who: 'Bo' },
      ],
      pronunciations: { Lumen: 'Loo men' },
    })
  })

  it('saves the aids, the cards and the pause', async () => {
    const root = repo()
    const set = async (...argv: string[]) => (await run(root, 'video', 'set', ...argv)).out
    expect(await set('--aids', 'bar, zoom')).toBe('aids: zoom, bar; cards: on; pause: 600 ms')
    expect(await set('--no-cards', '--pause', '0')).toBe('aids: zoom, bar; cards: off; pause: 0 ms')
    expect(await set('--aids=')).toBe('aids: none; cards: off; pause: 0 ms')
    expect(await set('--cards', '--no-cards')).toBe('aids: none; cards: on; pause: 0 ms')
  })

  it.skipIf(process.platform !== 'linux')(
    'speaks the text that is there, with the words',
    async () => {
      const root = repo()
      await run(root, 'voice', 'say', 'Save', 'Sayv')
      const samples = async (...argv: string[]) => run(root, 'voice', 'samples', DIR, ...argv)
      expect((await samples()).out).toContain('The system engine speaks: "Select Sayv."')
      expect((await samples('--text', 'Hi')).out).toContain('speaks: "Hi"')
      const one = await samples('--engine', 'system', '--voice', 'nl')
      expect(one.out).toContain(`nl\t${DIR}/video/samples/1-nl.wav`)
      expect(one.out).toContain('voice set --engine system --voice "<voice>"')
      const file = (steps: object) =>
        write(root, `${DIR}/steps.json`, JSON.stringify({ audience: 'users', ...steps }))
      file({ steps: [], intro: 'Welcome.', video: { language: 'de' } })
      const intro = await samples()
      expect(intro.out).toContain('speaks: "Welcome."')
      expect(intro.out).toContain('de\t')
      file({ steps: [] })
      expect((await samples()).err).toContain('steps.json has no text to speak')
      expect((await run(root, 'voice', 'list', '--engine', 'system')).out).toBe('en-us\ten-US')
      expect((await run(root, 'voice', 'list', '--engine', 'system', '--language', 'fr')).out).toBe(
        'fr\tfr',
      )
      expect((await run(root, 'voice', 'list', '--engine', 'piper')).code).toBe(2)
    },
  )

  it.skipIf(process.platform !== 'linux')(
    'exits 1 from doctor with no ffmpeg, and tells the state of each engine',
    async () => {
      const root = repo()
      const bad = await run(root, 'doctor')
      expect(bad.code).toBe(1)
      expect(bad.out).toContain('ffmpeg: missing')
      write(root, 'bin/ffmpeg', '#!/bin/sh\n')
      write(root, 'bin/piper', '#!/bin/sh\n')
      for (const name of ['ffmpeg', 'piper']) chmodSync(join(root, 'bin', name), 0o755)
      vi.stubEnv('OPENAI_API_KEY', 'k')
      await run(root, 'voice', 'consent', 'openai', '--who', 'Ann')
      const lines = (await run(root, 'doctor')).out
      expect(lines).toContain('openai: key set; consent given')
      expect(lines).toContain('piper: no voice for the language; ')
      expect(lines).toContain(
        'video voice: the system engine, voice en-us (Piper is not ready (no Piper voice for en-US is installed)',
      )
      write(root, 'piper/en_US-ryan-medium.onnx', '')
      write(root, 'piper/en_US-ryan-medium.onnx.json', '')
      const ready = await run(root, 'doctor')
      expect(ready.out).toContain(`piper: ok; voices in ${join(root, 'piper')}: en_US-ryan-medium`)
      expect(ready.out).toMatch(/video voice: the piper engine, voice en_US-ryan-medium$/)
      expect((await run(root, 'voice', 'list')).out.split('\n').slice(0, 2)).toEqual([
        'en_US-ryan-medium\ten_US',
        'en_US-lessac-medium\ten_US\tnot installed; npx @skillsaw/cli walkthrough voice install en_US-lessac-medium',
      ])
    },
  )

  it('gives no voice when no engine is ready', async () => {
    const d = { env: { PATH: '' }, platform: 'win32', home: folder() } as unknown as Deps
    const { lines, ok } = await doctorLines(folder(), d)
    expect(ok).toBe(false)
    expect(lines.join('\n')).toContain(
      'system: missing; the system voice is not supported on win32',
    )
    expect(lines.at(-1)).toMatch(/^video voice: none; the system voice is not supported/)
  })
})

describe('the narration of a file', () => {
  const file = (more: object, step: object = {}) =>
    parseSteps(
      JSON.stringify({ audience: 'qa', steps: [{ id: 'a', title: 'A', ...step }], ...more }),
    )
  it('needs a text for each step and each card, and has a limit', () => {
    expect(narrationProblems(file({}), true)).toEqual([])
    expect(narrationProblems(file({ video: {} }), true)).toEqual([
      'intro: no text, and the title card of the video speaks it',
      'step "a": no narration and no help text, and the video needs one of them',
      'outro: no text, and the end card of the video speaks it',
    ])
    const text = (words: number) => 'word '.repeat(words)
    expect(narrationProblems(file({ video: {} }, { narration: text(75) }), false)).toEqual([])
    expect(narrationProblems(file({ video: {} }, { narration: text(77) }), false)).toEqual([
      'step "a": the narration is about 31 seconds, and the limit is 30; make it shorter, or divide the step',
    ])
  })
})

describe('the parts of the video', () => {
  it.each([null, 1, []])('refuses a section of the config that is %j', value => {
    const config = (key: string) => {
      const root = folder()
      write(root, '.skillsaw/config.json', JSON.stringify({ walkthrough: { [key]: value } }))
      return () => loadVideo(root)
    }
    expect(config('video')).toThrow('walkthrough.video must be an object')
    expect(config('pronunciations')).toThrow('walkthrough.pronunciations must be an object')
  })

  it('reads the header of a WAV file with other chunks', () => {
    const chunk = (id: string, data: Buffer, size = data.length) => {
      const head = Buffer.alloc(8)
      head.write(id, 0, 'latin1')
      head.writeUInt32LE(size, 4)
      return Buffer.concat([head, data, Buffer.alloc(data.length % 2)])
    }
    const wav = (...chunks: Buffer[]) =>
      Buffer.concat([Buffer.from('RIFF0000WAVE', 'latin1'), ...chunks])
    const fmt = chunk('fmt ', WAV.subarray(20, 36))
    const data = Buffer.alloc(8000)
    expect(wavInfo(wav(chunk('JUNK', Buffer.alloc(5)), fmt, chunk('data', data)))).toEqual({
      rate: 8000,
      seconds: 0.5,
    })
    expect(wavInfo(wav(fmt, chunk('data', data, 0xffffffff)))).toEqual({ rate: 8000, seconds: 0.5 })
    for (const bad of [
      Buffer.alloc(5),
      Buffer.alloc(50),
      wav(fmt),
      wav(chunk('data', data)),
      wav(chunk('fmt ', Buffer.alloc(4)), chunk('data', data)),
    ])
      expect(() => wavInfo(bad)).toThrow('the audio is not a WAV file')
  })

  it('keeps the edge of a zoom out of the next column', () => {
    const view = { w: 1280, h: 800 }
    const box = (x: number, width: number, height = 40) => ({ x, y: 300, width, height })
    expect(zoomFor(view, box(600, 80), [])!.z).toBe(1.3)
    expect(zoomFor(view, box(0, 80), [box(0, 880, 700)])).toEqual({
      x: 0,
      y: expect.any(Number),
      z: 1.416,
    })
    expect(zoomFor(view, box(1200, 80), [box(400, 880, 700)])!.z).toBe(1.416)
    expect(zoomFor(view, box(600, 80), [box(0, 1280, 800)])!.z).toBe(1.3)
    expect(zoomFor(view, box(0, 1270), [])).toBeUndefined()
  })

  it('finds a program on Windows, and tells why a program or a call failed', async () => {
    const root = folder()
    write(root, 'a.cmd', '')
    chmodSync(join(root, 'a.cmd'), 0o755)
    expect(findProgram('a', { PATH: root }, 'win32')).toBe(join(root, 'a.cmd'))
    expect(findProgram('a', { PATH: root }, 'linux')).toBeUndefined()
    expect(findProgram('a', {}, 'linux')).toBeUndefined()
    const ends = (code: number, wait = 0) =>
      ({
        run: () =>
          new Promise(done =>
            setTimeout(() => done({ code, stdout: Buffer.from('o'), stderr: ' why ' }), wait),
          ),
      }) as unknown as Deps
    expect((await runOrThrow(ends(0), '/x/say', [])).toString()).toBe('o')
    await expect(runOrThrow(ends(2), '/x/say', [])).rejects.toThrow('say failed (exit code 2): why')
    await expect(runOrThrow(ends(2, 30), 'say', [], { timeout: 5 })).rejects.toThrow(
      'say did not end in 0.005 seconds',
    )
    const http = (e: Error) =>
      ({
        http: async () => {
          throw e
        },
      }) as unknown as Deps
    const named = (name: string) => Object.assign(new Error('the key k1'), { name })
    const url = 'https://api.dev/x'
    await expect(call(http(named('TimeoutError')), url, { timeout: 2000 })).rejects.toThrow(
      'no answer from api.dev in 2 seconds',
    )
    await expect(call(http(named('AbortError')), url, {})).rejects.toThrow('no answer from api.dev')
    await expect(call(http(named('Error')), url, { secret: 'k1' })).rejects.toThrow(
      'the call to api.dev failed: the key ***',
    )
  })
})

describe('a video with a browser and an ffmpeg that are fakes', () => {
  /** Playwright that writes each picture, and gives `rec.webm` as the recording. */
  function browser(pages: string[]) {
    const page = {
      on() {},
      goto: async () => {},
      waitForLoadState: async () => {},
      evaluate: async () => ({ late: '', links: [] }),
      setViewportSize: async (s: object) => void pages.push(JSON.stringify(s)),
      setContent: async (html: string) => void pages.push(html),
      screenshot: async (o: { path: string }) => writeFileSync(o.path, 'png'),
      video: () => ({ path: async () => 'rec.webm' }),
    }
    const context = {
      setDefaultTimeout() {},
      setDefaultNavigationTimeout() {},
      newPage: async () => page,
      close: async () => {},
    }
    return {
      chromium: {
        launch: async () => ({ newContext: async () => context, close: async () => {} }),
      },
    } as unknown as Playwright
  }

  /** The audio of a text: 4 seconds for the intro, 6 for the outro, 0.1 for a step. */
  function audio(text: string) {
    const seconds = ({ 'Hello.': 4, 'Bye.': 6 } as Record<string, number>)[text]
    return seconds ? pcmToWav(Buffer.alloc(16000 * seconds), 8000) : WAV
  }

  async function make(cards: boolean, title = 'My flow', fails = false) {
    const root = folder()
    const video = { engine: 'system', cards, pause: 0, aids: { pointer: false, zoom: false } }
    write(
      root,
      '.skillsaw/config.json',
      JSON.stringify({ livery: { name: 'Acme' }, walkthrough: { video } }),
    )
    write(root, 'bin/espeak-ng', '')
    write(root, 'bin/ffmpeg', '')
    for (const name of ['espeak-ng', 'ffmpeg']) chmodSync(join(root, 'bin', name), 0o755)
    const step = (id: string) => ({
      id,
      title: `Step ${id}`,
      actions: [{ goto: '/' }],
      settle: 0,
      narration: `Do ${id}.`,
    })
    const file = parseSteps(
      JSON.stringify({
        audience: 'qa',
        steps: [step('a'), step('b')],
        intro: 'Hello.',
        outro: 'Bye.',
        video: { helpUrl: 'https://help.dev/x' },
      }),
    )
    const calls: string[][] = []
    const log: string[] = []
    const d = {
      run: async (cmd: string, args: string[]) => {
        calls.push([cmd.split('/').at(-1)!, ...args])
        if (cmd.endsWith('espeak-ng'))
          writeFileSync(args[3]!, audio(readFileSync(args[5]!, 'utf8')))
        else if (!fails)
          writeFileSync(
            args.find(a => a.endsWith('.mp4'))!,
            Buffer.alloc(2_000_000),
          )
        return {
          code: fails && cmd.endsWith('ffmpeg') ? 1 : 0,
          stdout: Buffer.alloc(0),
          stderr: 'bad filter',
        }
      },
      env: { PATH: join(root, 'bin') },
      platform: 'linux',
      home: root,
      tmp: tmpdir(),
    } as unknown as Deps
    const r: VideoRun = {
      root,
      dir: join(root, 'w'),
      file,
      title,
      locale: 'en-US',
      d,
      log: l => log.push(l),
    }
    mkdirSync(join(root, 'w/video/work'), { recursive: true })
    writeFileSync(join(root, 'w/video/work/old'), '')
    writeFileSync(join(root, 'w/video/poster.png'), 'old')
    const pages: string[] = []
    const driver: DriverOptions = {
      headed: false,
      width: 1280,
      height: 800,
      scale: 1,
      locale: 'en',
      timeout: 99,
      navigationTimeout: 99,
      storageState: '',
    }
    const capture = {
      dir: r.dir,
      baseUrl: 'http://localhost:1',
      accent: '#000000',
      env: {},
      log: () => {},
    }
    const prepared = await prepareVideo(r)
    const made = produceVideo(r, prepared, { pw: browser(pages), driver, capture })
    const read = (name: string) => readFileSync(join(r.dir, 'video', name), 'utf8')
    return {
      made,
      r,
      calls,
      log,
      pages,
      read,
      files: () => readdirSync(join(r.dir, 'video')).sort(),
    }
  }

  it('writes the video, the poster, the captions and the timeline, with the cards', async () => {
    const v = await make(true)
    expect(await v.made).toBe(join(v.r.dir, 'video/walkthrough.mp4'))
    expect(v.files()).toEqual([
      'cache',
      'captions.vtt',
      'poster.png',
      'timeline.json',
      'walkthrough.mp4',
    ])
    expect(v.read('poster.png')).toBe('png')
    const timeline = JSON.parse(v.read('timeline.json'))
    expect(timeline).toMatchObject({ file: 'walkthrough.mp4', engine: 'system', voice: 'en-us' })
    expect(timeline.chapters.map((c: { id: string }) => c.id)).toEqual(['a', 'b'])
    expect(timeline.cues.map((c: { text: string }) => c.text)).toEqual([
      'Hello.',
      'Do a.',
      'Do b.',
      'Bye.',
    ])
    // A card is as long as its narration, with 0.4 s before it.
    expect(timeline.cues[0]).toMatchObject({ start: 0.4, end: 4.4 })
    expect(timeline.chapters[0].at).toBe(4.4)
    expect(timeline.cues[3].start).toBeCloseTo(timeline.seconds - 6)
    expect(v.read('captions.vtt')).toMatch(
      /^WEBVTT\n\n1\n00:00:00\.400 --> 00:00:04\.400\nHello\.\n/,
    )
    const html = v.pages.join('\n')
    for (const text of [
      'My flow',
      'Hello.',
      'Bye.',
      'Help guide: https://help.dev/x',
      'Step 2 of 2 · Acme',
    ])
      expect(html).toContain(text)
    expect(v.pages.filter(p => p.startsWith('{'))).toEqual([
      '{"width":32,"height":40}',
      '{"width":64,"height":64}',
      '{"width":1920,"height":144}',
      '{"width":1920,"height":1080}',
      '{"width":1920,"height":1080}',
    ])
    const ffmpeg = v.calls.at(-1)!
    for (const name of ['title.png', 'end.png', 'bars.png'])
      expect(ffmpeg).toContain(join(v.r.dir, 'video/work', name))
    expect(v.log).toEqual([
      'voice: system engine, voice en-us',
      'audio: 4 made, 0 from the cache',
      expect.stringMatching(
        /^video: w\/video\/walkthrough\.mp4 \([\d.]+ s, 2\.0 MB, made in \d+ s; audio by the system engine\)$/,
      ),
    ])
  })

  it('makes no card and no poster when the cards are off', async () => {
    const v = await make(false, '')
    await v.made
    expect(v.files()).toEqual(['cache', 'captions.vtt', 'timeline.json', 'walkthrough.mp4'])
    expect(v.pages.join()).not.toContain('Hello.')
    expect(JSON.parse(v.read('timeline.json')).chapters[0].at).toBe(0)
  })

  it('has a title when the page has none, and keeps the work when ffmpeg fails', async () => {
    const v = await make(true, '', true)
    await expect(v.made).rejects.toThrow('ffmpeg failed (exit code 1): bad filter')
    expect(v.pages.join()).toContain('>Walkthrough</h1>')
    expect(v.files()).toContain('work')
    expect(readdirSync(join(v.r.dir, 'video/work')).sort()).toEqual([
      'bars.png',
      'end.png',
      'pointer.png',
      'ring.png',
      'title.png',
    ])
  })
})
