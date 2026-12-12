import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildPage, newPage } from '../../src/walkthrough/page'
import { resolvePlaywright } from '../../src/walkthrough/playwright'

// The real browser, as in tests/one-pager/ui-runtime.test.ts: the page runtime is DOM code.
const found = resolvePlaywright(process.cwd())
const reason = found ? '' : ' (SKIPPED: cannot resolve `playwright`)'

interface Page {
  goto(url: string): Promise<unknown>
  click(selector: string): Promise<void>
  evaluate(script: string): Promise<unknown>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
// Each `img` of the document that has no `src`. A browser shows such an image as a broken image.
const NO_SRC = `[...document.querySelectorAll('img')].filter(i => !i.getAttribute('src')).length`

describe(`walkthrough page runtime (walkthrough.js) in a browser${reason}`, () => {
  let browser: Browser | undefined
  let page: Page
  let url: string

  beforeAll(async () => {
    if (!found) return
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-wt-'))
    const dir = newPage(root, {
      slug: 'x',
      title: 'X',
      owner: 'J',
      date: '2026-01-01',
      audience: 'qa',
    })
    const steps = [{ id: 'open', title: 'Open', actions: [{ goto: '/' }], expected: 'A page.' }]
    writeFileSync(join(dir, 'steps.json'), JSON.stringify({ audience: 'qa', steps }))
    mkdirSync(join(dir, 'shots'))
    writeFileSync(join(dir, 'shots/01-open.png'), PNG)
    url = pathToFileURL(buildPage(root, dir)).href
    const mod = (await import(pathToFileURL(found).href)) as {
      chromium?: { launch(): Promise<Browser> }
      default?: { chromium: { launch(): Promise<Browser> } }
    }
    browser = await (mod.chromium ?? mod.default!.chromium).launch()
    page = await browser.newPage()
  }, 60_000)
  afterAll(() => browser?.close(), 60_000)

  it.skipIf(!found)(
    'has no image with no source, before and after the lightbox opens',
    { timeout: 60_000 },
    async () => {
      await page.goto(url)
      expect(await page.evaluate(NO_SRC)).toBe(0)
      await page.click('.wt-shot')
      expect(await page.evaluate(`document.querySelector('dialog.wt-lightbox').open`)).toBe(true)
      expect(
        await page.evaluate(`document.querySelector('dialog.wt-lightbox img').getAttribute('src')`),
      ).toMatch(/shots\/01-open\.png$/)
      expect(await page.evaluate(NO_SRC)).toBe(0)
    },
  )
})

describe(`walkthrough tour runtime (walkthrough.js) in a browser${reason}`, () => {
  let browser: Browser | undefined
  let page: TourPage
  let url: string

  interface TourPage extends Page {
    focus(selector: string): Promise<void>
    keyboard: { press(key: string): Promise<void> }
    emulateMedia(o: { media: 'print' | 'screen' }): Promise<void>
  }

  // The visible step of each flow panel, and the selected flow tab.
  const SHOWN = `[...document.querySelectorAll('.wt-tstep')].filter(s => s.offsetParent).map(s => s.id)`
  const FLOW = `document.querySelector('.tabs[data-group="flow"] [aria-selected="true"]').dataset.tab`

  beforeAll(async () => {
    if (!found) return
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-wt-'))
    const dir = newPage(root, {
      slug: 't',
      title: 'T',
      owner: 'J',
      date: '2026-01-01',
      audience: 'both',
    })
    const s = (id: string, flow: string) => ({
      id,
      title: `Title ${id}`,
      flow,
      expected: `Review ${id}.`,
      help: `Use ${id}.`,
    })
    const steps = [s('one', 'a'), s('two', 'a'), s('three', 'a'), s('four', 'b'), s('five', 'b')]
    const flows = [
      { id: 'a', title: 'Flow A' },
      { id: 'b', title: 'Flow B' },
    ]
    writeFileSync(join(dir, 'steps.json'), JSON.stringify({ audience: 'both', flows, steps }))
    mkdirSync(join(dir, 'shots'))
    steps.forEach((st, i) => writeFileSync(join(dir, `shots/0${i + 1}-${st.id}.png`), PNG))
    url = pathToFileURL(buildPage(root, dir)).href
    const mod = (await import(pathToFileURL(found).href)) as {
      chromium?: { launch(): Promise<Browser> }
      default?: { chromium: { launch(): Promise<Browser> } }
    }
    browser = await (mod.chromium ?? mod.default!.chromium).launch()
    page = (await browser.newPage()) as TourPage
  }, 60_000)
  afterAll(() => browser?.close(), 60_000)

  it.skipIf(!found)(
    'shows one step at a time; Back, Next and the arrow keys move it',
    { timeout: 60_000 },
    async () => {
      await page.goto(url)
      expect(await page.evaluate(SHOWN)).toEqual(['one'])
      expect(await page.evaluate(`document.querySelector('[data-wt="back"]').disabled`)).toBe(true)
      await page.click('.wt-flow:not([hidden]) [data-wt="next"]')
      expect(await page.evaluate(SHOWN)).toEqual(['two'])
      await page.focus('.wt-flow:not([hidden]) .wt-stage')
      await page.keyboard.press('ArrowRight')
      expect(await page.evaluate(SHOWN)).toEqual(['three'])
      expect(
        await page.evaluate(
          `document.querySelector('.wt-flow:not([hidden]) [data-wt="next"]').disabled`,
        ),
      ).toBe(true)
      await page.keyboard.press('ArrowLeft')
      await page.click('.wt-flow:not([hidden]) [data-wt="back"]')
      expect(await page.evaluate(SHOWN)).toEqual(['one'])
      // The steps hide with a class, never with the hidden attribute.
      expect(await page.evaluate(`document.querySelectorAll('.wt-tstep[hidden]').length`)).toBe(0)
    },
  )

  it.skipIf(!found)('shows the step and its flow of a hash', { timeout: 60_000 }, async () => {
    await page.goto(url + '#five')
    expect(await page.evaluate(FLOW)).toBe('b')
    expect(await page.evaluate(SHOWN)).toEqual(['five'])
    await page.evaluate(`location.hash = 'two'`)
    expect(await page.evaluate(FLOW)).toBe('a')
    expect(await page.evaluate(SHOWN)).toEqual(['two'])
  })

  it.skipIf(!found)(
    'changes the step text with the audience switch',
    { timeout: 60_000 },
    async () => {
      await page.goto(url)
      const say = `[...document.querySelectorAll('#one .wt-say')].filter(p => p.offsetParent).map(p => p.textContent.trim())`
      expect(await page.evaluate(say)).toEqual([expect.stringContaining('Review one.')])
      await page.click('button[data-aud="users"]')
      expect(await page.evaluate(say)).toEqual([expect.stringContaining('Use one.')])
    },
  )

  it.skipIf(!found)(
    'keeps every step in the Markdown and in print',
    { timeout: 60_000 },
    async () => {
      await page.goto(url)
      await page.click('.md-toggle')
      const md = (await page.evaluate(
        `document.querySelector('.md-text code').textContent`,
      )) as string
      for (const id of ['one', 'two', 'three', 'four', 'five']) expect(md).toContain(`Title ${id}`)
      await page.emulateMedia({ media: 'print' })
      expect(await page.evaluate(SHOWN)).toEqual(['one', 'two', 'three', 'four', 'five'])
      await page.emulateMedia({ media: 'screen' })
    },
  )
})
