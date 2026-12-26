import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openWith, pageUrl, type PageData, type Runtime } from './page-helpers'

// How the page and the row of a reviewer on claude.ai stay the same, also when a part is slow or fails.
describe('the design review page and its row on claude.ai', { timeout: 60_000 }, () => {
  let browser: Browser
  beforeAll(async () => {
    browser = await chromium.launch()
  }, 60_000)
  afterAll(() => browser?.close(), 60_000)

  const ROW = 'responses/u_ana'
  const at = (day: number) => `2026-12-0${day}T10:00:00.000Z`
  const row = (round: number, answers: object) => ({
    reviewer: 'u_ana',
    role: 'design',
    rounds: { [round]: { answers, updated: at(3) } },
  })
  const signedIn = { 'role:u_ana': 'design' }
  const open = (runtime: Runtime, saved = {}, data: PageData = {}, hash = '') =>
    openWith(browser, pageUrl({}, data) + hash, runtime, { ...signedIn, ...saved })
  const answers = (page: Page, round: number) =>
    page.evaluate(
      `(__rt.docs['${ROW}']?.rounds[${round}] || { answers: null }).answers`,
    ) as Promise<Record<string, { value: string; note: string }> | null>
  const start = async (page: Page) => {
    await page.click('#start')
    await page.waitForSelector('.dr-step')
  }
  const text = (page: Page, selector: string) => page.innerText(selector)

  it('does not write before it has the row, so the answers of the last round stay', async () => {
    const old = { words: { value: 'Old words', note: '', time: at(1) } }
    const { page } = await open({ hold: true, docs: { [ROW]: row(1, old) } }, {}, { round: 2 })
    await start(page)
    await page.keyboard.press('1')
    expect(await page.evaluate('__rt.sets')).toEqual([])
    await page.evaluate('__rt.release()')
    await page.waitForFunction('__rt.sets.length > 0')
    expect(await answers(page, 1)).toEqual(old)
    expect((await answers(page, 2))!.shelf!.value).toBe('proposed')
  })

  it.each([
    ['is older than the row', row(1, { words: { value: 'Older', note: '', time: at(1) } })],
    ['has no row', null],
  ])('does not take a copy from an earlier visit for the row: the copy %s', async (_, copy) => {
    const old = { words: { value: 'Old words', note: '', time: at(2) } }
    const { page } = await open(
      { hold: true, docs: { [ROW]: row(1, old) }, cache: { [ROW]: copy } },
      {},
      { round: 2 },
    )
    await start(page)
    await page.keyboard.press('1')
    await page.waitForTimeout(200)
    expect(await page.evaluate('__rt.sets')).toEqual([])
    await page.evaluate('__rt.release()')
    await page.waitForFunction('__rt.sets.length > 0')
    expect(await answers(page, 1)).toEqual(old)
    expect((await answers(page, 2))!.shelf!.value).toBe('proposed')
  })

  it('does not say that an answer is on claude.ai before it has the row', async () => {
    const { page } = await open({ hold: true })
    await start(page)
    await page.keyboard.press('1')
    expect(await page.evaluate('__rt.sets')).toEqual([])
    expect(await text(page, '#save')).toBe(
      'Not on claude.ai yet: the page waits for claude.ai. Your answers stay in this browser.',
    )
    await page.evaluate('__rt.release()')
    await page.waitForFunction('__rt.sets.length > 0')
    expect(await text(page, '#save')).toBe('Saved on claude.ai for the owner.')
  })

  it('says that the answers are on claude.ai when the reviewer has no row and no answer yet', async () => {
    const { page } = await open({ hold: true }, {}, {}, '#summary')
    await page.waitForSelector('.dr-mine')
    await page.evaluate('__rt.release()')
    await page.waitForFunction(
      `document.getElementById('save').textContent === 'Saved on claude.ai for the owner.'`,
    )
    expect(await text(page, '.dr-mine')).toContain('Do not send the file to the owner')
  })

  it('keeps the role that the reviewer selects before the page knows that there is no row', async () => {
    const { page } = await open({ hold: true }, { 'role:u_ana': '' })
    await page.waitForSelector('.dr-who strong')
    await page.selectOption('#who-role', 'product')
    await page.evaluate('__rt.release()')
    await page.waitForTimeout(200)
    expect(await page.inputValue('#who-role')).toBe('product')
  })

  it('sends the answers that only this browser has, and keeps the newest answer of each step', async () => {
    const theirs = {
      shelf: { value: 'worse', note: 'Theirs', time: at(1) },
      words: { value: 'Theirs', note: '', time: at(4) },
    }
    const mine = {
      shelf: { value: 'better', note: 'Mine', time: at(2) },
      words: { value: 'Mine', note: '', time: at(3) },
    }
    const { page } = await open(
      { docs: { [ROW]: row(1, theirs) } },
      { 'r1:u_ana': mine },
      {},
      '#summary',
    )
    await page.waitForFunction('__rt.sets.length > 0')
    const saved = (await answers(page, 1))!
    expect(saved.shelf!.note).toBe('Mine')
    expect(saved.words!.value).toBe('Theirs')
    expect(await text(page, '.dr-mine')).toContain('Theirs')
  })

  it('shows the newer answer of a different browser on the step that is open', async () => {
    const theirs = { shelf: { value: 'current', note: '', time: at(4) } }
    const { page } = await open(
      { slow: true, hold: true, docs: { [ROW]: row(1, theirs) } },
      { me: { name: 'Ana', role: 'design' } },
      {},
      '#shelf',
    )
    await page.waitForSelector('.dr-choices')
    await page.evaluate('__rt.connect()')
    await page.waitForFunction(`document.getElementById('save').textContent.includes('claude.ai')`)
    await page.evaluate('__rt.release()')
    await page.waitForSelector('.dr-choices [aria-pressed="true"]')
    expect(await page.innerText('.dr-choices [aria-pressed="true"]')).toContain('Keep current')
  })

  const typedAna = { me: { name: 'Ana', role: 'design' } }
  /** Opens a step with the typed name Ana, answers it with the keys, and then connects. */
  const answerThenConnect = async (saved: object, keys: (page: Page) => Promise<void>) => {
    const { page } = await open({ slow: true }, { ...typedAna, ...saved }, {}, '#shelf')
    await page.waitForSelector('.dr-choices')
    await keys(page)
    await page.evaluate('__rt.connect()')
    await page.waitForFunction(
      `document.getElementById('save').textContent === 'Saved on claude.ai for the owner.'`,
    )
    return page
  }

  it('keeps the answers that the reviewer gave with a typed name before the page connected', async () => {
    const page = await answerThenConnect({}, async p => {
      await p.keyboard.press('1')
      await p.focus('#note')
      await p.keyboard.type('My note')
    })
    await page.waitForFunction('__rt.sets.length > 0')
    expect(await answers(page, 1)).toMatchObject({ shelf: { value: 'proposed', note: 'My note' } })
    expect(await page.innerText('.dr-choices [aria-pressed="true"]')).toContain('1')
    expect(await page.inputValue('#note')).toBe('My note')
  })

  it('does not take the answers of the typed name from before the visit', async () => {
    // A different person can have typed the same name in this browser.
    const before = {
      shelf: { value: 'worse', note: 'Not mine', time: at(1) },
      words: { value: 'Not mine', note: '', time: at(1) },
    }
    const page = await answerThenConnect({ 'r1:name:Ana': before }, p => p.keyboard.press('1'))
    await page.waitForFunction('__rt.sets.length > 0')
    const saved = (await answers(page, 1))!
    expect(Object.keys(saved)).toEqual(['shelf'])
    expect(saved.shelf).toMatchObject({ value: 'proposed', note: '' })
  })

  it('merges the answers of the visit into the answers of the signed-in reviewer, the newest first', async () => {
    const mine = {
      shelf: { value: 'worse', note: 'My old note', time: at(1) },
      words: { value: 'My words', note: '', time: at(1) },
    }
    const page = await answerThenConnect({ 'r1:u_ana': mine }, p => p.keyboard.press('1'))
    await page.waitForFunction('__rt.sets.length > 0')
    expect(await answers(page, 1)).toMatchObject({
      shelf: { value: 'proposed', note: 'My old note' },
      words: { value: 'My words' },
    })
    const newer = { shelf: { value: 'current', note: '', time: '2099-01-01T00:00:00.000Z' } }
    const other = await answerThenConnect({ 'r1:u_ana': newer }, p => p.keyboard.press('1'))
    await other.waitForFunction('__rt.sets.length > 0')
    expect((await answers(other, 1))!.shelf!.value).toBe('current')
  })

  it('forgets the answers of the visit when a different name is typed', async () => {
    const page = await answerThenConnect({}, async p => {
      await p.keyboard.press('1')
      await p.evaluate(`location.hash = 'start'`)
      await p.waitForSelector('#who-name')
      await p.fill('#who-name', 'Bo')
      await p.click('#start')
      await p.waitForSelector('.dr-step')
    })
    await page.waitForTimeout(200)
    expect(await page.evaluate('__rt.sets')).toEqual([])
  })

  it('writes nothing when the row has each answer', async () => {
    const same = { shelf: { value: 'better', note: '', time: at(2) } }
    const { page } = await open(
      { docs: { [ROW]: row(1, same) } },
      { 'r1:u_ana': same },
      {},
      '#summary',
    )
    await page.waitForSelector('.dr-mine')
    await page.waitForTimeout(200)
    expect(await page.evaluate('__rt.sets')).toEqual([])
  })

  it('keeps the text of a note when the connection starts, and the cursor in the note', async () => {
    const { page } = await open(
      { slow: true },
      { me: { name: 'Ana', role: 'design' } },
      {},
      '#words',
    )
    await page.waitForSelector('.dr-step')
    await page.focus('#note')
    await page.keyboard.type('Half a')
    await page.evaluate('__rt.connect()')
    await page.waitForFunction(`document.getElementById('save').textContent.includes('claude.ai')`)
    await page.keyboard.type(' word')
    expect(await page.inputValue('#note')).toBe('Half a word')
  })

  it('shows the results also when the names or the snapshot of the results do not load', async () => {
    const closed = { status: 'closed', round: 1 }
    const record = {
      reviewer: 'u_bo',
      role: 'design',
      round: 1,
      signedIn: true,
      answers: { words: { value: 'Bo words', note: '', time: at(1) } },
    }
    const docs = { 'meta/state': closed, 'results/all': { records: [record] } }
    const noNames = await open({ docs, fail: ['profiles'] }, {}, {}, '#results')
    await noNames.page.waitForSelector('.dr-results')
    expect(await text(noNames.page, '.dr-results')).toContain('Bo words')
    const noResults = await open({ docs, fail: ['get results/all'] }, {}, {}, '#results')
    await noResults.page.waitForSelector('.dr-results')
    expect(await text(noResults.page, '.dr-results')).toContain('No answers are in the page yet.')
    expect([...noNames.errors, ...noResults.errors]).toEqual([])
  })

  it('tells the owner when the close fails, and connects when the user does not load', async () => {
    const owner = { id: 'u_sam', name: 'Sam', isOwner: true }
    const { page, errors } = await open({ me: owner, fail: ['set meta/state'] })
    await page.click('#close')
    await page.waitForFunction('__rt.alerts.length > 0')
    expect(await page.evaluate('__rt.alerts[0]')).toMatch(/^The review is not closed/)
    const noUser = await open({
      fail: ['me'],
      docs: { 'meta/state': { status: 'closed', round: 1 } },
    })
    await noUser.page.waitForSelector('.callout.ok')
    expect([...errors, ...noUser.errors]).toEqual([])
  })
})
