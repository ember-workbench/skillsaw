import { createHash } from 'node:crypto'
import type { StepsFile } from '../steps'

/** The longest narration of one step, in seconds of audio. A longer text is a step that does too much. */
export const MAX_SECONDS = 30
/** The speed of a voice that the estimate uses: 150 words in a minute. */
const WORDS_PER_SECOND = 2.5

/** One text that the voice speaks: on a card, or with a step. */
export interface Spoken {
  kind: 'intro' | 'step' | 'outro'
  /** The index of the step. -1 for a card. */
  index: number
  title: string
  text: string
}

const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')

/**
 * The texts of the video, in the sequence of the video. A step with no `narration` speaks its
 * `help` text. The cards speak `intro` and `outro`, and only when the cards are on.
 */
export function spoken(file: StepsFile, cards: boolean): Spoken[] {
  const card = (kind: 'intro' | 'outro', title: string): Spoken[] =>
    cards ? [{ kind, index: -1, title, text: flat(file[kind]) }] : []
  return [
    ...card('intro', 'Start'),
    ...file.steps.map((step, index) => ({
      kind: 'step' as const,
      index,
      title: step.title,
      text: flat(step.narration || step.help),
    })),
    ...card('outro', 'Summary'),
  ]
}

/** An estimate of the length of the audio of a text, in seconds. */
export const estimateSeconds = (text: string): number =>
  Math.round(flat(text).split(' ').filter(Boolean).length / WORDS_PER_SECOND)

/** The problem of one text of the video, or `undefined` for a good one. */
function textProblem({ kind, text }: Spoken): string | undefined {
  if (!text && kind === 'step')
    return 'no narration and no help text, and the video needs one of them'
  if (!text)
    return `no text, and the ${kind === 'intro' ? 'title' : 'end'} card of the video speaks it`
  const seconds = estimateSeconds(text)
  if (seconds <= MAX_SECONDS) return undefined
  return `the narration is about ${seconds} seconds, and the limit is ${MAX_SECONDS}; make it shorter, or divide the step`
}

/** The narration problems that `check` reports. A walkthrough with no video section has none. */
export function narrationProblems(file: StepsFile, cards: boolean): string[] {
  if (!file.video) return []
  return spoken(file, cards).flatMap(item => {
    const why = textProblem(item)
    if (!why) return []
    const at = item.kind === 'step' ? `step "${file.steps[item.index]!.id}"` : item.kind
    return [`${at}: ${why}`]
  })
}

/**
 * The text for the engine: each word of the list changes to how the voice says it. A word is a
 * full word, with any capital letters. The captions and the transcript keep the text of the file.
 */
export function pronounce(text: string, words: Record<string, string>): string {
  const keys = Object.keys(words).sort((a, b) => b.length - a.length)
  if (!keys.length) return text
  const escaped = keys.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const lower = new Map(keys.map(k => [k.toLowerCase(), words[k]!]))
  return text.replace(
    new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join('|')})(?![\\p{L}\\p{N}])`, 'giu'),
    word => lower.get(word.toLowerCase()) ?? word,
  )
}

/** The voice that made an audio file. `settings` is each other value that changes the sound, for example the model. */
export interface VoiceChoice {
  engine: string
  voice: string
  settings: string
}

/** The name of the audio file of a text in the cache: a hash of the text for the engine and of the voice. */
export function audioKey(text: string, v: VoiceChoice): string {
  return createHash('sha256')
    .update(JSON.stringify([v.engine, v.voice, v.settings, text]))
    .digest('hex')
    .slice(0, 20)
}
