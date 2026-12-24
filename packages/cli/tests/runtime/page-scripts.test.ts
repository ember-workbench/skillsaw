import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assetDir } from '../../src/core/paths'
import { EFFECTS, found, launch, reason, urlOf, type Browser, type Page } from './browser'

const script = (area: string, name: string) =>
  `<script>${readFileSync(assetDir(area, name), 'utf8')}</script>`

describe.skipIf(!found)(`the small page scripts in a browser${reason}`, { timeout: 60_000 }, () => {
  let browser: Browser
  beforeAll(async () => {
    browser = await launch()
  }, 60_000)
  afterAll(() => browser?.close(), 60_000)

  async function open(html: string, hash = '', init = '') {
    const page = await browser.newPage()
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    await page.addInitScript(EFFECTS + init)
    await page.goto(urlOf(html) + hash)
    return { page, errors }
  }
  const text = (page: Page, selector: string) =>
    page.evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).textContent.trim()`)
  const get = <T>(page: Page, selector: string, expression: string) =>
    page.evaluate<T>(`(el => ${expression})(document.querySelector(${JSON.stringify(selector)}))`)
  const log = (page: Page) => page.evaluate<string[]>('__log')

  describe('qa-steps.js', () => {
    const check = (n: number, more = '') =>
      `<article class="check" id="QA-${n}" data-covers="FR-1 FR-${n}"${more}><h3><span class="qa-title"> Check ${n} </span></h3>
<div class="result">${['pass', 'fail', 'blocked'].map(r => `<button data-result="${r}">${r}</button>`).join('')}</div><input class="qa-note"></article>`
    const PAGE = (
      link = '',
    ) => `<!doctype html><title>Q</title><main class="sheet">${link}<p class="qa-progress"></p>
<input id="qa-tester"><input id="qa-loom"><p id="qa-loom-error" hidden></p><div id="qa-loom-player" hidden></div><p id="qa-loom-link" hidden></p>
${check(1)}${check(2)}${check(3, ' data-ready="no"')}<button id="qa-export">Export</button><textarea id="qa-json" hidden></textarea></main>${script('qa-steps', 'qa-steps.js')}`
    const button = (n: number, result: string) => `#QA-${n} [data-result="${result}"]`

    it('counts the results, clears one with a second press, and keeps them after a reload', async () => {
      const { page, errors } = await open(PAGE())
      expect(await text(page, '.qa-progress')).toBe(
        '0 of 2 ready checks have a result: ✅ 0, ❌ 0, ⏸️ 0. ⏳ 1 checks are not ready yet.',
      )
      await page.click(button(1, 'pass'))
      await page.click(button(2, 'fail'))
      await page.click(button(2, 'blocked'))
      expect(await text(page, '.qa-progress')).toContain(
        '2 of 2 ready checks have a result: ✅ 1, ❌ 0, ⏸️ 1.',
      )
      expect(await get(page, button(1, 'pass'), 'el.ariaPressed')).toBe('true')
      await page.click(button(1, 'pass'))
      expect(await get(page, button(1, 'pass'), 'el.ariaPressed')).toBe('false')
      await page.fill('#QA-2 .qa-note', 'Slow')
      await page.fill('#qa-tester', 'Ann')
      await page.evaluate('location.reload()')
      await page.waitForFunction(`document.querySelector('#qa-tester')?.value === 'Ann'`)
      expect(await get(page, '#QA-2 .qa-note', 'el.value')).toBe('Slow')
      expect(await text(page, '.qa-progress')).toContain('1 of 2 ready checks')
      await page.click('#qa-export')
      expect(JSON.parse(await get(page, '#qa-json', 'el.value'))).toEqual({
        page: 'Q',
        tester: 'Ann',
        loom: '',
        checks: [
          {
            id: 'QA-1',
            title: 'Check 1',
            covers: ['FR-1', 'FR-1'],
            ready: true,
            result: null,
            note: '',
          },
          {
            id: 'QA-2',
            title: 'Check 2',
            covers: ['FR-1', 'FR-2'],
            ready: true,
            result: 'blocked',
            note: 'Slow',
          },
          {
            id: 'QA-3',
            title: 'Check 3',
            covers: ['FR-1', 'FR-3'],
            ready: false,
            result: null,
            note: '',
          },
        ],
      })
      expect(errors).toEqual([])
    })

    it('shows the video of the page, then the video of the tester, and refuses a different link', async () => {
      const { page } = await open(
        PAGE('<a class="loom" href="https://www.loom.com/share/aa11">v</a>'),
      )
      const src = () =>
        get<string | undefined>(page, '#qa-loom-player', 'el.querySelector("iframe")?.src')
      expect(await src()).toBe('https://www.loom.com/embed/aa11')
      await page.fill('#qa-loom', ' https://loom.com/share/bb22?sid=1 ')
      expect(await src()).toBe('https://www.loom.com/embed/bb22')
      expect(await get(page, '#qa-loom-link', 'el.innerHTML')).toBe(
        'Link: <a href="https://www.loom.com/share/bb22" rel="noopener" target="_blank">https://www.loom.com/share/bb22</a>',
      )
      await page.click('#qa-export')
      expect(JSON.parse(await get(page, '#qa-json', 'el.value')).loom).toBe(
        'https://loom.com/share/bb22?sid=1',
      )
      await page.fill('#qa-loom', 'https://example.com/v')
      expect(await src()).toBeUndefined()
      expect(await get(page, '#qa-loom-error', 'el.hidden')).toBe(false)
      expect(await get(page, '#qa-loom-player', 'el.hidden')).toBe(true)
      await page.fill('#qa-loom', '')
      expect(await src()).toBe('https://www.loom.com/embed/aa11')
      expect(await get(page, '#qa-loom-error', 'el.hidden')).toBe(true)
    })

    it('starts again with saved data that is not good', async () => {
      for (const saved of ['{', '4', '{"results":4,"tester":"Bo"}']) {
        const init = `localStorage.setItem('skillsaw-qa-steps:' + location.pathname, ${JSON.stringify(saved)});`
        const { page, errors } = await open(PAGE(), '', init)
        await page.click(button(1, 'pass'))
        expect(await text(page, '.qa-progress')).toContain('1 of 2')
        expect(errors).toEqual([])
      }
    })
  })

  describe('walkthrough.js', () => {
    const step = (
      n: number,
    ) => `<div class="wt-step" data-step="s${n}"><h3 class="wt-title">Step ${n}</h3><p class="wt-expected"> Seen
 ${n}. </p>${['pass', 'fail', 'blocked'].map(r => `<label><input type="radio" name="r${n}" value="${r}">${r}</label>`).join('')}<input type="text"></div>`
    const TEST = `<div class="wt-test"><input data-wt="tester"><p data-wt="count"></p>${['json', 'text', 'print', 'clear'].map(k => `<button data-wt="${k}">${k}</button>`).join('')}${step(1)}${step(2)}</div>`
    const VIDEO = `<div class="tabs"><button data-tab="video">Video</button></div><button class="wt-play" data-step="s2">Play</button><div class="wt-video"><video class="wt-player"></video><p class="wt-video-missing" hidden>none</p>
<ol class="wt-chapters"><li data-step="s1"><button data-at="0">1</button></li><li data-step="s2"><button data-at="4">2</button></li></ol></div>`
    const PAGE = (body: string) =>
      `<!doctype html><title>W</title><div data-walkthrough="w">${body}</div>${script('walkthrough', 'walkthrough.js')}`

    it('counts the results, exports them, and removes them after a question', async () => {
      const { page, errors } = await open(PAGE(TEST))
      const count = () => text(page, '[data-wt="count"]')
      expect(await count()).toBe('0 of 2 steps done: 0 pass, 0 fail, 0 blocked')
      await page.fill('[data-wt="tester"]', 'Ann')
      await page.click('[name="r1"][value="pass"]')
      await page.click('[name="r2"][value="fail"]')
      await page.fill('[data-step="s2"] input[type="text"]', 'Slow')
      expect(await count()).toBe('2 of 2 steps done: 1 pass, 1 fail, 0 blocked')
      expect(await get(page, '[data-step="s2"]', 'el.dataset.result')).toBe('fail')
      await page.click('[data-wt="json"]')
      await page.waitForFunction('__log.length === 2')
      const [name, blob] = await log(page)
      expect(name).toBe('download w-results.json')
      expect(JSON.parse(blob!.replace('blob application/json ', ''))).toMatchObject({
        walkthrough: 'w',
        title: 'W',
        tester: 'Ann',
        summary: { pass: 1, fail: 1, blocked: 0, open: 0 },
        steps: [
          { n: 1, id: 's1', title: 'Step 1', expected: 'Seen 1.', result: 'pass', note: '' },
          { n: 2, id: 's2', title: 'Step 2', expected: 'Seen 2.', result: 'fail', note: 'Slow' },
        ],
      })
      await page.click('[data-wt="text"]')
      await page.waitForFunction('__log.length === 4')
      expect((await log(page)).at(-1)).toMatch(
        /^blob text\/plain W\nTester: Ann\nDate: .*\nResult: 1 pass, 1 fail, 0 blocked, 0 open\n\n1\. \[PASS\] Step 1\n2\. \[FAIL\] Step 2\n {3}Note: Slow\n$/,
      )
      await page.click('[data-wt="print"]')
      await page.evaluate('window.__no = true')
      await page.click('[data-wt="clear"]')
      expect(await count()).toContain('2 of 2')
      await page.evaluate('window.__no = false')
      await page.click('[data-wt="clear"]')
      expect(await count()).toContain('0 of 2')
      expect(await get(page, '[data-step="s2"] input[type="text"]', 'el.value')).toBe('')
      expect(await get(page, '[data-wt="tester"]', 'el.value')).toBe('Ann')
      expect((await log(page)).slice(4)).toEqual([
        'print',
        'confirm Remove the result and the note of each step?',
        'confirm Remove the result and the note of each step?',
      ])
      expect(errors).toEqual([])
    })

    it('reads the saved results, and starts again when they are not good', async () => {
      const init = (saved: string) =>
        `localStorage.setItem('skillsaw-walkthrough:w', ${JSON.stringify(saved)});`
      const good = '{"tester":"Bo","steps":{"s1":{"result":"blocked","note":"n"}}}'
      const { page } = await open(PAGE(TEST), '', init(good))
      expect(await text(page, '[data-wt="count"]')).toContain(
        '1 of 2 steps done: 0 pass, 0 fail, 1 blocked',
      )
      expect(await get(page, '[name="r1"][value="blocked"]', 'el.checked')).toBe(true)
      expect(await get(page, '[data-wt="tester"]', 'el.value')).toBe('Bo')
      for (const bad of ['{', '{"steps":1}', 'null']) {
        const again = await open(PAGE(TEST), '', init(bad))
        expect(await text(again.page, '[data-wt="count"]')).toContain('0 of 2')
        expect(again.errors).toEqual([])
      }
    })

    it('plays a chapter and a step of the video, marks the chapter, and shows the note with no video file', async () => {
      const { page, errors } = await open(PAGE(VIDEO))
      await page.click('[data-at="4"]')
      await page.click('.wt-play')
      expect(await log(page)).toEqual(['play 4', 'play 4'])
      const at = (time: number) =>
        page.evaluate<string>(
          `(() => { const v = document.querySelector('video'); Object.defineProperty(v, 'currentTime', { configurable: true, value: ${time} }); v.dispatchEvent(new Event('timeupdate')); return [...document.querySelectorAll('.wt-chapters li')].map(l => l.classList.contains('on')).join() })()`,
        )
      expect(await at(3.9)).toBe('true,false')
      expect(await at(3.96)).toBe('false,true')
      await page.evaluate(`document.querySelector('video').dispatchEvent(new Event('error'))`)
      expect(await get(page, 'video', 'el.hidden')).toBe(true)
      expect(await get(page, '.wt-video-missing', 'el.hidden')).toBe(false)
      expect(errors).toEqual([])
    })

    const flow = (id: string, steps: string[]) =>
      `<div class="wt-flow" data-tab="${id}"><ol>${steps.map(s => `<li class="wt-tstep" id="${s}">${s}</li>`).join('')}</ol><input class="in"><button data-wt="back">Back</button><button data-wt="next">Next</button></div>`
    const TOUR = `<div class="wt-tour" data-aud="review"><div class="tabs" data-group="flow"><button data-tab="a">A</button><button data-tab="b">B</button></div>
<button data-aud="review">R</button><button data-aud="users">U</button>${flow('a', ['a1', 'a2'])}${flow('b', ['b1'])}</div><p id="out">x</p>`
    const shown = (page: Page) =>
      page.evaluate<string>(
        `[...document.querySelectorAll('.wt-flow:not([hidden]) .wt-on')].map(s => s.id).join()`,
      )

    it('shows one step of one flow, and moves with the buttons and the arrow keys', async () => {
      const { page, errors } = await open(PAGE(TOUR))
      expect(await shown(page)).toBe('a1')
      expect(await get(page, '[data-tab="a"] [data-wt="back"]', 'el.disabled')).toBe(true)
      await page.click('.wt-flow[data-tab="a"] [data-wt="next"]')
      expect(await shown(page)).toBe('a2')
      expect(await get(page, '.wt-flow[data-tab="a"] [data-wt="next"]', 'el.disabled')).toBe(true)
      await page.press('.wt-flow[data-tab="a"] [data-wt="back"]', 'ArrowLeft')
      expect(await shown(page)).toBe('a1')
      await page.press('.wt-flow[data-tab="a"] [data-wt="next"]', 'ArrowRight')
      await page.press('.wt-flow[data-tab="a"] .in', 'ArrowLeft')
      await page.press('.wt-flow[data-tab="a"] [data-wt="back"]', 'x')
      expect(await shown(page)).toBe('a2')
      await page.click('.tabs [data-tab="b"]')
      expect(await shown(page)).toBe('b1')
      expect(await get(page, '.tabs [data-tab="b"]', 'el.ariaSelected')).toBe('true')
      await page.click('button[data-aud="users"]')
      expect(await get(page, '.wt-tour', 'el.dataset.aud')).toBe('users')
      expect(await get(page, 'button[data-aud="review"]', 'el.ariaPressed')).toBe('false')
      expect(errors).toEqual([])
    })

    it('shows the step of the hash, and ignores a hash that names no step', async () => {
      const { page, errors } = await open(PAGE(TOUR), '#b1')
      expect(await shown(page)).toBe('b1')
      for (const [hash, step] of [
        ['#a2', 'a2'],
        ['#out', 'a2'],
        ['#nope', 'a2'],
        ['#b1', 'b1'],
      ]) {
        await page.evaluate(
          `new Promise(done => { addEventListener('hashchange', () => setTimeout(done)); location.hash = '${hash}' })`,
        )
        expect(await shown(page)).toBe(step)
      }
      expect(errors).toEqual([])
    })

    it('has no error for a hash that is not a correct URL text', async () => {
      const { page, errors } = await open(PAGE(TOUR), '#100%')
      expect(await shown(page)).toBe('a1')
      expect(errors).toEqual([])
    })
  })

  it('ui.js toggles, opens and closes a part, shows a message, and takes the last action last', async () => {
    const BODY = `<button id="t" data-toggle="#box" data-toast="Hi">T</button><div id="box" hidden>b</div>
<button id="o" data-open="#dlg">O</button><button id="no" data-toggle="#none" data-open="#box">N</button>
<dialog id="dlg"><button id="c" data-close data-set="s:two" data-reset>C</button></dialog>
<button data-set="s:one">1</button><p id="two" data-when="s:two|three">2</p>`
    const { page, errors } = await open(
      `<!doctype html><body>${BODY}${script('one-pager', 'ui.js')}</body>`,
    )
    expect(await get(page, '#two', 'el.hidden')).toBe(false)
    await page.click('[data-set="s:one"]')
    expect(await get(page, '#two', 'el.hidden')).toBe(true)
    await page.click('#t')
    expect(await get(page, '#box', 'el.hidden')).toBe(false)
    expect(await get(page, '#t', 'el.ariaExpanded')).toBe('true')
    expect(await text(page, '.ui-toast')).toBe('Hi')
    await page.click('#no')
    await page.click('#o')
    expect(await get(page, '#dlg', 'el.open')).toBe(true)
    // Close, then the start values, then the value of the button.
    await page.click('#c')
    expect(await get(page, '#dlg', 'el.open')).toBe(false)
    expect(await page.evaluate(`skillsawUi.get('s')`)).toBe('two')
    expect(errors).toEqual([])
  })
})
