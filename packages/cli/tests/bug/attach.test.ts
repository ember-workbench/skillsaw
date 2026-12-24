import { existsSync, readFileSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildBug, checkBug } from '../../src/bug/bug'
import { parse } from '../../src/core/html'
import { bugPage, DIR, PAGE, read, run } from './helpers'

/** Writes a file at the root of the repo, and returns its name. */
function file(root: string, name: string, text = 'x'): string {
  writeFileSync(join(root, name), text)
  return name
}

const figures = (root: string) => parse(read(root)).byId('media')!.findAll('figure')
const check = (root: string, text: string) => checkBug(buildBug(text, root), root, join(root, PAGE))

describe('bug attach', () => {
  it('copies a screenshot into media/ with its alt text, and adds a counter on a clash', async () => {
    const root = bugPage()
    file(root, 'shot.png')
    const one = await run(root, 'bug', 'attach', DIR, 'shot.png', '--alt', 'The empty hold list')
    expect(one).toEqual({ code: 0, out: `added ${DIR}/media/shot.png`, err: '' })
    const two = await run(root, 'bug', 'attach', DIR, 'shot.png', '--caption', 'After the return')
    expect(two.out).toBe(`added ${DIR}/media/shot-2.png`)
    expect(existsSync(join(root, DIR, 'media/shot-2.png'))).toBe(true)
    const imgs = figures(root).map(f => f.findAll('img')[0]!)
    expect(imgs.map(i => [i.attrs.src, i.attrs.alt])).toEqual([
      ['media/shot.png', 'The empty hold list'],
      ['media/shot-2.png', 'After the return'],
    ])
    // The text "no media yet" goes after the first item.
    expect(parse(read(root)).byId('media')!.findAll('p', 'bug-none')).toEqual([])
    const checked = await run(root, 'bug', 'check', DIR)
    expect(checked).toMatchObject({ code: 0, out: `${DIR}: ok` })
  })

  it('needs an alt text for an image, and a caption for a video and a link', async () => {
    const root = bugPage()
    file(root, 'shot.png')
    file(root, 'clip.mp4')
    expect((await run(root, 'bug', 'attach', DIR, 'shot.png')).err).toContain('--alt')
    expect((await run(root, 'bug', 'attach', DIR, 'clip.mp4')).err).toContain('--caption')
    const loom = 'https://www.loom.com/share/abc123'
    expect((await run(root, 'bug', 'attach', DIR, loom)).err).toContain('--caption')
    expect(figures(root)).toEqual([])
  })

  it('adds a video with controls, and a link for a URL, never a frame', async () => {
    const root = bugPage()
    file(root, 'Screen Recording 1.mov')
    const loom = 'https://www.loom.com/share/abc123'
    const r = await run(
      root,
      'bug',
      'attach',
      DIR,
      'Screen Recording 1.mov',
      loom,
      '--caption',
      'The return, then the empty list',
    )
    expect(r.code).toBe(0)
    const [video, link] = figures(root)
    expect(video!.attrs['data-media']).toBe('video')
    const v = video!.findAll('video')[0]!
    expect(v.attrs.src).toBe('media/Screen%20Recording%201.mov')
    expect('controls' in v.attrs).toBe(true)
    expect(link!.attrs['data-media']).toBe('link')
    expect(link!.findAll('a')[0]!.attrs.href).toBe(loom)
    expect(read(root)).not.toMatch(/<iframe/)
    expect((await run(root, 'bug', 'check', DIR)).code).toBe(0)
  })

  it('shows the first 200 lines of a log, escaped, with a link to the file', async () => {
    const root = bugPage()
    const lines = Array.from({ length: 250 }, (_, i) => `line ${i + 1} <b>`)
    file(root, 'app.log', lines.join('\n'))
    expect((await run(root, 'bug', 'attach', DIR, 'app.log')).code).toBe(0)
    const [log] = figures(root)
    expect(log!.attrs['data-media']).toBe('log')
    const pre = log!.findAll('pre')[0]!.text()
    expect(pre.split('\n')).toHaveLength(200)
    expect(pre).toContain('line 200 <b>')
    expect(pre).not.toContain('line 201')
    expect(read(root)).toContain('line 1 &lt;b&gt;')
    expect(log!.findAll('a')[0]!.attrs.href).toBe('media/app.log')
    expect(log!.findAll('figcaption')[0]!.text()).toContain('the first 200 of 250 lines')
  })

  it('removes the secret values of a HAR file and of a log, and says how many', async () => {
    const root = bugPage()
    const har = {
      log: {
        entries: [
          {
            request: {
              headers: [
                { name: 'Authorization', value: 'Bearer s3cret' },
                { name: 'Accept', value: 'text/html' },
              ],
              cookies: [{ name: 'session', value: 'c00kie' }],
            },
          },
        ],
      },
    }
    file(root, 'run.har', JSON.stringify(har))
    file(root, 'app.log', 'GET /a\nAuthorization: Bearer s3cret\napi_key=k3y done')
    const r = await run(root, 'bug', 'attach', DIR, 'run.har', 'app.log')
    expect(r.code).toBe(0)
    expect(r.err).toContain('removed 2 secret values from run.har')
    expect(r.err).toContain('removed 2 secret values from app.log')
    for (const name of ['run.har', 'app.log']) {
      const copy = readFileSync(join(root, DIR, 'media', name), 'utf8')
      expect(copy).not.toMatch(/s3cret|c00kie|k3y/)
    }
    expect(readFileSync(join(root, DIR, 'media/run.har'), 'utf8')).toContain('text/html')
    expect(read(root)).not.toMatch(/s3cret|c00kie|k3y/)
  })

  it('links another file for download, and uses a file in media/ where it is', async () => {
    const root = bugPage()
    file(root, 'trace.zip')
    await run(root, 'bug', 'attach', DIR, 'trace.zip', '--caption', 'The trace of the run')
    writeFileSync(join(root, DIR, 'media/in-place.png'), 'x')
    const r = await run(root, 'bug', 'attach', DIR, `${DIR}/media/in-place.png`, '--alt', 'A shot')
    expect(r.out).toBe(`added ${DIR}/media/in-place.png`)
    expect(existsSync(join(root, DIR, 'media/in-place-2.png'))).toBe(false)
    const [zip] = figures(root)
    const a = zip!.findAll('a')[0]!
    expect([a.attrs.href, 'download' in a.attrs]).toEqual(['media/trace.zip', true])
  })

  it('refuses a URL that is not https, a missing file, a folder, a big file and an SVG with a script', async () => {
    const root = bugPage()
    const before = read(root)
    const http = await run(root, 'bug', 'attach', DIR, 'http://x.test/v', '--caption', 'C')
    expect(http.err).toContain('is not an https link')
    expect((await run(root, 'bug', 'attach', DIR, 'nope.png', '--alt', 'A')).code).toBe(2)
    expect((await run(root, 'bug', 'attach', DIR, 'docs', '--caption', 'C')).code).toBe(2)
    truncateSync(join(root, file(root, 'big.mp4')), 51 * 1024 * 1024)
    const big = await run(root, 'bug', 'attach', DIR, 'big.mp4', '--caption', 'C')
    expect(big.err).toContain('over 50 MB')
    file(root, 'bad.svg', '<svg><script>alert(1)</script></svg>')
    expect((await run(root, 'bug', 'attach', DIR, 'bad.svg', '--alt', 'A')).code).toBe(2)
    expect(read(root)).toBe(before)
    expect(existsSync(join(root, DIR, 'media/big.mp4'))).toBe(false)
  })
})

