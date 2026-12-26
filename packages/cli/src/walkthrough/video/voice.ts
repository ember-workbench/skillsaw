// Which engine and voice speak, and the audio of each text, with a cache.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { UsageError } from '../../core/command'
import { elevenlabsEngine, openaiEngine } from './cloud'
import { piperEngine, systemEngine, type Engine } from './engines'
import { audioKey, pronounce, type Spoken } from './narration'
import type { Deps } from './run'
import type { EngineName, VideoSettings } from './settings'
import { wavInfo } from './wav'

export type Engines = Partial<Record<EngineName, Engine>>

export const allEngines = (d: Deps): Engines => ({
  system: systemEngine(d),
  piper: piperEngine(d),
  elevenlabs: elevenlabsEngine(d),
  openai: openaiEngine(d),
})

/** The engine and the voice of a video. `note` tells the user about a fallback. */
export interface Choice {
  engine: Engine
  voice: string
  model: string
  note: string
}

/** Why a cloud engine cannot speak yet: no person gave consent in this repo. '' for a local engine. */
export function consentProblem(s: VideoSettings, engine: Engine): string {
  if (!engine.host || s.cloudConsent.some(c => c.engine === engine.name)) return ''
  return (
    `the ${engine.name} engine sends the narration text of each step and of the cards to ${engine.host}. ` +
    `No person gave consent for this repo. To give it, run: npx @skillsaw/cli walkthrough voice consent ${engine.name}`
  )
}

async function firstVoice(engine: Engine, language: string): Promise<string | undefined> {
  return (await engine.voices(language)).find(v => v.installed)?.id
}

/** The engine of the profile: it must be ready, and a cloud engine needs consent. */
async function named(s: VideoSettings, language: string, engines: Engines): Promise<Choice> {
  const engine = engines[s.engine as EngineName]!
  const why = consentProblem(s, engine) || (await engine.problem())
  if (why) throw new UsageError(why)
  const voice = s.voice || (await firstVoice(engine, language))
  if (!voice) throw new UsageError(`the ${engine.name} engine has no voice for ${language}`)
  return { engine, voice, model: s.model, note: '' }
}

/**
 * The engine and the voice for a video. The profile can name them. With no engine in the profile:
 * Piper with its first voice of the language, else the system voice, with a note that says why.
 */
export async function chooseVoice(
  s: VideoSettings,
  language: string,
  d: Deps,
  engines: Engines = allEngines(d),
): Promise<Choice> {
  if (s.engine) return named(s, language, engines)
  const piper = engines.piper!
  const why =
    (await piper.problem()) ||
    ((await firstVoice(piper, language)) ? '' : `no Piper voice for ${language} is installed`)
  if (!why)
    return { engine: piper, voice: (await firstVoice(piper, language))!, model: '', note: '' }
  const system = await named({ ...s, engine: 'system', voice: '' }, language, engines)
  return { ...system, note: `Piper is not ready (${why}); the system voice makes the audio` }
}

/** The audio of one text: the WAV file and its length. `made`: false when it came from the cache. */
export interface Clip {
  file: string
  seconds: number
  made: boolean
}

/** Writes a file in one step, so a stopped run leaves no half file in the cache. */
function writeWhole(file: string, data: Buffer): void {
  writeFileSync(`${file}.part`, data)
  renameSync(`${file}.part`, file)
}

/**
 * Makes the audio of each text, in sequence. The cache key is a hash of the text for the engine
 * (after the pronunciations), the engine, the voice and the model, so only a changed text is made again.
 */
export async function makeAudio(
  items: Spoken[],
  c: Choice,
  o: { cache: string; words: Record<string, string> },
): Promise<Clip[]> {
  mkdirSync(o.cache, { recursive: true })
  const clips: Clip[] = []
  for (const item of items) {
    const text = pronounce(item.text, o.words)
    const file = join(
      o.cache,
      `${audioKey(text, { engine: c.engine.name, voice: c.voice, settings: c.model })}.wav`,
    )
    const made = !existsSync(file)
    const wav = made ? await c.engine.speak(text, c.voice, c.model) : readFileSync(file)
    // Before the write: an answer that is not a WAV file must not stay in the cache.
    const { seconds } = wavInfo(wav)
    if (made) writeWhole(file, wav)
    clips.push({ file, seconds, made })
  }
  return clips
}

/** Makes one short sample for each of the first four installed voices of the language, or for the voice `only`. */
export async function makeSamples(
  c: Choice,
  o: { language: string; text: string; out: string; words: Record<string, string>; only?: string },
): Promise<{ voice: string; file: string }[]> {
  const installed = (await c.engine.voices(o.language)).filter(v => v.installed)
  const voices = o.only ? [{ id: o.only }] : installed.slice(0, 4)
  if (!voices.length)
    throw new UsageError(`the ${c.engine.name} engine has no installed voice for ${o.language}`)
  mkdirSync(o.out, { recursive: true })
  const files: { voice: string; file: string }[] = []
  for (const [i, v] of voices.entries()) {
    const file = join(o.out, `${i + 1}-${v.id.replace(/[^\w.-]+/g, '_')}.wav`)
    writeWhole(file, await c.engine.speak(pronounce(o.text, o.words), v.id, c.model))
    files.push({ voice: v.id, file })
  }
  return files
}
