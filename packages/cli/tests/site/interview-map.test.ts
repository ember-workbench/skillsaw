import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// The interview map of the landing page (scripts/site-interview-map.mjs and site.js), in a real
// browser: the keyboard, reduced motion, a phone, and a page with no script.
const HOME = pathToFileURL(
  join(dirname(fileURLToPath(import.meta.url)), '../../../../site/index.html'),
).href

let browser: Browser
beforeAll(async () => {
  browser = await chromium.launch()
}, 60_000)
afterAll(() => browser?.close(), 60_000)

/** Opens the landing page from file://, runs `fn`, and closes the page. */
async function withPage(options: BrowserContextOptions, fn: (page: Page) => Promise<void>) {
  const page = await browser.newPage(options)
  await page.route(/^https?:/, route => route.abort())
  await page.goto(HOME)
  await fn(page)
  await page.close()
}

const shownRuns = (page: Page) =>
  page.locator('.imap-run').evaluateAll(els => els.filter(e => e.checkVisibility()).map(e => e.id))
const litChips = (page: Page) => page.locator('.imap-chip.is-on:visible').allTextContents()

describe('the interview map', () => {
  it('starts with one run, and a click shows a different run', () =>
    withPage({}, async page => {
      expect(await shownRuns(page)).toEqual(['imap-prd'])
      await page.click('.imap [data-run="walkthrough"]')
      expect(await shownRuns(page)).toEqual(['imap-walkthrough'])
      expect(await page.locator('.imap [aria-pressed="true"]').allTextContents()).toEqual([
        'walkthrough',
      ])
      expect(await litChips(page)).toEqual([
        'You, the owner',
        'The tester, as a reader',
        'Code and git',
        'Docs and plan files',
        'Earlier interviews',
        'Walkthrough page',
      ])
    }))

  it('works with the keyboard: Tab goes to the next skill, Enter and Space select it', () =>
    withPage({}, async page => {
      await page.focus('.imap [data-run="prd"]')
      await page.keyboard.press('Tab')
      expect(await shownRuns(page)).toEqual(['imap-prd'])
      await page.keyboard.press('Enter')
      expect(await shownRuns(page)).toEqual(['imap-adr'])
      await page.keyboard.press('Tab')
      await page.keyboard.press('Space')
      expect(await shownRuns(page)).toEqual(['imap-design-review'])
      expect(await page.locator('.imap [role="status"]').textContent()).toBe(
        'design-review: 6 answers found, 1 question skipped, 2 questions asked.',
      )
    }))

  it('has motion only when the reader accepts it', async () => {
    const animation = (page: Page) =>
      page.locator('#imap-prd').evaluate(e => e.getAnimations().length)
    await withPage({ reducedMotion: 'reduce' }, async page => {
      await page.click('.imap [data-run="adr"]')
      await page.click('.imap [data-run="prd"]')
      expect(await animation(page)).toBe(0)
    })
    await withPage({ reducedMotion: 'no-preference' }, async page => {
      await page.click('.imap [data-run="adr"]')
      await page.click('.imap [data-run="prd"]')
      expect(await animation(page)).toBe(1)
    })
  })

  it('shows each run when the page has no script', () =>
    withPage({ javaScriptEnabled: false }, async page => {
      expect(await page.locator('.imap-run:visible').count()).toBe(9)
    }))

  for (const width of [320, 390, 768, 1280])
    it(`does not make the page scroll sideways at ${width} px, for each run`, () =>
      withPage({ viewport: { width, height: 844 } }, async page => {
        for (const button of await page.locator('.imap [data-run]:is(button)').all()) {
          await button.click()
          const over = await page.locator('.imap').evaluate(box =>
            [...box.querySelectorAll('*')]
              .filter(e => e.checkVisibility() && !e.closest('.sr-only'))
              .filter(e => e.getBoundingClientRect().right > box.getBoundingClientRect().right + 1)
              .map(e => e.className || e.tagName),
          )
          expect(over).toEqual([])
        }
      }))
})
