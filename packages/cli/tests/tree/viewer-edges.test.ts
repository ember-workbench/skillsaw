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
  /** The frame on show, when no next page loads. */
  async function ready(page: Page): Promise<Frame> {
    await page.waitForFunction(
      `document.querySelector('.kbv-stage iframe.on') && document.querySelectorAll('.kbv-stage iframe').length === 1`,
    )
    return (await (await page.$('.kbv-stage iframe.on'))!.contentFrame())!
  }
  const got = (frame: Frame) => frame.evaluate<Record<string, unknown>[]>('__got')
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
})
