// The Video tab of a walkthrough page. It reads `video/timeline.json`, which the capture writes and
// the team commits. The MP4 is not in git: the player loads it only when the user plays it
// (`preload="none"`), so a page with no MP4 gives no error when it opens. The captions are in the
// page as a data URL, because a browser does not load a `.vtt` file next to a `file://` page.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeEntities, escapeHtml, parse } from '../../core/html'
import { POSTER_FILE, type Timeline } from './assemble'
import { vtt } from './timeline'

const CAPTURE = 'npx @skillsaw/cli walkthrough capture &lt;folder of this page&gt; --video'

/** A time as `m:ss`. */
export function clock(seconds: number): string {
  const s = Math.floor(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The text of the `h1` of the page in `dir`: the name of the flow. */
export function pageTitle(dir: string): string {
  const file = join(dir, 'index.html')
  if (!existsSync(file)) return ''
  const h1 = parse(readFileSync(file, 'utf8')).findAll('h1')[0]
  return decodeEntities(h1?.text() ?? '')
    .replace(/\s+/g, ' ')
    .trim()
}

function readTimeline(dir: string): Timeline | undefined {
  const file = join(dir, 'video', 'timeline.json')
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Timeline) : undefined
}

const seek = (at: number, text: string) =>
  `<button type="button" data-at="${escapeHtml(String(at))}"><span class="wt-time">${clock(at)}</span> ${escapeHtml(text)}</button>`

/** The `poster` attribute of the player, only when the poster file is there. `check` does not compare it. */
export const POSTER_ATTR = / poster="[^"]*"/g

function player(t: Timeline, dir: string): string {
  const src = escapeHtml(`video/${t.file}`)
  const captions = escapeHtml(`data:text/vtt;base64,${Buffer.from(vtt(t.cues)).toString('base64')}`)
  const poster = existsSync(join(dir, 'video', POSTER_FILE)) ? ` poster="video/${POSTER_FILE}"` : ''
  return [
    `<video class="wt-player" src="${src}"${poster} preload="none" controls playsinline>`,
    `<track kind="captions" label="Captions" src="${captions}" default>`,
    `</video>`,
    `<p class="wt-video-missing" hidden>The video file ${src} is not on this computer: git does not keep it. Run <code>${CAPTURE}</code>, then the build.</p>`,
    `<p class="wt-video-meta">${clock(t.seconds)}. Narration by the ${escapeHtml(t.engine)} engine (${escapeHtml(t.voice)}). ` +
      `<a href="${src}" download>Download the video</a> · <a href="video/${escapeHtml(t.captions)}" download>Download the captions</a></p>`,
  ].join('\n')
}

/** The content of the Video tab. */
export function videoPanel(dir: string): string {
  const t = readTimeline(dir)
  if (!t)
    return `<p class="wt-missing">No video yet. Run <code>${CAPTURE}</code>, then the build.</p>`
  return [
    player(t, dir),
    `<h3>Chapters</h3>`,
    `<ol class="wt-chapters">${t.chapters.map(c => `<li data-step="${escapeHtml(c.id)}">${seek(c.at, c.title)}</li>`).join('')}</ol>`,
    `<h3>Transcript</h3>`,
    `<div class="wt-transcript">${t.cues.map(c => `<p>${seek(c.start, c.text)}</p>`).join('\n')}</div>`,
  ].join('\n')
}

/** The control on a step of the help guide that plays the video from that step. */
export const playButton = (id: string) =>
  `<button type="button" class="wt-play" data-step="${escapeHtml(id)}">Play this step in the video</button>`
