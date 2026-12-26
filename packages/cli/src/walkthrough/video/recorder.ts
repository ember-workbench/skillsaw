// The driver of a recorded capture. It wraps the Playwright driver: it moves the pointer to each
// control before the action, keeps the highlight on during the narration, and records the time of
// each event. The aids are drawn later by ffmpeg, so the page shows only the highlight.
import type { Driver, Mark, Pace, Resolved } from '../capture'
import type { Box, Marked, PlaywrightDriver } from '../playwright'
import { RING_SECONDS, zoomFor, type Zoom } from './filter'
import type { Aids } from './settings'
import { holdMs, type Take } from './timeline'

export type RecDriver = Pick<
  PlaywrightDriver,
  'startedAt' | 'act' | 'box' | 'shot' | 'clearMark' | 'close'
>

/** A point in CSS pixels of the viewport, at a wall-clock time in milliseconds. */
export interface Event {
  at: number
  x: number
  y: number
}

export interface Recording {
  take: Take
  /** The pointer starts a move to each point at `at`. */
  moves: Event[]
  clicks: Event[]
  /** Each zoom, with `from` and `to` as wall-clock times. */
  zooms: Zoom[]
  /** The video file of Playwright. */
  file: string
}

export interface RecorderOptions {
  aids: Aids
  /** The viewport, in CSS pixels. */
  view: { w: number; h: number }
  /** The length of the narration of each step, in seconds. */
  clips: number[]
  /** The silence after each narration, in milliseconds. */
  pause: number
  clock?: () => number
  sleep?: (ms: number) => Promise<void>
}

/**
 * The time from the start of a move of the pointer to the action, in milliseconds. ffmpeg moves
 * the pointer in 0.6 s; the ring then shows on the control for 0.3 s before the click, because
 * under load the frames of the recording can be 0.2 s late and a click can open a new page at once.
 */
export const MOVE_MS = 900
/** The time of one move of the pointer in the video, in seconds. */
export const MOVE_SECONDS = 0.6
/**
 * The time from a click to the end of its ring, with 100 ms more, in milliseconds. The ring starts
 * when the pointer arrives, before the click. The next step waits for it, so that no ring shows
 * under the bar of the next step.
 */
const RING_END_MS = Math.round(RING_SECONDS * 1000 - (MOVE_MS - MOVE_SECONDS * 1000)) + 100
const POINTED = new Set(['click', 'fill', 'select', 'hover', 'check', 'uncheck', 'press'])
const CLICKED = new Set(['click', 'select', 'check', 'uncheck'])
const centre = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

class Recorder {
  readonly rec: Omit<Recording, 'take' | 'file'> = { moves: [], clicks: [], zooms: [] }
  readonly steps: Take['steps'] = []
  private marked = false
  readonly now: () => number
  readonly sleep: (ms: number) => Promise<void>

  constructor(
    readonly base: RecDriver,
    readonly o: RecorderOptions,
  ) {
    this.now = o.clock ?? Date.now
    this.sleep = o.sleep ?? ((ms: number) => new Promise<void>(done => setTimeout(done, ms)))
  }

  /** The end of the highlight and of its zoom: at the next action, or at the end. */
  async unmark(): Promise<void> {
    const zoom = this.rec.zooms.at(-1)
    if (zoom && Number.isNaN(zoom.to)) zoom.to = this.now()
    if (this.marked) await this.base.clearMark()
    this.marked = false
  }

  /** True when the action works on a control, and the pointer aid is on. */
  pointed = (a: Resolved) => this.o.aids.pointer && a.target !== undefined && POINTED.has(a.kind)

  /**
   * Moves the pointer to the control of the action, then rings a click. A control out of view gets
   * no move here: a scroll of the recorder would change the screenshots. Returns false then.
   */
  async point(a: Resolved): Promise<boolean> {
    const box = this.pointed(a) && (await this.base.box(a.target!))
    if (!box) return false
    this.rec.moves.push({ at: this.now(), ...centre(box) })
    await this.sleep(MOVE_MS)
    if (CLICKED.has(a.kind)) this.rec.clicks.push({ at: this.now(), ...centre(box) })
    return true
  }

  /** After an action that scrolled its control into view: the pointer goes to it. */
  async follow(a: Resolved): Promise<void> {
    const box = this.pointed(a) && (await this.base.box(a.target!))
    if (box) this.rec.moves.push({ at: this.now(), ...centre(box) })
  }

  /**
   * The screenshot, after the actions and their waits: the screen now shows what the narration
   * says, so the narration starts here. The pointer goes to the highlight before the voice names it.
   */
  async shot(path: string, mark?: Mark): Promise<void> {
    const box = await this.base.shot(path, mark, this.o.aids.highlight)
    const at = this.now()
    const step = this.steps.at(-1)
    if (step) step.voice = at
    if (!mark || !box) return
    const { aids } = this.o
    this.marked = aids.highlight
    if (aids.pointer) this.rec.moves.push({ at, ...centre(box) })
    if (aids.zoom) this.zoom(box, at)
  }

  /** Starts a zoom to a control, when the control is small enough. */
  private zoom(box: Marked, from: number): void {
    const zoom = zoomFor(this.o.view, box, box.around ?? [])
    if (zoom) this.rec.zooms.push({ from, to: NaN, ...zoom })
  }

  /** Waits until the ring of the last click ends. */
  async ringEnd(): Promise<void> {
    const click = this.rec.clicks.at(-1)
    if (click) await this.sleep(Math.max(0, click.at + RING_END_MS - this.now()))
  }

  async hold(i: number): Promise<void> {
    const h = {
      start: this.steps[i]!.voice,
      now: this.now(),
      seconds: this.o.clips[i] ?? 0,
      pause: this.o.pause,
    }
    await this.sleep(holdMs(h))
  }

  /** Ends the recording after a pause, closes the browser and returns the times and the file. */
  async finish(): Promise<Recording> {
    await this.unmark()
    await this.sleep(this.o.pause)
    const end = this.now()
    const file = await this.base.close()
    if (!file) throw new Error('Playwright wrote no video file')
    return { ...this.rec, take: { startedAt: this.base.startedAt, steps: this.steps, end }, file }
  }
}

/** The driver and the pace of a recorded capture, and `finish`, which ends the recording. */
export function recorder(base: RecDriver, o: RecorderOptions) {
  const r = new Recorder(base, o)
  const driver: Driver = {
    async act(a) {
      await r.unmark()
      const pointed = await r.point(a)
      await base.act(a)
      if (!pointed) await r.follow(a)
      if (pointed && CLICKED.has(a.kind)) await r.ringEnd()
    },
    shot: (path, mark) => r.shot(path, mark),
    close: () => base.close(),
  }
  const pace: Pace = {
    start: i => void (r.steps[i] = { start: r.now(), voice: r.now() }),
    hold: i => r.hold(i),
  }
  return { driver, pace, finish: () => r.finish() }
}
