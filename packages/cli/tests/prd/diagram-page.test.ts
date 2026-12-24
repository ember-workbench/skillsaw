import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assetDir } from '../../src/core/paths'
import { inlineJs, inlineJson } from '../../src/core/runtime'

// The diagrams of a PRD in a real browser, with the real Mermaid: prd.js finds the elements in its SVG.
const asset = (name: string) => readFileSync(assetDir('prd', name), 'utf8')
const mermaid = join(
  dirname(createRequire(import.meta.url).resolve('mermaid/package.json')),
  'dist/mermaid.min.js',
)

type Source = string | { current?: string; proposed?: string }
/** One figure with its sources and the explanations of its elements. */
function figure(id: string, source: Source, details: object = {}, attrs = '') {
  const all = typeof source === 'string' ? { '': source } : source
  const scripts = Object.entries(all).map(
    ([state, code]) =>
      `<script type="text/x-mermaid"${state && ` data-state="${state}"`}>\n${code}\n</script>`,
  )
  return `<figure class="uml" id="${id}" data-title="T ${id}"${attrs}>${scripts.join('')}<script type="application/json" class="uml-details">${inlineJson(details)}</script></figure>`
}

describe('the diagrams of a PRD in a browser', { timeout: 60_000 }, () => {
  let browser: Browser
  beforeAll(async () => {
    browser = await chromium.launch()
  }, 60_000)
  afterAll(() => browser?.close(), 60_000)

  async function open(body: string, script = pathToFileURL(mermaid).href) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 } })
    const path = join(mkdtempSync(join(tmpdir(), 'skillsaw-prd-')), 'index.html')
    writeFileSync(
      path,
      `<!doctype html><meta charset="utf-8"><style>:root{--ink:#111;--ok:#0a0;--ok-bg:#efe;--warn:#a60;--warn-bg:#ffe;--bad:#a00;--bad-bg:#fee;--font-sans:sans-serif}${asset('prd.css')}</style>
<body><main class="sheet">${body}</main><script src="${script}"></script><script>${inlineJs(asset('prd.js'))}</script></body>`,
    )
    await page.goto(pathToFileURL(path).href)
    return page
  }
  /** Waits until each figure has its legend, which prd.js draws last. */
  const drawn = (page: Page) =>
    page.waitForFunction(
      `document.fonts.ready.then(() => [...document.querySelectorAll('figure.uml')].every(f => f.querySelector('.uml-legend em, .uml-error')))`,
    )
  const show = async (body: string) => {
    const page = await open(body)
    await drawn(page)
    await page.waitForTimeout(150)
    return page
  }
  const texts = (page: Page, selector: string) => page.locator(selector).allTextContents()
  const keys = (page: Page, selector = '') =>
    page.evaluate<string[]>(
      `[...new Set([...document.querySelectorAll('${selector} [data-uml-key]')].map(e => e.dataset.umlKey))].sort()`,
    )

  describe('the fixes', () => {
    it('does not read the front matter of a diagram as a class', async () => {
      const now =
        '---\ntitle: One\nconfig:\n  look: classic\n---\nclassDiagram\n  class Upload {\n    +int id\n  }'
      const next = now
        .replace('title: One', 'title: Two')
        .replace('+int id', '+int id\n    +int size')
      const page = await show(
        figure('c', { current: now, proposed: next }, {}, ' data-default="proposed"'),
      )
      expect(await texts(page, '.uml-legend > span:not(.linked, .missing)')).toEqual(['Changed'])
      const source = asset('prd.js')
      const pure = /\/\/ skillsaw:pure\n([\s\S]*?)\/\/ \/skillsaw:pure/.exec(source)![1]!
      const diff = new Function('a', 'b', `${pure}\nreturn diagramDiff('classDiagram', a, b)`)
      expect(diff(now, next)).toEqual({ added: [], changed: ['Upload'], removed: [] })
      expect(diff(now, now.replace('One', 'Two'))).toEqual({ added: [], changed: [], removed: [] })
    })

    it('lists the items of a team whose name has two spaces', async () => {
      const page = await show(
        '<article class="work" id="WI-1" data-team="Core:  API" data-estimate="2"><h3>One</h3></article><figure class="work-graph" id="w"></figure>',
      )
      expect(await keys(page)).toEqual(['Core - API', 'WI-1'])
      await page.click('text.sectionTitle')
      expect(await texts(page, '.uml-panel p')).toEqual(['WI-1 One'])
    })

    it('does not drag after the button is up outside the diagram', async () => {
      const page = await show(figure('f', 'flowchart LR\n  A --> B'))
      const at = (await page.locator('.uml-view').boundingBox())!
      const transform = () =>
        page.evaluate(`document.querySelector('.uml-view svg').style.transform`)
      const before = await transform()
      await page.mouse.move(at.x + 20, at.y + 1)
      await page.mouse.down()
      await page.mouse.move(at.x + 20, at.y - 30)
      await page.mouse.up()
      await page.mouse.move(at.x + 60, at.y + 40)
      expect(await transform()).toBe(before)
    })
  })
})
