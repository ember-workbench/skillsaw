import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { resolvePlaywright } from '../../src/walkthrough/playwright'
import { LADDERS, ladderRepo, seedLadders } from '../polish/ladder-fixture'
import { record } from '../polish/helpers'
import type { RoundRecord } from '../../src/polish/record'
import { measure } from '../../src/quality/measure'
import { writeReport } from '../../src/quality/report'
import { fakeRun, pyRepo } from '../quality/helpers'

// The frame of the base runtime (base.js) in a real browser: the top bar and the tree of pages.
const found = resolvePlaywright(process.cwd())
const reason = found ? '' : ' (SKIPPED: cannot resolve `playwright`)'

interface Page {
  goto(url: string): Promise<unknown>
  click(selector: string): Promise<void>
  evaluate(script: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const io = (root: string): IO => ({ cwd: root, out: () => {}, err: () => {} })

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

/** The violations of the WCAG 2.1 A and AA rules of axe on the open page, as "rule: count". */
const axeViolations = async (page: { evaluate(script: string): Promise<unknown> }) => {
  await page.evaluate(AXE)
  return page.evaluate(
    `axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }).then(r => r.violations.map(v => v.id + ': ' + v.nodes.length + ' ' + v.nodes.map(n => n.target.join(' ')).join(', ')))`,
  )
}

describe(`the page frame of the base runtime in a browser${reason}`, () => {
  let browser: Browser | undefined
  let page: Page
  let root: string

  beforeAll(async () => {
    if (!found) return
    root = mkdtempSync(join(tmpdir(), 'skillsaw-frame-'))
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify({ livery: { name: 'Acme' } }))
    const run = (...argv: string[]) => main(argv, io(root))
    await run(
      'one-pager',
      'new',
      'hold',
      '--title',
      'Hold',
      '--owner',
      'Ann',
      '--date',
      '2026-11-02',
    )
    const op = 'docs/one-pagers/2026-11-02-hold'
    await run(
      'prd',
      'new',
      'hold',
      '--title',
      'Hold PRD',
      '--owner',
      'Ann',
      '--one-pager',
      op,
      '--date',
      '2026-11-03',
    )
    // `prd new` leaves the runtime blocks empty; `build` fills them.
    await run('prd', 'build', 'docs/prd/2026-11-03-hold/index.html')
    const mod = (await import(pathToFileURL(found).href)) as {
      chromium?: { launch(): Promise<Browser> }
      default?: { chromium: { launch(): Promise<Browser> } }
    }
    browser = await (mod.chromium ?? mod.default!.chromium).launch()
    page = await browser.newPage()
  }, 60_000)
  afterAll(() => browser?.close(), 60_000)

  it.skipIf(!found)(
    'gives each status pill of the knowledge base its state, so the pill shows its emoji',
    { timeout: 60_000 },
    async () => {
      await page.goto(pathToFileURL(join(root, 'docs/index.html')).href)
      const states = (await page.evaluate(
        `[...document.querySelectorAll('.kb-pane .tag')].map((t) => t.parentElement.dataset.status || '')`,
      )) as string[]
      expect(states.length).toBeGreaterThan(1)
      expect(states.every(s => s.length > 0)).toBe(true)
    },
  )

  it.skipIf(!found)(
    'shows the sections of the page on the right, with one link for each section h2',
    { timeout: 60_000 },
    async () => {
      await page.goto(pathToFileURL(join(root, 'docs/prd/2026-11-03-hold/index.html')).href)
      const heads = await page.evaluate(
        `[...document.querySelectorAll('main.sheet section[id] > h2')].map((h) => '#' + h.parentElement.id)`,
      )
      const links = await page.evaluate(
        `[...document.querySelectorAll('.shell > nav.sk-onpage a')].map((a) => a.getAttribute('href'))`,
      )
      expect(links).toEqual(heads)
      expect(
        await page.evaluate(`document.querySelector('.shell > nav.sk-onpage').dataset.md`),
      ).toBe('skip')
    },
  )

  it.skipIf(!found)(
    'shows a kind index in the page frame: the tree, the kind name with its emoji, and one row for each page',
    { timeout: 60_000 },
    async () => {
      await page.goto(pathToFileURL(join(root, 'docs/prd/index.html')).href)
      expect(
        await page.evaluate(`document.querySelectorAll('nav.toc .sk-doc').length`),
      ).toBeGreaterThan(0)
      expect(
        await page.evaluate(`document.querySelector('.shell').classList.contains('single')`),
      ).toBe(false)
      expect(
        await page.evaluate(`document.querySelector('main.sheet > header h1').textContent`),
      ).toBe('📋 Product requirements')
      expect(
        await page.evaluate(`document.querySelector('main.sheet > header #count').textContent`),
      ).toBe('1 page')
      expect(await page.evaluate(`!!document.querySelector('main.sheet table')`)).toBe(false)
      const row = (await page.evaluate(`(() => {
        const li = document.querySelector('#rows > li.idx-row')
        return [li.querySelector('a').textContent, li.querySelector('[data-status] .tag').textContent,
          li.querySelector('.idx-meta').textContent]
      })()`)) as string[]
      expect(row[0]).toBe('Hold PRD')
      expect(row[1]).toBe('Draft')
      expect(row[2]).toContain('Ann')
      expect(await axeViolations(page)).toEqual([])
    },
  )

  it.skipIf(!found)(
    'gives each fold the same control: Show becomes Hide, one chevron, and a row opens from its title',
    { timeout: 60_000 },
    async () => {
      await page.goto(pathToFileURL(join(root, 'docs/prd/2026-11-03-hold/index.html')).href)
      await page.evaluate(`(() => {
        const s = document.createElement('section')
        s.id = 'folds'
        s.innerHTML = '<h2>Folds</h2><p>One line.</p>' +
          '<details class="more" id="f1"><summary>Show the questions</summary><div class="more-body"><p>Q</p></div></details>' +
          '<article class="req" id="FR-99"><h3><span class="req-id">FR-99</span>A row</h3>' +
          '<details class="more"><summary>Show more</summary><div class="more-body"><p>Body</p></div></details></article>' +
          '<details class="endpoint"><summary><code>GET /x</code></summary><p>E</p></details>'
        document.querySelector('main.sheet').append(s)
      })()`)
      const label = (sel: string) =>
        page.evaluate(`document.querySelector('${sel} > summary').textContent`)
      const open = (sel: string) => page.evaluate(`document.querySelector('${sel}').open`)
      const tick = () => page.evaluate(`new Promise((r) => setTimeout(r, 50))`)
      await page.click('#f1 > summary')
      await tick()
      expect(await label('#f1')).toBe('Hide the questions')
      await page.click('#f1 > summary')
      await tick()
      expect(await label('#f1')).toBe('Show the questions')
      // A row: the title opens it, and the label says Show less while it is open.
      await page.click('#FR-99 > h3')
      await tick()
      expect(await open('#FR-99 > details')).toBe(true)
      expect(await label('#FR-99 > details')).toBe('Show less')
      await page.click('#FR-99 > h3')
      await tick()
      expect(await open('#FR-99 > details')).toBe(false)
      // One chevron for every fold.
      const chevron = (sel: string) =>
        page.evaluate(
          `getComputedStyle(document.querySelector('${sel} > summary'), '::after').maskImage`,
        )
      const one = await chevron('#f1')
      expect(one).toContain('svg')
      expect(await chevron('#FR-99 > details')).toBe(one)
      // An endpoint has its change label at the end, so its chevron is at the start.
      expect(
        await page.evaluate(
          `getComputedStyle(document.querySelector('#folds > details.endpoint > summary'), '::before').maskImage`,
        ),
      ).toBe(one)
      await page.evaluate(`document.getElementById('folds').remove()`)
    },
  )

  it.skipIf(!found)(
    'shows how much of the page the reader read, and marks the sections above the one in view as read',
    { timeout: 60_000 },
    async () => {
      await page.goto(pathToFileURL(join(root, 'docs/prd/2026-11-03-hold/index.html')).href)
      const nav = `document.querySelector('.shell > nav.sk-onpage')`
      const pct = `${nav}.querySelector('.sk-read').textContent`
      expect(await page.evaluate(pct)).toBe('0% read')
      expect(await page.evaluate(`${nav}.querySelector('.sk-left').textContent`)).toMatch(
        /^about \d+ min left$/,
      )
      expect(await page.evaluate(`!!document.querySelector('.sk-top .sk-readbar')`)).toBe(true)
      await page.evaluate(`window.scrollTo(0, document.documentElement.scrollHeight)`)
      await page.evaluate(`new Promise((done) => setTimeout(done, 300))`)
      expect(await page.evaluate(pct)).toBe('100% read')
      expect(
        await page.evaluate(
          `getComputedStyle(document.querySelector('.sk-readbar')).getPropertyValue('--read').trim()`,
        ),
      ).toBe('1')
      const done = (await page.evaluate(
        `[...${nav}.querySelectorAll('a')].map((a) => a.classList.contains('done'))`,
      )) as boolean[]
      expect(done.filter(Boolean).length).toBeGreaterThan(0)
      expect(done[done.length - 1]).toBe(false)
    },
  )

  it.skipIf(!found)(
    'aligns the page left, center or right between the tree and On this page, and Full bleed fills the middle column',
    { timeout: 60_000 },
    async () => {
      const prd = pathToFileURL(join(root, 'docs/prd/2026-11-03-hold/index.html')).href
      const page2 = await browser!.newPage()
      // A wide screen leaves room on each side of the page.
      await page2.setViewportSize({ width: 1800, height: 900 })
      await page2.goto(prd)
      const gaps = async () =>
        (await page2.evaluate(`(() => {
          const s = document.querySelector('main.sheet').getBoundingClientRect()
          const l = document.querySelector('nav.toc').getBoundingClientRect()
          const r = document.querySelector('nav.sk-onpage').getBoundingClientRect()
          return [Math.round(s.left - l.right), Math.round(r.left - s.right)]
        })()`)) as number[]
      // The switches are one group of icon buttons in the top bar, not in the header.
      expect(
        await page2.evaluate(`!!document.querySelector('main.sheet > header .sk-modes')`),
      ).toBe(false)
      expect(
        await page2.evaluate(
          `[...document.querySelectorAll('body > .sk-top .sk-modes button')].map((b) => b.dataset.v + ':' + !!b.querySelector('svg') + ':' + !!b.getAttribute('aria-label'))`,
        ),
      ).toEqual([
        'airy:true:true',
        'compact:true:true',
        'left:true:true',
        'center:true:true',
        'right:true:true',
        'fixed:true:true',
        'full:true:true',
      ])
      const click = (cls: string, v: string) =>
        page2.evaluate(
          `document.querySelector('.sk-top .sk-modes [data-attr="${cls.replace('sk-', '')}"] button[data-v="${v}"]').click()`,
        )
      // Center is the default.
      const [left, right] = await gaps()
      expect(left).toBeGreaterThan(40)
      expect(Math.abs(left! - right!)).toBeLessThanOrEqual(2)
      await click('sk-align', 'left')
      expect((await gaps())[0]).toBe(0)
      await click('sk-align', 'right')
      expect((await gaps())[1]).toBe(0)
      await page2.goto(prd)
      expect(await page2.evaluate(`document.documentElement.dataset.align`)).toBe('right')
      const width = `document.querySelector('main.sheet').getBoundingClientRect().width`
      const before = (await page2.evaluate(width)) as number
      await click('sk-width', 'full')
      expect(await page2.evaluate(`document.documentElement.dataset.width`)).toBe('full')
      expect((await page2.evaluate(width)) as number).toBeGreaterThan(before + 80)
      expect(await gaps()).toEqual([0, 0])
      await click('sk-width', 'fixed')
      await click('sk-align', 'center')
      await page2.close()
    },
  )

  it.skipIf(!found)(
    'shows a toolbar with each document of the feature and its status, and it stays collapsed',
    { timeout: 60_000 },
    async () => {
      const prd = pathToFileURL(join(root, 'docs/prd/2026-11-03-hold/index.html')).href
      await page.goto(prd)
      const bar = `document.querySelector('main.sheet > header .sk-feature')`
      expect(
        await page.evaluate(
          `[...${bar}.querySelectorAll('a')].map((a) => [a.querySelector('.sk-feature-kind').textContent, a.title])`,
        ),
      ).toEqual([
        ['One-pager', 'Hold'],
        ['PRD', 'Hold PRD'],
      ])
      expect(
        await page.evaluate(
          `${bar}.querySelector('[aria-current="page"] .sk-feature-kind').textContent`,
        ),
      ).toBe('PRD')
      expect(await page.evaluate(`!!${bar}.querySelector('a .tag')`)).toBe(true)
      await page.evaluate(`${bar}.querySelector('button.sk-feature-toggle').click()`)
      expect(await page.evaluate(`${bar}.dataset.collapsed`)).toBe('true')
      await page.goto(prd)
      expect(await page.evaluate(`${bar}.dataset.collapsed`)).toBe('true')
      await page.evaluate(`${bar}.querySelector('button.sk-feature-toggle').click()`)
      expect(await page.evaluate(`${bar}.dataset.collapsed`)).toBe('false')
    },
  )

  it.skipIf(!found)(
    'puts the logo, the crumbs and the theme button in one top bar, and the tree with the Plans subhead and no section outline at the side',
    { timeout: 60_000 },
    async () => {
      await page.goto(pathToFileURL(join(root, 'docs/prd/2026-11-03-hold/index.html')).href)
      const top = `document.querySelector('body > .sk-top')`
      expect(await page.evaluate(`!!${top}`)).toBe(true)
      // The wordmark is big, with the crumbs on a line under it; it replaces the first crumb.
      expect(await page.evaluate(`${top}.querySelector('.sk-id > .sk-wordmark').textContent`)).toBe(
        'Acme',
      )
      expect(await page.evaluate(`!!${top}.querySelector('.sk-id > .sk-crumbs')`)).toBe(true)
      expect(
        await page.evaluate(
          `[...${top}.querySelectorAll('.sk-crumbs li')].map(l => l.textContent)`,
        ),
      ).toEqual(['Not placed', 'Hold', 'Hold PRD'])
      expect(await page.evaluate(`!!${top}.querySelector('.theme-toggle')`)).toBe(true)
      expect(await page.evaluate(`!!${top}.querySelector('input[type=search]')`)).toBe(true)
      expect(await page.evaluate(`!!document.querySelector('main.sheet > .brand')`)).toBe(false)
      const current = `document.querySelector('nav.toc a[aria-current="page"]')`
      expect(await page.evaluate(`${current}.textContent`)).toContain('Hold PRD')
      expect(
        await page.evaluate(`document.querySelectorAll('nav.toc .sk-sections a').length`),
      ).toBe(0)
      expect(
        await page.evaluate(
          `[...document.querySelectorAll('nav.toc .sk-subhead')].map((s) => s.textContent)`,
        ),
      ).toContain('Plans')
      // The search keeps the match and hides the other pages.
      await page.evaluate(
        `(() => { const q = ${top}.querySelector('input'); q.value = 'prd'; q.dispatchEvent(new Event('input')) })()`,
      )
      expect(
        await page.evaluate(
          `[...document.querySelectorAll('nav.toc li.sk-doc')].filter(l => !l.hidden).length`,
        ),
      ).toBe(1)
    },
  )

  it.skipIf(!found)(
    'shows each pane of the knowledge base with no hash, one pane for a hash, and the tree links its projects',
    { timeout: 60_000 },
    async () => {
      await page.goto(pathToFileURL(join(root, 'docs/index.html')).href)
      // The overview shows each group and plan, not only the first one.
      expect(
        await page.evaluate(
          `document.querySelectorAll('.kb-pane').length > 1 && document.querySelectorAll('.kb-pane[hidden]').length === 0`,
        ),
      ).toBe(true)
      // No crumbs on the knowledge base: the wordmark stands alone.
      expect(await page.evaluate(`!!document.querySelector('.sk-top .sk-crumbs')`)).toBe(false)
      expect(
        await page.evaluate(`document.querySelector('.sk-top .sk-wordmark').textContent`),
      ).toBe('Acme')
      await page.click('nav.toc a[href="#whats-new"]')
      // The pane changes on the hashchange event, after the click returns: wait for it.
      expect(
        await page.evaluate(`new Promise(done => {
          const t0 = Date.now()
          const look = () =>
            document.querySelectorAll('.kb-pane:not([hidden])').length === 1 || Date.now() - t0 > 5000
              ? done(document.querySelector('#whats-new').hidden)
              : setTimeout(look, 20)
          look()
        })`),
      ).toBe(false)
      expect(
        await page.evaluate(`document.querySelectorAll('.kb-pane:not([hidden])').length`),
      ).toBe(1)
    },
  )

  it.skipIf(!found)(
    'shows the ladders of the polish rounds with text for each direction, and axe finds no violation (NFR-4)',
    { timeout: 60_000 },
    async () => {
      const ladders = await ladderRepo({ livery: { name: 'Fernbook' } })
      await seedLadders(ladders)
      await page.goto(pathToFileURL(join(ladders, 'docs/index.html')).href)
      const rung = `document.querySelector('.kb-rungs a[href*="/r219-2-"]')`
      expect(await page.evaluate(`${rung}.textContent`)).toBe('R2 74 ▲')
      expect(await page.evaluate(`${rung}.title`)).toBe('Round 2: health 74, up')
      expect(await axeViolations(page)).toEqual([])
      await page.goto(pathToFileURL(join(ladders, 'docs/index.html')).href + '#p-maintenance')
      expect(await axeViolations(page)).toEqual([])
    },
  )

  it.skipIf(!found)(
    'shows the crumbs and the strip of rounds on the report of a polish round, and axe finds no violation (NFR-4)',
    { timeout: 60_000 },
    async () => {
      const repo = await ladderRepo({ livery: { name: 'Fernbook' } }, pyRepo())
      const rung = LADDERS['polish/wi-3-export-dialog'].rungs[0]!
      await seedLadders(repo, {
        'polish/feature-tangle': {
          ...LADDERS['polish/wi-3-export-dialog'],
          branch: 'feature/tangle',
          rungs: [rung],
        },
      })
      const out = mkdtempSync(join(tmpdir(), 'skillsaw-round-'))
      const m = measure(repo, { base: 'main', run: fakeRun(repo) })
      const { path } = writeReport(repo, m, undefined, { round: record() as RoundRecord, out })
      await page.goto(pathToFileURL(path).href)
      expect(
        await page.evaluate(
          `[...document.querySelectorAll('.sk-top .sk-crumbs li')].map(l => l.textContent)`,
        ),
      ).toEqual(['Notebooks', 'Notebook Export Jobs', 'PRD', 'WI-3', '#219', 'Round 2'])
      expect(
        await page.evaluate(`document.querySelector('nav.q-ladder [aria-current] span').title`),
      ).toBe('Round 2: health 74, up')
      expect(await axeViolations(page)).toEqual([])
      // A narrow screen makes the tables scroll: a keyboard must reach each one.
      await page.setViewportSize({ width: 375, height: 800 })
      expect(await axeViolations(page)).toEqual([])
    },
  )
})
