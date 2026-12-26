import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resolvePlaywright } from '../../src/walkthrough/playwright'
import { kbRepo, run } from '../bundle/helpers'
import { launch } from '../share/helpers'

// The viewer of the bundle (WI-3): the routes, the two-frame swap, the search, the theme, the
// Markdown view, Share, the message checks, the drawer and the keyboard, in a real browser.
const found = resolvePlaywright(process.cwd())
const reason = found ? '' : ' (SKIPPED: cannot resolve `playwright`)'
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

const TEAM = 'https://claude.ai/code/artifacts/kb-test'
const PUBLIC = 'https://example.com/site'

interface Frame {
  evaluate<T>(script: string | ((arg: never) => T), arg?: unknown): Promise<T>
  waitForFunction(script: string, arg?: unknown, opts?: { timeout?: number }): Promise<unknown>
  click(selector: string): Promise<void>
  url(): string
}
interface Keyboard {
  press(key: string): Promise<void>
  type(text: string): Promise<void>
}
interface Page extends Frame {
  goto(url: string): Promise<unknown>
  addInitScript(script: string): Promise<void>
  frames(): Frame[]
  close(): Promise<void>
  keyboard: Keyboard
  fill(selector: string, value: string): Promise<void>
  focus(selector: string): Promise<void>
  waitForEvent(
    name: string,
    opts?: { timeout?: number },
  ): Promise<{ url(): string; close(): Promise<void> }>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  context(): {
    route(
      url: string,
      handler: (route: { fulfill(o: object): Promise<void> }) => unknown,
    ): Promise<void>
  }
}
interface Browser {
  newPage(options?: object): Promise<Page>
  close(): Promise<void>
}

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.txt': 'text/plain',
}

