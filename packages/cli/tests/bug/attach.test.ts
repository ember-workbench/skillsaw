import { existsSync, mkdirSync, readFileSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildBug, checkBug } from '../../src/bug/bug'
import { attachMedia, redactText } from '../../src/bug/media'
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

describe('the figures of bug attach', () => {
  it('gives each kind its exact HTML', async () => {
    const root = bugPage()
    file(root, 'a b.svg', '<svg/>')
    file(root, 'c.txt', 'one\r\ntwo\r\n')
    file(root, 'd.zip')
    file(root, 'e.gif')
    const attach = (...args: string[]) => run(root, 'bug', 'attach', DIR, ...args)
    await attach('a b.svg', '--alt', 'A "b"')
    await attach('c.txt')
    await attach('d.zip')
    await attach('e.gif', '--caption', 'C &  d')
    const media = /<!-- bug:media -->([\s\S]*?)<!-- \/bug:media -->/.exec(read(root))![1]!
    expect(media.split('\n').filter(l => l.trim())).toEqual([
      '<figure class="bug-item" data-media="image"><img src="media/a%20b.svg" alt="A &quot;b&quot;" loading="lazy"></figure>',
      '<figure class="bug-item" data-media="log"><pre><code>one',
      'two</code></pre><figcaption>c.txt · <a href="media/c.txt">c.txt</a></figcaption></figure>',
      '<figure class="bug-item" data-media="file"><p><a href="media/d.zip" download>d.zip</a></p><figcaption>d.zip</figcaption></figure>',
      '<figure class="bug-item" data-media="image"><a href="media/e.gif"><img src="media/e.gif" alt="C &amp; d" loading="lazy"></a><figcaption>C &amp; d</figcaption></figure>',
    ])
  })

  it('cleans a log that is in media/, and gives two files of one name two names', async () => {
    const root = bugPage()
    file(root, 'a.log')
    mkdirSync(join(root, 'sub'))
    file(root, 'sub/a.log', 'y')
    const two = await run(root, 'bug', 'attach', DIR, 'a.log', 'sub/a.log')
    expect(two.out.split('\n')).toEqual([`added ${DIR}/media/a.log`, `added ${DIR}/media/a-2.log`])
    file(root, `${DIR}/media/in.log`, 'token=s3cret')
    const r = await run(root, 'bug', 'attach', DIR, `${DIR}/media/in.log`)
    expect(r.err).toContain('removed 1 secret value from in.log')
    expect(readFileSync(join(root, DIR, 'media/in.log'), 'utf8')).toBe('token=[removed]')
  })

  it('refuses no source, and a page with no list of media', async () => {
    const root = bugPage()
    const path = join(root, PAGE)
    expect(() => attachMedia(root, path, [])).toThrow('needs a file or an https URL')
    file(root, 'a.log')
    writeFileSync(path, read(root).replace('<!-- bug:media -->', ''))
    expect(() => attachMedia(root, path, ['a.log'])).toThrow('the page has no list of media')
  })
})

