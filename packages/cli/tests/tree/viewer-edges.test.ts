import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { chromium, type Browser, type Frame, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ViewerData } from '../../src/bundle/data'
import { assetDir } from '../../src/core/paths'
import { inlineJson } from '../../src/core/runtime'

// viewer.js alone, with data for each branch and with pages that are not from skillsaw: a page keeps
// each message in __got, and the test sends the messages of the page.
const asset = (name: string) => readFileSync(assetDir('tree', name), 'utf8')
const PAGE = `<!doctype html><title>P</title><h1>Page</h1><script>
window.__got = []; addEventListener('message', e => { if (e.data.skillsawKb) __got.push(e.data) })
window.send = m => parent.postMessage({ skillsawKb: 1, ...m }, '*')
if (!location.pathname.includes('late')) addEventListener('load', () => send({ type: 'ready' }))
</script>`

const doc = (key: string, kind: string, more: object = {}) => ({
  key,
  link: key.replace('/', '-'),
  path: `docs/${key}/index.html`,
  title: `T ${key}`,
  kind,
  label: kind.toUpperCase(),
  lead: '',
  sections: [],
  ...more,
})
const adrs = [1, 2, 3, 4, 5].map(n => doc(`adr/${n}`, 'adr', n === 5 ? { depth: 1 } : {}))
const DATA = {
  title: 'Base',
  overview: 'overview.html',
  techTree: true,
  up: { title: 'Home', url: 'https://up.test/' },
  team: 'https://team.test/kb',
  public: 'https://pub.test/kb/',
  publicBase: 'https://pub.test',
  groups: [
    {
      id: 'now',
      title: 'Now',
      projects: [
        {
          pane: 'p-plan',
          title: 'The plan',
          prs: [
            {
              key: 'b1',
              title: 'Branch one',
              state: 'open',
              href: '#quality-1',
              reports: ['quality/1'],
            },
            { key: 'b2', title: 'Branch two', state: 'merged', href: 'https://r.test/2' },
          ],
          docs: [
            doc('idea/1', 'idea'),
            doc('prd/1', 'prd', {
              lead: 'About queues',
              sections: [{ id: 'goals', text: 'Goals of it' }],
            }),
            doc('note/1', 'note', { depth: 1 }),
            ...adrs,
            doc('adr/old', 'adr', { status: 'Superseded' }),
            doc('quality/1', 'quality'),
            doc('quality/2', 'quality'),
            doc('odd/1', 'odd'),
          ],
        },
      ],
    },
    {
      id: '',
      title: '',
      projects: [{ pane: 'p-lone', title: '', docs: [doc('prd/late', 'prd')] }],
    },
    { id: 'empty', title: 'Empty', projects: [] },
    {
      id: 'p-maint',
      title: 'M',
      projects: [
        { pane: 'x', title: '', ladder: 'm1', docs: [doc('quality/m1', 'quality')] },
        { pane: 'y', title: '', ladder: 'gone', docs: [doc('quality/m2', 'quality')] },
      ],
    },
  ],
  maintenance: {
    title: 'Maintenance',
    project: 'Pull requests with no plan',
    pane: 'p-maint',
    prs: [{ key: 'm1', title: 'Fix it', state: 'open', href: 'https://r.test/m1' }],
  },
  indexes: [{ key: 'index/prd', link: 'prd', path: 'docs/prd/index.html', title: 'All PRDs' }],
}

