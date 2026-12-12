import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assetDir } from '../../src/core/paths'
import { resolvePlaywright } from '../../src/walkthrough/playwright'

// The release stepper of a one-pager (one-pager.js) in a real browser.
const found = resolvePlaywright(process.cwd())
const reason = found ? '' : ' (SKIPPED: cannot resolve `playwright`)'

interface Page {
  setContent(html: string): Promise<void>
  click(selector: string): Promise<void>
  evaluate(script: string): Promise<unknown>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const STEP = (title: string) =>
  `<li data-state="planned"><div class="node"><span class="dot">⏳</span><b>${title}</b></div>` +
  `<div class="parts"><span data-part="ships">The table.</span><span data-part="rollback">Revert.</span></div></li>`

describe(`the release stepper of a one-pager in a browser${reason}`, () => {
  let browser: Browser | undefined
  beforeAll(async () => {
    if (!found) return
    const mod = (await import(pathToFileURL(found).href)) as {
      chromium?: { launch(): Promise<Browser> }
      default?: { chromium: { launch(): Promise<Browser> } }
    }
    browser = await (mod.chromium ?? mod.default!.chromium).launch()
  }, 60_000)
  afterAll(() => browser?.close(), 60_000)

  it.skipIf(!found)(
    'shows the title of a step as text, so an escaped tag in it stays text',
    { timeout: 60_000 },
    async () => {
      const page = await browser!.newPage()
      const js = readFileSync(assetDir('one-pager', 'one-pager.js'), 'utf8')
      await page.setContent(
        `<main class="sheet"><section id="release"><h2>Release</h2>` +
          `<ol class="steps stepper">${STEP('A &lt;img src=x onerror="window.__hit=1"&gt; step')}${STEP('Two')}</ol>` +
          `<div class="step-detail"></div></section></main><script>${js}</script>`,
      )
      await page.click('ol.stepper > li:first-child')
      expect(await page.evaluate(`document.querySelector('.step-detail h3').textContent`)).toBe(
        '⏳ A <img src=x onerror="window.__hit=1"> step',
      )
      expect(await page.evaluate(`document.querySelectorAll('.step-detail img').length`)).toBe(0)
      expect(await page.evaluate(`document.querySelector('.step-detail dd').textContent`)).toBe(
        'The table.',
      )
    },
  )
})