describe('redactText', () => {
  const clean = (text: string) => redactText(text).text

  it('removes a secret header after a prefix, in quotes and in an escaped JSON text', () => {
    expect(clean('> Authorization: Bearer s3cret')).toBe('> Authorization: [removed]')
    expect(clean('12:00 cookie: a=s3cret; b=2')).toBe('12:00 cookie: [removed]')
    expect(clean('{"authorization":"Bearer s3cret","accept":"*/*"}')).toBe(
      '{"authorization":"[removed]","accept":"*/*"}',
    )
    expect(clean(String.raw`{\"Cookie\":\"a=s3cret\"}`)).not.toContain('s3cret')
    expect(clean(`-H 'X-Api-Key: s3cret'`)).not.toContain('s3cret')
  })

  it('removes the full value of a pair: with spaces, separators or a scheme', () => {
    expect(clean('{"password":"a&b, s3cret","user":"ann"}')).toBe(
      '{"password":"[removed]","user":"ann"}',
    )
    expect(clean(`password='my s3cret' next`)).toBe(`password='[removed]' next`)
    expect(clean('password="s3cret next')).toBe('password="[removed] next')
    expect(clean('X-Auth-Token: Bearer s3cret next')).toBe('X-Auth-Token: [removed] next')
    expect(clean(String.raw`{\"password\":\"my s3cret\",\"a\":1}`)).toBe(
      String.raw`{\"password\":\"[removed]\",\"a\":1}`,
    )
    expect(clean(String.raw`"token": "a\"s3cret" x`)).toBe('"token": "[removed]" x')
  })

  it('keeps no value of the next line or of the next field after a scheme', () => {
    expect(clean('token_type: bearer\nrefresh_token: s3cret')).toBe(
      'token_type: [removed]\nrefresh_token: [removed]',
    )
    expect(clean('api_key: basic\npassword: s3cret')).toBe(
      'api_key: [removed]\npassword: [removed]',
    )
    expect(clean('session: basic password: s3cret')).not.toContain('s3cret')
  })

  it('reads the value on the next line, and the next field when a field has no value', () => {
    expect(clean('password:\r\napi_key: s3cret')).not.toContain('s3cret')
    expect(clean('password:\n"api_key": "my s3cret"')).not.toContain('s3cret')
    expect(clean('X-Auth-Token:\n Bearer s3cret')).toBe('X-Auth-Token:\n [removed]')
    expect(clean('"password":\n  "my s3cret"')).toBe('"password":\n  "[removed]"')
  })

  it('removes the rest of a header line after a quoted text', () => {
    expect(clean('Cookie: "a"; sid=s3cret; other=s3cret')).toBe('Cookie: [removed]')
    expect(clean('> Cookie: "a"; sid=s3cret')).toBe('> Cookie: "[removed]')
    expect(clean('> Cookie: "a" ; sid=s3cret')).toBe('> Cookie: "[removed]')
    expect(clean('> Cookie: "a"b, sid=s3cret')).toBe('> Cookie: "[removed]')
    expect(clean(`x-api-key: 'k' s3cret`)).toBe('x-api-key: [removed]')
    expect(redactText('Authorization: "" s3cret')).toEqual({
      text: 'Authorization: [removed]',
      count: 1,
    })
  })

  it('removes the value of each field when a quote is not closed', () => {
    const cut = 'body={"token":"s3cret... status=200 password="s3cret"'
    expect(clean(cut)).not.toContain('s3cret')
    expect(clean(`secret='s3cret password='s3cret`)).not.toContain('s3cret')
  })

  it.each([
    [String.raw`token="a\"s3cret next`, 'token="[removed] next'],
    [String.raw`token='a\'s3cret, next`, "token='[removed], next"],
    [String.raw`token="a\ns3cret\"s3cret` + '\nnext', 'token="[removed]\nnext'],
    [String.raw`{"token":"a\\\"s3cret\ `.trim(), '{"token":"[removed]'],
    ['token="Bearer s3cret next', 'token="[removed] next'],
    [String.raw`{\"token\":\"s3cret next`, String.raw`{\"token\":\"[removed] next`],
    [String.raw`{\"token\":\"a\\\"s3cret next`, String.raw`{\"token\":\"[removed] next`],
    [
      String.raw`{\"token\":\"a\\\"s3cret\",\"a\":1}`,
      String.raw`{\"token\":\"[removed]\",\"a\":1}`,
    ],
    [String.raw`{\"token\":\"s3cret\\\\\",\"a\":1}`, String.raw`{\"token\":\"[removed]\",\"a\":1}`],
  ])('reads a value in a line that is cut, or in an escaped text: %s', (text, want) => {
    expect(redactText(text)).toEqual({ text: want, count: 1 })
  })

  it('finds each value after a value with no end', () => {
    expect(clean(String.raw`token="a\"password=bearer s3cret next`)).not.toContain('s3cret')
    expect(clean(String.raw`token='a\'password="my s3cret" next`)).not.toContain('s3cret')
  })

  it('reads a cut value with millions of escapes in a short time', () => {
    const start = Date.now()
    for (const [open, escape] of [
      ['token="', String.raw`\"a`],
      [String.raw`\"token\":\"`, String.raw`\\\"a`],
    ] as const)
      expect(redactText(`${open}${escape.repeat(5_000_000)} end`).text.slice(0, 100)).toBe(
        `${open}[removed] end`,
      )
    for (const part of ['\\', '"\\', 'token="\\', String.raw`\"token\":\"`, "token='a "])
      redactText(part.repeat(100_000 / part.length))
    expect(Date.now() - start).toBeLessThan(10_000)
  })

  it('removes one place when two patterns find it, and reads the places in their order', () => {
    expect(redactText('secret="my token=a s3cret"')).toEqual({
      text: 'secret="[removed]"',
      count: 1,
    })
    expect(clean('> Cookie: s3cret\ntoken=s3cret')).toBe('> Cookie: [removed]\ntoken=[removed]')
  })

  it('does not read a header value as the name of the next field', () => {
    expect(clean('Cookie: token=\n"GET /a"')).toBe('Cookie: [removed]\n"GET /a"')
    expect(clean('Cookie: token:\npassword="s3cret"')).toBe(
      'Cookie: [removed]\npassword="[removed]"',
    )
  })

  it('removes the value of a field with an arrow, as a Ruby hash has', () => {
    expect(redactText('{"password"=>"my s3cret", "user"=>"ann"}')).toEqual({
      text: '{"password"=>"[removed]", "user"=>"ann"}',
      count: 1,
    })
    expect(clean(String.raw`{"m":"password=\"my s3cret\" x"}`)).toBe(
      String.raw`{"m":"password=\"[removed]\" x"}`,
    )
    expect(clean('{"password" => "s3cret"}')).toBe('{"password" => "[removed]"}')
    expect(clean('{:api_key=>s3cret, :a=>1}')).toBe('{:api_key=[removed], :a=>1}')
    expect(clean('{"Cookie"=>"a=s3cret; b=s3cret", "a"=>1}')).toBe(
      '{"Cookie"=>"[removed]", "a"=>1}',
    )
  })

  it('removes the password of a URL', () => {
    expect(clean('connect postgres://app:s3cret@db.test:5432/app')).toBe(
      'connect postgres://app:[removed]@db.test:5432/app',
    )
    expect(clean('GET https://x.test:8080/a?token=s3cret&b=2')).toBe(
      'GET https://x.test:8080/a?token=[removed]&b=2',
    )
    expect(clean('redis://:s3@cret@db.test, redis://:s3cret@db2.test')).toBe(
      'redis://:[removed]@db.test, redis://:[removed]@db2.test',
    )
  })

  it('removes the user of a web URL, because it can be a token', () => {
    expect(clean('clone https://s3cret@git.test/a.git')).toBe(
      'clone https://[removed]@git.test/a.git',
    )
    expect(clean('https://s3cret:x-oauth-basic@git.test/a')).toBe(
      'https://[removed]:[removed]@git.test/a',
    )
    const plain =
      'ssh://git@git.test/a https://x.test/@ann https://x.test?by=ann@x.test <https://x.test>,<ann@x.test>'
    expect(redactText(plain)).toEqual({ text: plain, count: 0 })
  })

  it('removes a quoted value of ten million characters', () => {
    const long = 's'.repeat(10_000_000)
    expect(clean(`"token":"${long}"`)).toBe('"token":"[removed]"')
    expect(clean(String.raw`\"token\":\"${long}\"`)).toBe(String.raw`\"token\":\"[removed]\"`)
  })

  it('removes a quoted value with millions of escapes, and keeps the text after it', () => {
    const start = Date.now()
    for (const [open, escape, close] of [
      ['"token":"', String.raw`\"a`, '"'],
      ['"token":"', String.raw`\\`, '"'],
      ["'token':'", String.raw`\'a`, "'"],
      [String.raw`\"token\":\"`, String.raw`\\a`, String.raw`\"`],
      ['> Authorization: "', String.raw`\"a`, '"'],
    ] as const) {
      const r = redactText(`${open}${escape.repeat(5_000_000)}${close} end`)
      expect(r.text.slice(0, 100)).toBe(`${open}[removed]${close} end`)
      expect(r.count).toBe(1)
    }
    expect(Date.now() - start).toBeLessThan(10_000)
  })

  it('finds the end of a quoted value for each count of escapes', () => {
    for (const count of [0, 1, 2, 99_999, 100_000, 100_001, 200_000, 200_001])
      for (const quote of ['"', "'"]) {
        const text = `token=${quote}${String.raw`\"a\'`.repeat(count)}b${quote} c`
        expect(redactText(text)).toEqual({ text: `token=${quote}[removed]${quote} c`, count: 1 })
      }
  })

  it('reads a long text with no space in a short time', () => {
    const start = Date.now()
    for (const part of ['a.', 'a-', '\n', '://', 'token="', 'x://a:'])
      redactText(part.repeat(60_000 / part.length))
    redactText('secret-'.repeat(600))
    expect(Date.now() - start).toBeLessThan(1500)
  })

  it('keeps a text with no secret, and counts nothing on a second run', () => {
    const plain = 'GET /a 200\npassword: ""\nAccept: text/html\nmail ann@x.test\ntoken='
    expect(redactText(plain)).toEqual({ text: plain, count: 0 })
    const once = redactText('Cookie: a=b\napi_key=k "secret": "x" postgres://a:b@c')
    expect(once.count).toBe(4)
    expect(redactText(once.text)).toEqual({ text: once.text, count: 0 })
  })
})

