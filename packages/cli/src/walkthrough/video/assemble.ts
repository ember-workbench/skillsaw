// From the recording, the plan and the audio to the input of ffmpeg and to the timeline of the
// page. All functions here are pure.
import type { Mux } from './filter'
import type { Spoken } from './narration'
import { MOVE_MS, MOVE_SECONDS, type Recording } from './recorder'
import type { Aids } from './settings'
import { cues, type Cue, type Plan } from './timeline'
import type { Clip } from './voice'
import { BAR_H, RING_SIZE } from './cards'

/** The ring starts when the pointer arrives, before the click: a click can open a new page at once. */
const RING_EARLY = MOVE_MS / 1000 - MOVE_SECONDS

export interface Assembly {
  rec: Recording
  plan: Plan
  /** The spoken texts and their audio, in the same sequence. */
  items: Spoken[]
  clips: Clip[]
  view: { w: number; h: number }
  aids: Aids
  images: { title?: string; end?: string; bars?: string; pointer?: string; ring?: string }
  colours: { paper: string; line: string }
  out: string
}

/** The time of each spoken text in the video. */
function audioAt(a: Assembly, item: Spoken): number {
  if (item.kind === 'step') return a.plan.at.steps[item.index]!
  return (item.kind === 'intro' ? a.plan.at.intro : a.plan.at.outro)!
}

const card = (png: string | undefined, seconds: number) =>
  png && seconds ? { png, seconds } : undefined

/** A wall-clock time as seconds from the start of step 1. */
type Rel = (wall: number) => number

/** The pointer and the ring of each click, when the aid is on. */
function pointerAid(
  { aids, images, view, rec }: Assembly,
  rel: Rel,
): Pick<Mux, 'pointer' | 'ring'> {
  if (!aids.pointer) return { pointer: undefined, ring: undefined }
  return {
    pointer: {
      png: images.pointer!,
      start: { x: view.w / 2, y: view.h / 2 },
      moves: rec.moves.map(m => ({ at: rel(m.at), x: m.x, y: m.y, seconds: MOVE_SECONDS })),
    },
    ring: {
      png: images.ring!,
      size: RING_SIZE,
      clicks: rec.clicks.map(c => ({
        ...c,
        at: Math.round((rel(c.at) - RING_EARLY) * 1000) / 1000,
      })),
    },
  }
}

/** The input of the ffmpeg call. Each time of an aid is in seconds from the start of step 1. */
export function toMux(a: Assembly): Mux {
  const { aids, images, plan, rec } = a
  const first = rec.take.steps[0]!.start
  const rel: Rel = wall => Math.round(wall - first) / 1000
  return {
    rec: rec.file,
    out: a.out,
    view: a.view,
    ...a.colours,
    trim: plan.main.trim,
    seconds: plan.main.seconds,
    ...pointerAid(a, rel),
    zooms: aids.zoom ? rec.zooms.map(z => ({ ...z, from: rel(z.from), to: rel(z.to) })) : [],
    bars: aids.bar
      ? { png: images.bars!, h: BAR_H, steps: rec.take.steps.map(s => rel(s.start)) }
      : undefined,
    title: card(images.title, plan.title),
    end: card(images.end, plan.endCard),
    audio: a.items.map((item, i) => ({ file: a.clips[i]!.file, at: audioAt(a, item) })),
    total: plan.total,
  }
}

/** What the Video tab of the page reads: `video/timeline.json`. */
export interface Timeline {
  file: string
  captions: string
  engine: string
  voice: string
  seconds: number
  chapters: { id: string; title: string; at: number }[]
  cues: Cue[]
}

export const VIDEO_FILE = 'walkthrough.mp4'
export const CAPTIONS_FILE = 'captions.vtt'
/** The title card as a picture: the player shows it before it plays. Git does not keep it. */
export const POSTER_FILE = 'poster.png'

/** The chapters and the caption cues. They come from the same times as the audio. */
export function timelineOf(
  a: Assembly,
  o: { steps: { id: string; title: string }[]; engine: string; voice: string },
): Timeline {
  return {
    file: VIDEO_FILE,
    captions: CAPTIONS_FILE,
    engine: o.engine,
    voice: o.voice,
    seconds: a.plan.total,
    chapters: o.steps.map((s, i) => ({ id: s.id, title: s.title, at: a.plan.chapters[i]! })),
    cues: cues(
      a.items.map((item, i) => ({
        at: audioAt(a, item),
        seconds: a.clips[i]!.seconds,
        text: item.text,
      })),
    ),
  }
}
