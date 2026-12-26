import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assetDir } from '../../src/core/paths'
import { resolvePlaywright } from '../../src/walkthrough/playwright'
import { launch } from '../share/helpers'

// report.js alone in a real browser, with data for each branch. The page has only the elements that it fills.
const found = resolvePlaywright(process.cwd())
const reason = found ? '' : ' (SKIPPED: cannot resolve `playwright`)'
const asset = (name: string) => readFileSync(assetDir('quality', name), 'utf8')

interface Page {
  goto(url: string): Promise<unknown>
  click(selector: string): Promise<void>
  press(selector: string, key: string): Promise<void>
  evaluate<T>(script: string): Promise<T>
}
interface Browser {
  newPage(options?: object): Promise<Page>
  close(): Promise<void>
}

const values = {
  cc: 4,
  floc: 20,
  param: 2,
  nest: 1,
  loc: 90,
  functions: 3,
  ce: 1,
  ca: 0,
  instability: 1,
}
const file = (path: string, more: object = {}) => ({
  path,
  test: false,
  added: false,
  direction: 'UP',
  health: { before: 70, after: 90 },
  base: { ...values, cc: 9 },
  head: values,
  lint: { 'CQ-SIMP': 2 },
  ...more,
})
const run = (n: number, score: number | null, more: object = {}) => ({
  id: `r${n}`,
  time: `2026-12-01T10:${String(n).padStart(2, '0')}:00Z`,
  head: `abcdef${n}`.padEnd(9, '0'),
  score,
  direction: 'UP',
  important: 1,
  nit: 2,
  ...more,
})
const M = {
  score: { before: 70, after: 90, delta: 20, direction: 'UP' },
  violations: [1],
  files: [
    file('src/a/index.ts'),
    file('src/b/index.ts', {
      test: true,
      added: true,
      direction: 'NEW',
      base: null,
      health: { before: null, after: 80 },
      lint: undefined,
    }),
  ],
  deductions: [] as object[],
  overall: { base: { ...values, floc: 10 }, head: values },
  coupling: null as object | null,
}
const data = (m: object = {}, more: object = {}) => ({
  healthy: 80,
  m: { ...M, ...m },
  history: [] as object[],
  findings: [] as object[],
  ...more,
})

