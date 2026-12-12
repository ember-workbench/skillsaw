import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resolvePlaywright } from '../../src/walkthrough/playwright'
import { launch, pageTypes } from './helpers'

// The Share button on each of the ten page types: the eight kinds, a kind index and the
// knowledge base. Each one gets an axe audit of the share controls, with the panel open.
const found = resolvePlaywright(process.cwd())
const reason = found ? '' : ' (SKIPPED: cannot resolve `playwright`)'
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

interface Page {
  goto(url: string): Promise<unknown>
  click(selector: string): Promise<void>
  waitForSelector(selector: string): Promise<unknown>
  evaluate<T>(script: string): Promise<T>
  close(): Promise<void>
}
interface Browser {
  newPage(options?: object): Promise<Page>
  close(): Promise<void>
}
interface Violation {
  id: string
  help: string
  nodes: { target: string[] }[]
}

describe(`the Share button of each page type${reason}`, () => {
  let browser: Browser | undefined
  // name → [file, where the button goes: the header of the page, or the top bar]
  const pages: Record<string, [string, 'header' | 'bar']> = {}

  beforeAll(async () => {
    if (!found) return
    Object.assign(pages, await pageTypes())
    browser = await launch<Browser>(found)
  }, 120_000)
  afterAll(() => browser?.close(), 60_000)

  it.skipIf(!found)(
    'puts one Share button on each page type, and the share controls pass an axe audit',
    { timeout: 180_000 },
    async () => {
      expect(Object.keys(pages)).toHaveLength(10)
      for (const [name, [file, where]] of Object.entries(pages)) {
        const page = await browser!.newPage({ viewport: { width: 1280, height: 900 } })
        await page.goto(pathToFileURL(file).href)
        await page.waitForSelector('.sk-share-btn')
        expect(await page.evaluate(`document.querySelectorAll('.sk-share-btn').length`), name).toBe(
          1,
        )
        const parent =
          where === 'header' ? 'main.sheet > header > .sk-share' : '.sk-top .sk-tools > .sk-share'
        expect(
          await page.evaluate(`!!document.querySelector('${parent} .sk-share-btn')`),
          name,
        ).toBe(true)
        // The links that the viewer gives, so the audit also reads the link fields.
        await page.evaluate(`SkillsawShare.render({ title: 'T', links: [
          { kind: 'team', url: 'https://claude.ai/artifact/0f0e#x' },
          { kind: 'public', url: 'https://example.com/docs/index.html#x' }] })`)
        await page.click('.sk-share-btn')
        expect(await page.evaluate(`document.querySelector('.sk-share-panel').hidden`), name).toBe(
          false,
        )
        expect(
          await page.evaluate(`document.querySelectorAll('.sk-share-row input').length`),
          name,
        ).toBe(2)
        await page.evaluate(AXE)
        const audit = await page.evaluate<{ violations: Violation[]; passes: string[] }>(
          `axe.run({ include: [['.sk-share'], ['.sk-part-link']] }).then(r => ({
            violations: r.violations.map(v =>
              ({ id: v.id, help: v.help, nodes: v.nodes.map(n => ({ target: n.target })) })),
            passes: r.passes.map(p => p.id) }))`,
        )
        expect(audit.violations, name).toEqual([])
        // The audit read the controls: the names of the buttons and the labels of the fields.
        expect(audit.passes, name).toEqual(expect.arrayContaining(['button-name', 'label']))
        await page.close()
      }
    },
  )
})