describe('the check of the media section', () => {
  it('refuses an image with no alt, a video and a link with no caption, and a missing file', async () => {
    const root = bugPage()
    file(root, 'shot.png')
    await run(root, 'bug', 'attach', DIR, 'shot.png', '--alt', 'A shot')
    const text = read(root).replace(
      '<!-- /bug:media -->',
      '<figure class="bug-item" data-media="image"><img src="media/shot.png" alt=""></figure>' +
        '<figure class="bug-item" data-media="video"><video controls src="media/gone.mp4"></video><figcaption><a href="media/gone.mp4">gone.mp4</a></figcaption></figure>' +
        '<figure class="bug-item" data-media="link"><p><a href="https://x.test/v">https://x.test/v</a></p></figure>' +
        '<figure class="bug-item" data-media="image"><img src="../other/shot.png" alt="Other"></figure>' +
        '<!-- /bug:media -->',
    )
    const { errors } = check(root, text)
    expect(errors).toEqual(
      expect.arrayContaining([
        'an image of the media section has no alt text: media/shot.png',
        'a video of the media section has no caption: media/gone.mp4',
        'a link of the media section has no caption: https://x.test/v',
        'media/gone.mp4 is not a file in the media folder of the page',
        '../other/shot.png is not a file in the media folder of the page',
      ]),
    )
  })

  it('refuses a URL that is not https, a script and a frame', () => {
    const root = bugPage()
    const text = read(root).replace(
      '<!-- /bug:media -->',
      '<figure class="bug-item" data-media="link"><p><a href="http://x.test/v">v</a></p><figcaption>The video</figcaption></figure>' +
        '<figure class="bug-item" data-media="link"><p><a href="javascript:alert(1)">v</a></p><figcaption>Bad</figcaption></figure>' +
        '<script>alert(1)</script><iframe src="https://x.test"></iframe>' +
        '<!-- /bug:media -->',
    )
    const { errors } = check(root, text)
    expect(errors).toEqual(
      expect.arrayContaining([
        'http://x.test/v in the media section is not an https URL',
        'javascript:alert(1) in the media section is not an https URL',
        'the media section has a <script>: link the file or the URL instead',
        'the media section has an <iframe>: link the file or the URL instead',
      ]),
    )
  })

  it('warns on a media file over 10 MB', async () => {
    const root = bugPage()
    truncateSync(join(root, file(root, 'long.webm')), 11 * 1024 * 1024)
    await run(root, 'bug', 'attach', DIR, 'long.webm', '--caption', 'The long run')
    const checked = await run(root, 'bug', 'check', DIR)
    expect(checked.code).toBe(0)
    expect(checked.out).toContain('warning: media/long.webm is over 10 MB')
  })
})
