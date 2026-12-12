import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { resolvePlaywright } from '../../src/walkthrough/playwright'
import { io, launch, pageTypes, serve } from '../share/helpers'

// Embed mode of base.js: a page in a frame of the knowledge base viewer, with ?kb=1.
const found = resolvePlaywright(process.cwd())
const reason = found ? '' : ' (SKIPPED: cannot resolve `playwright`)'

interface Frame {
  evaluate<T>(script: string): Promise<T>
  waitForFunction(script: string): Promise<unknown>
  click(selector: string): Promise<void>
  url(): string
}
interface Page extends Frame {
  goto(url: string): Promise<unknown>
  addInitScript(script: string): Promise<void>
  frames(): Frame[]
  close(): Promise<void>
}
interface Browser {
  newPage(options?: object): Promise<Page>
  close(): Promise<void>
}
interface Message {
  type?: string
  [key: string]: unknown
}

const PRD = 'docs/prd/2026-11-03-hold'
const ADR = 'docs/adr/0001-store'

// The test viewer: it keeps each message of the page in window.__got, and send() posts to the page.
const VIEWER = `<!doctype html><meta charset="utf-8"><title>Viewer</title>
<script>
  window.__got = [];
  addEventListener('message', (e) => { if (e.data && e.data.skillsawKb) window.__got.push(e.data); });
  window.send = (m) => document.getElementById('f').contentWindow.postMessage(Object.assign({ skillsawKb: 1 }, m), '*');
</script>
<iframe id="f" style="width:1100px;height:700px;border:0"></iframe>
<iframe id="other" style="width:10px;height:10px;border:0"></iframe>`

// In each frame: the theme of the page when the body starts, before any of the body can paint and
// before base.js runs at the end of the body.
const FIRST_PAINT = `
  new MutationObserver((list, obs) => {
    if (!document.body) return;
    window.__themeAtBody = document.documentElement.dataset.theme || '';
    window.__embedAtBody = document.documentElement.hasAttribute('data-sk-embed');
    window.__baseAtBody = !!document.querySelector('.sk-top');
    obs.disconnect();
  }).observe(document, { childList: true, subtree: true });`

