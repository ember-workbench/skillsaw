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
      `<!doctype html><meta charset="utf-8"><style>[hidden]{display:none!important}:root{--ink:#111;--ok:#0a0;--ok-bg:#efe;--warn:#a60;--warn-bg:#ffe;--bad:#a00;--bad-bg:#fee;--font-sans:sans-serif}${asset('prd.css')}</style>
<body><main class="sheet">${body}</main><script src="${script}"></script><script>${inlineJs(asset('prd.js'))}</script></body>`,
    )
    await page.goto(pathToFileURL(path).href)
    return page
  }
  /** Opens the page, and waits for the two renders of each figure: at the start, and with the fonts. */
  const show = async (body: string) => {
    const page = await open(body)
    const state = () =>
      page.evaluate<string>(
        `document.fonts.ready.then(() => [...document.querySelectorAll('figure.uml')].every(f => f.querySelector('.uml-legend em, .uml-error')) ? document.querySelector('main').innerHTML : '')`,
      )
    for (let last = '', now = await state(); !now || now !== last; now = await state()) {
      last = now
      await page.waitForTimeout(200)
    }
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

  describe('the elements', () => {
    it('finds the nodes and the groups of a flowchart, with the colours of the diff', async () => {
      const code =
        'flowchart LR\n  A --> B:::added\n  subgraph G\n    C:::changed\n  end\n  B --> C\n  D:::removed'
      const page = await show(figure('f', code, { A: { title: 'The A' }, G: {} }))
      expect(await keys(page)).toEqual(['A', 'B', 'C', 'D', 'G'])
      expect(await texts(page, '.uml-legend > *')).toEqual([
        'Added',
        'Changed',
        'Removed',
        'Click any element for its explanation',
        '3 elements without an explanation',
        'Double-click to expand · drag to pan · ⌘/Ctrl + scroll to zoom',
      ])
      expect(
        await page.evaluate(
          `['A', 'B'].map(k => { const e = document.querySelector('[data-uml-key="' + k + '"]'); return [e.getAttribute('aria-label'), e.getAttribute('role'), e.getAttribute('tabindex'), e.classList.contains('uml-missing')] })`,
        ),
      ).toEqual([
        ['The A', 'button', '0', false],
        ['B', 'button', '0', true],
      ])
      const fills = await page.evaluate<string[]>(
        `['B', 'C', 'D'].map(k => getComputedStyle(document.querySelector('[data-uml-key="' + k + '"] rect')).fill)`,
      )
      expect(fills).toEqual(['rgb(238, 255, 238)', 'rgb(255, 255, 238)', 'rgb(255, 238, 238)'])
    })

    it('finds the elements of each different type', async () => {
      const page = await show(
        figure(
          'st',
          'stateDiagram-v2\n  [*] --> Open\n  Open --> Shut\n  state Open {\n    [*] --> In\n  }\n  Go_end --> Shut',
        ) +
          figure('er', 'erDiagram\n  TEAM ||--o{ UPLOAD : has') +
          figure('cl', 'classDiagram\n  class Upload\n  Base <|-- Upload') +
          figure('pie', 'pie\n  "Cats" : 3\n  "Dogs" : 2', { Cats: { title: 'C' }, Birds: {} }) +
          figure(
            'ga',
            'gantt\n  dateFormat YYYY-MM-DD\n  section Team\n  Task one :a1, 2026-01-05, 5d',
          ),
      )
      expect(await keys(page, '#st')).toEqual(['Go_end', 'In', 'Open', 'Shut'])
      expect(await keys(page, '#er')).toEqual(['TEAM', 'UPLOAD'])
      expect(await keys(page, '#cl')).toEqual(['Base', 'Upload'])
      expect(await keys(page, '#pie')).toEqual(['Cats'])
      expect(await keys(page, '#ga')).toEqual(['Task one', 'Team'])
      expect(await texts(page, '#pie .missing')).toEqual([])
    })

    it('marks the difference of an ER diagram in each state', async () => {
      const page = await show(
        figure('er', {
          current: 'erDiagram\n  OLD { int id }\n  SAME { int id }\n  MORE { int id }',
          proposed: 'erDiagram\n  NEW { int id }\n  SAME { int id }\n  MORE { int id\n string b }',
        }),
      )
      const legend = () => texts(page, '.uml-legend > span:not(.linked, .missing)')
      const marked = () =>
        page.evaluate(
          `[...document.querySelectorAll('[class*="uml-diff-"]')].map(e => e.dataset.umlKey + ' ' + /uml-diff-(\\w+)/.exec(e.getAttribute('class'))[1])`,
        )
      expect([await legend(), await marked()]).toEqual([['Removed'], ['OLD removed']])
      expect(await texts(page, '[data-state]:not(script)')).toEqual(['Current', 'Proposed'])
      await page.click('button[data-state="proposed"]')
      await page.waitForSelector('[data-uml-key="NEW"]')
      expect(await legend()).toEqual(['Added', 'Changed'])
      expect(await marked()).toEqual(['NEW added', 'MORE changed'])
      expect(
        await page
          .locator('button[data-state]')
          .evaluateAll(l => l.map(b => b.getAttribute('aria-pressed'))),
      ).toEqual(['false', 'true'])
    })
  })

  it('takes a visible label only where Mermaid gives no ids to the check', async () => {
    const page = await show(
      figure('f', 'flowchart LR\n  A[Nice] --> B', { Nice: { title: 'No' } }) +
        figure('p', 'pie title Pets\n  "Cats" : 3\n  "Dogs" : 2', { Pets: {}, Cats: {} }),
    )
    expect(await keys(page, '#f')).toEqual(['A', 'B'])
    // The title is in the group of the full chart, so the element is the text itself.
    expect(
      await page.evaluate(
        `['Pets', 'Cats'].map(k => document.querySelector('[data-uml-key="' + k + '"]').tagName)`,
      ),
    ).toEqual(['text', 'g'])
  })

  it('keeps the explanation open when the theme changes, and fits when the page gets narrow', async () => {
    const page = await show(figure('f', 'flowchart LR\n  A --> B --> C --> D --> E --> F'))
    await page.click('[data-uml-key="B"]')
    const id = await page.getAttribute('.uml-view svg', 'id')
    await page.evaluate(`document.dispatchEvent(new Event('skillsaw:theme'))`)
    await page.waitForFunction(`document.querySelector('.uml-view svg')?.id !== '${id}'`)
    await page.waitForSelector('.uml-sel')
    expect(await page.innerText('.uml-panel h4 span')).toBe('B')
    const width = () =>
      page.evaluate<number>(`document.querySelector('.uml-view svg').getBoundingClientRect().width`)
    expect(await width()).toBeGreaterThan(500)
    await page.evaluate(`document.querySelector('main').style.width = '400px'`)
    await page.waitForFunction(
      `document.querySelector('.uml-view svg').getBoundingClientRect().width <= 400`,
    )
  })

  describe('the panel', () => {
    const DETAILS = {
      A: {
        title: 'The <A>',
        why: 'Fast',
        body: 'One\n\nTwo',
        reqs: ['FR-1', 'FR-9'],
        paths: ['src/a.ts'],
      },
    }

    it('shows the explanation of an element, and closes', async () => {
      const page = await show(
        '<article id="FR-1"><h3>FR-1 Upload</h3></article>' +
          figure('f', 'flowchart LR\n  A --> B', DETAILS),
      )
      await page.click('[data-uml-key="A"]')
      expect(await page.innerHTML('.uml-panel')).toBe(
        '<h4><span>The &lt;A&gt;</span><button type="button" aria-label="Close details">Close</button></h4>' +
          '<div class="overline">Why</div><p class="why">Fast</p><p>One</p><p>Two</p>' +
          '<div class="overline">Requirements</div><ul class="chips"><li><a href="#FR-1"><code>FR-1</code></a> Upload</li><li><a href="#FR-9"><code>FR-9</code></a></li></ul>' +
          '<div class="overline">Code</div><ul class="chips"><li><code class="path">src/a.ts</code></li></ul>',
      )
      expect(await page.locator('.uml-sel').count()).toBe(1)
      await page.focus('[data-uml-key="B"]')
      await page.keyboard.press('Enter')
      expect(await texts(page, '.uml-panel h4 span, .uml-panel p')).toEqual([
        'B',
        `Add "B" to this figure's uml-details.`,
      ])
      expect(await page.locator('.uml-panel.is-missing').count()).toBe(1)
      await page.click('.uml-panel button')
      expect(await page.isVisible('.uml-panel')).toBe(false)
      expect(await page.locator('.uml-sel').count()).toBe(0)
    })

    it('links a requirement of an ADR to its PRD', async () => {
      const page = await show(
        '<dl><dd data-meta="prd"><a href="../prd/x.html">x</a></dd></dl>' +
          figure('f', 'flowchart LR\n  A --> B', DETAILS),
      )
      await page.click('[data-uml-key="A"]')
      expect(
        await page.locator('.uml-panel a').evaluateAll(l => l.map(a => a.getAttribute('href'))),
      ).toEqual(['../prd/x.html#FR-1', '../prd/x.html#FR-9'])
    })

    it('shows a tip and lights the element that the pointer is on', async () => {
      const page = await show(
        figure('f', 'flowchart LR\n  A --> B', { A: { title: 'Ay', summary: 'Sum' } }),
      )
      await page.hover('[data-uml-key="A"]')
      expect(await page.innerHTML('.uml-tip')).toBe('<b>Ay</b>Sum')
      expect(await page.isVisible('.uml-tip')).toBe(true)
      expect(await page.locator('.uml-hover').count()).toBe(1)
      await page.mouse.move(1, 1)
      expect(await page.isVisible('.uml-tip')).toBe(false)
      expect(await page.locator('.uml-hover').count()).toBe(0)
    })
  })

  it('goes through the steps of a sequence', async () => {
    const page = await show(
      figure(
        's',
        'sequenceDiagram\n  participant B as Browser\n  B->>API: Ask\n  API-->>B: Tell\n  B->>API: End',
        { Browser: { title: 'The browser' }, 1: { title: 'It asks' } },
      ),
    )
    expect(await keys(page)).toEqual(['1', '2', '3', 'API', 'Browser'])
    const label = () => texts(page, '.uml-step-label')
    const state = async () => [
      ...(await label()),
      await page.locator('.uml-dim').count(),
      await page.locator('.uml-now').count(),
      (await page.isVisible('.uml-panel')) && (await page.innerText('.uml-panel h4 span')),
    ]
    expect(await state()).toEqual(['3 steps', 0, 0, false])
    await page.click('[data-step="next"]')
    expect(await state()).toEqual(['1 / 3: Ask', 4, 2, 'It asks'])
    expect(await texts(page, '.uml-panel .overline')).toEqual(['Step 1 of 3'])
    await page.click('[data-step="next"]')
    expect(await state()).toEqual(['2 / 3: Tell', 2, 2, 'Step 2'])
    await page.click('[data-step="prev"]')
    await page.click('[data-step="prev"]')
    expect((await state())[0]).toBe('1 / 3: Ask')
    await page.evaluate(`document.querySelector('text.messageText:last-of-type')`)
    await page.locator('[data-uml-key="3"]').last().click({ force: true })
    expect((await state())[0]).toBe('3 / 3: End')
    await page.click('[data-step="next"]')
    expect((await state())[0]).toBe('3 / 3: End')
    await page.click('[data-step="first"]')
    await page.click('.uml-panel button')
    expect(await state()).toEqual(['3 steps', 0, 0, false])
    await page.click('[data-step="next"]')
    await page.click('[data-step="all"]')
    expect((await state()).slice(0, 3)).toEqual(['3 steps', 0, 0])
    expect(await page.getAttribute('[data-step="all"]', 'aria-pressed')).toBe('true')
  })

  describe('the view', () => {
    const scale = (page: Page) =>
      page.evaluate<number[]>(
        `document.querySelector('.uml-view svg').style.transform.match(/-?[\\d.]+/g).map(n => Math.round(n * 100) / 100)`,
      )

    it('zooms, moves and fits with the buttons, the keys and the wheel', async () => {
      const page = await show(figure('f', 'flowchart LR\n  A --> B'))
      const [x0, y0, k0] = await scale(page)
      expect(k0).toBe(1)
      await page.click('[data-z="in"]')
      expect((await scale(page))[2]).toBe(1.25)
      await page.click('[data-z="out"]')
      expect((await scale(page))[2]).toBe(1)
      await page.focus('.uml-view')
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.press('ArrowUp')
      await page.keyboard.press('ArrowUp')
      await page.keyboard.press('ArrowDown')
      expect(await scale(page)).toEqual([x0! + 40, y0! + 40, 1])
      await page.keyboard.press('=')
      await page.keyboard.press('+')
      await page.keyboard.press('-')
      expect((await scale(page))[2]).toBe(1.25)
      await page.keyboard.press('0')
      expect(await scale(page)).toEqual([x0, y0, 1])
      for (let i = 0; i < 12; i++) await page.click('[data-z="in"]')
      expect((await scale(page))[2]).toBe(6)
      await page.click('[data-z="fit"]')
      await page.hover('.uml-view')
      await page.mouse.wheel(0, 100)
      expect((await scale(page))[2]).toBe(1)
      await page.keyboard.down('Control')
      await page.mouse.wheel(0, -100)
      await page.keyboard.up('Control')
      await page.waitForFunction(
        `!document.querySelector('.uml-view svg').style.transform.includes('scale(1)')`,
      )
      expect((await scale(page))[2]).toBe(1.28)
    })

    it('drags with the pointer, and a drag is not a click on an element', async () => {
      const page = await show(figure('f', 'flowchart LR\n  A --> B'))
      const [x, y] = await scale(page)
      const a = (await page.locator('[data-uml-key="A"]').boundingBox())!
      await page.mouse.move(a.x + 10, a.y + 10)
      await page.mouse.down()
      await page.mouse.move(a.x + 12, a.y + 10)
      expect(await page.locator('.uml-view.dragging').count()).toBe(0)
      await page.mouse.move(a.x + 40, a.y + 30)
      expect(await page.locator('.uml-view.dragging').count()).toBe(1)
      await page.mouse.up()
      expect(await scale(page)).toEqual([x! + 30, y! + 20, 1])
      expect(await page.locator('.uml-view.dragging').count()).toBe(0)
      expect(await page.isVisible('.uml-panel')).toBe(false)
      await page.click('[data-uml-key="A"]')
      expect(await page.isVisible('.uml-panel')).toBe(true)
    })

    it('fills the screen, keeps the focus in, and gives it back', async () => {
      const page = await show(
        '<button id="before">b</button>' + figure('f', 'flowchart LR\n  A --> B'),
      )
      const full = () => page.locator('.uml.is-full').count()
      const focus = () =>
        page.evaluate(`document.activeElement.className + (document.activeElement.dataset.z ?? '')`)
      await page.click('[data-z="full"]')
      await page.waitForTimeout(100)
      expect(await full()).toBe(1)
      expect(await page.evaluate('document.body.style.overflow')).toBe('hidden')
      expect((await scale(page))[2]).toBe(3)
      expect(await focus()).toBe('uml-view')
      const tall = await show(figure('t', 'flowchart TB\n  A --> B --> C --> D --> E --> F --> G'))
      await tall.click('[data-z="full"]')
      await tall.waitForFunction(
        `Math.abs(document.querySelector('.uml-view').clientHeight - document.querySelector('.uml-view svg').getBoundingClientRect().height) < 1`,
      )
      await page.focus('[data-z="out"]')
      await page.keyboard.press('Shift+Tab')
      expect(await page.evaluate('document.activeElement.dataset.umlKey')).toBe('B')
      await page.keyboard.press('Tab')
      expect(await focus()).toBe('out')
      await page.keyboard.press('Escape')
      expect(await full()).toBe(0)
      expect(await page.evaluate('document.body.style.overflow')).toBe('')
      expect(await focus()).toBe('full')
      await page.dblclick('.uml-view', { position: { x: 5, y: 5 } })
      expect(await full()).toBe(1)
    })
  })

  describe('an error', () => {
    it('shows in the figure, and the other figures show', async () => {
      const page = await show(
        '<figure class="uml" id="no"></figure>' +
          figure('bad', 'flowchart LR\n  A --> ((') +
          figure('ok', 'flowchart LR\n  A --> B'),
      )
      expect((await texts(page, '#no .uml-error'))[0]).toContain(
        'it has no <script type="text/x-mermaid"> source',
      )
      expect((await texts(page, '#bad .uml-error'))[0]).toContain(
        'This diagram did not render. Mermaid said:',
      )
      expect(await keys(page, '#ok')).toEqual(['A', 'B'])
      expect(await page.locator('body > [id^="d"]').count()).toBe(0)
    })

    it('says when Mermaid is not there', async () => {
      const page = await open(figure('f', 'flowchart LR\n  A --> B'), 'none.js')
      expect(await texts(page, '.uml-error')).toEqual([
        'Mermaid is missing. Run the build command of skillsaw on this file.',
      ])
    })
  })

  it('shows the facts of the work items and of the future work, and the chart', async () => {
    const page = await show(
      `<article id="FR-1"><h3><code>FR-1</code> Upload</h3></article>
<article class="work" id="WI-1" data-team="Core" data-estimate="2" data-estimate-min="1" data-estimate-max="3" data-reqs="FR-1" data-state="in-progress" data-issue="https://t.test/i/AB-12?x"><h3><span class="work-id">WI-1</span> Model <span class="pts">2</span></h3><p>Body.</p></article>
<article class="work" id="WI-2" data-depends="WI-1" data-state="done" data-issue="x"><h3>Page <span data-status="up">Done</span></h3><div class="more-body"></div></article>
<article class="future" id="SP-1" data-kind="spike" data-timebox="2 days" data-reqs="FR-1"></article>
<article class="future" id="SG-1" data-depends="WI-1"></article>
<figure class="work-graph" id="w"></figure>`,
    )
    expect(await texts(page, '#WI-1 .work-meta dd')).toEqual([
      'FR-1',
      'None',
      '2 days (range 1 to 3)',
      'In progress',
      'Core',
      'AB-12',
    ])
    expect(await texts(page, '#WI-2 .more-body dd')).toEqual([
      '',
      'WI-1',
      'No estimate',
      '',
      'No issue yet',
    ])
    expect(await texts(page, '#SP-1 dd')).toEqual(['Spike', '2 days', 'FR-1', 'None'])
    expect(await texts(page, '#SG-1 dd')).toEqual(['Stretch goal', 'None', 'WI-1'])
    expect(await texts(page, '#w .uml-title')).toEqual([
      'Work items · 2 items · 2 days · bar length is days',
    ])
    expect(JSON.parse((await texts(page, '#w .uml-details'))[0]!)).toEqual({
      Core: { title: 'Core', summary: '1 item · 2 days', body: 'WI-1 Model' },
      Unassigned: { title: 'Unassigned', summary: '1 item · 0 days', body: 'WI-2 Page' },
      'WI-1': {
        title: 'WI-1 · Model',
        summary: '2 days · Core',
        body: 'Body.\n\nCovers: FR-1 Upload',
        reqs: ['FR-1'],
      },
      'WI-2': { title: 'WI-2 · Page', summary: 'No estimate ·  · after WI-1', body: '', reqs: [] },
    })
  })
})