/** A server of the bundle. A path in `slow` answers after 600 ms. */
async function serveBundle(
  root: string,
  slow: Set<string>,
): Promise<{ server: Server; base: string }> {
  const server = createServer((req, res) => {
    const rel = decodeURIComponent((req.url ?? '/').split(/[?#]/)[0]!)
    const path = normalize(join(root, rel))
    if (!path.startsWith(root) || !existsSync(path) || statSync(path).isDirectory()) {
      res.statusCode = 404
      return res.end()
    }
    res.setHeader(
      'content-type',
      TYPES[path.slice(path.lastIndexOf('.'))] ?? 'application/octet-stream',
    )
    const send = () => res.end(readFileSync(path))
    if (slow.has(rel)) setTimeout(send, 600)
    else send()
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  return { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
}

/** Waits until the viewer shows the page at `path`, ready. */
async function showsPage(page: Page, path: string): Promise<Frame> {
  await page.waitForFunction(
    `(() => { const f = document.querySelector('.kbv-stage iframe.on'); return f && !document.querySelector('.kbv-stage iframe:not(.on)') && f.dataset.ready === '1' && new URL(f.src).pathname.endsWith(${JSON.stringify(path)}) })()`,
  )
  return page.frames().find(f => new URL(f.url()).pathname.endsWith(path))!
}

describe(`the viewer of the bundle${reason}`, () => {
  let browser: Browser | undefined
  let server: Server
  let base: string
  /** The page link of the quality report of the repo. */
  let REPORT = ''
  /** The page link of a copy of that report: a report page of the ladder with no plan. */
  let MAINT = ''
  const slow = new Set<string>()

  beforeAll(async () => {
    if (!found) return
    const repo = await kbRepo()
    mkdirSync(join(repo, '.skillsaw'), { recursive: true })
    const config = join(repo, '.skillsaw/config.json')
    const now = existsSync(config) ? JSON.parse(readFileSync(config, 'utf8')) : {}
    writeFileSync(config, JSON.stringify({ ...now, tracker: { pagesUrl: PUBLIC } }))
    const tree = JSON.parse(readFileSync(join(repo, 'docs/tree.json'), 'utf8'))
    tree.published = { tree: { url: TEAM, hash: 'x' } }
    // Three polish ladders: two on the PRD, and one with no plan (Maintenance). The rung of
    // polish/wi-2-docs has the page key of the quality report of the repo (report=repo).
    const report = readdirSync(join(repo, 'docs/quality')).find(f => !f.endsWith('.html'))!
    REPORT = `quality-${report}`
    // polish/fix-typo has a report page of the repo in round 1, so it is in Maintenance too.
    cpSync(join(repo, 'docs/quality', report), join(repo, 'docs/quality', `${report}-02`), {
      recursive: true,
    })
    MAINT = `quality-${report}-02`
    const rung = (round: number, url: string) => ({
      round,
      date: '2026-12-02',
      author: 'Dana (agent)',
      url,
      head: 'abc1234',
      health: [70, 72],
      open: {},
    })
    tree.artifacts = {
      'polish/fix-typo': {
        title: 'Fix a typo',
        branch: 'fix-typo',
        state: 'merged',
        rungs: [rung(1, `quality/${report}-02`), rung(2, 'https://claude.ai/r/3')],
      },
      'polish/wi-1-api': {
        title: 'The API',
        branch: 'wi-1-api',
        pr: 12,
        state: 'open',
        parent: 'prd/2026-12-01-example',
        parentFrom: 'flag',
        rungs: [rung(1, 'https://claude.ai/r/1'), rung(2, 'https://claude.ai/r/2')],
      },
      'polish/wi-2-docs': {
        title: 'The docs',
        branch: 'wi-2-docs',
        pr: 13,
        state: 'open',
        parent: 'prd/2026-12-01-example',
        parentFrom: 'flag',
        rungs: [rung(1, `quality/${report}`)],
      },
    }
    writeFileSync(join(repo, 'docs/tree.json'), JSON.stringify(tree))
    const dir = mkdtempSync(join(tmpdir(), 'skillsaw-viewer-'))
    const res = await run(repo, 'publish', 'tree', '--assets', 'files', '--out', dir)
    expect(res.code, res.err).toBe(0)
    // plan.html: the same bundle, with the ADR, the walkthrough and an old ADR in the plan of the
    // PRD, so that one plan has pages of each section and a superseded page.
    const html = readFileSync(join(dir, 'index.html'), 'utf8')
    const json = /(<script type="application\/json" id="sk-viewer">)([\s\S]*?)(<\/script>)/
    const viewer = JSON.parse(html.match(json)![2]!)
    const projects = viewer.groups.flatMap((g: { projects: unknown[] }) => g.projects) as {
      docs: {
        key: string
        kind: string
        link: string
        title: string
        status: string
        depth?: number
      }[]
    }[]
    const plan = projects.find(p => p.docs[0]!.kind === 'prd')!
    const take = (kind: string) => {
      const p = projects.find(x => x.docs[0]!.kind === kind)!
      const [d] = p.docs.splice(0, p.docs.length)
      return d!
    }
    // The ADR records a decision of the PRD, so the tree places it under the PRD.
    const adrDoc = { ...take('adr'), depth: (plan.docs[0]!.depth ?? 0) + 1 }
    // A note of the ADR is under the ADR, in the same section.
    const note = {
      ...adrDoc,
      kind: 'note',
      key: 'note/adr-notes',
      link: 'note-adr-notes',
      title: 'ADR notes',
      depth: adrDoc.depth + 1,
    }
    const walk = take('walkthrough')
    const old = { ...adrDoc, key: 'adr/0000-old', link: 'adr-0000-old', title: 'Old ADR' }
    old.status = 'Superseded'
    plan.docs.push(adrDoc, note, walk, old)
    // A project that starts with an idea: the project row has the title of the idea, so the idea
    // row shows only "Idea".
    viewer.groups[0].projects.push({
      key: 'idea/2026-12-01-camera',
      title: 'Camera upload',
      pane: 'p-idea-2026-12-01-camera',
      docs: [
        {
          ...adrDoc,
          key: 'idea/2026-12-01-camera',
          kind: 'idea',
          label: 'Idea',
          link: 'idea-2026-12-01-camera',
          title: 'Camera upload',
          status: 'Accepted',
          depth: 0,
        },
      ],
    })
    for (const g of viewer.groups)
      g.projects = g.projects.filter((p: { docs: unknown[] }) => p.docs.length)
    writeFileSync(
      join(dir, 'plan.html'),
      html.replace(json, (_, a, __, c) => a + JSON.stringify(viewer).replace(/</g, '\\u003c') + c),
    )
    ;({ server, base } = await serveBundle(dir, slow))
    browser = await launch<Browser>(found)
  }, 180_000)
  afterAll(async () => {
    await browser?.close()
    server?.close()
  })

  async function open(hash = '', options: object = {}): Promise<Page> {
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 }, ...options })
    await page.goto(`${base}/index.html${hash}`)
    return page
  }

  it.skipIf(!found)(
    'opens the overview with no hash, a page at a part, a kind index and an old anchor',
    async () => {
      const page = await open()
      const overview = await showsPage(page, '/overview.html')
      expect(
        await overview.evaluate<boolean>(`document.documentElement.hasAttribute('data-sk-embed')`),
      ).toBe(true)
      expect(await page.evaluate<string>('document.title')).toBe('Knowledge base')

      await page.evaluate(`location.hash = '#adr-0001-example--decision'`)
      const adr = await showsPage(page, '/adr/0001-example/index.html')
      await adr.waitForFunction(
        `document.getElementById('decision').getBoundingClientRect().top < 80`,
      )
      expect(
        await page.evaluate<string>(
          `document.querySelector('.kbv-tree a[aria-current="page"]').getAttribute('href')`,
        ),
      ).toBe('#adr-0001-example')
      expect(
        await page.evaluate<string>(`document.querySelector('.sk-crumbs').textContent`),
      ).toContain('Export Jobs Run on the Job Queue')
      expect(await page.evaluate<string>('document.title')).toContain(
        'Export Jobs Run on the Job Queue',
      )
      // The page lists its own sections on its right, so the tree does not list them.
      expect(
        await page.evaluate<number>(`document.querySelectorAll('.kbv-sections a').length`),
      ).toBe(0)
      // The layout switches are in the top bar of the viewer, and a click changes the page.
      expect(await adr.evaluate<string>(`document.documentElement.dataset.align`)).toBe('center')
      await page.evaluate(
        `document.querySelector('.sk-top .sk-modes [data-attr="align"] button[data-v="left"]').click()`,
      )
      await adr.waitForFunction(`document.documentElement.dataset.align === 'left'`)
      await page.evaluate(
        `document.querySelector('.sk-top .sk-modes [data-attr="align"] button[data-v="center"]').click()`,
      )
      // One Share button: the one of the viewer.
      expect(await adr.evaluate<boolean>(`!!document.querySelector('.sk-modes')`)).toBe(false)
      expect(
        await adr.evaluate<string>(
          `(() => { const s = document.querySelector('main.sheet > header .sk-share'); return s ? getComputedStyle(s).display : 'none' })()`,
        ),
      ).toBe('none')

      await page.evaluate(`location.hash = '#prd'`)
      await showsPage(page, '/prd/index.html')

      // An old anchor of the knowledge base page shows its pane of the overview.
      await page.evaluate(`location.hash = '#p-prd-2026-12-01-example'`)
      const kb = await showsPage(page, '/overview.html')
      await kb.waitForFunction(`!document.getElementById('p-prd-2026-12-01-example').hidden`)
      // The next anchor shows its pane in the same frame, with no load.
      await kb.evaluate(`window.__same = true`)
      await page.evaluate(`location.hash = '#whats-new'`)
      await kb.waitForFunction(
        `!document.getElementById('whats-new').hidden && document.getElementById('p-prd-2026-12-01-example').hidden`,
      )
      expect(await kb.evaluate<boolean>('window.__same')).toBe(true)
      await page.close()
    },
  )

  it.skipIf(!found)(
    'shows the overview and "No page has the link" for a hash that no page has',
    async () => {
      const page = await open('#adr-9999-nothing')
      await showsPage(page, '/overview.html')
      const note = await page.evaluate<string>(`document.querySelector('.kbv-missing').textContent`)
      expect(note).toContain('No page has the link')
      expect(note).toContain('#adr-9999-nothing')
      await page.evaluate(`location.hash = '#prd'`)
      await showsPage(page, '/prd/index.html')
      expect(
        await page.evaluate<boolean>(
          `!document.querySelector('.kbv-missing') || document.querySelector('.kbv-missing').hidden`,
        ),
      ).toBe(true)
      await page.close()
    },
  )

  it.skipIf(!found)(
    'swaps the page in place on a link in the page, and Back shows the page again',
    async () => {
      const page = await open('#prd-2026-12-01-example')
      const prd = await showsPage(page, '/prd/2026-12-01-example/index.html')
      await prd.click('.kb-test-link a')
      await showsPage(page, '/adr/0001-example/index.html')
      expect(await page.evaluate<string>('location.hash')).toBe('#adr-0001-example--decision')
      await page.evaluate('history.back()')
      await showsPage(page, '/prd/2026-12-01-example/index.html')
      expect(await page.evaluate<string>('location.hash')).toBe('#prd-2026-12-01-example')
      await page.close()
    },
  )

  it.skipIf(!found)('keeps the page and shows a load bar while a slow page loads', async () => {
    const page = await open('#prd-2026-12-01-example')
    await showsPage(page, '/prd/2026-12-01-example/index.html')
    slow.add('/adr/0001-example/index.html')
    try {
      await page.evaluate(`location.hash = '#adr-0001-example'`)
      await page.waitForFunction(
        `document.querySelector('.kbv-bar') && !document.querySelector('.kbv-bar').hidden`,
      )
      // The old page stays on top while the next one loads.
      expect(
        await page.evaluate<number>(`document.querySelectorAll('.kbv-stage iframe').length`),
      ).toBe(2)
      expect(
        await page.evaluate<string>(
          `new URL(document.querySelector('.kbv-stage iframe.on').src).pathname`,
        ),
      ).toBe('/prd/2026-12-01-example/index.html')
      // The viewer asks the page for its On this page column; a host with its own margin does not.
      expect(
        await page.evaluate<string>(
          `new URL(document.querySelector('.kbv-stage iframe.on').src).searchParams.get('onpage')`,
        ),
      ).toBe('1')
      await showsPage(page, '/adr/0001-example/index.html')
      expect(await page.evaluate<boolean>(`document.querySelector('.kbv-bar').hidden`)).toBe(true)
    } finally {
      slow.clear()
    }
    await page.close()
  })

  it.skipIf(!found)(
    'puts a report page of a ladder with no plan next to its pull request, in Maintenance',
    async () => {
      const page = await open()
      await showsPage(page, '/overview.html')
      const titles = await page.evaluate<string[]>(
        `[...document.querySelectorAll('.kbv-tree .sk-group-title')].map(t => t.textContent)`,
      )
      expect(titles.filter(t => t === 'Maintenance')).toHaveLength(1)
      const items = await page.evaluate<{ text: string; href: string }[]>(
        `[...[...document.querySelectorAll('.kbv-tree .sk-group')].find(g => g.querySelector('.sk-group-title')?.textContent === 'Maintenance').querySelectorAll('a')].map(a => ({ text: a.textContent, href: a.getAttribute('href') }))`,
      )
      expect(items.map(i => i.href)).toEqual([
        '#p-maintenance',
        'https://claude.ai/r/3',
        `#${MAINT}`,
      ])
      // The kind is a line icon with its name for a screen reader, and no text.
      expect(items[2]!.text.startsWith('Code')).toBe(true)
      await page.click(`.kbv-tree a[href="#${MAINT}"]`)
      await showsPage(page, `/${MAINT.replace('-', '/')}/index.html`)
      expect(
        await page.evaluate<string[]>(
          `[...document.querySelectorAll('.sk-crumbs li')].map(l => l.textContent)`,
        ),
      ).toEqual(['Overview', 'Maintenance', items[2]!.text])
      await page.close()
    },
  )

  it.skipIf(!found)('opens a link to another site in a new tab, and the viewer stays', async () => {
    const page = await open('#prd-2026-12-01-example')
    const prd = await showsPage(page, '/prd/2026-12-01-example/index.html')
    // No test calls the network: the other site answers from the test.
    await page
      .context()
      .route('https://www.nngroup.com/**', route =>
        route.fulfill({ contentType: 'text/html', body: '<title>Other site</title>' }),
      )
    const popup = page.waitForEvent('popup', { timeout: 10_000 })
    await prd.click('a[href^="https://www.nngroup.com/"]')
    const tab = await popup
    expect(tab.url()).toContain('nngroup.com')
    await tab.close()
    expect(await page.evaluate<string>('location.hash')).toBe('#prd-2026-12-01-example')
    await page.close()
  })

  it.skipIf(!found)(
    'lists the pull requests of the polish ladders under their project, and in Maintenance',
    async () => {
      const page = await open()
      await showsPage(page, '/overview.html')
      const prs = await page.evaluate<{ text: string; href: string; target: string }[]>(
        `[...document.querySelectorAll('.kbv-tree a.kbv-pr')].map(a => ({ text: a.textContent, href: a.href, target: a.target }))`,
      )
      expect(prs).toEqual([
        { text: '#12 The API', href: 'https://claude.ai/r/2', target: '_blank' },
        { text: '#13 The docs', href: `${base}/index.html#${REPORT}`, target: '' },
        { text: 'Fix a typo', href: 'https://claude.ai/r/3', target: '_blank' },
      ])
      // A report page in the bundle opens in the viewer, in the same tab.
      await page.click(`.kbv-tree a.kbv-pr[href="#${REPORT}"]`)
      await showsPage(page, `/${REPORT.replace('-', '/')}/index.html`)
      expect(await page.evaluate<string>('location.hash')).toBe(`#${REPORT}`)
      await page.evaluate(`location.hash = ''`)
      await showsPage(page, '/overview.html')
      // The pull request of the PRD is under the project of the PRD, whose row opens its pane.
      expect(
        await page.evaluate<string>(
          `document.querySelector('a.kbv-pr').closest('.sk-project').querySelector('.sk-project-link').getAttribute('href')`,
        ),
      ).toBe('#p-prd-2026-12-01-example')
      // Maintenance comes after the groups and before the indexes. Its project shows its pane.
      expect(
        await page.evaluate<string>(
          `[...document.querySelectorAll('.kbv-tree .sk-group-title')].at(-2).textContent`,
        ),
      ).toBe('Maintenance')
      await page.evaluate(`location.hash = '#prd'`)
      await showsPage(page, '/prd/index.html')
      await page.click('.kbv-tree a[href="#p-maintenance"]')
      const kb = await showsPage(page, '/overview.html')
      await kb.waitForFunction(`!document.getElementById('p-maintenance').hidden`)
      expect(await page.evaluate<string>('location.hash')).toBe('#p-maintenance')
      await page.close()
    },
  )

  it.skipIf(!found)(
    'finds pages and sections at once, then the text of the pages, and Enter opens the first',
    async () => {
      const page = await open()
      await showsPage(page, '/overview.html')
      await page.fill('.kbv-search', 'export jobs')
      await page.waitForFunction(`document.querySelectorAll('.kbv-results a').length > 1`)
      const hits = await page.evaluate<string[]>(
        `[...document.querySelectorAll('.kbv-results a')].map(a => a.getAttribute('href'))`,
      )
      expect(hits).toContain('#prd-2026-12-01-example')
      expect(hits).toContain('#adr-0001-example')
      // A section heading.
      await page.fill('.kbv-search', 'consequences')
      await page.waitForFunction(
        `[...document.querySelectorAll('.kbv-results a')].some(a => a.getAttribute('href') === '#adr-0001-example--consequences')`,
      )
      // A word that is only in the text of a page comes after the Markdown loads.
      const word = 'approximately'
      await page.fill('.kbv-search', word)
      await page.waitForFunction(
        `[...document.querySelectorAll('.kbv-results a')].some(a => a.dataset.text === '1')`,
        undefined,
        { timeout: 10_000 },
      )
      await page.fill('.kbv-search', 'export jobs')
      await page.waitForFunction(`document.querySelectorAll('.kbv-results a').length > 1`)
      const first = await page.evaluate<string>(
        `document.querySelector('.kbv-results a').getAttribute('href')`,
      )
      await page.focus('.kbv-search')
      await page.keyboard.press('Enter')
      await page.waitForFunction(`location.hash === ${JSON.stringify(first)}`)
      expect(await page.evaluate<string>(`document.querySelector('.kbv-search').value`)).toBe('')
      await page.close()
    },
  )

  it.skipIf(!found)('draws the next page in the dark theme from its first paint', async () => {
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } })
    await page.addInitScript(`
      if (window !== top) new MutationObserver((list, obs) => {
        if (!document.body) return;
        window.__themeAtBody = document.documentElement.dataset.theme || '';
        obs.disconnect();
      }).observe(document, { childList: true, subtree: true });`)
    await page.goto(`${base}/index.html`)
    const kb = await showsPage(page, '/overview.html')
    await page.click('.sk-top .theme-toggle')
    const theme = await page.evaluate<string>('document.documentElement.dataset.theme')
    await kb.waitForFunction(`document.documentElement.dataset.theme === ${JSON.stringify(theme)}`)
    await page.evaluate(`location.hash = '#adr-0001-example'`)
    const adr = await showsPage(page, '/adr/0001-example/index.html')
    expect(await adr.evaluate<string>('window.__themeAtBody')).toBe(theme)
    await page.close()
  })

  it.skipIf(!found)(
    'opens the Markdown view of the page, and saves Download .md through the viewer',
    async () => {
      const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } })
      await page.addInitScript(`
      if (window === top) window.claude = { use: async (name) => name === 'downloads'
        ? { save: async (file) => { window.__saved = file } } : null };`)
      await page.goto(`${base}/index.html#prd-2026-12-01-example`)
      const prd = await showsPage(page, '/prd/2026-12-01-example/index.html')
      await page.click('.kbv-md')
      await page.waitForFunction(
        `document.querySelector('.kbv-md').getAttribute('aria-expanded') === 'true'`,
      )
      expect(
        await prd.evaluate<boolean>(`!document.getElementById('skillsaw-markdown').hidden`),
      ).toBe(true)
      await prd.click('#skillsaw-markdown [data-act="save"]')
      await page.waitForFunction('window.__saved')
      const saved = await page.evaluate<{ filename: string; data: string }>('window.__saved')
      expect(saved.filename).toBe('2026-12-01-example.md')
      expect(saved.data).toMatch(/^# /)
      await prd.waitForFunction(
        `document.querySelector('#skillsaw-markdown .md-said').textContent === 'Saved.'`,
      )
      await page.close()
    },
  )

  it.skipIf(!found)(
    'gives the page and its parts the team link first, and the top bar a Share button',
    async () => {
      const page = await open('#prd-2026-12-01-example', {
        permissions: ['clipboard-read', 'clipboard-write'],
      })
      const prd = await showsPage(page, '/prd/2026-12-01-example/index.html')
      // The Share button of the top bar.
      await page.click('.sk-top .sk-share-btn')
      const urls = await page.evaluate<string[]>(
        `[...document.querySelectorAll('.sk-top .sk-share-panel input[id^="sk-share-"]')].map(i => i.value)`,
      )
      expect(urls).toEqual([
        `${TEAM}#prd-2026-12-01-example`,
        `${PUBLIC}/docs/index.html#prd-2026-12-01-example`,
      ])
      await page.keyboard.press('Escape')
      // The page in the frame shows no Share button of its own: the top bar has the one Share.
      expect(
        await prd.evaluate<string>(
          `getComputedStyle(document.querySelector('main.sheet > header .sk-share')).display`,
        ),
      ).toBe('none')
      // The # button of a work item.
      await prd.click('#WI-1 > h3 .sk-part-link')
      await page.waitForFunction(`location.hash === '#prd-2026-12-01-example--WI-1'`)
      expect(await page.evaluate<string>('navigator.clipboard.readText()')).toBe(
        `${TEAM}#prd-2026-12-01-example--WI-1`,
      )
      await page.close()
    },
  )

  it.skipIf(!found)(
    'gives the next page the layout of the viewer, also when the page cannot read localStorage',
    async () => {
      const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } })
      // A sandbox with no storage: each read gives nothing, in the viewer and in each frame.
      await page.addInitScript('Storage.prototype.getItem = () => null')
      await page.goto(`${base}/index.html#prd-2026-12-01-example`)
      await showsPage(page, '/prd/2026-12-01-example/index.html')
      await page.evaluate(
        `document.querySelector('.sk-top .sk-modes [data-attr="align"] button[data-v="left"]').click()`,
      )
      await page.evaluate(`location.hash = '#adr-0001-example'`)
      const adr = await showsPage(page, '/adr/0001-example/index.html')
      await adr.waitForFunction(`document.documentElement.dataset.align === 'left'`)
      await page.close()
    },
  )

  it.skipIf(!found)('ignores a message from a window that is not its frame', async () => {
    const page = await open('#prd-2026-12-01-example')
    await showsPage(page, '/prd/2026-12-01-example/index.html')
    await page.evaluate(`(() => {
      const f = document.createElement('iframe');
      f.srcdoc = '<script>parent.postMessage({ skillsawKb: 1, type: "nav", path: "/adr/0001-example/index.html", part: "" }, "*")<\\/script>';
      document.body.append(f);
    })()`)
    await new Promise(r => setTimeout(r, 400))
    expect(await page.evaluate<string>('location.hash')).toBe('#prd-2026-12-01-example')
    expect(
      await page.evaluate<string>(
        `new URL(document.querySelector('.kbv-stage iframe.on').src).pathname`,
      ),
    ).toBe('/prd/2026-12-01-example/index.html')
    expect(
      await page.evaluate<number>(`document.querySelectorAll('.kbv-stage iframe').length`),
    ).toBe(1)
    await page.close()
  })

  it.skipIf(!found)('makes the tree a drawer on a narrow screen, with the keyboard', async () => {
    const page = await open('', { viewport: { width: 600, height: 800 } })
    await showsPage(page, '/overview.html')
    expect(
      await page.evaluate<boolean>(
        `getComputedStyle(document.querySelector('.kbv-tree')).visibility === 'hidden'`,
      ),
    ).toBe(true)
    await page.focus('.kbv-drawer')
    await page.keyboard.press('Enter')
    await page.waitForFunction(
      `getComputedStyle(document.querySelector('.kbv-tree')).visibility === 'visible'`,
    )
    expect(
      await page.evaluate<string>(
        `document.querySelector('.kbv-drawer').getAttribute('aria-expanded')`,
      ),
    ).toBe('true')
    await page.waitForFunction(`document.activeElement === document.querySelector('.kbv-search')`)
    await page.keyboard.press('Escape')
    await page.waitForFunction(
      `document.querySelector('.kbv-drawer').getAttribute('aria-expanded') === 'false'`,
    )
    expect(
      await page.evaluate<boolean>(
        `document.activeElement === document.querySelector('.kbv-drawer')`,
      ),
    ).toBe(true)
    // A link of the tree opens its page and closes the drawer.
    await page.keyboard.press('Enter')
    await page.waitForFunction(
      `getComputedStyle(document.querySelector('.kbv-tree')).visibility === 'visible'`,
    )
    // The open drawer moves the focus to the search a moment later: wait for it, then go to the link.
    await page.waitForFunction(`document.activeElement === document.querySelector('.kbv-search')`)
    await page.focus('.kbv-tree a[href="#adr-0001-example"]')
    await page.keyboard.press('Enter')
    await showsPage(page, '/adr/0001-example/index.html')
    expect(
      await page.evaluate<string>(
        `document.querySelector('.kbv-drawer').getAttribute('aria-expanded')`,
      ),
    ).toBe('false')
    await page.close()
  })

  it.skipIf(!found)(
    'hides the tree with the sidebar button beside the search, keeps a rail, and remembers it',
    async () => {
      const page = await open()
      await showsPage(page, '/overview.html')
      const shown = () =>
        page.evaluate<boolean>(`document.querySelector('.kbv-search').offsetParent !== null`)
      const expanded = () =>
        page.evaluate<string>(`document.querySelector('.kbv-pages').getAttribute('aria-expanded')`)
      expect(await shown()).toBe(true)
      expect(await expanded()).toBe('true')
      // The standard sidebar icon, in the tree next to the search, with a name for a screen reader.
      expect(
        await page.evaluate<boolean>(
          `(() => { const b = document.querySelector('.kbv-pages'); return !!b.querySelector('svg') && b.getAttribute('aria-label') === 'Hide the pages' && b.parentElement.classList.contains('kbv-find') && !!b.parentElement.querySelector('.kbv-search') && !document.querySelector('.sk-top .kbv-pages') })()`,
        ),
      ).toBe(true)
      await page.click('.kbv-pages')
      expect(await shown()).toBe(false)
      expect(await expanded()).toBe('false')
      // A narrow rail keeps the button, so the reader finds it again at the same place.
      expect(
        await page.evaluate<boolean>(
          `(() => { const b = document.querySelector('.kbv-pages'); const w = document.querySelector('.kbv-stage').offsetWidth; return b.offsetParent !== null && w >= document.documentElement.clientWidth - 60 })()`,
        ),
      ).toBe(true)
      await page.goto(`${base}/index.html`)
      await showsPage(page, '/overview.html')
      expect(await shown()).toBe(false)
      await page.click('.kbv-pages')
      expect(await shown()).toBe(true)
      expect(
        await page.evaluate<string>(
          `document.querySelector('.kbv-pages').getAttribute('aria-label')`,
        ),
      ).toBe('Hide the pages')
      await page.close()
    },
  )

  it.skipIf(!found)(
    'shows the pages of a plan in stage cards with the line icon of their kind, and folds the old pages',
    async () => {
      const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } })
      await page.goto(`${base}/plan.html`)
      await showsPage(page, '/overview.html')
      const adr = `document.querySelector('.kbv-tree a[href="#adr-0001-example"]')`
      const walk = `document.querySelector('.kbv-tree .sk-doc a[href^="#walkthrough-"]')`
      const old = `document.querySelector('.kbv-tree a[href="#adr-0000-old"]')`
      const gone = (a: string) => page.evaluate<boolean>(`${a}.offsetParent === null`)
      // The sections under the plan of the PRD, in this order: the decisions, the build (the
      // branches and their records), then the walkthroughs.
      expect(
        await page.evaluate<string[]>(
          `[...${adr}.closest('.sk-project').querySelectorAll('.kbv-sec-name')].map(s => s.textContent)`,
        ),
      ).toEqual(['Decisions', 'Build', 'Walkthroughs'])
      expect(await page.evaluate<string>(`${adr}.closest('.kbv-sec').dataset.sec`)).toBe('decide')
      expect(await page.evaluate<string>(`${walk}.closest('.kbv-sec').dataset.sec`)).toBe('walk')
      // The project row opens the pane of the plan, and the PRD is the first row of Decisions.
      // A page under another page of its section has an indent: the ADR under the PRD, the note
      // under the ADR.
      const prd = `${adr}.closest('.kbv-sec').querySelector('a[href="#prd-2026-12-01-example"]')`
      expect(
        await page.evaluate<string>(
          `${adr}.closest('.sk-project').querySelector('.sk-project-link').getAttribute('href')`,
        ),
      ).toBe('#p-prd-2026-12-01-example')
      expect(
        await page.evaluate<boolean>(
          `${adr}.closest('.kbv-sec').querySelector('.sk-doc a') === ${prd}`,
        ),
      ).toBe(true)
      const note = `document.querySelector('.kbv-tree a[href="#note-adr-notes"]')`
      const inset = (a: string) =>
        page.evaluate<number>(
          `${a}.getBoundingClientRect().left + parseFloat(getComputedStyle(${a}).paddingLeft)`,
        )
      expect(await inset(adr)).toBeGreaterThan(await inset(prd))
      // Each stage is a card: a box with a border and round corners. The rows in it have no line
      // of their own at the left.
      const card = await page.evaluate<string[]>(
        `(s => [s.borderTopWidth, s.borderTopLeftRadius])(getComputedStyle(${adr}.closest('.kbv-sec')))`,
      )
      expect(card[0]).not.toBe('0px')
      expect(card[1]).not.toBe('0px')
      expect(await page.evaluate<string>(`getComputedStyle(${adr}).borderLeftWidth`)).toBe('0px')
      // The idea row of a project that the idea names says "Idea", with its icon, and keeps the
      // title for a pointer.
      const idea = `document.querySelector('.kbv-tree .kbv-sec a[href="#idea-2026-12-01-camera"]')`
      expect(await page.evaluate<string>(`${idea}.textContent`)).toBe('Idea')
      expect(await page.evaluate<string>(`${idea}.getAttribute('title')`)).toBe('Camera upload')
      // In each row, the icon and the first line of the text are on one line: the icon ends below
      // the top of the text. The Indexes rows are not flex rows, so they need this too.
      const rows = await page.evaluate<{ text: string; inline: boolean }[]>(
        `[...document.querySelectorAll('.kbv-tree a')].filter(a => a.querySelector('.sk-kind') && a.getClientRects().length).map(a => {
          const r = document.createRange()
          r.selectNodeContents(a.lastChild)
          return { text: a.textContent, inline: a.querySelector('.sk-kind').getBoundingClientRect().bottom > r.getClientRects()[0].top }
        })`,
      )
      expect(rows.length).toBeGreaterThan(3)
      expect(rows.filter(r => !r.inline)).toEqual([])
      expect(await inset(note)).toBeGreaterThan(await inset(adr))
      // Build: each branch, with the records of its polish rounds under it.
      const branch = `[...document.querySelectorAll('.kbv-tree .kbv-pr')].find(a => a.textContent.includes('The docs'))`
      expect(await page.evaluate<string>(`${branch}.closest('.kbv-sec').dataset.sec`)).toBe('build')
      expect(
        await page.evaluate<boolean>(
          `!!${branch}.closest('li').querySelector(':scope > ul a[href="#${REPORT}"]')`,
        ),
      ).toBe(true)
      // Each page has the line icon of its kind, with the name of the kind for a screen reader, and no
      // text tag.
      expect(
        await page.evaluate<string[]>(
          `(k => [k.textContent, k.getAttribute('role'), k.getAttribute('aria-label'), !!k.querySelector('svg')])(${adr}.querySelector('.sk-kind'))`,
        ),
      ).toEqual(['', 'img', 'ADR', true])
      // A branch row has the line icon of a branch, and the stage headings have no icon.
      expect(
        await page.evaluate<boolean>(
          `[...document.querySelectorAll('.kbv-tree a.kbv-pr')].every(a => !!a.querySelector('.sk-kind svg'))`,
        ),
      ).toBe(true)
      expect(
        await page.evaluate<string>(
          `${adr}.closest('.kbv-sec').querySelector('.kbv-sec-head').textContent`,
        ),
      ).toBe('Decisions')
      // The cards line up with the title of the project: no indent under it.
      expect(
        await page.evaluate<boolean>(
          `${adr}.closest('.kbv-sec').getBoundingClientRect().left <= ${adr}.closest('.sk-project').querySelector('.sk-project-link').getBoundingClientRect().left + 4`,
        ),
      ).toBe(true)
      expect(
        await page.evaluate<number>(
          `document.querySelectorAll('.kbv-tree .sk-doc a:not(.kbv-pr) b, .kbv-tree .sk-project-link b').length`,
        ),
      ).toBe(0)
      // The superseded page is in a closed fold at the end of its section.
      const oldBtn = `${old}.closest('.kbv-old').querySelector(':scope > button')`
      expect(await gone(old)).toBe(true)
      expect(await page.evaluate<string>(`${oldBtn}.textContent`)).toContain('Superseded · 1')
      expect(await page.evaluate<string>(`${oldBtn}.getAttribute('aria-expanded')`)).toBe('false')
      expect(
        await page.evaluate<boolean>(`${old}.closest('.kbv-sec') === ${adr}.closest('.kbv-sec')`),
      ).toBe(true)
      // A group title folds its plans, with no chevron of its own: only a plan has one.
      const groupBtn = `${adr}.closest('.sk-group').querySelector('button.sk-group-title')`
      expect(await page.evaluate<string>(`getComputedStyle(${groupBtn}, '::before').content`)).toBe(
        'none',
      )
      await page.evaluate(`${groupBtn}.click()`)
      expect(await gone(adr)).toBe(true)
      await page.evaluate(`${groupBtn}.click()`)
      expect(await gone(adr)).toBe(false)
      // A plan: a button before its link folds the pages under it, and the fold stays.
      const twist = `${adr}.closest('.sk-project').querySelector(':scope > button.kbv-twist')`
      await page.evaluate(`${twist}.click()`)
      expect(await gone(adr)).toBe(true)
      await page.goto(`${base}/plan.html`)
      await showsPage(page, '/overview.html')
      expect(await gone(adr)).toBe(true)
      // A page in closed folds opens each fold.
      await page.evaluate(`location.hash = '#adr-0000-old'`)
      await page.waitForFunction(`${old}.offsetParent !== null`)
      expect(await page.evaluate<string>(`${old}.getAttribute('aria-current')`)).toBe('page')
      await page.close()
    },
  )

  it.skipIf(!found)(
    'passes an axe audit on the overview, on a PRD and with the Share panel open',
    async () => {
      const page = await open()
      await showsPage(page, '/overview.html')
      await page.evaluate(AXE)
      const audit = () =>
        page.evaluate<{ id: string; nodes: string[] }[]>(
          `axe.run(document, { iframes: false }).then(r => r.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target.join(' ')) })))`,
        )
      expect(await audit()).toEqual([])
      await page.evaluate(`location.hash = '#prd-2026-12-01-example'`)
      await showsPage(page, '/prd/2026-12-01-example/index.html')
      expect(await audit()).toEqual([])
      await page.click('.sk-top .sk-share-btn')
      expect(await audit()).toEqual([])
      await page.close()
    },
  )
})