describe(`embed mode of a page in a browser${reason}`, () => {
  let browser: Browser | undefined
  let root: string
  let server: Server
  let base: string

  beforeAll(async () => {
    if (!found) return
    root = mkdtempSync(join(tmpdir(), 'skillsaw-embed-'))
    ;({ server, base } = await serve(root))
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify({ livery: { name: 'Acme' } }))
    const run = (...argv: string[]) => main(argv, io(root))
    await run('prd', 'new', 'hold', '--title', 'Hold PRD', '--owner', 'Ann', '--date', '2026-11-03')
    await run(
      'adr',
      'new',
      'store',
      '--title',
      'Store',
      '--owner',
      'Bo',
      '--prd',
      PRD,
      '--date',
      '2026-11-04',
    )
    await run('prd', 'build', `${PRD}/index.html`)
    writeFileSync(join(root, 'viewer.html'), VIEWER)
    browser = await launch<Browser>(found)
  }, 60_000)
  afterAll(async () => {
    await browser?.close()
    server?.close()
  }, 60_000)

  /** Opens the test viewer with the page in its frame, and waits for the ready message. */
  async function framed(src: string, init = ''): Promise<{ page: Page; frame: Frame }> {
    const page = await browser!.newPage({ viewport: { width: 1200, height: 800 } })
    await page.addInitScript(FIRST_PAINT + init)
    await page.goto(`${base}/viewer.html`)
    await page.evaluate(`document.getElementById('f').src = ${JSON.stringify(src)}`)
    await page.waitForFunction(`window.__got.some((m) => m.type === 'ready')`)
    const frame = page.frames().find(f => f.url().includes('kb=1'))!
    return { page, frame }
  }
  const got = (page: Page) => page.evaluate<Message[]>('window.__got')
  const last = async (page: Page, type: string) =>
    (await got(page)).filter(m => m.type === type).pop()
  const prdUrl = (query = '?kb=1', hash = '') => `${base}/${PRD}/index.html${query}${hash}`
  const shown = (f: Frame, selector: string) =>
    f.evaluate<boolean>(`(() => { const el = document.querySelector('${selector}');
      return !!el && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0 })()`)

  it.skipIf(!found)(
    'hides the top bar and the contents in a frame with ?kb=1, and keeps the Share button',
    { timeout: 60_000 },
    async () => {
      const { page, frame } = await framed(prdUrl())
      expect(await frame.evaluate(`document.documentElement.hasAttribute('data-sk-embed')`)).toBe(
        true,
      )
      expect(await shown(frame, '.sk-top')).toBe(false)
      expect(await shown(frame, 'nav.toc')).toBe(false)
      expect(await shown(frame, 'main.sheet > header .sk-share-btn')).toBe(true)
      await page.close()
    },
  )

  it.skipIf(!found)(
    'shows On this page and the read bar in a frame with &onpage=1, and hides them with ?kb=1 alone',
    { timeout: 60_000 },
    async () => {
      const alone = await framed(prdUrl())
      expect(await shown(alone.frame, 'nav.sk-onpage')).toBe(false)
      expect(await shown(alone.frame, '.sk-readbar')).toBe(false)
      await alone.page.close()
      const { page, frame } = await framed(prdUrl('?kb=1&onpage=1'))
      expect(await shown(frame, 'nav.sk-onpage')).toBe(true)
      expect(await shown(frame, '.sk-readbar')).toBe(true)
      expect(await shown(frame, '.sk-top')).toBe(false)
      // The page fills the frame, and the column is on its right: the frame has no tree column.
      const box = await frame.evaluate<number[]>(`(() => {
        const s = document.querySelector('main.sheet').getBoundingClientRect()
        const r = document.querySelector('nav.sk-onpage').getBoundingClientRect()
        return [s.left, s.right, r.left, r.width, innerWidth]
      })()`)
      const [left, right, navLeft, navWidth, width] = box as [
        number,
        number,
        number,
        number,
        number,
      ]
      expect(left).toBeLessThan(5)
      expect(navLeft).toBeGreaterThanOrEqual(right - 1)
      expect(navWidth).toBeLessThan(260)
      expect(right - left).toBeGreaterThan(width - 300)
      await page.close()
    },
  )

  it.skipIf(!found)(
    'stays a page alone with no frame, or in a frame with no ?kb=1',
    { timeout: 60_000 },
    async () => {
      const page = await browser!.newPage({ viewport: { width: 1200, height: 800 } })
      await page.goto(prdUrl())
      expect(await page.evaluate(`document.documentElement.hasAttribute('data-sk-embed')`)).toBe(
        false,
      )
      expect(await shown(page, '.sk-top')).toBe(true)
      expect(await shown(page, 'nav.toc')).toBe(true)
      await page.goto(`${base}/viewer.html`)
      await page.evaluate(`document.getElementById('f').src = ${JSON.stringify(prdUrl(''))}`)
      await page.waitForFunction(
        `document.getElementById('f').contentDocument?.querySelector('.sk-top')`,
      )
      const frame = page.frames().find(f => f.url().includes(PRD))!
      expect(await frame.evaluate(`document.documentElement.hasAttribute('data-sk-embed')`)).toBe(
        false,
      )
      expect(await got(page)).toEqual([])
      await page.close()
    },
  )

  it.skipIf(!found)(
    'takes the theme of the address before the body, over a stored theme',
    { timeout: 60_000 },
    async () => {
      const { page, frame } = await framed(
        prdUrl('?kb=1&theme=dark'),
        `try { localStorage.setItem('skillsaw-theme', 'light') } catch (e) {}`,
      )
      expect(await frame.evaluate('window.__baseAtBody')).toBe(false)
      expect(await frame.evaluate('window.__embedAtBody')).toBe(true)
      expect(await frame.evaluate('window.__themeAtBody')).toBe('dark')
      expect(await frame.evaluate('document.documentElement.dataset.theme')).toBe('dark')
      await page.close()
    },
  )

  it.skipIf(!found)(
    'sends ready with the path, the part, the title and the sections',
    { timeout: 60_000 },
    async () => {
      const { page } = await framed(prdUrl('?kb=1', '#goals'))
      const ready = (await last(page, 'ready'))!
      expect(ready).toMatchObject({ skillsawKb: 1, path: `/${PRD}/index.html`, part: 'goals' })
      expect(ready.title).toMatch(/Hold PRD/)
      const sections = ready.sections as { id: string; text: string }[]
      expect(sections[0]).toEqual({ id: 'summary', text: 'Summary' })
      expect(sections.map(s => s.id)).toContain('goals')
      await page.close()
    },
  )

  it.skipIf(!found)(
    'sends nav for a link to another page, open for another site, and nav with the part for a hash',
    { timeout: 60_000 },
    async () => {
      const { page, frame } = await framed(prdUrl())
      await frame.evaluate(`(() => {
        const add = (id, href) => { const a = document.createElement('a'); a.id = id; a.href = href;
          a.textContent = id; document.querySelector('main.sheet > header').append(a) };
        add('to-adr', '../../adr/0001-store/index.html#decision');
        add('to-site', 'https://example.com/a');
      })()`)
      await frame.click('#to-adr')
      await page.waitForFunction(`window.__got.some((m) => m.type === 'nav')`)
      expect(await last(page, 'nav')).toEqual({
        skillsawKb: 1,
        type: 'nav',
        path: `/${ADR}/index.html`,
        part: 'decision',
      })
      await frame.click('#to-site')
      await page.waitForFunction(`window.__got.some((m) => m.type === 'open')`)
      expect(await last(page, 'open')).toEqual({
        skillsawKb: 1,
        type: 'open',
        href: 'https://example.com/a',
      })
      // The frame stays on the page: the viewer swaps the page or opens the tab.
      expect(frame.url()).toBe(prdUrl())
      // A # link of a section changes the hash of the frame: the viewer puts the part in its hash.
      await frame.click('#goals > h2 .sk-part-link')
      await page.waitForFunction(`window.__got.some((m) => m.type === 'nav' && m.part === 'goals')`)
      expect(await last(page, 'nav')).toEqual({
        skillsawKb: 1,
        type: 'nav',
        path: `/${PRD}/index.html`,
        part: 'goals',
      })
      await page.close()
    },
  )

  it.skipIf(!found)('sends at with the section in view', { timeout: 60_000 }, async () => {
    const { page, frame } = await framed(prdUrl())
    await frame.evaluate(`document.getElementById('users').scrollIntoView({ block: 'start' })`)
    await page.waitForFunction(`window.__got.some((m) => m.type === 'at' && m.id === 'users')`)
    await page.close()
  })

  it.skipIf(!found)(
    'takes the theme, go and share from the viewer',
    { timeout: 60_000 },
    async () => {
      const { page, frame } = await framed(prdUrl('?kb=1&theme=dark'))
      await page.evaluate(`send({ theme: 'light' })`)
      await frame.waitForFunction(`document.documentElement.dataset.theme === 'light'`)
      await page.evaluate(`send({ theme: '' })`)
      await frame.waitForFunction(`!('theme' in document.documentElement.dataset)`)
      await page.evaluate(`send({ go: 'users' })`)
      await frame.waitForFunction(
        `Math.abs(document.getElementById('users').getBoundingClientRect().top) < 4`,
      )
      await page.evaluate(`send({ share: { title: 'Hold PRD', links: [
      { kind: 'team', url: 'https://claude.ai/artifact/0f0e#prd-2026-11-03-hold' }] } })`)
      await frame.click('.sk-share-btn')
      expect(
        await frame.evaluate(
          `[...document.querySelectorAll('.sk-share-row input')].map((i) => i.value)`,
        ),
      ).toEqual(['https://claude.ai/artifact/0f0e#prd-2026-11-03-hold'])
      await page.close()
    },
  )

  it.skipIf(!found)(
    'opens the fold after the h2 of a section, and each fold around a part, on go',
    { timeout: 60_000 },
    async () => {
      const { page, frame } = await framed(prdUrl())
      await frame.evaluate(`(() => {
        document.querySelector('#users > h2').insertAdjacentHTML('afterend',
          '<details id="users-fold"><summary>4 scenarios</summary><p>Text</p></details>')
        document.querySelector('#goals > h2').insertAdjacentHTML('afterend',
          '<details id="outer"><summary>More</summary><details id="inner"><summary>Detail</summary><p id="deep">Deep</p></details></details>')
      })()`)
      await page.evaluate(`send({ go: 'users' })`)
      await frame.waitForFunction(`document.getElementById('users-fold').open`)
      await page.evaluate(`send({ go: 'deep' })`)
      await frame.waitForFunction(
        `document.getElementById('outer').open && document.getElementById('inner').open`,
      )
      await page.close()
    },
  )

  it.skipIf(!found)(
    'opens the Markdown view for the viewer, and sends Download .md to the viewer',
    { timeout: 60_000 },
    async () => {
      const { page, frame } = await framed(prdUrl())
      await page.evaluate(`send({ markdown: true })`)
      await page.waitForFunction(`window.__got.some((m) => m.type === 'md')`)
      expect(await last(page, 'md')).toEqual({ skillsawKb: 1, type: 'md', open: true })
      expect(await shown(frame, '#skillsaw-markdown')).toBe(true)
      expect(await shown(frame, '[data-act="save"]')).toBe(true)
      await frame.click('[data-act="save"]')
      // postMessage is async: the click can return before the viewer gets the message.
      await page.waitForFunction(`window.__got.some((m) => m.type === 'save')`)
      const save = (await last(page, 'save'))!
      expect(save.filename).toBe('2026-11-03-hold.md')
      expect(save.data).toBe(
        await frame.evaluate(`document.querySelector('#skillsaw-markdown code').textContent`),
      )
      await page.evaluate(`send({ said: 'Saved.' })`)
      await frame.waitForFunction(`document.querySelector('.md-said').textContent !== ''`)
      expect(await frame.evaluate(`document.querySelector('.md-said').textContent`)).toBe('Saved.')
      await page.evaluate(`send({ markdown: true })`)
      await page.waitForFunction(`window.__got.filter((m) => m.type === 'md').length === 2`)
      expect(await last(page, 'md')).toMatchObject({ open: false })
      await page.close()
    },
  )

  it.skipIf(!found)(
    'ignores a message from a window that is not its parent, and data of a wrong form',
    { timeout: 60_000 },
    async () => {
      const { page, frame } = await framed(prdUrl('?kb=1&theme=dark'))
      // From the page itself, and from the other frame of the viewer.
      await frame.evaluate(`window.postMessage({ skillsawKb: 1, theme: 'light' }, '*')`)
      await page.evaluate(`document.getElementById('other').contentWindow.eval(
        "parent.document.getElementById('f').contentWindow.postMessage({ skillsawKb: 1, theme: 'light' }, '*')")`)
      // From the parent, with a theme that does not exist and a part that is not a string.
      await page.evaluate(`send({ theme: 'red', go: { id: 'users' } })`)
      await page.evaluate(`send({ theme: 'dark' })`)
      await frame.waitForFunction(`document.documentElement.dataset.theme === 'dark'`)
      expect(await frame.evaluate('scrollY')).toBe(0)
      await page.close()
    },
  )

  it.skipIf(!found)(
    'shows each page type in a frame with ?kb=1, with no top bar, and sends ready',
    { timeout: 180_000 },
    async () => {
      const pages = await pageTypes()
      const dir = mkdtempSync(join(tmpdir(), 'skillsaw-embed-viewer-'))
      writeFileSync(join(dir, 'viewer.html'), VIEWER)
      for (const [name, [file]] of Object.entries(pages)) {
        const page = await browser!.newPage({ viewport: { width: 1200, height: 800 } })
        await page.goto(pathToFileURL(join(dir, 'viewer.html')).href)
        await page.evaluate(
          `document.getElementById('f').src = ${JSON.stringify(`${pathToFileURL(file).href}?kb=1`)}`,
        )
        await page.waitForFunction(`window.__got.some((m) => m.type === 'ready')`)
        const frame = page.frames().find(f => f.url().includes('kb=1'))!
        expect(await shown(frame, '.sk-top'), name).toBe(false)
        expect(await shown(frame, 'main.sheet'), name).toBe(true)
        expect((await last(page, 'ready'))!.path, name).toBe(
          new URL(pathToFileURL(file).href).pathname,
        )
        await page.close()
      }
    },
  )
})
