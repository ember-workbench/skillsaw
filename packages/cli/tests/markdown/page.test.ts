import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildReview } from '../../src/design-review/build'
import { pageMarkdown } from '../../src/markdown/page'
import { publishFolder } from '../../src/publish/publish'
import { newPrd } from '../../src/prd/new'
import { measure } from '../../src/quality/measure'
import { writeReport } from '../../src/quality/report'
import { resolvePlaywright } from '../../src/walkthrough/playwright'
import { makeRepo as reviewRepo, sample, writeSample } from '../design-review/helpers'
import { fill, makeRepo } from '../prd/helpers'
import { makeRepo as noteRepo, notePage } from '../note/helpers'
import { fakeRun, pyRepo } from '../quality/helpers'
import {
  example,
  onePager,
  prdWithTests,
  qaSteps,
  qaStepsWithTests,
  templateOnePager,
  walkthrough,
  walkthroughWithTests,
} from './helpers'

// The real browser: the Markdown view reads the live page, its CSS and what its scripts drew.
const found = resolvePlaywright(process.cwd())
const reason = found ? '' : ' (SKIPPED: cannot resolve `playwright`)'

interface Download {
  suggestedFilename(): string
  path(): Promise<string | null>
}
interface Page {
  addInitScript(script: string): Promise<void>
  evaluate<T>(script: string): Promise<T>
  waitForFunction(script: string): Promise<unknown>
  on(event: 'pageerror', fn: (e: Error) => void): void
  goto(url: string): Promise<unknown>
  click(selector: string): Promise<void>
  waitForSelector(selector: string, options?: object): Promise<unknown>
  waitForEvent(event: 'download'): Promise<Download>
  isVisible(selector: string): Promise<boolean>
  getAttribute(selector: string, name: string): Promise<string | null>
  textContent(selector: string): Promise<string | null>
  close(): Promise<void>
}
interface Browser {
  newPage(options?: object): Promise<Page>
  close(): Promise<void>
}

