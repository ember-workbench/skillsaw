import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { measure } from '../../src/quality/measure'
import { writeReport } from '../../src/quality/report'
import { resolvePlaywright } from '../../src/walkthrough/playwright'
import { launch } from '../share/helpers'
import { fakeRun, pyRepo } from './helpers'

// The real browser: the folds, the finding rows and the hover cards of the report are DOM code.
const found = resolvePlaywright(process.cwd())
const reason = found ? '' : ' (SKIPPED: cannot resolve `playwright`)'

interface Page {
  goto(url: string): Promise<unknown>
  click(selector: string): Promise<void>
  hover(selector: string): Promise<void>
  focus(selector: string): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  evaluate<T>(script: string): Promise<T>
  setViewportSize(size: { width: number; height: number }): Promise<void>
}
interface Browser {
  newPage(options?: object): Promise<Page>
  close(): Promise<void>
}

const OPEN = `document.querySelectorAll('main.sheet details[open]').length`
const CARD = `(() => { const c = document.getElementById('sk-tip'); return c && !c.hidden ? c.innerText : '' })()`
const box = (selector: string) =>
  `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom } })()`
const CC = '#q-matrix th.row[data-tip="tip-CQ-CC"]'

describe(`quality report runtime (report.js and the hover card of base.js) in a browser${reason}`, () => {
  let browser: Browser | undefined
  let page: Page

  beforeAll(async () => {
    if (!found) return
    const root = pyRepo()
    const m = measure(root, { base: 'main', run: fakeRun(root) })
    const file = join(root, 'review.json')
    writeFileSync(
      file,
      JSON.stringify({
        owner: 'A',
        findings: [
          {
            id: 'CQ-CC',
            level: 'Nit',
            file: 'sample.py',
            line: 8,
            evidence: 'Five arms.',
            fix: 'Extract.',
          },
        ],
        commands: [],
        interview: [],
      }),
    )
    const { readFindings } = await import('../../src/quality/report')
    const r = writeReport(root, m, readFindings(file), {
      now: new Date('2026-12-02T10:00:00Z'),
      owner: 'Dev',
    })
    expect(readFileSync(r.path, 'utf8')).toContain('sk-tips')
    browser = await launch<Browser>(found)
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(pathToFileURL(r.path).href)
  }, 60_000)
  afterAll(() => browser?.close(), 60_000)

  it.skipIf(!found)('opens with each fold closed, also in Compact', async () => {
    expect(await page.evaluate(OPEN)).toBe(0)
    await page.click('.sk-modes [data-attr="density"] button[data-v="compact"]')
    expect(await page.evaluate(OPEN)).toBe(0)
    await page.click('.sk-modes [data-attr="density"] button[data-v="airy"]')
  })

  it.skipIf(!found)('shows the card of a metric on the right of its row on hover', async () => {
    await page.hover(CC)
    const text = await page.evaluate<string>(CARD)
    expect(text).toContain('Cyclomatic complexity')
    expect(text).toContain('lizard')
    const row = await page.evaluate<{ right: number }>(box(CC))
    const card = await page.evaluate<{ left: number }>(box('#sk-tip'))
    expect(card.left).toBeGreaterThanOrEqual(row.right)
    await page.hover('h1')
    expect(await page.evaluate(CARD)).toBe('')
  })

  it.skipIf(!found)('shows the card on focus, and Escape closes it', async () => {
    await page.focus('#q-matrix th.row[data-tip="tip-functions"]')
    expect(await page.evaluate(CARD)).toContain('functions')
    await page.keyboard.press('Escape')
    expect(await page.evaluate(CARD)).toBe('')
  })

  it.skipIf(!found)('shows one row for each finding, and the title opens it', async () => {
    const pre = `getComputedStyle(document.querySelector('.q-card details.more > .more-body') || document.body).display`
    expect(
      await page.evaluate(`document.querySelectorAll('.q-card > h3 + details.more').length`),
    ).toBeGreaterThan(0)
    expect(await page.evaluate(`document.querySelector('.q-card details.more').open`)).toBe(false)
    await page.click('.q-card > h3 code')
    expect(await page.evaluate(`document.querySelector('.q-card details.more').open`)).toBe(true)
    expect(await page.evaluate(pre)).not.toBe('none')
    // A click on the metric ID shows its card, and does not close the row.
    await page.click('.q-card > h3 .id')
    expect(await page.evaluate(CARD)).not.toBe('')
    expect(await page.evaluate(`document.querySelector('.q-card details.more').open`)).toBe(true)
  })

  it.skipIf(!found)('puts the card below the metric on a narrow page', async () => {
    await page.setViewportSize({ width: 420, height: 800 })
    await page.evaluate(
      `document.querySelector(${JSON.stringify(CC)}).scrollIntoView({ block: 'center', behavior: 'instant' })`,
    )
    await page.hover(CC)
    const row = await page.evaluate<{ bottom: number }>(box(CC))
    const card = await page.evaluate<{ top: number; left: number; right: number }>(box('#sk-tip'))
    expect(card.top).toBeGreaterThanOrEqual(row.bottom)
    expect(card.left).toBeGreaterThanOrEqual(0)
    expect(card.right).toBeLessThanOrEqual(420)
  })
})