describe.skipIf(!found)(`report.js with data in a browser${reason}`, { timeout: 60_000 }, () => {
  let browser: Browser
  beforeAll(async () => {
    browser = await launch<Browser>(found!)
  }, 60_000)
  afterAll(() => browser?.close(), 60_000)

  async function open(d: object) {
    const page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC' })
    const path = join(mkdtempSync(join(tmpdir(), 'skillsaw-report-')), 'index.html')
    const box = (id: string, tag = 'div') => `<${tag} id="${id}"></${tag}>`
    writeFileSync(
      path,
      `<!doctype html><meta charset="utf-8"><style>${asset('report.css')}</style><main class="sheet" style="width:900px">
${box('q-score')}<details class="more" hidden><summary>s</summary>${box('q-deductions')}</details>${box('q-matrix', 'table')}
${box('q-filters')}${box('q-findings')}${box('q-trend', 'figure')}${box('q-graph', 'figure')}${box('q-node')}<i id="tip-CQ-CC"></i></main>
<script>window.SKILLSAW = { markdownFor: (id, f) => { window[id] = f } }</script>
<script type="application/json" id="quality-data">${JSON.stringify(d)}</script><script>${asset('report.js')}</script>`,
    )
    await page.goto(pathToFileURL(path).href)
    return page
  }
  /** The text of each element that the selector finds. */
  const texts = (page: Page, selector: string) =>
    page.evaluate<string[]>(
      `[...document.querySelectorAll(${JSON.stringify(selector)})].map(e => e.textContent)`,
    )
  const attrs = (page: Page, selector: string, name: string) =>
    page.evaluate<string[]>(
      `[...document.querySelectorAll(${JSON.stringify(selector)})].map(e => e.getAttribute(${JSON.stringify(name)}))`,
    )

  describe('the score', () => {
    const score = (before: number | null, after: number | null, delta: number | null) =>
      data({ score: { before, after, delta, direction: 'SAME' }, violations: [] })

    it('shows the change from the base and from the last run, and what is accepted', async () => {
      const page = await open(
        data(
          {
            deductions: [
              { name: 'f', file: 'a.ts', line: 3, id: 'CQ-CC', value: 12, limit: 10, health: 40 },
            ],
          },
          {
            history: [run(1, 95), run(2, null), run(3, 90)],
            findings: [
              { id: 'X', level: 'Nit', file: 'a', evidence: 'e', status: 'accepted', reason: 'r' },
            ],
          },
        ),
      )
      expect(await texts(page, '#q-score .q-num, #q-score .q-pill, #q-score p')).toEqual([
        '90/ 100',
        '▲ UP',
        '+20 from the base (70). The dashed line is the base.',
        '−5 from the last run of this branch (95).',
        '1 limit broken by the changed code. 2 files measured. 1 accepted finding.',
      ])
      expect(
        (await attrs(page, '.q-meter .was, .q-meter .goal', 'x1')).map(x => Number(x).toFixed(1)),
      ).toEqual(['416.8', '475.2'])
      expect(await attrs(page, '.q-meter .fill', 'width')).toEqual(['525.6'])
      expect(await texts(page, '#q-deductions li')).toEqual([
        'f in a.ts:3: CQ-CC is 12, the limit is 10. Score 40.',
      ])
      expect(await attrs(page, 'details.more', 'hidden')).toContain(null)
    })

    it('has a text for no base, for no change, for a loss and for no score', async () => {
      const line = async (d: object) => (await texts(await open(d), '#q-score p'))[0]
      expect(await line(score(null, 90, null))).toMatch(/^New code only/)
      expect(await line(score(90, 90, 0))).toBe('No change from the base (90).')
      expect(await line(score(95, 90, -5))).toMatch(/^−5 from the base \(95\)/)
      expect(await line(score(95, null, null))).toMatch(/^No function was measured/)
      const page = await open(score(90, 90, 0))
      expect(await texts(page, '.q-meter .was')).toEqual([])
      expect(await attrs(page, 'details.more', 'hidden')).toEqual([''])
    })
  })

  describe('the matrix', () => {
    it('has a short name for each file, and the value before and now', async () => {
      const page = await open(data())
      expect(await texts(page, '#q-matrix thead th')).toEqual([
        'Metric',
        'Overall',
        'a/index.ts',
        'b/index.tstestnew',
      ])
      const row = async (n: number) =>
        page.evaluate<string[]>(
          `[...document.querySelectorAll('#q-matrix tbody tr')[${n}].children].map(c => c.textContent + (c.querySelector('[title]') ? '|' + c.querySelector('[title]').title : ''))`,
        )
      expect(await row(0)).toEqual(['Direction', '▲ UP', '▲ UP', '● NEW'])
      expect(await row(1)).toEqual(['CQ-HEALTHHealth', '70 → 90|Better', '70 → 90|Better', '80'])
      expect(await row(2)).toEqual(['CQ-CCHighest complexity', '4|No change', '9 → 4|Better', '4'])
      expect(await row(3)).toEqual([
        'CQ-FLOCLongest function',
        '10 → 20|Worse',
        '20|No change',
        '20',
      ])
      // Code lines have no good and no bad direction.
      expect(await row(6)).toEqual(['CQ-LOCCode lines', '90', '90', '90'])
      expect(await row(8)).toEqual([
        'CQ-BRANCHNew linter findings',
        'n/a|Not measured',
        'n/a|Not measured',
        'n/a|Not measured',
      ])
      expect(await row(9)).toEqual(['CQ-SIMPNew linter findings', '2', '2', 'n/a|Not measured'])
      expect(await attrs(page, '#q-matrix th.row[tabindex]', 'data-tip')).toEqual([
        'tip-direction',
        'tip-functions',
      ])
    })

    it('has a text for no file', async () => {
      const page = await open(data({ files: [] }))
      expect(await texts(page, '#q-matrix')).toEqual([])
      expect(await texts(page, '.q-empty')).toContain(
        'No changed file of a language that skillsaw measures.',
      )
    })
  })

  describe('the findings', () => {
    const FINDINGS = [
      {
        id: 'CQ-CC',
        level: 'Important',
        file: 'src/b.ts',
        line: 8,
        evidence: 'Has `if` arms.',
        fix: 'Split.',
        source: 'tool',
        measured: 'cc 12',
        excerpt: { start: 7, lines: ['', 'if (a)'] },
      },
      { id: 'NEW', level: 'Good', file: 'a.ts', evidence: 'Short.', source: 'review' },
      {
        id: 'CQ-CC',
        level: 'Nit',
        file: 'a.ts',
        line: 2,
        evidence: 'Long.',
        fix: 'Not shown.',
        source: 'review',
        status: 'accepted',
        by: 'Ann',
        reason: 'It is `ok`.',
      },
    ]

    it('shows the level, the place, the code, the reason and the fix', async () => {
      const page = await open(data({}, { findings: FINDINGS }))
      expect(await texts(page, '.q-card h3')).toEqual([
        'ImportantCQ-CCsrc/b.ts:8cc 12',
        'GoodNEWa.ts',
        'Accepted (Nit)CQ-CCa.ts:2',
      ])
      expect(await texts(page, '.q-card .more-body > p')).toEqual([
        'ReasonHas if arms.',
        'FixSplit.',
        'Found by a tool.',
        'What is goodShort.',
        'Found in the review.',
        'ReasonLong.',
        'Accepted by AnnIt is ok.',
        'Found in the review.',
      ])
      expect(await attrs(page, '.q-excerpt span', 'data-n')).toEqual(['7', '8'])
      expect(await attrs(page, '.q-excerpt span', 'class')).toEqual([null, 'hl'])
      expect(await texts(page, '.q-excerpt span')).toEqual([' ', 'if (a)'])
      expect(await attrs(page, '.q-card .id', 'data-tip')).toEqual(['tip-CQ-CC', null, 'tip-CQ-CC'])
    })

    it('filters by the level and by the file', async () => {
      const page = await open(data({}, { findings: FINDINGS }))
      const shown = () => texts(page, '.q-card:not([hidden]) h3 .q-pill')
      const none = () => texts(page, '#q-findings > .q-empty:not([hidden])')
      expect(await texts(page, '#q-filters button')).toEqual([
        'Important (1)',
        'Nit (0)',
        'Good (1)',
        'Accepted (1)',
      ])
      expect(await texts(page, '#q-filters option')).toEqual(['All files (2)', 'a.ts', 'src/b.ts'])
      await page.click('#q-filters button:nth-of-type(4)')
      expect(await shown()).toEqual(['Important', 'Good'])
      expect(await attrs(page, '#q-filters button', 'aria-pressed')).toEqual([
        'true',
        'true',
        'true',
        'false',
      ])
      await page.evaluate(
        `(() => { const s = document.querySelector('#q-filters select'); s.value = 'a.ts'; s.dispatchEvent(new Event('change')) })()`,
      )
      expect(await shown()).toEqual(['Good'])
      expect(await none()).toEqual([])
      await page.click('#q-filters button:nth-of-type(3)')
      expect(await shown()).toEqual([])
      expect(await none()).toEqual(['No finding matches the filters.'])
      await page.click('#q-filters button:nth-of-type(4)')
      expect(await shown()).toEqual(['Accepted (Nit)'])
    })

    it('has no filter for accepted findings when there is none, and a text for no finding', async () => {
      const page = await open(data({}, { findings: FINDINGS.slice(0, 1) }))
      expect(await texts(page, '#q-filters button')).toHaveLength(3)
      const none = await open(data())
      expect(await texts(none, '#q-filters > *')).toEqual([])
      expect((await texts(none, '#q-findings'))[0]).toMatch(/^No finding\. /)
    })
  })

  describe('the trend', () => {
    const points = '#q-trend .q-point'
    const LABELS = '#q-trend text:not([text-anchor="end"][x="28"])'

    it('has the runs in the order of the commits, with the change of each point', async () => {
      const page = await open(
        data(
          {},
          {
            history: [
              run(1, 80, { commitTime: '2026-11-02T10:00:00Z' }),
              run(2, 70, { commitTime: '2026-11-01T10:00:00Z', id: undefined }),
              run(3, 80, { commitTime: '2026-11-02T10:00:00Z' }),
              run(4, 60),
              run(5, null),
            ],
          },
        ),
      )
      expect(await attrs(page, points, 'class')).toEqual([
        'q-point q-new',
        'q-point q-up',
        'q-point q-same',
        'q-point q-down',
      ])
      const titles = await texts(page, `${points} title`)
      expect(titles[0]).toContain(': 70 (UP from the base), 1 Important, 2 Nit. Report built')
      expect(titles[1]).toContain(': 80, +10 from the point before (UP')
      expect(titles[3]).toContain('−20 from the point before')
      expect(await texts(page, LABELS)).toEqual([
        'healthy',
        ...['abcdef2', 'Nov 1', 'abcdef1', 'Nov 2', 'abcdef3', 'Nov 2', 'abcdef4', 'Dec 1'],
      ])
      expect(await attrs(page, LABELS, 'text-anchor')).toEqual([
        'end',
        ...['start', 'start', 'middle', 'middle', 'middle', 'middle', 'end', 'end'],
      ])
      expect(
        (await attrs(page, '#q-trend .q-line', 'points'))[0]!.replace(/\d+\.\d+/g, n =>
          Number(n).toFixed(1),
        ),
      ).toBe('36,70.2 258.7,50.8 481.3,50.8 704,89.6')
      expect(await texts(page, '#q-trend tbody td:first-child')).toEqual([
        'abcdef4',
        'abcdef3',
        'abcdef1',
        'abcdef2',
      ])
      expect(await attrs(page, '#q-trend tbody a', 'href')).toEqual([
        '../r4/index.html',
        '../r3/index.html',
        '../r1/index.html',
      ])
    })

    it('has no label over a different label', async () => {
      for (const n of [2, 8, 9, 10, 17, 30]) {
        const history = Array.from({ length: n }, (_, i) => run(i + 1, 80))
        const page = await open(data({}, { history }))
        const labels = await page.evaluate<{ left: number; right: number; text: string }[]>(
          `[...document.querySelectorAll('#q-trend text[y="230"]')].map(t => { const b = t.getBBox(); return { left: b.x, right: b.x + b.width, text: t.textContent } })`,
        )
        labels
          .slice(1)
          .forEach((l, i) => expect(l.left, `${n} runs`).toBeGreaterThan(labels[i]!.right))
        expect(labels.at(-1)!.text).toBe(history.at(-1)!.head.slice(0, 7))
      }
    })

    it('has one point in the middle for one run, with the time, and a text for no run', async () => {
      const page = await open(data({}, { history: [run(1, 80)] }))
      expect(await attrs(page, points, 'cx')).toEqual(['370'])
      expect((await texts(page, LABELS)).map(t => t.replace('\u202f', ' '))).toEqual([
        'healthy',
        'abcdef1',
        '10:01 AM',
      ])
      expect(await attrs(page, LABELS, 'text-anchor')).toEqual(['end', 'middle', 'middle'])
      expect(await texts(page, '#q-trend .q-line')).toEqual([])
      expect(await texts(page, '#q-trend text[y="230"]')).toEqual(['abcdef1'])
      expect(await texts(page, '#q-trend text[y="244"]')).toHaveLength(1)
      expect((await texts(page, '#q-trend figcaption'))[0]).toMatch(/^One run\./)
      expect(await texts(await open(data()), '#q-trend')).toEqual([
        'No run of this branch has a score.',
      ])
    })
  })

  describe('the graph', () => {
    const node = (id: string, changed = false, more: object = {}) => ({
      id,
      changed,
      ce: { before: 1, after: 2 },
      ca: { before: null, after: 0 },
      instability: { before: 0.5, after: 1 },
      ...more,
    })
    const coupling = {
      nodes: [
        node('src/low.ts', true),
        node('src/top.ts', true),
        node('app/in.ts'),
        node('lib/out.ts', false, {
          ce: { before: null, after: null },
          ca: { before: 3, after: null },
          instability: { before: 1, after: 0 },
        }),
      ],
      edges: [
        { from: 'app/in.ts', to: 'src/top.ts', state: 'added' },
        { from: 'src/top.ts', to: 'lib/out.ts', state: 'removed' },
        { from: 'src/top.ts', to: 'src/low.ts', state: 'kept' },
        { from: 'src/low.ts', to: 'not/here.ts', state: 'kept' },
      ],
    }

    it('has the importers, the changed modules and the imports in three columns', async () => {
      const page = await open(data({ coupling }))
      const at = await page.evaluate<unknown[]>(
        `[...document.querySelectorAll('.q-node')].map(g => [g.querySelector('text').textContent, g.querySelector('circle').getAttribute('cx'), g.querySelector('circle').getAttribute('cy'), g.querySelector('text').getAttribute('text-anchor'), g.getAttribute('class')])`,
      )
      expect(at).toEqual([
        ['in.ts', '250', '80', 'end', 'q-node near'],
        ['top.ts', '430', '57', 'middle', 'q-node changed on near'],
        ['low.ts', '430', '103', 'middle', 'q-node changed near'],
        ['out.ts', '610', '80', 'start', 'q-node near'],
      ])
      expect(await attrs(page, '#q-graph > svg .q-edge', 'd')).toEqual([
        'M259,80 C336.5,80 336.5,57 414,57',
        'M439,57 C516.5,57 516.5,80 594,80',
        'M439,57 C520.5,57 527.5,103 446,103',
      ])
      expect(await attrs(page, '.q-head', 'points')).toEqual([
        '421,57 414,53 414,61',
        '601,80 594,76 594,84',
        '439,103 446,99 446,107',
      ])
      expect(await texts(page, '.q-legend span')).toHaveLength(3)
    })

    it('shows the numbers of the module that is picked, with the pointer or the keyboard', async () => {
      const page = await open(data({ coupling }))
      const facts = () => texts(page, '#q-node h3, #q-node dd')
      expect(await facts()).toEqual(['src/top.ts (changed)', '1 → 2', '0', '0.5 → 1'])
      expect(await attrs(page, '#q-node .q-dot', 'class')).toEqual(['q-dot q-down'])
      await page.click('.q-node:nth-of-type(4)')
      expect(await facts()).toEqual(['lib/out.ts', 'n/a', '3 → removed', '1 → 0'])
      expect(await texts(page, '#q-node .q-na')).toEqual(['n/a', '3 → removed'])
      expect(await attrs(page, '#q-node .q-dot', 'class')).toEqual(['q-dot q-up'])
      expect(await attrs(page, '.q-node', 'aria-pressed')).toEqual([
        'false',
        'false',
        'false',
        'true',
      ])
      expect(await attrs(page, '#q-graph > svg .q-edge', 'class')).toEqual([
        'q-edge added',
        'q-edge removed on',
        'q-edge kept',
      ])
      await page.press('.q-node:nth-of-type(1)', 'a')
      expect((await facts())[0]).toBe('lib/out.ts')
      await page.press('.q-node:nth-of-type(1)', 'Enter')
      expect((await facts())[0]).toBe('app/in.ts')
      await page.press('.q-node:nth-of-type(3)', ' ')
      expect((await facts())[0]).toBe('src/low.ts (changed)')
    })

    it('shows 14 modules of a column, and how many more there are', async () => {
      const nodes = Array.from({ length: 16 }, (_, i) => node(`m${i}.ts`, true))
      const page = await open(data({ coupling: { nodes, edges: [] } }))
      expect(await texts(page, '.q-node')).toHaveLength(14)
      expect(await texts(page, '#q-graph > svg > text')).toContain('and 2 more')
    })

    it('has a Markdown form, and a text for no graph', async () => {
      const page = await open(data({ coupling }))
      const markdown = (p: Page) => p.evaluate<string>(`window['#q-graph']()`)
      const text = await markdown(page)
      expect(text).toContain('  m1["src/low.ts"]:::changed\n')
      expect(text).toContain('  m3 ==>|new| m2\n  m2 -.->|removed| m4\n  m2 --> m1\n  classDef')
      expect(text).toContain('| `lib/out.ts` | No | n/a | 3 → removed | 1 → 0 |')
      const no = await open(data())
      expect(await markdown(no)).toMatch(/^The coupling was not measured/)
      expect(await texts(no, '#q-graph')).toEqual([await markdown(no)])
      const lone = await open(data({ coupling: { nodes: [], edges: [] } }))
      expect(await markdown(lone)).toMatch(/^The changed modules have no import/)
      expect(await texts(lone, '#q-graph')).toEqual([await markdown(lone)])
    })
  })
})
