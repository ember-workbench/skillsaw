import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { resolvePlaywright } from '../../src/walkthrough/playwright'

// The Share button and the link buttons of share.js in a real browser.
const found = resolvePlaywright(process.cwd())
const reason = found ? '' : ' (SKIPPED: cannot resolve `playwright`)'

interface Page {
  goto(url: string): Promise<unknown>
  click(selector: string): Promise<void>
  focus(selector: string): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  evaluate(script: string): Promise<unknown>
  addInitScript(script: string): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const PRD = 'docs/prd/2026-11-03-hold'
const TEAM = 'https://claude.ai/artifact/0f0e0d0c'
const io = (root: string): IO => ({ cwd: root, out: () => {}, err: () => {} })

/** A clipboard that keeps the text in window.__copied, or refuses each write. */
const clipboard = (works: boolean) => `
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    writeText: (t) => ${works} ? (window.__copied = t, Promise.resolve()) : Promise.reject(new Error('denied')),
  } })`

describe(`the Share button of a page in a browser${reason}`, () => {
  let browser: Browser | undefined
  let root: string
  let server: Server
  let base: string

  beforeAll(async () => {
    if (!found) return
    root = mkdtempSync(join(tmpdir(), 'skillsaw-share-'))
    // A local server of the repo, at the address of tracker.pagesUrl.
    server = createServer((req, res) => {
      const path = normalize(join(root, decodeURIComponent((req.url ?? '/').split(/[?#]/)[0]!)))
      if (!path.startsWith(root) || !existsSync(path) || statSync(path).isDirectory()) {
        res.statusCode = 404
        return res.end()
      }
      res.setHeader(
        'content-type',
        path.endsWith('.html') ? 'text/html' : 'application/octet-stream',
      )
      res.end(readFileSync(path))
    })
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({ livery: { name: 'Acme' }, tracker: { pagesUrl: base } }),
    )
    const run = (...argv: string[]) => main(argv, io(root))
    await run('prd', 'new', 'hold', '--title', 'Hold PRD', '--owner', 'Ann', '--date', '2026-11-03')
    await run('prd', 'build', `${PRD}/index.html`)
    const mod = (await import(pathToFileURL(found).href)) as {
      chromium?: { launch(): Promise<Browser> }
      default?: { chromium: { launch(): Promise<Browser> } }
    }
    browser = await (mod.chromium ?? mod.default!.chromium).launch()
  }, 60_000)
  afterAll(async () => {
    await browser?.close()
    server?.close()
  }, 60_000)

  const open = async (url: string, works = true, init = '') => {
    const page = await browser!.newPage()
    await page.addInitScript(clipboard(works) + init)
    await page.goto(url)
    return page
  }
  const publicUrl = () => `${base}/docs/prd/2026-11-03-hold/index.html`
  // The links that the knowledge base viewer gives a page: the team link and the public link.
  const both = (page: Page) =>
    page.evaluate(`window.SkillsawShare.render({ key: 'prd/2026-11-03-hold', title: 'Hold PRD',
      publicBase: '${base}', links: [{ kind: 'team', url: '${TEAM}#prd-2026-11-03-hold' },
      { kind: 'public', url: '${publicUrl()}' }] })`)
  const file = (path: string) => pathToFileURL(join(root, path)).href
  const say = (page: Page) => page.evaluate(`document.querySelector('.sk-share-said').textContent`)

  it.skipIf(!found)(
    'puts one Share button in the header of the page',
    { timeout: 60_000 },
    async () => {
      const page = await open(file(`${PRD}/index.html`))
      expect(await page.evaluate(`document.querySelectorAll('.sk-share-btn').length`)).toBe(1)
      expect(
        await page.evaluate(`!!document.querySelector('main.sheet > header .sk-share-btn')`),
      ).toBe(true)
      expect(await page.evaluate(`document.querySelector('.sk-share-panel').hidden`)).toBe(true)
    },
  )

  it.skipIf(!found)(
    'shows the team link first away from the public site, and copies each link',
    { timeout: 60_000 },
    async () => {
      const page = await open(file(`${PRD}/index.html`))
      await both(page)
      await page.click('.sk-share-btn')
      expect(
        await page.evaluate(
          `document.querySelector('.sk-share-btn').getAttribute('aria-expanded')`,
        ),
      ).toBe('true')
      expect(
        await page.evaluate(
          `[...document.querySelectorAll('.sk-share-row input')].map(i => i.value)`,
        ),
      ).toEqual([`${TEAM}#prd-2026-11-03-hold`, publicUrl()])
      await page.click('.sk-share-panel [data-copy="0"]')
      expect(await page.evaluate(`window.__copied`)).toBe(`${TEAM}#prd-2026-11-03-hold`)
      expect(await say(page)).toBe('Team link copied.')
      await page.click('.sk-share-panel .sk-share-md')
      expect(await page.evaluate(`window.__copied`)).toBe(`[Hold PRD](${TEAM}#prd-2026-11-03-hold)`)
    },
  )

  it.skipIf(!found)(
    'shows the public link first on the public site',
    { timeout: 60_000 },
    async () => {
      const page = await open(`${base}/${PRD}/index.html`)
      await both(page)
      await page.click('.sk-share-btn')
      expect(
        await page.evaluate(
          `[...document.querySelectorAll('.sk-share-panel .sk-share-label')].map(l => l.textContent)`,
        ),
      ).toEqual(['Public link · 127.0.0.1', 'Team link · claude.ai'])
    },
  )

  it.skipIf(!found)(
    'keeps navigation links on supported protocols in a generated page',
    async () => {
      const source = readFileSync(join(root, PRD, 'index.html'), 'utf8')
      const nav = {
        kb: 'data:text/plain,overview',
        groups: [
          {
            title: 'Plans',
            projects: [
              {
                title: 'Plan',
                href: '../index.html',
                docs: [
                  {
                    key: 'note/first',
                    title: 'First note',
                    label: 'Note',
                    href: 'data:text/plain,note',
                  },
                  {
                    key: 'note/second',
                    title: 'Second note',
                    label: 'Note',
                    href: 'https://example.com/note',
                  },
                ],
              },
            ],
          },
        ],
      }
      const html = source.replace(
        /(<script[^>]*class="sk-nav">)[\s\S]*?<\/script>/,
        (_, tag) => `${tag}${JSON.stringify(nav)}</script>`,
      )
      expect(html).not.toBe(source)
      writeFileSync(join(root, PRD, 'navigation.html'), html)
      const page = await open(file(`${PRD}/navigation.html`))
      expect(
        await page.evaluate(`document.querySelector('.sk-wordmark').getAttribute('href')`),
      ).toBeNull()
      expect(
        await page.evaluate(`[...document.querySelectorAll('nav .sk-project-link, nav .sk-doc a')]
      .slice(0, 3).map(a => a.getAttribute('href'))`),
      ).toEqual(['../index.html', null, 'https://example.com/note'])
    },
  )

  it.skipIf(!found)(
    'opens a document from its index and returns to the knowledge base',
    async () => {
      const page = await open(file('docs/prd/index.html'))
      await page.click('#rows a[href="2026-11-03-hold/index.html"]')
      expect(await page.evaluate(`location.href`)).toBe(file(`${PRD}/index.html`))
      expect(await page.evaluate(`document.querySelector('main h1').textContent`)).toBe('Hold PRD')
      await page.click('.sk-wordmark')
      expect(await page.evaluate(`location.href`)).toBe(`${base}/docs/index.html`)
    },
  )

  it.skipIf(!found)('preserves backslashes and brackets in a copied Markdown link', async () => {
    const page = await open(file(`${PRD}/index.html`))
    await page.evaluate(
      `window.SkillsawShare.render(${JSON.stringify({
        title: 'Shelf \\[north]',
        links: [{ kind: 'team', url: TEAM }],
      })})`,
    )
    await page.click('.sk-share-btn')
    await page.click('.sk-share-panel .sk-share-md')
    expect(await page.evaluate(`window.__copied`)).toBe(String.raw`[Shelf \\\[north\]](${TEAM})`)
  })

  it.skipIf(!found)(
    'selects the link in its field when the browser refuses the clipboard',
    { timeout: 60_000 },
    async () => {
      const page = await open(file(`${PRD}/index.html`), false)
      await page.click('.sk-share-btn')
      await page.click('.sk-share-panel [data-copy="0"]')
      expect(
        await page.evaluate(
          `(() => { const i = document.activeElement; return i.localName === 'input' && i.selectionStart === 0 && i.selectionEnd === i.value.length })()`,
        ),
      ).toBe(true)
      expect(await say(page)).toMatch(/Ctrl\+C/)
    },
  )

  it.skipIf(!found)(
    'opens with the keyboard, and Escape puts the focus back on the button',
    { timeout: 60_000 },
    async () => {
      const page = await open(file(`${PRD}/index.html`))
      await page.focus('.sk-share-btn')
      await page.keyboard.press('Enter')
      expect(await page.evaluate(`document.activeElement.dataset.copy`)).toBe('0')
      await page.keyboard.press('Escape')
      expect(await page.evaluate(`document.querySelector('.sk-share-panel').hidden`)).toBe(true)
      expect(await page.evaluate(`document.activeElement.classList.contains('sk-share-btn')`)).toBe(
        true,
      )
    },
  )

  it.skipIf(!found)(
    'adds a link button to each section and card, and keeps the heading text',
    { timeout: 60_000 },
    async () => {
      const page = await open(file(`${PRD}/index.html`))
      expect(await page.evaluate(`document.querySelector('#summary > h2').textContent`)).toBe(
        'Summary',
      )
      expect(await page.evaluate(`!!document.querySelector('#summary > h2 .sk-part-link')`)).toBe(
        true,
      )
      expect(await page.evaluate(`!!document.querySelector('#FR-1 > h3 .sk-part-link')`)).toBe(true)
      await page.click('#FR-1 > h3 .sk-part-link')
      expect(await page.evaluate(`window.__copied`)).toBe(`${publicUrl()}#FR-1`)
      expect(await page.evaluate(`location.hash`)).toBe('#FR-1')
      expect(await page.evaluate(`document.querySelector('.sk-toast').textContent`)).toContain(
        'copied',
      )
      await both(page)
      await page.click('#summary > h2 .sk-part-link')
      expect(await page.evaluate(`window.__copied`)).toBe(`${TEAM}#prd-2026-11-03-hold--summary`)
    },
  )

  it.skipIf(!found)(
    'leaves the share controls out of the Markdown',
    { timeout: 60_000 },
    async () => {
      const page = await open(file(`${PRD}/index.html`))
      await page.click('.md-toggle')
      const md = (await page.evaluate(
        `document.querySelector('#skillsaw-markdown code').textContent`,
      )) as string
      expect(md).toContain('## Summary')
      expect(md).not.toMatch(/Share|Team link|Copy the link/)
    },
  )

  it.skipIf(!found)(
    'puts the Share button in the top bar of the knowledge base and of a kind index',
    { timeout: 60_000 },
    async () => {
      for (const path of ['docs/index.html', 'docs/prd/index.html']) {
        const page = await open(file(path))
        expect(await page.evaluate(`document.querySelectorAll('.sk-share-btn').length`)).toBe(1)
        expect(
          await page.evaluate(`!!document.querySelector('.sk-top .sk-tools .sk-share-btn')`),
        ).toBe(true)
      }
    },
  )

  it.skipIf(!found)(
    'points to Copy link of the claude.ai menu in the claude.ai viewer',
    { timeout: 60_000 },
    async () => {
      const page = await open(
        file(`${PRD}/index.html`),
        true,
        ';window.claude = { use: () => Promise.resolve(null) }',
      )
      await page.click('.sk-share-btn')
      expect(await page.evaluate(`document.querySelector('.sk-share-claude').textContent`)).toMatch(
        /Copy link in the claude.ai menu/,
      )
      await both(page)
      expect(await page.evaluate(`!!document.querySelector('.sk-share-claude')`)).toBe(false)
    },
  )

  it.skipIf(!found)(
    'says how to get a link when a page has none',
    { timeout: 60_000 },
    async () => {
      const page = await open(file(`${PRD}/index.html`))
      await page.evaluate(`(() => {
      const s = document.querySelector('script.sk-share'); const d = JSON.parse(s.textContent); d.links = []
      window.SkillsawShare.render(d)
    })()`)
      await page.click('.sk-share-btn')
      expect(await page.evaluate(`document.querySelector('.sk-share-none').textContent`)).toMatch(
        /no link yet/,
      )
      expect(await page.evaluate(`document.querySelector('.sk-share-md').hidden`)).toBe(true)
    },
  )
})
