// The arguments of the one ffmpeg call that makes the video. All functions here are pure.
//
// The frame is 1920x1080 in the paper colour, with the bar of the step below the page. The capture
// records at the size of the viewport, and the page goes into the frame at that size: one frame
// pixel for each CSS pixel, so the text stays sharp. Playwright does not make a recording larger
// than the viewport (it adds grey round the page), so a larger page is not possible with no blur.
// Only a viewport that does not fit gets smaller. The pointer, the ring, the zoom and the bar are
// drawn here, so the screenshots do not change.

export const FRAME = { w: 1920, h: 1080, fps: 30 }
/** The largest zoom, and the time of the move in and of the move out, in seconds. */
export const ZOOM = 1.3
export const ZOOM_RAMP = 0.6
/** The smallest zoom that a viewer sees. A zoom below it is not done. */
const MIN_ZOOM = 1.05
/** The space round the part of the page that a zoom shows, in CSS pixels. */
export const ZOOM_MARGIN = 24
/** How long the ring of a click shows, in seconds. */
export const RING_SECONDS = 0.45

interface Point {
  x: number
  y: number
}

/** One move of the pointer: it arrives at `x`, `y` after `seconds`, from the time `at`. */
export interface Move extends Point {
  at: number
  seconds: number
}

/** A zoom from `from` to `to`, in seconds. */
export interface Zoom extends Point {
  from: number
  to: number
  z: number
}

