import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from '../../../src/core/html'
import { checkPage, renderSteps } from '../../../src/walkthrough/page'
import { parseSteps } from '../../../src/walkthrough/steps'
import { clock, pageTitle, videoPanel } from '../../../src/walkthrough/video/page'

const file = (video = true, audience = 'users') =>
  parseSteps(
    JSON.stringify({
      audience,
      ...(video ? { video: { detail: 'brief' } } : {}),
      steps: [
        { id: 'form', title: 'Fill the form', help: 'Enter your email.', expected: 'x' },
        { id: 'home', title: 'Home', help: 'The home page shows.', expected: 'y' },
      ],
    }),
  )

const timeline = {
  file: 'walkthrough.mp4',
  captions: 'captions.vtt',
  engine: 'piper',
  voice: 'en_US-lessac-medium',
  seconds: 75.5,
  chapters: [
    { id: 'form', title: 'Fill the form', at: 3 },
    { id: 'home', title: 'Home', at: 64.25 },
  ],
  cues: [
    { start: 0.4, end: 2, text: 'This video shows <the> sign-in.' },
    { start: 3, end: 5, text: 'Enter your email.' },
  ],
}

function folder(withTimeline: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), 'skillsaw-vpage-'))
  if (withTimeline) {
    mkdirSync(join(dir, 'video'))
    writeFileSync(join(dir, 'video/timeline.json'), JSON.stringify(timeline))
  }
  return dir
}

describe('the Video tab', () => {
  it('writes a time as m:ss', () => {
    expect([clock(0.4), clock(64.25), clock(3725)]).toEqual(['0:00', '1:04', '62:05'])
  })

  it('has the player, the captions as a data URL, the chapters, the transcript and the download link', () => {
    const html = videoPanel(folder(true))
    expect(html).toContain(
      '<video class="wt-player" src="video/walkthrough.mp4" preload="none" controls playsinline>',
    )
    const vtt = /src="data:text\/vtt;base64,([^"]+)"/.exec(html)![1]!
    expect(Buffer.from(vtt, 'base64').toString()).toContain(
      '00:00:03.000 --> 00:00:05.000\nEnter your email.',
    )
    expect(html).toContain(
      '<button type="button" data-at="64.25"><span class="wt-time">1:04</span> Home</button>',
    )
    expect(html).toContain('This video shows &lt;the&gt; sign-in.')
    expect(html).toContain('<a href="video/walkthrough.mp4" download>')
    expect(html).toContain('piper engine')
    // The note for a missing MP4 is there, and the runtime shows it on an error of the player.
    expect(html).toMatch(/<p class="wt-video-missing" hidden>.*capture .* --video/)
  })

  it('shows the poster of the player only when the poster file is there', () => {
    const dir = folder(true)
    expect(videoPanel(dir)).not.toContain('poster=')
    writeFileSync(join(dir, 'video/poster.png'), 'PNG')
    expect(videoPanel(dir)).toContain(
      '<video class="wt-player" src="video/walkthrough.mp4" poster="video/poster.png" preload="none" controls playsinline>',
    )
  })

  it('keeps quotes in video and caption filenames inside their attributes', () => {
    const dir = folder(true)
    const file = 'tour "north".mp4'
    const captions = 'tour "north".vtt'
    writeFileSync(join(dir, 'video/timeline.json'), JSON.stringify({ ...timeline, file, captions }))
    const doc = parse(videoPanel(dir))
    expect(doc.findAll('video')[0]?.attrs.src).toBe(`video/${file}`)
    expect(doc.findAll('a').map(a => a.attrs.href)).toEqual([`video/${file}`, `video/${captions}`])
  })

  it('check does not count the poster: git does not keep it', () => {
    const dir = folder(true)
    writeFileSync(join(dir, 'video/poster.png'), 'PNG')
    writeFileSync(
      join(dir, 'steps.json'),
      JSON.stringify({
        audience: 'users',
        video: { detail: 'brief' },
        steps: [
          { id: 'form', title: 'Fill the form', help: 'Enter your email.', expected: 'x' },
          { id: 'home', title: 'Home', help: 'The home page shows.', expected: 'y' },
        ],
      }),
    )
    writeFileSync(join(dir, 'index.html'), `<h1>X</h1>\n${renderSteps(file(), { dir })}`)
    const stale = /the steps in the page are not the steps/
    expect(checkPage(dir).join('\n')).not.toMatch(stale)
    rmSync(join(dir, 'video/poster.png'))
    expect(checkPage(dir).join('\n')).not.toMatch(stale)
  })

  it('shows the command when the walkthrough has no video yet', () => {
    const html = videoPanel(folder(false))
    expect(html).not.toContain('<video')
    expect(html).toMatch(/No video yet.*capture .* --video/)
  })

  it('is a tab only when steps.json has a video section, and each help step can start it', () => {
    const dir = folder(true)
    const withVideo = renderSteps(file(), { dir })
    expect(withVideo).toContain('<button data-tab="video" type="button">Video</button>')
    expect(withVideo).toContain('data-tab="help"')
    expect(withVideo).toContain('<button type="button" class="wt-play" data-step="home">')
    const plain = renderSteps(file(false), { dir })
    expect(plain).not.toContain('data-tab=')
    expect(plain).not.toContain('wt-play')
  })

  it('reads the title of the page', () => {
    const dir = folder(false)
    writeFileSync(join(dir, 'index.html'), '<h1>Sign &amp; save</h1>')
    expect(pageTitle(dir)).toBe('Sign & save')
  })

  it('check reports a narration problem of a walkthrough that has a video section', () => {
    const dir = folder(false)
    writeFileSync(join(dir, 'index.html'), '<h1>Sign in</h1>')
    writeFileSync(
      join(dir, 'steps.json'),
      JSON.stringify({
        audience: 'users',
        video: {},
        steps: [{ id: 'a', title: 'A', help: 'Go.' }],
      }),
    )
    expect(checkPage(dir)).toContain('intro: no text, and the title card of the video speaks it')
  })
})