describe('viewer.js with data for each branch', { timeout: 60_000 }, () => {
  let browser: Browser
  let server: Server
  let base = ''
  let data: object = DATA
  beforeAll(async () => {
    server = createServer((req, res) => {
      const path = new URL(req.url!, 'http://x').pathname
      if (path.endsWith('.md')) {
        res.statusCode = path.includes('none') ? 404 : 200
        return res.end(
          '# Text\n\nThe   needle is in this page, and more text comes after it for the reader.',
        )
      }
      res.setHeader('content-type', 'text/html; charset=utf-8')
      const viewer = asset('viewer.html')
        .replace(
          '<!-- skillsaw:style -->',
          () => `<style>[hidden]{display:none!important}${asset('viewer.css')}</style>`,
        )
        .replace('<!-- skillsaw:script -->', () => `<script>${asset('viewer.js')}</script>`)
        .replace('__DATA__', () => inlineJson(data as ViewerData))
      res.end(path === '/' ? viewer : PAGE)
    })
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
    browser = await chromium.launch()
  }, 60_000)
  afterAll(async () => {
    await browser?.close()
    server?.close()
  }, 60_000)

  async function open(hash = '', init = '', width = 1200) {
    const page = await browser.newPage({ viewport: { width, height: 800 } })
    await page.addInitScript(`if (window === top) { ${init} }`)
    await page.goto(base + hash)
    await ready(page)
    return page
  }
  /** The frame on show at the path, when no next page loads. */
  async function ready(page: Page, path = ''): Promise<Frame> {
    const on = path ? `iframe.on[src^="${path}"]` : 'iframe.on'
    await page.waitForFunction(
      `document.querySelector('.kbv-stage ${on}') && document.querySelectorAll('.kbv-stage iframe').length === 1`,
    )
    return (await (await page.$('.kbv-stage iframe.on'))!.contentFrame())!
  }
  /** Goes to a hash that shows a different page, and waits for the page. */
  async function go(page: Page, hash: string) {
    await page.evaluate(
      `document.querySelector('.kbv-stage iframe').dataset.old = '1'; location.hash = ${JSON.stringify(hash)}`,
    )
    await page.waitForFunction(`!document.querySelector('.kbv-stage iframe[data-old]')`)
    return ready(page)
  }
  const got = (frame: Frame) => frame.evaluate<Record<string, unknown>[]>('__got')
  const texts = (page: Page, selector: string) => page.locator(selector).allTextContents()
  const attrs = (page: Page, selector: string, name: string) =>
    page.locator(selector).evaluateAll((all, n) => all.map(e => e.getAttribute(n)), name)
  /** The tree as lines of text, with an indent for each level. */
  const outline = (page: Page) =>
    page.evaluate<string>(`(() => {
      const row = li => [...li.children].filter(c => c.localName !== 'ul').map(c => (c.getAttribute('aria-expanded') === 'false' ? '+' : '') + (c.textContent || c.getAttribute('aria-label')) + (c.getAttribute('href') ? ' ' + c.getAttribute('href') : '')).join(' | ')
      const walk = (ul, n) => [...ul.children].flatMap(li => ['  '.repeat(n) + row(li) + (li.style.getPropertyValue('--kbv-depth') ? ' depth ' + li.style.getPropertyValue('--kbv-depth') : ''), ...[...li.children].filter(c => c.localName === 'ul').flatMap(u => walk(u, n + 1))])
      return '\\n' + walk(document.querySelector('.sk-tree'), 0).join('\\n') + '\\n'
    })()`)

  describe('the fixes', () => {
    it('sends the share links and the layout to a page that is ready after it shows', async () => {
      // The viewer waits 6 seconds for a page: here 50 ms.
      const page = await open(
        '#prd-late',
        `const set = setTimeout; setTimeout = (f, ms, ...a) => set(f, ms > 5000 ? 50 : ms, ...a);
         document.addEventListener('DOMContentLoaded', () => { document.documentElement.dataset.density = 'compact' })`,
      )
      const frame = await ready(page)
      await frame.evaluate('__got.length = 0; send({ type: "ready" })')
      await frame.waitForFunction('__got.length > 1')
      expect(await got(frame)).toEqual([
        {
          skillsawKb: 1,
          share: {
            key: 'prd/late',
            title: 'T prd/late',
            links: [
              { kind: 'team', url: 'https://team.test/kb#prd-late' },
              { kind: 'public', url: 'https://pub.test/kb/#prd-late' },
            ],
            publicBase: 'https://pub.test',
          },
        },
        { skillsawKb: 1, mode: { attr: 'density', v: 'compact' } },
      ])
    })

    it('goes again to a part whose id is not ASCII', async () => {
      const page = await open('#prd-1--größe')
      const frame = await ready(page)
      await frame.evaluate(
        '__got.length = 0; send({ type: "nav", path: "/docs/prd/1/index.html", part: "größe" })',
      )
      await frame.waitForFunction('__got.length > 0')
      expect(await got(frame)).toEqual([{ skillsawKb: 1, go: 'größe' }])
    })
  })

  it('draws the tree: the plans with their sections, Maintenance and the indexes', async () => {
    const page = await open()
    expect(await outline(page)).toMatchInlineSnapshot(`
      "

        Overview #
        What's new #whats-new
        Tech tree #tech-tree
      Now
        Pages of T idea/1 | The plan #p-plan
          
            IDEA #idea-1
          Decisions
            T prd/1 #prd-1
            T note/1 #note-1 depth 1
            +ADRs5
              T adr/1 #adr-1
              T adr/2 #adr-2
              T adr/3 #adr-3
              T adr/4 #adr-4
              T adr/5 #adr-5 depth 1
            +🗄️ Superseded · 1
              T adr/old #adr-old
          Build
            Branch one #quality-1
              T quality/1 #quality-1
            Branch two https://r.test/2
            T quality/2 #quality-2
          Other
            T odd/1 #odd-1
      Not placed
        Pages of T prd/late | T prd/late #p-lone
          Decisions
            T prd/late #prd-late
      Maintenance
        Pull requests with no plan #p-maint
          Fix it https://r.test/m1
          T quality/m1 #quality-m1
          T quality/m2 #quality-m2
      Indexes
        All PRDs #prd
      "
    `)
    expect(await attrs(page, '.kbv-pr', 'target')).toEqual([null, '_blank', '_blank'])
    expect(await attrs(page, '.sk-doc .sk-kind', 'aria-label')).toContain('IDEA')
    expect(await attrs(page, '.kbv-sec', 'data-sec')).toEqual([
      'idea',
      'decide',
      'build',
      'other',
      'decide',
    ])
  })

  it('draws a base with no tech tree, no maintenance and no index', async () => {
    data = { ...DATA, techTree: undefined, maintenance: undefined, indexes: [], groups: [] }
    try {
      expect(await outline(await open())).toBe("\n\n  Overview #\n  What's new #whats-new\n")
    } finally {
      data = DATA
    }
  })

  it('shows the crumbs, the title and the mark of each page', async () => {
    const page = await open()
    const seen = async (hash: string) => {
      await go(page, hash)
      return [
        ...(await texts(page, '.sk-crumbs li')),
        await page.title(),
        ...(await texts(page, '.sk-tree [aria-current]')),
      ]
    }
    expect(await texts(page, '.sk-crumbs li')).toEqual(['Home'])
    expect(await texts(page, '.sk-tree [aria-current]')).toEqual(['Overview'])
    expect(await seen('#idea-1')).toEqual([
      'Home',
      'Overview',
      'Now',
      'T idea/1',
      'T idea/1 · Base',
      'IDEA',
    ])
    expect(await seen('#adr-old')).toEqual([
      ...['Home', 'Overview', 'Now', 'T idea/1', 'T adr/old'],
      ...['T adr/old · Base', 'T adr/old'],
    ])
    expect(await attrs(page, '.sk-crumbs a', 'href')).toEqual(['https://up.test/', '#', '#idea-1'])
    // The fold of the superseded pages is open now.
    expect(await page.isVisible('.kbv-old ul')).toBe(true)
    expect(await seen('#prd')).toEqual([
      ...['Home', 'Overview', 'Indexes', 'All PRDs'],
      ...['All PRDs · Base', 'All PRDs'],
    ])
    expect(await seen('#p-plan')).toEqual(['Home', 'Base', 'Overview'])
    expect(await texts(page, '.kbv-h1')).toEqual(['Base'])
    expect(await page.isVisible('.kbv-missing')).toBe(false)
  })

  it('asks for the page with the theme and the part, and says when no page has the link', async () => {
    const page = await open(
      '#prd-1--goals',
      `document.addEventListener('DOMContentLoaded', () => { document.documentElement.dataset.theme = 'dark' })`,
    )
    const src = () => attrs(page, '.kbv-stage iframe', 'src')
    expect((await src())[0]).toMatch(
      /^docs\/prd\/1\/index\.html\?kb=1&onpage=1(&theme=dark)?#goals$/,
    )
    await page.evaluate(`location.hash = '#prd-1'`)
    const frame = await ready(page)
    await frame.waitForFunction(`__got.some(m => m.go === '')`)
    await go(page, '#nope')
    expect(await src()).toEqual(['overview.html?kb=1&onpage=1&theme=dark'])
    expect(await texts(page, '.kbv-missing')).toEqual([
      'No page has the link #nope. This is the overview.',
    ])
  })

  it('drops a page that loads when the reader goes to a different page', async () => {
    const page = await open()
    await page.evaluate(`location.hash = '#prd-late'`)
    await page.waitForFunction(`document.querySelectorAll('.kbv-stage iframe').length === 2`)
    await go(page, '#note-1')
    expect(await attrs(page, '.kbv-stage iframe', 'title')).toEqual(['T note/1'])
  })

  describe('a message of a page', () => {
    it('counts only with the mark of skillsaw', async () => {
      const page = await open()
      const frame = await ready(page)
      await frame.evaluate(
        `parent.postMessage({ type: 'md', open: true }, '*'); parent.postMessage({ skillsawKb: 1, open: true }, '*')`,
      )
      await frame.evaluate(`send({ type: 'nav', path: '/docs/note/1/' })`)
      await page.waitForFunction(`location.hash === '#note-1'`)
      expect(await attrs(page, '.kbv-md', 'aria-expanded')).toEqual(['false'])
    })

    it('opens the page of a path, or says that there is none', async () => {
      const page = await open()
      const nav = async (path: string, part?: unknown) =>
        (await ready(page)).evaluate(`send(${JSON.stringify({ type: 'nav', path, part })})`)
      const hash = async (want: string, path: string) => {
        await page.waitForFunction(`location.hash === ${JSON.stringify(want)}`)
        await ready(page, path)
      }
      await nav('/docs/prd/1/', 'goals')
      await hash('#prd-1--goals', 'docs/prd/1/')
      await nav('/docs/note/1/index.html', 3)
      await hash('#note-1', 'docs/note/1/')
      await nav('/none.html')
      await page.waitForSelector('.kbv-missing:not([hidden])')
      expect(await texts(page, '.kbv-missing')).toEqual([
        'No page of this knowledge base has the link /none.html.',
      ])
      await nav('/', 'tech-tree')
      await hash('#tech-tree', 'overview.html')
      await nav('/overview.html')
      await hash('', 'overview.html')
    })

    it('sets the Markdown button, opens a link and saves a file', async () => {
      const page = await open(
        '',
        `window.__log = [];
         HTMLAnchorElement.prototype.click = function () { __log.push([this.href.slice(0, 5), this.target, this.rel, this.download]) }`,
      )
      const frame = await ready(page)
      const send = (m: object) => frame.evaluate(`send(${JSON.stringify(m)})`)
      await send({ type: 'md', open: true })
      await page.waitForSelector('.kbv-md[aria-expanded="true"]')
      await send({ type: 'md', open: 1 })
      await page.waitForSelector('.kbv-md[aria-expanded="false"]')
      await send({ type: 'open', href: 'https://a.test/' })
      await send({ type: 'open', href: 'javascript:1' })
      await send({ type: 'save', filename: 'a.md' })
      await send({ type: 'save', filename: 'a.md', data: 'text' })
      await frame.waitForFunction(`__got.some(m => m.said)`)
      expect((await got(frame)).at(-1)).toEqual({ skillsawKb: 1, said: 'Saved.' })
      expect(await page.evaluate('__log')).toEqual([
        ['https', '_blank', 'noopener', ''],
        ['blob:', '', '', 'a.md'],
      ])
      // On claude.ai the runtime saves the file.
      const said = async (use: string) => {
        await page.evaluate(`window.claude = { use: async () => (${use}) }; 0`)
        await frame.evaluate('__got.length = 0')
        await send({ type: 'save', filename: 'a.md', data: 'text' })
        await frame.waitForFunction(`__got.length > 0`)
        return (await got(frame))[0]!.said
      }
      expect(await said('null')).toBe('This view cannot save the file. Use Copy.')
      expect(await said('{ save: async f => { __log.push(f) } }')).toBe('Saved.')
      expect(await page.evaluate('__log.at(-1)')).toEqual({ filename: 'a.md', data: 'text' })
      expect(await said(`{ save: async () => { throw { code: 'declined' } } }`)).toBe('Not saved.')
      expect(await said(`{ save: async () => { throw 1 } }`)).toBe(
        'This view cannot save the file. Use Copy.',
      )
    })

    it('gets the theme, the layout and the Markdown button of the viewer', async () => {
      const page = await open()
      const frame = await ready(page)
      await frame.evaluate('__got.length = 0')
      await page.click('.theme-toggle')
      expect(await texts(page, '.theme-toggle')).toEqual(['☀ Light'])
      await page.click('.kbv-md')
      await page.evaluate(
        `document.dispatchEvent(new CustomEvent('skillsaw:mode', { detail: { attr: 'width', v: 'wide' } }))`,
      )
      await frame.waitForFunction('__got.length > 2')
      expect(await got(frame)).toEqual([
        { skillsawKb: 1, theme: 'dark' },
        { skillsawKb: 1, markdown: true },
        { skillsawKb: 1, mode: { attr: 'width', v: 'wide' } },
      ])
      await page.click('.theme-toggle')
      expect(await attrs(page, '.theme-toggle', 'aria-label')).toEqual(['Switch to dark mode'])
      expect(await page.evaluate(`localStorage.getItem('skillsaw-theme')`)).toBe('light')
    })
  })

  describe('the search', () => {
    const results = (page: Page) =>
      page
        .locator('.kbv-results a')
        .evaluateAll(l =>
          l.map(
            a =>
              `${a.getAttribute('href')} ${a.textContent}${a.hasAttribute('data-text') ? ' [text]' : ''}`,
          ),
        )

    it('finds titles, leads, sections and texts, and Enter opens the first', async () => {
      data = {
        ...DATA,
        groups: [
          {
            ...DATA.groups[0],
            projects: [
              {
                pane: 'p',
                title: 'P',
                docs: [
                  doc('prd/1', 'prd', {
                    lead: 'About queues',
                    md: 'a.md',
                    sections: [{ id: 'goals', text: 'Goals of it' }],
                  }),
                  doc('note/1', 'note', { md: 'none.md' }),
                  doc('note/2', 'note', { md: 'b.md' }),
                ],
              },
            ],
          },
        ],
      }
      const page = await open()
      data = DATA
      const said = () => texts(page, '.kbv-said')
      await page.fill('.kbv-search', 'QUEUES prd')
      expect(await results(page)).toEqual(['#prd-1 PRDT prd/1'])
      expect([await said(), await page.isVisible('.sk-tree')]).toEqual([['1 result'], false])
      await page.fill('.kbv-search', 'goals')
      expect(await results(page)).toEqual(['#prd-1--goals T prd/1 › Goals of it'])
      await page.fill('.kbv-search', 'needle')
      await page.waitForSelector('.kbv-results [data-text]')
      expect(await results(page)).toEqual([
        expect.stringMatching(/^#prd-1 PRDT prd\/1# Text The needle is in .*… \[text\]$/),
        expect.stringMatching(/^#note-2 NOTET note\/2# Text The needle is in .*… \[text\]$/),
      ])
      expect(
        await page.evaluate(`document.querySelector('.kbv-results mark').nextSibling.length`),
      ).toBe(61)
      expect(await texts(page, '.kbv-results mark')).toEqual(['needle', 'needle'])
      await page.fill('.kbv-search', 'zzz')
      expect([await said(), await results(page)]).toEqual([['No page has this text.'], []])
      await page.press('.kbv-search', 'Enter')
      expect(await page.inputValue('.kbv-search')).toBe('zzz')
      await page.press('.kbv-search', 'Escape')
      expect([await said(), await page.isVisible('.sk-tree')]).toEqual([[''], true])
      await page.fill('.kbv-search', 'note/1')
      await page.press('.kbv-search', 'Enter')
      expect(await page.inputValue('.kbv-search')).toBe('')
      await page.waitForFunction(`location.hash === '#note-1'`)
      const frame = await ready(page, 'docs/note/1/')
      await frame.evaluate('__got.length = 0')
      await page.fill('.kbv-search', 'note/1')
      await page.press('.kbv-search', 'Enter')
      await frame.waitForFunction('__got.length > 0')
      expect(await got(frame)).toEqual([{ skillsawKb: 1, go: '' }])
    })

    it('shows 30 sections at most', async () => {
      const sections = Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, text: `Part ${i}` }))
      data = {
        ...DATA,
        groups: [
          {
            id: 'g',
            title: 'G',
            projects: [{ pane: 'p', title: 'P', docs: [doc('prd/1', 'prd', { sections })] }],
          },
        ],
      }
      const page = await open()
      data = DATA
      await page.fill('.kbv-search', 'part')
      expect(await texts(page, '.kbv-said')).toEqual(['30 results'])
    })
  })

  describe('the tree of the pages', () => {
    const state = async (page: Page) => [
      await attrs(page, '.kbv-pages, .kbv-drawer', 'aria-expanded'),
      await attrs(page, '.kbv-pages, .kbv-drawer', 'title'),
      await page.evaluate(`document.body.classList.contains('kbv-nopages')`),
      await page.evaluate(`document.querySelector('.kbv-tree').classList.contains('open')`),
    ]
    const HIDE = 'Hide the pages'
    const SHOW = 'Show the pages'

    it('hides and comes back on a wide screen, and keeps what the reader closed', async () => {
      const page = await open()
      expect(await state(page)).toEqual([['false', 'true'], [SHOW, HIDE], false, false])
      const click = (selector: string) =>
        page
          .locator(selector)
          .first()
          .evaluate(e => (e as unknown as { click(): void }).click())
      await click('.kbv-pages')
      expect(await state(page)).toEqual([['false', 'false'], [SHOW, SHOW], true, false])
      await click('.kbv-twist')
      await click('.sk-group-title')
      await page.reload()
      await ready(page)
      expect((await state(page))[2]).toBe(true)
      expect(await attrs(page, '.sk-group-title, .kbv-twist', 'aria-expanded')).toEqual([
        'false',
        'false',
        'true',
        'true',
        null,
        null,
      ])
      await click('.kbv-pages')
      await click('.sk-group-title')
      expect((await state(page))[2]).toBe(false)
      expect(JSON.parse(await page.evaluate(`localStorage.getItem('skillsaw-kb:/')`))).toEqual({
        'p:idea/1': 1,
      })
    })

    it('is a drawer on a narrow screen', async () => {
      const page = await open('', '', 500)
      const click = (selector: string) =>
        page.locator(selector).evaluate(e => (e as unknown as { click(): void }).click())
      await click('.kbv-drawer')
      expect(await state(page)).toEqual([['true', 'true'], [HIDE, HIDE], false, true])
      await page.waitForFunction(`document.activeElement.classList.contains('kbv-search')`)
      await page.keyboard.press('Escape')
      expect(await state(page)).toEqual([['false', 'false'], [SHOW, SHOW], false, false])
      expect(await page.evaluate(`document.activeElement.className`)).toBe('kbv-drawer')
      await click('.kbv-drawer')
      await click('.kbv-pages')
      expect((await state(page))[3]).toBe(false)
      await click('.kbv-drawer')
      await page.evaluate(`location.hash = '#prd-1'`)
      await page.waitForFunction(`!document.querySelector('.kbv-tree').classList.contains('open')`)
    })
  })

  it('does nothing when the data is not there', async () => {
    const page = await browser.newPage()
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    await page.setContent(`<p>x</p><script>${asset('viewer.js')}</script>`)
    expect(errors).toEqual([])
  })
})