/** A box in CSS pixels of the viewport. */
interface Box {
  x: number
  y: number
  width: number
  height: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** The box with the margin round it, cut to the viewport. */
function padded(b: Box, view: { w: number; h: number }) {
  const [x, y] = [Math.max(0, b.x - ZOOM_MARGIN), Math.max(0, b.y - ZOOM_MARGIN)]
  const right = Math.min(view.w, b.x + b.width + ZOOM_MARGIN)
  const bottom = Math.min(view.h, b.y + b.height + ZOOM_MARGIN)
  return { x, y, w: right - x, h: bottom - y }
}

/**
 * The zoom to a highlighted control: its scale, and the point that stays at its place. `around` has
 * the boxes of the elements that contain the control, the nearest first. The zoom shows the nearest
 * container that is as wide as the zoomed view, with a margin, so that the edge of the view falls
 * between the parts of the page and does not cut a word. When that container is the full page,
 * the zoom shows the container before it. `undefined`: no zoom.
 */
export function zoomFor(view: { w: number; h: number }, control: Box, around: Box[]) {
  const boxes = [control, ...around].map(b => padded(b, view))
  const fit = (b: { w: number }) => Math.min(ZOOM, view.w / b.w)
  const wide = boxes.findIndex(b => b.w >= view.w / ZOOM)
  let pick = wide < 0 ? boxes.at(-1)! : boxes[wide]!
  if (fit(pick) < MIN_ZOOM && wide > 0) pick = boxes[wide - 1]!
  const { z, left } = across(view.w, pick, fit(pick))
  if (z < MIN_ZOOM) return undefined
  const h = view.h / z
  // A container that is taller than the view: the view goes to the control.
  const middle = pick.h <= h ? pick.y + pick.h / 2 : control.y + control.height / 2
  const top = clamp(middle - h / 2, 0, view.h - h)
  // A crop at `left` of the page at scale z keeps the point left * z / (z - 1) at its place.
  const fixed = (v: number) => (v * z) / (z - 1)
  return { x: fixed(left), y: fixed(top), z }
}

/** The largest zoom when a little more zoom keeps the edge of the view out of the next column. */
const EDGE_ZOOM = 1.5

/**
 * The scale and the left edge of the view, centred on the box. When the view then touches one side
 * of the page, its other edge goes past the margin of the box, into a column next to it. A little
 * more zoom (to `EDGE_ZOOM`) then puts that edge on the margin of the box.
 */
function across(width: number, pick: { x: number; w: number }, fit: number) {
  const round = (z: number) => Math.round(z * 1000) / 1000
  const z = round(fit)
  const larger = (to: number) => to > z && to <= EDGE_ZOOM
  const seen = width / z
  const max = width - seen
  const left = clamp(pick.x + pick.w / 2 - seen / 2, 0, max)
  const toRight = round(width / (width - pick.x))
  if (left === max && left < pick.x && larger(toRight))
    return { z: toRight, left: width - width / toRight }
  const toLeft = round(width / (pick.x + pick.w))
  if (left === 0 && seen > pick.x + pick.w && larger(toLeft)) return { z: toLeft, left: 0 }
  return { z, left }
}

/** What the ffmpeg call reads. A time is in seconds from the start of the kept part of the recording. */
export interface Mux {
  rec: string
  /** The size of the recording: the viewport. Each point below is in CSS pixels of the viewport. */
  out: string
  view: { w: number; h: number }
  /** The colour of the frame round the page, and of the line round the page, as #rrggbb. */
  paper: string
  line: string
  /** The kept part of the recording: from `trim` in the recording, for `seconds`. */
  trim: number
  seconds: number
  pointer?: { png: string; start: Point; moves: Move[] }
  ring?: { png: string; size: number; clicks: (Point & { at: number })[] }
  /** Each zoom: `z` is its largest scale, and `x`, `y` the point that stays at its place. */
  zooms: Zoom[]
  /** One image with the bar of each step, one below the other, each `h` high. `steps`: the start of each step. */
  bars?: { png: string; h: number; steps: number[] }
  title?: { png: string; seconds: number }
  end?: { png: string; seconds: number }
  /** Each narration file with its time in the final video. */
  audio: { file: string; at: number }[]
  total: number
}

const n = (v: number) => String(Math.round(v * 1000) / 1000)
const hex = (colour: string) => colour.replace('#', '0x')
const sum = (terms: string[]) => (terms.length ? terms.join('+') : '0')
/** A smooth step from 0 to 1 that starts at `at` and takes `d` seconds. */
const ease = (at: number, d: number) =>
  `(st(0,clip((t-${n(at)})/${n(d)},0,1))*0+ld(0)*ld(0)*(3-2*ld(0)))`

/** Where the page goes in the frame. `bar` is the height of the bar below it. */
export function layout(view: { w: number; h: number }, bar: number) {
  const room = FRAME.h - bar
  const scale = Math.min(1, (FRAME.w - 80) / view.w, (room - 40) / view.h)
  const even = (v: number) => 2 * Math.round((v * scale) / 2)
  const [w, h] = [even(view.w), even(view.h)]
  return { scale, w, h, x: (FRAME.w - w) / 2, y: Math.round((room - h) / 2) }
}

/** The inputs of the call. `add` returns the number of the new input. */
class Inputs {
  args: string[] = []
  private count = 0
  add(...args: string[]): number {
    this.args.push(...args)
    return this.count++
  }
  image = (png: string) => this.add('-loop', '1', '-i', png)
}

function pointerPart(m: Mux, inputs: Inputs, from: string): string[] {
  if (!m.pointer) return [`[${from}]null[ptr]`]
  const axis = (key: 'x' | 'y') => {
    let last = m.pointer!.start[key]
    const terms = m.pointer!.moves.map(move => {
      const term = `${n(move[key] - last)}*${ease(move.at, move.seconds)}`
      last = move[key]
      return term
    })
    return sum([n(m.pointer!.start[key]), ...terms])
  }
  return [
    `[${from}][${inputs.image(m.pointer.png)}:v]overlay=x='${axis('x')}':y='${axis('y')}'[ptr]`,
  ]
}

function ringPart(m: Mux, inputs: Inputs): string[] {
  if (!m.ring?.clicks.length) return ['[ptr]null[rung]']
  const { size, clicks } = m.ring
  const on = (c: { at: number }) => `between(t,${n(c.at)},${n(c.at + RING_SECONDS)})`
  const axis = (key: 'x' | 'y') => sum(clicks.map(c => `${on(c)}*${n(c[key] - size / 2)}`))
  return [
    `[ptr][${inputs.image(m.ring.png)}:v]overlay=x='${axis('x')}':y='${axis('y')}':enable='${sum(clicks.map(on))}'[rung]`,
  ]
}

/** A zoom needs time for the move in and the move out. A shorter hold gets no zoom. */
const longZooms = (m: Mux) => m.zooms.filter(z => z.to - z.from >= 2 * ZOOM_RAMP + 0.4)

/** The zoom: the picture gets larger round the control, and the control stays at its place. */
function zoomPart(m: Mux): string[] {
  const zooms = longZooms(m)
  if (!zooms.length) return ['[rung]null[zoomed]']
  const bump = (k: Zoom) =>
    `${n(k.z - 1)}*(${ease(k.from, ZOOM_RAMP)}-${ease(k.to - ZOOM_RAMP, ZOOM_RAMP)})`
  const z = `(1+${sum(zooms.map(bump))})`
  const focus = (key: 'x' | 'y') =>
    `(${sum(zooms.map(k => `between(t,${n(k.from)},${n(k.to)})*${n(k[key])}`))})`
  const { w, h } = m.view
  return [
    `[rung]scale=w='2*trunc(${w}*${z}/2)':h='2*trunc(${h}*${z}/2)':eval=frame:flags=lanczos,` +
      `crop=${w}:${h}:x='${focus('x')}*(${z}-1)':y='${focus('y')}*(${z}-1)'[zoomed]`,
  ]
}

/** The page in the frame, with the line round it and the bar of the current step below it. */
function framePart(m: Mux, inputs: Inputs): string[] {
  const bar = m.bars?.h ?? 0
  const at = layout(m.view, bar)
  const out = [
    `[zoomed]scale=${at.w}:${at.h}:flags=lanczos[page]`,
    `color=c=${hex(m.paper)}:s=${FRAME.w}x${FRAME.h}:r=${FRAME.fps}:d=${n(m.seconds)}[paper]`,
    `[paper][page]overlay=x=${at.x}:y=${at.y},drawbox=x=${at.x - 1}:y=${at.y - 1}:w=${at.w + 2}:h=${at.h + 2}:color=${hex(m.line)}:t=1[framed]`,
  ]
  if (!m.bars) return [...out, '[framed]null[barred]']
  const step = sum(m.bars.steps.slice(1).map(s => `gte(t,${n(s)})`))
  return [
    ...out,
    `[${inputs.image(m.bars.png)}:v]crop=${FRAME.w}:${bar}:0:'${bar}*(${step})'[bar]`,
    `[framed][bar]overlay=x=0:y=${FRAME.h - bar}[barred]`,
  ]
}

/** The title card, the page part and the end card, one after the other. */
function cardsPart(m: Mux, inputs: Inputs): string[] {
  const fit = `fps=${FRAME.fps},format=yuv420p,setsar=1`
  const main = `[barred]trim=duration=${n(m.seconds)},setpts=PTS-STARTPTS,${fit}[main]`
  const cards = [m.title, m.end].map((c, i) => {
    if (!c) return undefined
    const input = inputs.add('-loop', '1', '-t', n(c.seconds), '-i', c.png)
    return { label: `[card${i}]`, text: `[${input}:v]${fit}[card${i}]` }
  })
  const parts = [cards[0]?.label, '[main]', cards[1]?.label].filter(Boolean)
  if (parts.length === 1) return [main.replace('[main]', '[v]')]
  return [
    main,
    ...cards.flatMap(c => (c ? [c.text] : [])),
    `${parts.join('')}concat=n=${parts.length}:v=1:a=0[v]`,
  ]
}

/** The sound: each narration at its time, on silence that has the length of the video. */
function audioPart(m: Mux, inputs: Inputs): string[] {
  const silence = inputs.add(
    ...['-f', 'lavfi', '-t', n(m.total), '-i', 'anullsrc=r=48000:cl=stereo'],
  )
  const voices = m.audio.map((a, i) => {
    const input = inputs.add('-i', a.file)
    return `[${input}:a]aresample=48000,adelay=${Math.round(a.at * 1000)}:all=1[a${i}]`
  })
  const mix = `[${silence}:a]${m.audio.map((_, i) => `[a${i}]`).join('')}amix=inputs=${m.audio.length + 1}:normalize=0:dropout_transition=0:duration=first[a]`
  return [...voices, mix]
}

/** The arguments of ffmpeg: the recording, the images and the audio in, one MP4 out. */
export function ffmpegArgs(m: Mux): string[] {
  const inputs = new Inputs()
  const rec = inputs.add('-i', m.rec)
  const graph = [
    `[${rec}:v]trim=start=${n(m.trim)}:end=${n(m.trim + m.seconds)},setpts=PTS-STARTPTS,fps=${FRAME.fps}[rec]`,
    ...pointerPart(m, inputs, 'rec'),
    ...ringPart(m, inputs),
    ...zoomPart(m),
    ...framePart(m, inputs),
    ...cardsPart(m, inputs),
    ...audioPart(m, inputs),
  ]
  return [
    ...['-hide_banner', '-loglevel', 'error', '-y'],
    ...inputs.args,
    ...['-filter_complex', graph.join(';'), '-map', '[v]', '-map', '[a]'],
    ...['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p'],
    ...['-r', String(FRAME.fps), '-c:a', 'aac', '-b:a', '128k', '-ac', '2'],
    ...['-t', n(m.total), '-movflags', '+faststart', m.out],
  ]
}