describe('a JSON file with secret values', () => {
  const attach = async (value: unknown) => {
    const root = bugPage()
    file(root, 'run.json', JSON.stringify(value))
    const r = await run(root, 'bug', 'attach', DIR, 'run.json')
    const text = readFileSync(join(root, DIR, 'media/run.json'), 'utf8')
    return { value: JSON.parse(text) as unknown, err: r.err, text }
  }

  it('removes each secret of a list, a secret number, and a secret in the value of a header with a plain name', async () => {
    const r = await attach({
      headers: { 'set-cookie': ['sid=s3cret; Path=/', 'b=s3cret'], accept: ['text/html'] },
      list: [
        { name: 'Referer', value: 'https://x.test/?token=s3cret' },
        { name: 'X-Token', value: 's3cret', note: 'kept' },
        { name: 'X-Token', value: 3 },
        null,
        'password=s3cret',
        7,
      ],
      token: { nested: 'kept', secret: '', on: true },
      password: '[removed]',
      pin: { password: 123456, tries: 3, secret: null },
    })
    expect(r.value).toEqual({
      headers: { 'set-cookie': ['[removed]', '[removed]'], accept: ['text/html'] },
      list: [
        { name: 'Referer', value: 'https://x.test/?token=[removed]' },
        { name: 'X-Token', value: '[removed]', note: 'kept' },
        { name: 'X-Token', value: '[removed]' },
        null,
        'password=[removed]',
        7,
      ],
      token: { nested: 'kept', secret: '', on: true },
      password: '[removed]',
      pin: { password: '[removed]', tries: 3, secret: null },
    })
    expect(r.err).toContain('removed 7 secret values from run.json')
  })

  it('copies a file with no secret as it is, and reads a file that is not JSON as text', async () => {
    const r = await attach({ a: [1, 'x'] })
    expect([r.text, r.err]).toEqual(['{"a":[1,"x"]}', ''])
    const root = bugPage()
    file(root, 'lines.json', '{"password":"s3cret"}\n{"a":1}\n')
    const one = await run(root, 'bug', 'attach', DIR, 'lines.json')
    expect(one.err).toContain('removed 1 secret value from lines.json')
    expect(readFileSync(join(root, DIR, 'media/lines.json'), 'utf8')).toBe(
      '{"password":"[removed]"}\n{"a":1}\n',
    )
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

  it('names an image with no src, a figure with no link and a path that is not a path', () => {
    const root = bugPage()
    const text = read(root).replace(
      '<!-- /bug:media -->',
      '<figure data-media="image"><img></figure><figure data-media="file"></figure>' +
        '<figure data-media="log"></figure><a href="#top">top</a><a href="%zz">bad</a>' +
        '<a href="//x.test/a">b</a><!-- /bug:media -->',
    )
    expect(check(root, text).errors).toEqual([
      'an image of the media section has no alt text: (no src)',
      'a file of the media section has no caption: (no link)',
      '%zz is not a file in the media folder of the page',
      '//x.test/a in the media section is not an https URL',
    ])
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
