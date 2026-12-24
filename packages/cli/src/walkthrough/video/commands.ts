// `walkthrough voice …` and `walkthrough doctor`.
import { execFileSync } from 'node:child_process'
import { existsSync, rmSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { flag, type Args } from '../../core/args'
import { UsageError, type IO } from '../../core/command'
import { today } from '../../core/repo'
import { loadProfile } from '../profile'
import { resolvePlaywright } from '../playwright'
import { loadSteps, type StepsFile } from '../steps'
import { installPiperVoice, PIPER_DEFAULT, piperVoiceDir, type Engine } from './engines'
import { pronounce } from './narration'
import { installHint, videoDir } from './produce'
import { findProgram, realDeps, type Deps } from './run'
import {
  AIDS,
  ENGINES,
  loadVideo,
  saveVideo,
  type Aids,
  type EngineName,
  type VideoPatch,
} from './settings'
import { allEngines, chooseVoice, consentProblem, makeSamples, type Choice } from './voice'

const CLI = 'npx @skillsaw/cli walkthrough'

function engineName(value: string | undefined): EngineName {
  if (!ENGINES.includes(value as EngineName))
    throw new UsageError(`--engine must be one of ${ENGINES.join(', ')}`)
  return value as EngineName
}

/** The state of a cloud engine: its key, and the consent of the repo. */
function cloudState(e: Engine, root: string, problem: string): string {
  if (problem) return `not set; ${problem}`
  const why = consentProblem(loadVideo(root), e)
  return `key set; ${why ? `no consent in this repo: ${CLI} voice consent ${e.name}` : 'consent given'}`
}

/** The state of Piper: the voices of the language that are installed. */
async function piperState(e: Engine, root: string, d: Deps): Promise<string> {
  const voices = await e.voices(loadProfile(root).locale)
  const installed = voices.filter(v => v.installed).map(v => v.id)
  return installed.length
    ? `ok; voices in ${piperVoiceDir(d)}: ${installed.join(', ')}`
    : `no voice for the language; ${CLI} voice install ${PIPER_DEFAULT} (it downloads about 60 MB)`
}

/** The state of one engine, for `doctor`. */
async function engineState(e: Engine, root: string, d: Deps): Promise<string> {
  const problem = await e.problem()
  if (e.host) return cloudState(e, root, problem)
  if (problem) return `missing; ${problem}`
  return e.name === 'piper' ? piperState(e, root, d) : 'ok'
}

/** The voice that a video uses now, or why there is none. */
async function voiceState(root: string, d: Deps): Promise<{ line: string; ok: boolean }> {
  try {
    const c = await chooseVoice(loadVideo(root), loadProfile(root).locale, d)
    const note = c.note ? ` (${c.note})` : ''
    return { line: `the ${c.engine.name} engine, voice ${c.voice}${note}`, ok: true }
  } catch (e) {
    return { line: `none; ${(e as Error).message}`, ok: false }
  }
}

/** One line for each tool and engine, and `ok` when a video can be made now. */
export async function doctorLines(
  root: string,
  d: Deps,
): Promise<{ lines: string[]; ok: boolean }> {
  const ffmpeg = findProgram('ffmpeg', d.env, d.platform)
  const pw = resolvePlaywright(root)
  const lines = [
    ffmpeg
      ? `ffmpeg: ok ${ffmpeg}`
      : `ffmpeg: missing; install it: ${installHint('ffmpeg', d.platform)}`,
    pw
      ? `playwright: ok ${pw}`
      : 'playwright: missing; npm install --save-dev playwright, then npx playwright install chromium',
  ]
  for (const e of Object.values(allEngines(d)))
    lines.push(`${e.name}: ${await engineState(e, root, d)}`)
  const voice = await voiceState(root, d)
  lines.push(`video voice: ${voice.line}`)
  return { lines, ok: Boolean(ffmpeg && pw && voice.ok) }
}

async function doctor(_: Args, io: IO): Promise<number> {
  const { lines, ok } = await doctorLines(io.cwd, realDeps())
  lines.forEach(l => io.out(l))
  return ok ? 0 : 1
}

/** The engine of `voice list`: of `--engine`, else of the config, else Piper. */
const listEngine = (args: Args, root: string, d: Deps): Engine =>
  allEngines(d)[engineName(flag(args, 'engine') ?? (loadVideo(root).engine || 'piper'))]!

async function voiceList(args: Args, io: IO): Promise<number> {
  const engine = listEngine(args, io.cwd, realDeps())
  const problem = engine.host ? '' : await engine.problem()
  if (problem) throw new UsageError(problem)
  const language = flag(args, 'language') ?? loadProfile(io.cwd).locale
  for (const v of await engine.voices(language))
    io.out(`${v.id}\t${v.language}${v.note ? `\t${v.note}` : ''}`)
  return 0
}

/** The engine for samples: the `--engine` flag, else the engine that a video uses now. */
async function sampleChoice(args: Args, io: IO, language: string): Promise<Choice> {
  const d = realDeps()
  const s = loadVideo(io.cwd)
  const name = flag(args, 'engine')
  return chooseVoice(
    name ? { ...s, engine: engineName(name), voice: flag(args, 'voice') ?? '' } : s,
    language,
    d,
  )
}

/** The folder of a walkthrough, from the folder, or a file in it such as its `index.html`. */
function pageDir(root: string, path: string | undefined): string {
  if (!path) throw new UsageError('walkthrough voice samples needs the folder of the walkthrough')
  const full = resolve(root, path)
  return existsSync(full) && statSync(full).isFile() ? dirname(full) : full
}

/** The text of the samples: `--text`, else what the voice says at step 1, else the intro. */
function sampleText(args: Args, file: StepsFile): string {
  const first = file.steps[0]
  const text = flag(args, 'text') ?? (first?.narration || first?.help || file.intro)
  if (!text) throw new UsageError('steps.json has no text to speak; give one with --text')
  return text
}

async function voiceSamples(args: Args, io: IO): Promise<number> {
  const dir = pageDir(io.cwd, args.positionals[2])
  const file = loadSteps(dir)
  const language = file.video?.language || loadProfile(io.cwd).locale
  const text = sampleText(args, file)
  const c = await sampleChoice(args, io, language)
  const words = loadVideo(io.cwd).pronunciations
  const out = join(videoDir(dir), 'samples')
  rmSync(out, { recursive: true, force: true })
  const files = await makeSamples(c, { language, text, out, words, only: flag(args, 'voice') })
  io.out(`The ${c.engine.name} engine speaks: "${pronounce(text, words)}"`)
  for (const f of files) io.out(`${f.voice}\t${relative(io.cwd, f.file)}`)
  io.out(
    `Listen to each file. Then save the voice: ${CLI} voice set --engine ${c.engine.name} --voice "<voice>"`,
  )
  return 0
}

function voiceSet(args: Args, io: IO): number {
  const engine = engineName(flag(args, 'engine'))
  const saved = saveVideo(io.cwd, {
    engine,
    voice: flag(args, 'voice') ?? '',
    model: flag(args, 'model') ?? '',
  })
  io.out(`the video uses the ${saved.engine} engine${saved.voice ? `, voice ${saved.voice}` : ''}`)
  return 0
}

async function voiceInstall(args: Args, io: IO): Promise<number> {
  const voice = args.positionals[2]
  if (!voice)
    throw new UsageError(
      `walkthrough voice install needs a Piper voice, for example ${PIPER_DEFAULT}`,
    )
  io.out(`downloading ${voice} from huggingface.co/rhasspy/piper-voices (about 60 MB)`)
  try {
    io.out(`installed ${await installPiperVoice(realDeps(), voice)}`)
  } catch (e) {
    throw new UsageError((e as Error).message)
  }
  return 0
}

function gitUser(root: string): string {
  try {
    return execFileSync('git', ['-C', root, 'config', 'user.name'], { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

function voiceConsent(args: Args, io: IO): number {
  const engine = allEngines(realDeps())[engineName(args.positionals[2])]!
  if (!engine.host)
    throw new UsageError(
      `the ${engine.name} engine is local: it sends nothing, so it needs no consent`,
    )
  const who = flag(args, 'who') ?? gitUser(io.cwd)
  if (!who) throw new UsageError('give the name of the person who gives consent: --who "Name"')
  const old = loadVideo(io.cwd).cloudConsent.filter(c => c.engine !== engine.name)
  saveVideo(io.cwd, { cloudConsent: [...old, { engine: engine.name, who, date: today() }] })
  io.out(
    `recorded: ${who} agrees that the narration text of each walkthrough of this repo goes to ${engine.host}.`,
  )
  io.out('The key stays in its environment variable. The CLI never writes it to a file.')
  return 0
}

function voiceSay(args: Args, io: IO): number {
  const [, , word, how] = args.positionals
  if (!word || !how)
    throw new UsageError(
      'walkthrough voice say needs a word and how to say it, for example: say Lumen "Loo men"',
    )
  saveVideo(io.cwd, { pronunciations: { [word]: how } })
  io.out(`the voice says "${word}" as "${how}"`)
  return 0
}

const noPhonemes = (engine: string) =>
  new UsageError(
    `the ${engine} engine cannot print phonemes: not supported. Make a sample with \`${CLI} voice samples\` and ask the user to listen.`,
  )

/** The phonemes that the engine says for a text, after the pronunciations. An agent can read them. */
async function voicePhonemes(args: Args, io: IO): Promise<number> {
  const text = args.positionals[2]
  if (!text)
    throw new UsageError('walkthrough voice phonemes needs a text, for example "Welcome to Lumen."')
  const name = flag(args, 'engine')
  if (name && !allEngines(realDeps())[engineName(name)]!.phonemes) throw noPhonemes(name)
  const c = await sampleChoice(args, io, loadProfile(io.cwd).locale)
  if (!c.engine.phonemes) throw noPhonemes(c.engine.name)
  io.out(await c.engine.phonemes(pronounce(text, loadVideo(io.cwd).pronunciations), c.voice))
  return 0
}

const VOICE = new Map<string, (args: Args, io: IO) => number | Promise<number>>([
  ['list', voiceList],
  ['samples', voiceSamples],
  ['set', voiceSet],
  ['install', voiceInstall],
  ['consent', voiceConsent],
  ['say', voiceSay],
  ['phonemes', voicePhonemes],
])

function voice(args: Args, io: IO): number | Promise<number> {
  const handler = VOICE.get(args.positionals[1] ?? '')
  if (!handler) throw new UsageError(`use walkthrough voice ${[...VOICE.keys()].join(' | ')}`)
  return handler(args, io)
}

/** `--aids pointer,bar`: the aids that are on. Each other aid is off. */
function aidsPatch(list: string): Aids {
  const on = list
    .split(',')
    .map(a => a.trim())
    .filter(Boolean)
  const bad = on.filter(a => !AIDS.includes(a as (typeof AIDS)[number]))
  if (bad.length)
    throw new UsageError(`--aids takes ${AIDS.join(', ')}; not known: ${bad.join(', ')}`)
  return Object.fromEntries(AIDS.map(a => [a, on.includes(a)])) as Aids
}

/** What the flags of `walkthrough video set` change. */
function videoPatch(args: Args): VideoPatch {
  const aids = flag(args, 'aids')
  const pause = flag(args, 'pause')
  const { cards, 'no-cards': noCards } = args.flags
  return {
    ...(aids === undefined ? {} : { aids: aidsPatch(aids) }),
    ...(cards === true || noCards === true ? { cards: cards === true } : {}),
    // saveVideo checks the range; a text that is not a number becomes NaN there.
    ...(pause === undefined ? {} : { pause: /^\d+$/.test(pause) ? Number(pause) : NaN }),
  }
}

/** `walkthrough video set`: the aids, the cards and the pause of the video. */
function videoSet(args: Args, io: IO): number {
  if (args.positionals[1] !== 'set') throw new UsageError('use walkthrough video set')
  const patch = videoPatch(args)
  if (!Object.keys(patch).length)
    throw new UsageError('walkthrough video set needs --aids, --cards, --no-cards or --pause')
  const s = saveVideo(io.cwd, patch)
  const on = AIDS.filter(a => s.aids[a])
  io.out(`aids: ${on.join(', ') || 'none'}; cards: ${s.cards ? 'on' : 'off'}; pause: ${s.pause} ms`)
  return 0
}

export const VIDEO_ACTIONS: [string, (args: Args, io: IO) => number | Promise<number>][] = [
  ['voice', voice],
  ['doctor', doctor],
  ['video', videoSet],
]
