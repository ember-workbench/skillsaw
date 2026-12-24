import { UsageError } from '../../core/command'
import { loadConfig, saveConfig } from '../../core/config'

export const ENGINES = ['system', 'piper', 'elevenlabs', 'openai'] as const
export type EngineName = (typeof ENGINES)[number]
export const AIDS = ['pointer', 'highlight', 'zoom', 'bar'] as const
export type Aids = Record<(typeof AIDS)[number], boolean>

/** The consent of one person to send the narration text to one cloud engine. */
export interface Consent {
  engine: EngineName
  who: string
  date: string
}

/**
 * The video settings of a repo: `walkthrough.video` and `walkthrough.pronunciations` of
 * `.skillsaw/config.json`. They never hold a key: a key stays in an environment variable.
 */
export interface VideoSettings {
  /** Empty: Piper, then the system voice when Piper is not there. */
  engine: '' | EngineName
  /** The voice of `engine`. Empty: for Piper `en_US-ryan-medium` when it is installed, else the first voice of the language. */
  voice: string
  /** The model of a cloud engine. Empty: the default of the CLI. */
  model: string
  aids: Aids
  /** The title card and the end card. */
  cards: boolean
  /** The silence after each narration, in milliseconds. */
  pause: number
  cloudConsent: Consent[]
  /** A word, and how the voice says it. */
  pronunciations: Record<string, string>
}

export const MAX_PAUSE = 5000
const DEFAULTS: VideoSettings = {
  engine: '',
  voice: '',
  model: '',
  aids: { pointer: true, highlight: true, zoom: true, bar: true },
  cards: true,
  pause: 600,
  cloudConsent: [],
  pronunciations: {},
}

type Rec = Record<string, unknown>
const isObject = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const fail = (key: string, why: string): never => {
  throw new UsageError(`.skillsaw/config.json: walkthrough.${key} ${why}`)
}

const isConsent = (c: unknown): c is Consent =>
  isObject(c) &&
  ENGINES.includes(c.engine as EngineName) &&
  typeof c.who === 'string' &&
  typeof c.date === 'string'

const inRange = (v: unknown, max: number) =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max

/** Each rule of the settings: the key, the test of a good value, and the reason. */
const RULES: [string, (s: VideoSettings) => boolean, string][] = [
  [
    'video.engine',
    s => s.engine === '' || ENGINES.includes(s.engine),
    `must be one of ${ENGINES.join(', ')}`,
  ],
  ['video.voice', s => typeof s.voice === 'string', 'must be text'],
  ['video.model', s => typeof s.model === 'string', 'must be text'],
  ...AIDS.map(
    aid =>
      [
        `video.aids.${aid}`,
        (s: VideoSettings) => typeof s.aids[aid] === 'boolean',
        'must be true or false',
      ] as [string, (s: VideoSettings) => boolean, string],
  ),
  ['video.cards', s => typeof s.cards === 'boolean', 'must be true or false'],
  ['video.pause', s => inRange(s.pause, MAX_PAUSE), `must be 0 to ${MAX_PAUSE} milliseconds`],
  [
    'video.cloudConsent',
    s => Array.isArray(s.cloudConsent) && s.cloudConsent.every(isConsent),
    'must be a list of { "engine", "who", "date" }',
  ],
  [
    'pronunciations',
    s => Object.entries(s.pronunciations).every(([w, say]) => w.trim() && typeof say === 'string'),
    'must be words, each with the text that the voice says',
  ],
]

function check(s: VideoSettings): VideoSettings {
  const broken = RULES.find(([, good]) => !good(s))
  if (broken) fail(broken[0], broken[2])
  return s
}

/** A section of the config that must be an object, or an empty one when it is absent. */
function objectAt(w: Rec, key: string): Rec {
  const value = w[key]
  if (value === undefined) return {}
  return isObject(value) ? value : fail(key, 'must be an object')
}

function sections(root: string): { video: Rec; pronunciations: Rec } {
  const walkthrough = loadConfig(root).raw.walkthrough
  const w = isObject(walkthrough) ? walkthrough : {}
  return { video: objectAt(w, 'video'), pronunciations: objectAt(w, 'pronunciations') }
}

const merged = (video: Rec, pronunciations: Rec): VideoSettings =>
  check({
    ...DEFAULTS,
    ...video,
    aids: { ...DEFAULTS.aids, ...(isObject(video.aids) ? video.aids : {}) },
    pronunciations,
  } as VideoSettings)

/** Reads the video settings of the repo at `root`, with a default for each key that is absent. */
export function loadVideo(root: string): VideoSettings {
  const { video, pronunciations } = sections(root)
  return merged(video, pronunciations)
}

export type VideoPatch = Partial<Omit<VideoSettings, 'aids'>> & { aids?: Partial<Aids> }

/** Merges `patch` into the video settings. It checks the result before it writes. */
export function saveVideo(root: string, patch: VideoPatch): VideoSettings {
  const old = sections(root)
  const { pronunciations: words, aids, ...rest } = patch
  const video: Rec = { ...old.video, ...rest }
  if (aids) video.aids = { ...(isObject(old.video.aids) ? old.video.aids : {}), ...aids }
  const pronunciations = { ...old.pronunciations, ...words }
  const next = merged(video, pronunciations)
  saveConfig(root, { walkthrough: { video, ...(words ? { pronunciations } : {}) } })
  return next
}
