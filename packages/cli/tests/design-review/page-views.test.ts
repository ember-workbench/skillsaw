import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Step } from '../../src/design-review/core'
import { openWith, pageUrl, type PageData, type Runtime } from './page-helpers'

// Each view of the design review page, with each type of step and stage.
describe('the views of the design review page', { timeout: 60_000 }, () => {
  let browser: Browser
  beforeAll(async () => {
    browser = await chromium.launch()
  }, 60_000)
  afterAll(() => browser?.close(), 60_000)

  const step = (id: string, type: string, more: object = {}) =>
    ({ id, section: 'S', type, title: `T ${id}`, prompt: `P ${id}`, variants: [], ...more }) as Step
  const stage = (id: string, of?: object) =>
    step(id, 'text', { variants: [{ key: 'proposal', label: 'L', ...(of ? { stage: of } : {}) }] })
  const ANA = { me: { name: 'Ana', role: 'design' } }
  const steps = (list: Step[], more: PageData = {}): PageData => ({
    ...more,
    active: list.map(s => s.id),
    review: { steps: list, ...more.review },
  })
  const open = async (
    data: PageData,
    hash = '',
    saved: Record<string, unknown> = ANA,
    runtime: Runtime | null = null,
  ) => (await openWith(browser, pageUrl({}, data) + hash, runtime, saved)).page
  const texts = (page: Page, selector: string) => page.locator(selector).allInnerTexts()
  const attrs = (page: Page, selector: string, name: string) =>
    page.locator(selector).evaluateAll((all, n) => all.map(e => e.getAttribute(n)), name)
  const saved = (page: Page, key = 'r1:name:Ana') =>
    page.evaluate(
      k => JSON.parse(localStorage.getItem(`skillsaw-review:2026-12-02-shelf:${k}`) ?? 'null'),
      key,
    ) as Promise<Record<string, { value: unknown; note?: string }>>
  const view = (page: Page) => page.evaluate('document.body.dataset.view') as Promise<string>

  describe('a step', () => {
    it('ranks the choices with the buttons', async () => {
      const page = await open(steps([step('r', 'rank', { choices: ['a', 'b', 'c'] })]), '#r')
      const down = (n: number) => page.click(`.dr-rank li:nth-child(${n}) [aria-label$="down"]`)
      expect(await texts(page, '.dr-rank span')).toEqual(['a', 'b', 'c'])
      expect(await attrs(page, '.dr-rank button', 'disabled')).toEqual([
        '',
        null,
        null,
        null,
        null,
        '',
      ])
      await page.click('.dr-answer .dr-go')
      expect((await saved(page)).r!.value).toEqual(['a', 'b', 'c'])
      expect(await page.locator('.dr-answer .dr-go').count()).toBe(0)
      await down(1)
      await page.click('.dr-rank li:nth-child(3) [aria-label="Move c up"]')
      expect((await saved(page)).r!.value).toEqual(['b', 'c', 'a'])
    })

    it('takes a number of the scale, and keeps the note', async () => {
      const scale = { low: 'bad', high: 'good' }
      const page = await open(steps([step('s', 'scale', { scale })]), '#s')
      expect(await texts(page, '.dr-choices .dr-small')).toEqual(['1 = bad · 5 = good'])
      expect(await attrs(page, '#note', 'placeholder')).toEqual(['Optional'])
      expect(await texts(page, '.dr-note label')).toEqual(['Note (optional)'])
      await page.fill('#note', 'Because')
      await page.click('.dr-choices button:nth-of-type(4)')
      expect((await saved(page)).s).toMatchObject({ value: 4, note: 'Because' })
      expect(await attrs(page, '.dr-choices button', 'aria-pressed')).toEqual([
        'false',
        'false',
        'false',
        'true',
        'false',
      ])
      await page.locator('#note').blur()
      await page.keyboard.press('9')
      expect((await saved(page)).s!.value).toBe(4)
      await page.keyboard.press('Control+2')
      expect((await saved(page)).s!.value).toBe(4)
      await page.focus('#note')
      await page.keyboard.press('2')
      expect((await saved(page)).s!.value).toBe(4)
    })

    it('asks for a note, and flips the options with the letters', async () => {
      const text = (t: string) => ({ kind: 'text', text: t })
      const variants = [
        { key: 'A', label: 'First', stage: text('one\n\ntwo') },
        { key: 'B', label: 'Second', stage: text('three') },
      ]
      const page = await open(steps([step('o', 'compare', { variants })]), '#o')
      expect(await texts(page, '.dr-seg button')).toEqual(['A: First\nA', 'B: Second\nB'])
      expect(await page.locator('.dr-flag-variant').allTextContents()).toEqual(['Option A: First'])
      expect(await texts(page, '.dr-stage p')).toEqual(['one', 'two'])
      await page.keyboard.press('b')
      expect(await page.locator('.dr-flag-variant').allTextContents()).toEqual(['Option B: Second'])
      expect(await attrs(page, '.dr-seg button', 'aria-pressed')).toEqual(['false', 'true'])
      await page.click('.dr-seg button:nth-child(1)')
      expect(await texts(page, '.dr-stage p')).toEqual(['one', 'two'])
      expect(await saved(page)).toBeNull()
      // The verdict set of the sample asks for a note for "Needs change".
      const need = await open({}, '#shelf')
      expect(await texts(need, '.dr-seg button')).toEqual(['Now\nN', 'Proposed\nP'])
      await need.keyboard.press('3')
      expect(await texts(need, '.dr-note label')).toEqual(['Note (necessary)'])
      expect(await attrs(need, '#note', 'placeholder')).toEqual([
        'Necessary: what must change, and why?',
      ])
      expect(await texts(need, '.dr-warn')).toEqual([
        'Write a note: it is necessary for "Needs change".',
      ])
      expect(await attrs(need, '.dr-note', 'class')).toEqual(['dr-note needed'])
      expect(await attrs(need, '.dr-rail-step .dr-dot', 'class')).toEqual([
        'dr-dot part',
        'dr-dot ',
      ])
    })

    it('shows each type of stage', async () => {
      const list = [
        stage('none'),
        stage('image', { kind: 'image', src: 'x.png' }),
        stage('alt', { kind: 'image', src: 'x.png', alt: 'A shelf' }),
        stage('code', { kind: 'code', text: 'let a' }),
        stage('mermaid', { kind: 'mermaid', text: 'flowchart' }),
        stage('bad', { kind: 'url', src: 'javascript:alert(1)' }),
        stage('url', { kind: 'url', src: 'http://localhost:1/app' }),
        stage('mockup', { kind: 'mockup', src: 'stages/a.html', width: 600 }),
        step('empty', 'text'),
      ]
      const page = await open(steps(list), '#none')
      const seen: string[] = []
      for (const _ of list) {
        seen.push(
          await page.evaluate(
            `(() => { const e = document.querySelector('.dr-variant').children[1]; return e ? e.className + '|' + (e.querySelector('img, iframe')?.outerHTML ?? e.innerText.replace(/\\s+/g, ' ')) + '|' + (e.nextElementSibling?.outerHTML ?? '') : 'no variant' })()`,
          ),
        )
        await page.click('.dr-nav button:last-child')
      }
      const frame = (src: string, width: number, sandbox: string) =>
        `dr-stage dr-frame|<iframe src="${src}" title="The design of this variant" width="${width}" height="760" sandbox="${sandbox}"></iframe>`
      const at = (href: string, text: string) =>
        `|<a href="${href}" target="_blank" rel="noopener noreferrer" class="dr-open">${text} ↗</a>`
      expect(seen).toEqual([
        'dr-stage dr-empty|This variant has no picture.|',
        'dr-stage dr-image|<img src="x.png" alt="The design of this variant">|',
        'dr-stage dr-image|<img src="x.png" alt="A shelf">|',
        'dr-stage dr-code|let a|',
        'dr-stage dr-code|Mermaid source flowchart|',
        'dr-stage dr-empty|This link is not safe to open: javascript:alert(1)|',
        frame('http://localhost:1/app', 1280, 'allow-scripts allow-forms') +
          at('http://localhost:1/app', 'Open this app in a new tab'),
        frame('stages/a.html', 600, 'allow-scripts') +
          at('stages/a.html', 'Open this design at full size'),
        'no variant',
      ])
      expect(await view(page)).toBe('mine')
    })

    it('shows the reason with each type of evidence', async () => {
      const evidence = [
        { ref: 'a.ts:1', href: 'https://a.test/a' },
        { ref: 'b.ts:2', path: 'src/b.ts' },
        { ref: 'c.ts', href: 'javascript:1' },
      ]
      const page = await open(steps([step('e', 'text', { reason: 'It is slow.', evidence })]), '#e')
      expect(await page.innerHTML('.dr-why')).toBe(
        '<strong>Why: </strong>It is slow.<ul class="dr-evidence">' +
          '<li><a href="https://a.test/a" target="_blank" rel="noopener noreferrer"><code>a.ts:1</code></a></li>' +
          '<li><code>b.ts:2</code><span class="dr-small"> src/b.ts</span></li>' +
          '<li><span><code>c.ts</code></span></li></ul>',
      )
    })
  })

  describe('the way through the page', () => {
    it('needs a name and a role before a step', async () => {
      const page = await open({}, '#words', {})
      const focus = () => page.evaluate('document.activeElement.id')
      expect(await view(page)).toBe('intro')
      await page.click('.dr-rail-step')
      expect(await view(page)).toBe('intro')
      await page.click('#start')
      expect(await focus()).toBe('who-name')
      await page.fill('#who-name', ' Bo ')
      await page.click('#start')
      expect(await focus()).toBe('who-role')
      await page.selectOption('#who-role', 'other')
      expect(await texts(page, '#start')).toEqual(['Start the review'])
      await page.click('#start')
      expect(await saved(page, 'me')).toEqual({ name: 'Bo', role: 'other' })
      expect(page.url()).toMatch(/#shelf$/)
    })

    it('moves with the keys, the hash and the rail, and opens the menu', async () => {
      const page = await open({}, '#shelf')
      await page.keyboard.press('ArrowLeft')
      expect([await view(page), page.url().split('#')[1]]).toEqual(['intro', 'intro'])
      await page.keyboard.press('ArrowLeft')
      expect(await view(page)).toBe('intro')
      await page.keyboard.press('1')
      expect(await saved(page)).toBeNull()
      await page.evaluate(`location.hash = 'summary'`)
      await page.waitForSelector('.dr-mine')
      await page.keyboard.press('ArrowRight')
      expect([await view(page), page.url().split('#')[1]]).toEqual(['mine', 'summary'])
      await page.evaluate(`location.hash = 'words'`)
      await page.waitForSelector('.dr-step')
      expect(await attrs(page, '.dr-rail-step', 'aria-current')).toEqual([null, 'step', null])
      await page.evaluate(`document.querySelector('.dr-menu').click()`)
      expect(await page.evaluate(`document.body.classList.contains('dr-menu-open')`)).toBe(true)
      await page.click('.dr-rail-title')
      expect(await page.evaluate(`document.body.classList.contains('dr-menu-open')`)).toBe(false)
      expect(await texts(page, '#rail .overline')).toEqual(['Screens', 'Other'])
    })

    it('saves a note that has the focus when a key or a button leaves the step', async () => {
      const page = await open({}, '#words')
      await page.fill('#note', 'Kept')
      await page.evaluate(`document.querySelector('.dr-nav button').click()`)
      expect((await saved(page)).words!.value).toBe('Kept')
    })

    it('lists the answers with their state', async () => {
      const answers = {
        r: { value: ['b', 'a'] },
        p: { value: 'x', note: 'Why' },
        q: { value: 'gone' },
        t: { value: 'Text', note: 'not shown' },
      }
      const list = [
        step('r', 'rank', { choices: ['a', 'b'] }),
        step('p', 'pick', { choices: ['x', 'y'] }),
        step('q', 'pick', { choices: ['x', 'y'] }),
        step('t', 'text'),
        step('n', 'text'),
      ]
      const page = await open(steps(list), '#summary', { ...ANA, 'r1:name:Ana': answers })
      const cells = await texts(page, '.dr-mine td')
      expect([0, 1, 2, 3, 4].map(i => cells.slice(i * 4 + 1, i * 4 + 4))).toEqual([
        ['b > a', '', 'Done'],
        ['x', 'Why', 'Done'],
        ['gone', '', 'the answer is not a choice of the step'],
        ['Text', '', 'Done'],
        ['No answer', '', 'no answer'],
      ])
      expect(await texts(page, '.dr-mine h2')).toEqual(['3 of 5 steps answered'])
    })
  })

  describe('the first view and the results', () => {
    it('has the facts of the review', async () => {
      const facts = async (data: PageData) => texts(await open(data), '.dr-facts dd')
      const one = await facts({
        review: { deadline: '2026-12-24', steps: [step('a', 'text')] },
        active: ['a'],
      })
      expect(one[0]).toBe('Sam Rivera')
      expect(one[1]).toMatch(/^About \d+ minutes?: 1 step\.$/)
      expect(one[2]).toBe('2026-12-24')
      const two = await facts({ round: 2 })
      expect(two[1]).toMatch(/: 2 steps that changed since round 1\.$/)
      expect(two[2]).toBe('None')
    })

    const response = (reviewer: string, more: object) => ({
      reviewer,
      role: 'design',
      round: 1,
      updated: '2026-12-02T10:00:00.000Z',
      signedIn: false,
      ...more,
    })
    const list = [
      step('p', 'pick', { choices: ['x', 'y'] }),
      step('r', 'rank', { choices: ['a', 'b'] }),
      step('t', 'text'),
    ]
    const time = '2026-12-02T10:00:00.000Z'
    const responses = [
      response('Ana', {
        answers: {
          p: { value: 'x', note: 'Good', time },
          r: { value: ['b', 'a'], note: '', time },
          t: { value: 'Words', note: '', time },
        },
      }),
      response('u_1', {
        role: 'product',
        signedIn: true,
        answers: { p: { value: 'y', note: '', time } },
      }),
      response('u_2', { round: 1, role: 'other', signedIn: true, answers: {} }),
    ]

    it('shows the counts, the texts, the notes and one reviewer', async () => {
      const page = await open(steps(list, { responses, review: { status: 'closed' } }), '#p')
      expect([await view(page), page.url().split('#')[1]]).toEqual(['results', 'p'])
      expect(await texts(page, '.dr-results > h2')).toEqual(['3 reviewers · 1 split'])
      expect(await attrs(page, '.dr-result', 'class')).toEqual([
        'dr-result card split',
        'dr-result card',
        'dr-result card',
      ])
      expect(await texts(page, '.dr-result h3 + .dr-small')).toEqual([
        '2 answers · S',
        '1 answer · S',
        '1 answer · S',
      ])
      expect(await attrs(page, '.dr-bar i', 'style')).toEqual([
        '--w:50%',
        '--w:50%',
        '--w:0%',
        '--w:100%',
      ])
      expect(await attrs(page, '.dr-bar', 'class')).toEqual([
        'dr-bar top',
        'dr-bar',
        'dr-bar',
        'dr-bar top',
      ])
      expect(await texts(page, '.dr-bar span')).toEqual([
        'x',
        'y',
        'a (first place)',
        'b (first place)',
      ])
      expect(await texts(page, '.dr-texts li')).toEqual(['Ana (Design): Words'])
      expect(await texts(page, '.dr-notes')).toEqual([expect.stringContaining('Ana · x: Good')])
      expect(await texts(page, '#reviewer option')).toEqual([
        'Ana (Design, round 1)',
        'Signed-in reviewer 1 (Product, round 1)',
        'Signed-in reviewer 2 (Other, round 1)',
      ])
      await page.selectOption('#reviewer', '1')
      expect(await texts(page, '.dr-each td')).toEqual([
        ...['T p', 'y', ''],
        ...['T r', 'No answer', ''],
        ...['T t', 'No answer', ''],
      ])
      expect(await texts(page, '#rail .dr-count, #rail .dr-rail-sum')).toEqual([
        'Closed · round 1',
        'Results',
      ])
      // A closed review takes no answer.
      await page.keyboard.press('1')
      await page.click('.dr-rail-step')
      expect(await view(page)).toBe('results')
      expect(await saved(page)).toBeNull()
    })

    it('has a text for no answer, and a link to the results on the first view', async () => {
      const page = await open({ review: { status: 'applied' } })
      expect(await texts(page, '.callout.ok')).toEqual([
        'The owner closed this review. See the results.',
      ])
      expect(await page.locator('.dr-who').count()).toBe(0)
      await page.click('.callout.ok a')
      await page.waitForSelector('.dr-results')
      expect(await texts(page, '.dr-results > p')).toEqual(['No answers are in the page yet.'])
      expect(await page.locator('.dr-each').count()).toBe(0)
    })
  })

  describe('on claude.ai', () => {
    const owner = { id: 'u_sam', name: '', canEdit: true }

    it('shows the owner the progress, and the names', async () => {
      const page = await open({}, '', {}, { me: owner })
      await page.waitForSelector('#owner')
      expect(await texts(page, '#owner > p:not(.dr-small)')).toEqual(['Nobody answered yet.'])
      expect(await texts(page, '.dr-who p')).toEqual(['You are signed in as a claude.ai user.'])
      await page.evaluate(
        `__rt.put('responses/u_bo', { role: 'product', rounds: { 1: { answers: { words: { value: 'w', note: '', time: '' } }, updated: '2026-12-02T10:11:12Z' }, 2: { answers: {} } } })`,
      )
      await page.waitForSelector('.dr-progress tbody tr')
      expect(await texts(page, '.dr-progress td')).toEqual([
        'Name of u_bo',
        'Product',
        '1 of 2',
        '2026-12-02 10:11',
      ])
      await page.evaluate(`__rt.put('meta/state', { status: 'closed', round: 2 })`)
      expect(await page.locator('#close').count()).toBe(1)
      await page.evaluate(`__rt.put('meta/state', { status: 'closed', round: 1 })`)
      await page.waitForSelector('.callout.ok')
      expect(await page.locator('#close').count()).toBe(0)
    })

    it('takes the role and the answers of the row, then says when a write fails', async () => {
      const docs = {
        'responses/u_ana': {
          role: 'product',
          rounds: { 1: { answers: { words: { value: 'From the row', note: '', time: '1' } } } },
        },
      }
      const page = await open({}, '', {}, { docs })
      await page.waitForFunction(`document.getElementById('who-role')?.value === 'product'`)
      expect(await texts(page, '#start')).toEqual(['Continue'])
      expect(await texts(page, '.dr-count')).toEqual(['1 of 2 answered · round 1'])
      await page.click('#start')
      expect(await texts(page, '#save')).toEqual(['Saved on claude.ai for the owner.'])
      expect(await saved(page, 'role:u_ana')).toBe('product')
      await page.evaluate(`__rt.fail.add('set responses/u_ana')`)
      await page.keyboard.press('1')
      await page.waitForFunction(
        `document.getElementById('save').textContent.startsWith('Not saved')`,
      )
      await page.evaluate(`__rt.fail.clear()`)
      await page.keyboard.press('2')
      await page.waitForFunction(
        `document.getElementById('save').textContent.startsWith('Saved on')`,
      )
    })

    it('says that nothing is on claude.ai when the row does not load', async () => {
      const page = await open(
        {},
        '#summary',
        { 'role:u_ana': 'design' },
        { fail: ['watch responses/u_ana'] },
      )
      await page.waitForFunction(
        `document.getElementById('save').textContent.startsWith('Not saved')`,
      )
      expect(await page.evaluate('__rt.sets')).toEqual([])
    })
  })

  it('names each step, and has no variant bar for one variant', async () => {
    const page = await open(
      steps([stage('a', { kind: 'text', text: 'x' }), step('b', 'text')]),
      '#a',
    )
    const names = async () => [
      ...(await page.locator('.dr-crumbs').allTextContents()),
      ...(await texts(page, '.dr-nav button')),
    ]
    expect(await names()).toEqual(['☰ StepsStep 1 of 2 · S', '← Back', 'Next →'])
    expect(await page.locator('.dr-seg').count()).toBe(0)
    await page.keyboard.press('ArrowRight')
    expect(await names()).toEqual(['☰ StepsStep 2 of 2 · S', '← Back', 'Your answers →'])
  })

  it('gives the theme to the mock-up, and fits it when the size of the window changes', async () => {
    const page = await open({}, '#shelf')
    const frame = page.frames().find(f => f !== page.mainFrame())!
    await frame.evaluate(
      `addEventListener('message', e => { window.__theme = e.data.skillsawTheme })`,
    )
    const theme = async (set: string) => {
      await page.evaluate(`${set}; document.dispatchEvent(new Event('skillsaw:theme'))`)
      await page.waitForTimeout(100)
      return frame.evaluate('window.__theme')
    }
    expect(await theme(`document.documentElement.dataset.theme = 'dark'`)).toBe('dark')
    expect(await theme(`delete document.documentElement.dataset.theme`)).toBe('light')
    const height = () => page.evaluate(`parseInt(document.querySelector('.dr-frame').style.height)`)
    const wide = (await height()) as number
    await page.setViewportSize({ width: 500, height: 800 })
    await page.waitForTimeout(200)
    expect(await height()).toBeLessThan(wide)
  })

  it('takes the height of the mock-up, in the limits', async () => {
    const page = await open({}, '#shelf')
    const height = async (n: number) => {
      const frame = page.frames().find(f => f !== page.mainFrame())!
      await frame.evaluate(`parent.postMessage({ skillsawHeight: ${n} }, '*')`)
      await page.waitForTimeout(100)
      return attrs(page, '.dr-frame iframe', 'height')
    }
    expect(await height(500)).toEqual(['500'])
    expect(await height(9000)).toEqual(['4000'])
    expect(await height(10)).toEqual(['200'])
    await page.evaluate(`window.postMessage({ skillsawHeight: 700 }, '*')`)
    await page.waitForTimeout(100)
    expect(await attrs(page, '.dr-frame iframe', 'height')).toEqual(['200'])
  })
})