describe(`the Markdown view of a page in a browser${reason}`, () => {
  let browser: Browser | undefined
  let prdUrl: string
  let reviewUrl: string
  let qualityUrl: string
  const pages: Record<string, string> = {}

  beforeAll(async () => {
    if (!found) return
    const root = makeRepo()
    const path = newPrd(root, {
      slug: 'shelf',
      title: 'Hold shelf',
      owner: 'Joe',
      date: '2026-10-23',
    })
    // A work item with a state and a status pill: the browser and the CLI must give the same rows.
    writeFileSync(
      path,
      fill(path, root).replace(
        'id="WI-1" data-depends=""',
        'id="WI-1" data-state="started" data-depends=""',
      ),
    )
    prdUrl = pathToFileURL(path).href
    const rroot = reviewRepo()
    const dir = writeSample(
      rroot,
      sample({ context: 'Readers pick up held books from the shelf.' }),
    )
    buildReview(rroot, dir)
    reviewUrl = pathToFileURL(`${dir}/index.html`).href
    const qroot = pyRepo()
    const m = measure(qroot, { base: 'main', run: fakeRun(qroot) })
    qualityUrl = pathToFileURL(writeReport(qroot, m, undefined, { owner: 'Dev' }).path).href
    pages['a PRD'] = path
    pages['the index of the PRDs'] = join(root, 'docs/prd/index.html')
    pages['the example PRD'] = example('prd', 'docs/prd/2026-12-01-example/index.html').path
    pages['the example ADR'] = example('adr', 'docs/adr/0001-example/index.html').path
    pages['the example one-pager'] = onePager()
    pages['a design review'] = `${dir}/index.html`
    pages['a walkthrough'] = walkthrough()
    pages['a note'] = notePage(noteRepo())
    pages['a one-pager from the template'] = templateOnePager()
    pages['a Q/A steps page'] = qaSteps()
    pages['a Q/A steps page with tests'] = qaStepsWithTests()
    pages['a PRD with tests'] = prdWithTests()
    pages['a walkthrough with tests'] = walkthroughWithTests()
    const mod = (await import(pathToFileURL(found).href)) as {
      chromium?: { launch(): Promise<Browser> }
      default?: { chromium: { launch(): Promise<Browser> } }
    }
    browser = await (mod.chromium ?? mod.default!.chromium).launch()
  }, 60_000)
  afterAll(() => browser?.close(), 60_000)

  /** Opens the page, waits for its diagrams, opens the Markdown view and returns its text. */
  async function open(
    url: string,
    ready: string,
    init?: string,
  ): Promise<{ page: Page; text: string }> {
    const page = await browser!.newPage({ viewport: { width: 1280, height: 900 } })
    if (init) await page.addInitScript(init)
    await page.goto(url)
    // A diagram in a closed fold renders, but it is not visible.
    await page.waitForSelector(ready, { state: 'attached' })
    expect(await page.isVisible('#skillsaw-markdown')).toBe(false)
    expect(await page.getAttribute('.md-toggle', 'aria-expanded')).toBe('false')
    await page.click('.md-toggle')
    expect(await page.isVisible('#skillsaw-markdown')).toBe(true)
    expect(await page.getAttribute('.md-toggle', 'aria-expanded')).toBe('true')
    return { page, text: (await page.textContent('#skillsaw-markdown code')) ?? '' }
  }

  it.skipIf(!found)(
    'gives a PRD as Markdown: the text, the CSS labels, and the Mermaid source of each diagram',
    async () => {
      const { page, text } = await open(prdUrl, '#fig-flow svg')
      expect(text.startsWith('# Hold shelf\n\nProduct requirements\n')).toBe(true)
      expect(text).toContain('- **Status:** Draft')
      expect(text).toContain('## [To-be] Proposed State')
      expect(text).toContain('**Diagram: filled**\n\n*Current:*\n\n```mermaid\nflowchart LR\n')
      expect(text).toContain('*Proposed:*\n\n```mermaid\nerDiagram\n')
      expect(text).toContain('Elements of the diagram:')
      // The work items chart: prd.js makes its Mermaid source from the cards.
      expect(text).toContain('\ngantt\n  dateFormat YYYY-MM-DD\n')
      expect(text).toContain('- **Estimate:** 3 days')
      expect(text).toMatch(/\| filled \[Chosen\] \| filled \|/)
      expect(text).toContain('### FR-1 filled')
      // Not the controls, the contents rail, the drawn SVG or the view itself.
      for (const not of ['☾ Dark', 'Contents', '<svg', 'Download .md', '⏮'])
        expect(text).not.toContain(not)

      // The download is the same text, in a file named after the folder of the page.
      const wait = page.waitForEvent('download')
      await page.click('[data-act="save"]')
      const file = await wait
      expect(file.suggestedFilename()).toBe('2026-10-23-shelf.md')
      expect(readFileSync((await file.path())!, 'utf8')).toBe(text)

      await page.click('.md-toggle')
      expect(await page.isVisible('#skillsaw-markdown')).toBe(false)
      await page.close()
    },
  )

  it.skipIf(!found)(
    'gives each step of a design review, though the screen shows one view',
    async () => {
      const { page, text } = await open(reviewUrl, '#who-role')
      expect(text.startsWith('# Hold shelf\n\nDesign review\n')).toBe(true)
      expect(text).toContain('## Context\n\nReaders pick up held books from the shelf.')
      expect(text).toContain('### The shelf list')
      expect(text).toContain('### Anything else')
      expect(text).toContain('**Choices:**\n\n- Use proposed\n- Keep current\n- Needs change')
      expect(text).toContain('## Interview record')
      expect(text).not.toContain('Who sees the answers')
      await page.close()
    },
  )

  it.skipIf(!found)(
    'gives the coupling graph of a quality report as a Mermaid flowchart',
    async () => {
      const { page, text } = await open(qualityUrl, '#q-graph svg')
      expect(text).toContain('## Coupling of the changed modules')
      expect(text).toMatch(/```mermaid\nflowchart LR\n {2}m1\["[^"]+"\]/)
      expect(text).toContain(
        '| Module | Changed | Ce: imports out | Ca: imports in | Instability |',
      )
      expect(text).not.toContain('[Graphic: Coupling graph')
      // The score meter and the trend chart are drawn: their labels give the numbers.
      expect(text).toMatch(/\[Graphic: Health \d+ of 100\]/)
      await page.close()
    },
  )

  // `skillsaw markdown` gives the text with no browser: it must be the text of the view.
  it.skipIf(!found)(
    'gives the same text as `skillsaw markdown`, for each kind of page',
    async () => {
      for (const [name, file] of Object.entries(pages)) {
        expect(existsSync(file), name).toBe(true)
        const { page, text } = await open(pathToFileURL(file).href, '.sk-top .md-toggle')
        // The count of a walkthrough comes from the results that the tester keeps in the browser.
        const view = text.replace(/^\d+ of \d+ steps done: .*\n\n/m, '')
        expect(pageMarkdown(readFileSync(file, 'utf8')), name).toBe(view)
        await page.close()
      }
    },
  )

  it.skipIf(!found)(
    'gives the same text when the reader chose Compact, which opens each fold',
    async () => {
      const compact = `try { localStorage.setItem('skillsaw-density', 'compact') } catch (e) {}`
      for (const [name, file] of Object.entries(pages)) {
        const { page, text } = await open(pathToFileURL(file).href, '.sk-top .md-toggle', compact)
        const view = text.replace(/^\d+ of \d+ steps done: .*\n\n/m, '')
        expect(pageMarkdown(readFileSync(file, 'utf8')), name).toBe(view)
        await page.close()
      }
    },
  )

  // On claude.ai a page cannot start a download: the viewer saves a file for the page through
  // the `downloads` capability. A fake viewer gives the capability, or no capability.
  it.skipIf(!found)(
    'saves the Markdown through the downloads capability of the viewer, or hides Download',
    async () => {
      const viewer = `window.claude = { use: async (name) => name === 'downloads'
        ? { save: async (r) => { window.__saved = r; return { status: 'saved' } } } : null }`
      const { page, text } = await open(prdUrl, '#fig-flow svg', viewer)
      await page.waitForFunction('!document.querySelector(\'[data-act="save"]\').hidden')
      await page.click('[data-act="save"]')
      await page.waitForFunction('window.__saved')
      const saved = await page.evaluate<{ filename: string; data: string }>('window.__saved')
      expect(saved).toEqual({ filename: '2026-10-23-shelf.md', data: text })
      expect(await page.textContent('.md-said')).toBe('Saved.')
      await page.close()

      const none = await open(prdUrl, '#fig-flow svg', 'window.claude = { use: async () => null }')
      await none.page.waitForFunction('document.querySelector(\'[data-act="save"]\').hidden')
      expect(await none.page.isVisible('[data-act="copy"]')).toBe(true)
      await none.page.close()
    },
  )

  // The publish folder: the same page with its runtime in files, and its text in index.md.
  it.skipIf(!found)(
    'draws a published PRD from its files, and its Markdown view is index.md',
    async () => {
      const { root } = example('prd', 'docs/prd/2026-12-01-example/index.html')
      const out = publishFolder(root, 'docs/prd/2026-12-01-example')
      const errors: string[] = []
      const page = await browser!.newPage({ viewport: { width: 1280, height: 900 } })
      page.on('pageerror', e => errors.push(e.message))
      await page.goto(pathToFileURL(join(out.dir, 'index.html')).href)
      await page.waitForSelector('#fig-flow svg')
      expect(await page.evaluate<string>('document.compatMode')).toBe('CSS1Compat')
      expect(
        await page.evaluate<number>("document.querySelectorAll('figure.uml svg').length"),
      ).toBe(await page.evaluate<number>("document.querySelectorAll('figure.uml').length"))
      await page.click('.md-toggle')
      const text = (await page.textContent('#skillsaw-markdown code')) ?? ''
      expect(text).toBe(readFileSync(join(out.dir, 'index.md'), 'utf8'))
      expect(errors).toEqual([])
      await page.close()
    },
  )
})
