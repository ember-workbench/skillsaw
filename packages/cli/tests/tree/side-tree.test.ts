import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { resolvePlaywright } from '../../src/walkthrough/playwright'

// The side tree of a page (base.js) in a real browser: each plan folds, and only the plan of the
// page is open, so the page is near the top of a long tree.
const found = resolvePlaywright(process.cwd())
const reason = found ? '' : ' (SKIPPED: cannot resolve `playwright`)'

interface Page {
  goto(url: string): Promise<unknown>
  click(selector: string): Promise<void>
  evaluate(script: string): Promise<unknown>
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const io = (root: string): IO => ({ cwd: root, out: () => {}, err: () => {} })

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

/** The state of each plan of the side tree: its title, its twist and its list of pages. */
const PLANS = `[...document.querySelectorAll('nav.toc li.sk-project')].map((p) => {
  const twist = p.querySelector(':scope > .sk-twist')
  const list = p.querySelector(':scope > ul')
  return {
    title: p.querySelector(':scope > a.sk-project-link').textContent,
    expanded: twist ? twist.getAttribute('aria-expanded') : null,
    controls: twist ? twist.getAttribute('aria-controls') === list.id : null,
    shown: list ? !list.hidden : null,
  }
})`

describe(`the side tree of a page in a browser${reason}`, () => {
  let browser: Browser | undefined
  let page: Page
  let root: string

  beforeAll(async () => {
    if (!found) return
    root = mkdtempSync(join(tmpdir(), 'skillsaw-side-tree-'))
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify({ livery: { name: 'Acme' } }))
    const run = (...argv: string[]) => main(argv, io(root))
    const onePager = (slug: string, title: string, date: string) =>
      run('one-pager', 'new', slug, '--title', title, '--owner', 'Ann', '--date', date)
    await onePager('hold', 'Hold', '2026-11-02')
    await onePager('ship', 'Ship', '2026-11-04')
    await run(
      'prd',
      'new',
      'hold',
      '--title',
      'Hold PRD',
      '--owner',
      'Ann',
      '--one-pager',
      'docs/one-pagers/2026-11-02-hold',
      '--date',
      '2026-11-03',
    )
    await run('prd', 'build', 'docs/prd/2026-11-03-hold/index.html')
    const mod = (await import(pathToFileURL(found).href)) as {
      chromium?: { launch(): Promise<Browser> }
      default?: { chromium: { launch(): Promise<Browser> } }
    }
    browser = await (mod.chromium ?? mod.default!.chromium).launch()
    page = await browser.newPage()
  }, 60_000)
  afterAll(() => browser?.close(), 60_000)

  const open = (file: string) => page.goto(pathToFileURL(join(root, file)).href)
  const plans = async () =>
    (await page.evaluate(PLANS)) as {
      title: string
      expanded: string | null
      controls: boolean | null
      shown: boolean | null
    }[]
  const search = (text: string) =>
    page.evaluate(
      `(() => { const q = document.querySelector('.sk-top input'); q.value = ${JSON.stringify(text)}; q.dispatchEvent(new Event('input')) })()`,
    )

  it.skipIf(!found)(
    'opens only the plan of the page; each other plan is closed, with a twist that controls its list',
    { timeout: 60_000 },
    async () => {
      await open('docs/prd/2026-11-03-hold/index.html')
      expect(await plans()).toEqual([
        { title: 'Hold', expanded: 'true', controls: true, shown: true },
        { title: 'Ship', expanded: 'false', controls: true, shown: false },
      ])
      expect(
        await page.evaluate(`document.querySelector('nav.toc a[aria-current="page"]').textContent`),
      ).toContain('Hold PRD')
      await page.evaluate(AXE)
      expect(
        await page.evaluate(
          `axe.run(document.querySelector('nav.toc'), { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }).then((r) => r.violations.map((v) => v.id))`,
        ),
      ).toEqual([])
    },
  )

  it.skipIf(!found)(
    'opens and closes a plan from its twist, and names the plan in the label of the twist',
    { timeout: 60_000 },
    async () => {
      await open('docs/prd/2026-11-03-hold/index.html')
      const ship = `nav.toc li.sk-project:nth-child(2) > .sk-twist`
      expect(
        await page.evaluate(`document.querySelector('${ship}').getAttribute('aria-label')`),
      ).toBe('Pages of Ship')
      await page.click(ship)
      expect((await plans())[1]).toMatchObject({ expanded: 'true', shown: true })
      await page.click(ship)
      expect((await plans())[1]).toMatchObject({ expanded: 'false', shown: false })
    },
  )

  it.skipIf(!found)(
    'shows a match in a closed plan while the search has text, and closes the plan again after',
    { timeout: 60_000 },
    async () => {
      await open('docs/prd/2026-11-03-hold/index.html')
      await search('ship')
      expect((await plans())[1]).toMatchObject({ expanded: 'false', shown: true })
      expect(
        await page.evaluate(
          `[...document.querySelectorAll('nav.toc li.sk-doc')].filter((l) => !l.hidden && l.offsetParent).map((l) => l.textContent)`,
        ),
      ).toEqual([expect.stringContaining('Ship')])
      await search('')
      expect(await plans()).toMatchObject([
        { expanded: 'true', shown: true },
        { expanded: 'false', shown: false },
      ])
    },
  )

  it.skipIf(!found)(
    'closes each plan on the knowledge base, which is the page of no plan',
    { timeout: 60_000 },
    async () => {
      await open('docs/index.html')
      expect((await plans()).map(p => [p.title, p.expanded, p.shown])).toEqual([
        ['Hold', 'false', false],
        ['Ship', 'false', false],
      ])
    },
  )
})
