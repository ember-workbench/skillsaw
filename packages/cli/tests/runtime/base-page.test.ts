import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_LIVERY } from '../../src/core/config'
import { logoMarkup } from '../../src/core/livery'
import { assetDir } from '../../src/core/paths'
import { inlineJs, inlineJson } from '../../src/core/runtime'

// base.js in a page of its own, with data for each branch. The tests of the pages of each kind have the usual data.
const asset = (name: string) => readFileSync(assetDir('runtime', name), 'utf8')
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA='

interface Content {
  body: string
  nav?: object
  data?: object
  /** The script of the page that runs before base.js. */
  before?: string
  init?: string
  title?: string
  file?: string
  width?: number
  noMarkdown?: true
}

describe('base.js in a page', { timeout: 60_000 }, () => {
  let browser: Browser
  beforeAll(async () => {
    browser = await chromium.launch()
  }, 60_000)
  afterAll(() => browser?.close(), 60_000)

  async function open(c: Content): Promise<Page> {
    const page = await browser.newPage({ viewport: { width: c.width ?? 1400, height: 800 } })
    if (c.init) await page.addInitScript(c.init)
    const path = join(mkdtempSync(join(tmpdir(), 'skillsaw-base-')), c.file ?? 'index.html')
    const nav = c.nav
      ? `<script type="application/json" class="sk-nav">${inlineJson(c.nav)}</script>`
      : ''
    writeFileSync(
      path,
      `<!doctype html><meta charset="utf-8"><title>${c.title ?? 'My page'}</title><style>${asset('base.css')}</style>
<body>${c.body}${nav}<script>window.SKILLSAW = ${inlineJson(c.data ?? {})};${c.before ?? ''}</script>
<script>${c.noMarkdown ? '' : inlineJs(asset('markdown.js'))}</script><script>${inlineJs(asset('base.js'))}</script></body>`,
    )
    await page.goto(pathToFileURL(path).href)
    return page
  }
  const texts = (page: Page, selector: string) => page.locator(selector).allTextContents()
  const attrs = (page: Page, selector: string, name: string) =>
    page.locator(selector).evaluateAll((all, n) => all.map(e => e.getAttribute(n)), name)
  const sheet = (inner: string) => `<main class="sheet">${inner}</main>`

  describe('the top bar', () => {
    it('renders the SVG logo with its own styles and fragment references', async () => {
      const root = mkdtempSync(join(tmpdir(), 'skillsaw-logo-'))
      writeFileSync(
        join(root, 'logo.svg'),
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">' +
          '<style>.mark{color:#0f8} #shape{fill:currentColor}</style>' +
          '<defs><path id="shape" d="M0 0h16v16H0z"/></defs><use class="mark" href="#shape"/></svg>',
      )
      const brand = logoMarkup({ ...DEFAULT_LIVERY, logo: 'logo.svg' }, root)
      const page = await open({
        body: '<main class="sheet" style="color:red"><p class="mark">Text</p></main>',
        data: { brand },
      })
      const rgba = await page.evaluate<number[]>(`(async () => {
        const logo = document.querySelector('.brand-mark img')
        await logo.decode()
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')
        ctx.drawImage(logo, 0, 0, 16, 16)
        return Array.from(ctx.getImageData(8, 8, 1, 1).data)
      })()`)
      expect(rgba).toEqual([0, 255, 136, 255])
      expect(
        await page.evaluate(`getComputedStyle(document.querySelector('main .mark')).color`),
      ).toBe('rgb(255, 0, 0)')
    })

    it('has the logo, the name and the crumbs, and links them in a knowledge base', async () => {
      const data = { brand: '<span class="brand-mark">M</span>', name: 'Acme' }
      const crumbs = '<nav class="sk-crumbs"><ol><li>Up</li></ol></nav>'
      const page = await open({ body: crumbs + sheet('<p>x</p>'), data })
      const bar = () =>
        page.evaluate(
          `(b => b.innerHTML.slice(0, b.innerHTML.indexOf('<div class="sk-tools')))(document.querySelector('.sk-top'))`,
        )
      expect(await bar()).toBe(
        `<span class="brand-logo"><span class="brand-mark">M</span></span><div class="sk-id"><span class="sk-wordmark">Acme</span>${crumbs}</div>`,
      )
      expect(await page.locator('.sk-top input').count()).toBe(0)
      const nav = { here: 'x', kb: '../index.html', groups: [] }
      const kb = await open({
        body: '<nav class="sk-crumbs"><ol></ol></nav>' + sheet('x'),
        data,
        nav,
      })
      expect(
        await kb.evaluate(
          `document.querySelector('.brand-logo').outerHTML + document.querySelector('.sk-id').outerHTML`,
        ),
      ).toBe(
        '<a class="brand-logo" href="../index.html" aria-label="Acme: knowledge base"><span class="brand-mark">M</span></a>' +
          '<div class="sk-id"><a class="sk-wordmark" href="../index.html">Acme</a></div>',
      )
      expect(await kb.evaluate(`document.querySelector('.sk-tools input').outerHTML`)).toBe(
        '<input type="search" placeholder="Search pages" aria-label="Search pages">',
      )
      const none = await open({ body: sheet('x'), noMarkdown: true })
      expect(await none.locator('.sk-id, .brand-logo, .md-toggle').count()).toBe(0)
      const own = await open({ body: '<div class="sk-top">mine</div>' + sheet('x') })
      expect(await texts(own, '.sk-top')).toEqual(['mine'])
    })

    it('changes the theme, tells the page, and keeps it', async () => {
      const page = await open({
        body: sheet('x'),
        before: `window.__themes = []; document.addEventListener('skillsaw:theme', e => __themes.push(e.detail));`,
      })
      const button = async () => [
        ...(await texts(page, '.theme-toggle')),
        ...(await attrs(page, '.theme-toggle', 'aria-label')),
        await page.evaluate('document.documentElement.dataset.theme'),
      ]
      expect(await button()).toEqual(['☾ Dark', 'Switch to dark mode', undefined])
      await page.click('.theme-toggle')
      expect(await button()).toEqual(['☀ Light', 'Switch to light mode', 'dark'])
      await page.reload()
      expect(await button()).toEqual(['☀ Light', 'Switch to light mode', 'dark'])
      await page.click('.theme-toggle')
      expect(await page.evaluate('__themes')).toEqual(['light'])
    })
  })

  describe('the Markdown', () => {
    const md = async (page: Page) => {
      await page.click('.md-toggle')
      return (await texts(page, '.md-text code'))[0]
    }

    it('has what a script drew, the own text of a kind, and the closed label of a fold', async () => {
      const page = await open({
        body: sheet(`<style>.b::before{content:"[" attr(id) "]"}.a::after{content:" \\"end\\""}</style>
<h1>Title</h1><p class="b" id="i">Before</p><p class="a">After</p><p><span style="display:inline-block;margin-right:4px">FR-1</span>text</p><p>a<span style="display:inline-block;margin-left:4px">left</span><span style="display:inline-block;margin:0 4px">both</span>b</p>
<div data-md="skip">No</div><div id="own">x</div><div id="bad">Bad</div>
<svg aria-label="Chart"><title>T</title></svg><svg><title>Only title</title></svg>
<details class="more" open><summary>Show it</summary><p>In</p></details><p style="display:none">Gone</p><pre class="a">code</pre>`),
      })
      await page.evaluate(
        `SKILLSAW.markdownFor('#own', () => '**own**'); SKILLSAW.markdownFor('#bad', () => { throw new Error('no') })`,
      )
      expect(await md(page)).toMatchInlineSnapshot(`
        "# Title

        [[i]] Before

        After ["end"]

        FR-1 text

        a left both b

        **own**

        Bad

        [Graphic: Chart][Graphic: Only title]

        Show it

        In

        Gone

        \`\`\`
        code
        \`\`\`
        "
      `)
      expect(await attrs(page, '.md-toggle', 'aria-expanded')).toEqual(['true'])
      await page.click('.md-toggle')
      expect(await page.isVisible('.md-panel')).toBe(false)
    })

    it('copies the text, or selects it when the browser refuses', async () => {
      const page = await open({
        body: sheet('<h1>Title</h1>'),
        init: `Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { if (window.__no) throw 1; window.__copied = t } } })`,
      })
      await page.click('.md-toggle')
      await page.click('[data-act="copy"]')
      expect(await page.evaluate('__copied')).toBe('# Title\n')
      expect(await texts(page, '.md-said')).toEqual(['Copied.'])
      await page.evaluate('window.__no = true')
      await page.click('[data-act="copy"]')
      expect(await texts(page, '.md-said')).toEqual([
        'Press Ctrl+C or ⌘C to copy the selected text.',
      ])
      expect(await page.evaluate('String(getSelection())')).toContain('# Title')
    })

    it('saves a file with the name of the page', async () => {
      const name = async (file: string, title?: string) => {
        const page = await open({
          body: sheet('x'),
          file,
          ...(title === undefined ? {} : { title }),
          init: `HTMLAnchorElement.prototype.click = function () { window.__name = this.download + ' ' + this.href.slice(0, 5) }`,
        })
        await page.click('.md-toggle')
        await page.click('[data-act="save"]')
        return page.evaluate<string>('__name')
      }
      expect(await name('index.html')).toMatch(/^skillsaw-base-\w+\.md blob:$/)
      expect(await name('index.inline.html')).toMatch(/^skillsaw-base-\w+\.md blob:$/)
      expect(await name('My file (1).html')).toBe('My-file-1.md blob:')
    })

    it('saves through claude.ai, and hides the button when claude.ai cannot save', async () => {
      const view = (use: string) =>
        open({ body: sheet('<h1>T</h1>'), init: `window.claude = { use: async () => (${use}) }` })
      const said = async (use: string) => {
        const page = await view(use)
        await page.click('.md-toggle')
        await page.click('[data-act="save"]')
        await page.waitForFunction(`document.querySelector('.md-said').textContent`)
        return [(await texts(page, '.md-said'))[0], await page.evaluate('window.__file')]
      }
      expect(await said(`{ save: async f => { window.__file = f } }`)).toEqual([
        'Saved.',
        { filename: expect.stringMatching(/\.md$/), data: '# T\n' },
      ])
      expect((await said(`{ save: async () => { throw { code: 'declined' } } }`))[0]).toBe(
        'Not saved.',
      )
      expect((await said(`{ save: async () => { throw 1 } }`))[0]).toBe(
        'This view cannot save the file. Use Copy.',
      )
      const none = await view('null')
      await none.click('.md-toggle')
      expect(await none.isVisible('[data-act="save"]')).toBe(false)
      await none.evaluate(`document.querySelector('[data-act="save"]').click()`)
      expect(await texts(none, '.md-said')).toEqual(['This view cannot save the file. Use Copy.'])
    })
  })

  describe('the sections', () => {
    const section = (id: string, height = 900) =>
      `<section id="${id}" style="height:${height}px"><h2>H ${id}</h2></section>`

    it('lists three sections or more on the right, with how much the reader read', async () => {
      const page = await open({
        body: `<div class="shell"><nav class="toc"></nav>${sheet('<style>h2::before{content:none!important}#b h2::before{content:"X"!important}</style>' + ['a', 'b', 'c'].map(i => section(i)).join('') + '<p>' + 'word '.repeat(500) + '</p>')}</div>`,
      })
      expect(
        await page.evaluate(
          `document.querySelector('.sk-onpage').outerHTML.replace(/ style="[^"]*"/g, '').replace(/ class="[a-z]*"(?=[^>]*href)|(?<=href="[^"]*") class="[^"]*"/g, '')`,
        ),
      ).toBe(
        '<nav class="sk-onpage" aria-label="On this page" data-md="skip"><p class="sk-onpage-title">On this page</p>' +
          '<p class="sk-progress"><span class="sk-read">0% read</span><span class="sk-meter"></span><span class="sk-left">about 3 min left</span></p>' +
          '<a href="#a">H a</a><a href="#b"><span class="sk-onpage-emoji">X</span>H b</a><a href="#c">H c</a>' +
          '<button class="sk-onpage-top" type="button">↑ Back to top</button></nav>',
      )
      expect(await texts(page, '.toc > *')).toEqual(['Contents', 'H a', 'H b', 'H c'])
      await page.waitForFunction(`document.querySelector('.sk-onpage a.on')?.textContent === 'H a'`)
      await page.evaluate('scrollTo(0, 99999)')
      await page.waitForFunction(`document.querySelector('.sk-left').textContent === 'all read'`)
      expect(await texts(page, '.sk-read')).toEqual(['100% read'])
      expect(await texts(page, '.sk-onpage a.done')).toContain('XH b')
      expect(await attrs(page, '.sk-readbar', 'aria-hidden')).toEqual(['true'])
      await page.click('.sk-onpage-top')
      await page.waitForFunction('scrollY === 0')
    })

    it('has no list for two sections, and leaves a rail that has its own links', async () => {
      const page = await open({
        body: `<div class="shell"><nav class="toc"><a>Mine</a></nav>${sheet(section('a') + section('b'))}</div>`,
      })
      expect(await page.locator('.sk-onpage').count()).toBe(0)
      expect(await texts(page, '.toc > *')).toEqual(['Mine'])
    })
  })

  describe('a page of a knowledge base', () => {
    const doc = (key: string, label: string, more: object = {}) => ({
      key,
      label,
      title: `T ${key}`,
      href: `../${key}.html`,
      ...more,
    })
    const nav = (more: object = {}) => ({
      here: 'prd/1',
      kb: '../index.html',
      techTree: true,
      groups: [
        {
          title: 'Now',
          projects: [
            {
              title: 'Holds',
              href: '../index.html#p-holds',
              docs: [
                doc('prd/1', 'PRD', { status: 'Accepted', state: 'up' }),
                doc('walk/1', 'Walkthrough'),
                doc('bug/1', 'Bug'),
              ],
            },
            { title: 'Queues', href: '#q', docs: [doc('adr/2', 'ADR')] },
          ],
        },
        { title: 'Later', projects: [{ title: 'Fees', href: '#f', docs: [doc('prd/3', 'PRD')] }] },
      ],
      ...more,
    })
    const BODY = `<div class="shell"><nav class="toc"></nav>${sheet('<header><h1>T</h1></header>')}</div>`

    it('draws the tree, and the search shows the matches', async () => {
      const page = await open({ body: BODY, nav: nav() })
      expect(await page.innerHTML('.toc')).toMatchInlineSnapshot(
        `"<ul class="sk-tree"><li class="sk-group"><div class="sk-group-title">Now</div><ul><li class="sk-project" data-text="holds"><button class="sk-twist" type="button" aria-controls="sk-plan-1" aria-label="Pages of Holds" aria-expanded="true"></button><a class="sk-project-link" href="../index.html#p-holds">Holds</a><ul id="sk-plan-1"><li class="sk-subhead">Plans</li><li class="sk-doc" data-text="prd t prd/1"><a href="../prd/1.html" aria-current="page"><span class="sk-kind" aria-label="PRD" role="img">📋</span>T prd/1</a></li><li class="sk-doc" data-text="bug t bug/1"><a href="../bug/1.html"><span class="sk-kind" aria-label="Bug" role="img">📄</span>T bug/1</a></li><li class="sk-subhead">Walkthroughs</li><li class="sk-doc" data-text="walkthrough t walk/1"><a href="../walk/1.html"><span class="sk-kind" aria-label="Walkthrough" role="img">🎬</span>T walk/1</a></li></ul></li><li class="sk-project" data-text="queues"><button class="sk-twist" type="button" aria-controls="sk-plan-2" aria-label="Pages of Queues" aria-expanded="false"></button><a class="sk-project-link" href="#q">Queues</a><ul id="sk-plan-2" hidden=""><li class="sk-subhead">Plans</li><li class="sk-doc" data-text="adr t adr/2"><a href="../adr/2.html"><span class="sk-kind" aria-label="ADR" role="img">⚖️</span>T adr/2</a></li></ul></li></ul></li><li class="sk-group"><div class="sk-group-title">Later</div><ul><li class="sk-project" data-text="fees"><button class="sk-twist" type="button" aria-controls="sk-plan-3" aria-label="Pages of Fees" aria-expanded="false"></button><a class="sk-project-link" href="#f">Fees</a><ul id="sk-plan-3" hidden=""><li class="sk-subhead">Plans</li><li class="sk-doc" data-text="prd t prd/3"><a href="../prd/3.html"><span class="sk-kind" aria-label="PRD" role="img">📋</span>T prd/3</a></li></ul></li></ul></li><li class="sk-group"><a class="sk-project-link" href="../index.html#whats-new">What's new</a><a class="sk-project-link" href="../index.html#tech-tree">Tech tree</a></li></ul>"`,
      )
      const seen = () => page.locator('.toc a:visible').allInnerTexts()
      const search = async (text: string) => {
        await page.fill('.sk-tools input', text)
        return seen()
      }
      const start = [
        'Holds',
        '📋T prd/1',
        '🎬T walk/1',
        '📄T bug/1',
        'Queues',
        'Fees',
        "What's new",
        'Tech tree',
      ]
      const flat = (l: string[]) => l.map(t => t.replace(/\s*\n\s*/g, ''))
      const first = flat(await seen())
      expect(first).toHaveLength(start.length)
      expect(flat(await search('  ADR '))).toEqual([
        expect.stringMatching(/^Queues/),
        expect.stringMatching(/T adr\/2$/),
        "What's new",
        'Tech tree',
      ])
      expect(await search('fees')).toHaveLength(4)
      expect(await search('nothing')).toEqual(["What's new", 'Tech tree'])
      expect(flat(await search(''))).toEqual(first)
      await page.locator('.sk-twist').nth(1).click()
      expect(await seen()).toHaveLength(first.length + 1)
      expect(await attrs(page, '.sk-twist', 'aria-expanded')).toEqual(['true', 'true', 'false'])
    })

    it('links the parts of the knowledge base in the page itself', async () => {
      const page = await open({ body: BODY, nav: nav({ here: 'tree', techTree: undefined }) })
      expect(await attrs(page, '.toc > ul > li:last-child a', 'href')).toEqual(['#whats-new'])
      expect(await attrs(page, '.sk-twist', 'aria-expanded')).toEqual(['false', 'false', 'false'])
      expect(await page.locator('.sk-feature').count()).toBe(0)
    })

    it('shows the documents of the feature, and keeps that the reader closed them', async () => {
      const page = await open({ body: BODY, nav: nav() })
      expect(await page.innerHTML('.sk-feature')).toMatchInlineSnapshot(
        `"<div class="sk-feature-list" id="sk-feature-list"><a href="../prd/1.html" title="T prd/1" aria-current="page"><span class="sk-kind" role="img" aria-label="PRD">📋</span><span class="sk-feature-kind">PRD</span><span data-status="up"><span class="tag">Accepted</span></span></a><a href="../walk/1.html" title="T walk/1"><span class="sk-kind" role="img" aria-label="Walkthrough">🎬</span><span class="sk-feature-kind">Walkthrough</span></a><a href="../bug/1.html" title="T bug/1"><span class="sk-kind" role="img" aria-label="Bug">📄</span><span class="sk-feature-kind">Bug</span></a></div><button class="sk-feature-toggle" type="button" aria-controls="sk-feature-list" aria-expanded="true">Hide</button>"`,
      )
      await page.click('.sk-feature-toggle')
      expect(await texts(page, '.sk-feature-toggle')).toEqual(['📚 3 documents'])
      await page.reload()
      expect(await attrs(page, '.sk-feature', 'data-collapsed')).toEqual(['true'])
      await page.click('.sk-feature-toggle')
      expect(await attrs(page, '.sk-feature-toggle', 'aria-expanded')).toEqual(['true'])
      const one = await open({ body: BODY, nav: nav({ here: 'adr/2' }) })
      expect(await one.locator('.sk-feature').count()).toBe(0)
    })

    it('shows the steps and the next one', async () => {
      const steps = [
        { id: 'a', title: 'Idea', state: 'done', href: '../a.html' },
        { id: 'b', title: 'Plan', state: 'current', note: 'Two are open' },
        { id: 'c', title: 'Build', state: 'todo' },
        { id: 'd', title: 'Ship', state: 'skipped' },
      ]
      const page = await open({ body: BODY, nav: nav({ steps, next: 'b' }) })
      expect(await page.innerHTML('.sk-steps')).toMatchInlineSnapshot(
        `"<ol><li data-state="done"><a class="sk-step" href="../a.html" title="Idea: done">Idea</a><span class="sk-step-state">done</span></li><li data-state="current" aria-current="step"><span class="sk-step" title="Plan: the next step. Two are open">Plan</span><span class="sk-step-state">the next step</span></li><li data-state="todo"><span class="sk-step" title="Build: not started">Build</span><span class="sk-step-state">not started</span></li><li data-state="skipped"><span class="sk-step" title="Ship: not necessary">Ship</span><span class="sk-step-state">not necessary</span></li></ol><p class="sk-steps-next">Next: Plan (Two are open). Run /skillsaw:next on this page.</p>"`,
      )
      const plain = steps.map(s => ({ ...s, note: undefined }))
      const next = async (id?: string) =>
        texts(await open({ body: BODY, nav: nav({ steps: plain, next: id }) }), '.sk-steps-next')
      expect(await next('c')).toEqual(['Next: Build. Run /skillsaw:next on this page.'])
      expect(await next()).toEqual(['Each step is done.'])
      const bare = await open({ body: sheet('x'), nav: nav({ steps }) })
      expect(await bare.locator('.sk-steps, .sk-feature').count()).toBe(0)
    })
  })

  describe('the folds and the layout', () => {
    const fold = (summary: string, open = '') =>
      `<details class="more"${open}><summary>${summary}</summary><p>x</p></details>`

    it('names the control of an open fold, and opens a row from its title', async () => {
      const page = await open({
        body: sheet(
          fold('Show more') +
            fold('Show the list', ' open') +
            fold('Other') +
            fold('<b>Show</b>') +
            `<article><h3>Row <a href="#x">link</a></h3>${fold('Show row')}</article>`,
        ),
      })
      expect((await texts(page, 'summary')).slice(0, 2)).toEqual(['Show more', 'Hide the list'])
      for (const i of [0, 1, 2, 3]) await page.locator('summary').nth(i).click()
      await page.waitForFunction(`document.querySelector('summary').textContent === 'Show less'`)
      expect((await texts(page, 'summary')).slice(0, 4)).toEqual([
        'Show less',
        'Show the list',
        'Other',
        'Show',
      ])
      await page.click('article h3', { position: { x: 3, y: 5 } })
      expect(await page.locator('article details[open]').count()).toBe(1)
      await page.click('article a')
      expect(await page.locator('article details[open]').count()).toBe(1)
    })

    it('has the layout buttons, opens the folds in Compact, and keeps the choice', async () => {
      const page = await open({
        body: sheet(fold('Show a') + fold('Show b', ' open')),
        before: `window.__modes = []; document.addEventListener('skillsaw:mode', e => __modes.push(e.detail));`,
      })
      expect(
        await page.evaluate(
          `document.querySelector('.sk-modes').outerHTML.replace(/<svg.*?<\\/svg>/g, 'I')`,
        ),
      ).toMatchInlineSnapshot(
        `"<div class="sk-modes" role="toolbar" aria-label="Page layout"><div class="sk-mode" role="group" aria-label="Density" data-attr="density"><button type="button" data-v="airy" title="Airy" aria-label="Airy" aria-pressed="true">I</button><button type="button" data-v="compact" title="Compact" aria-label="Compact" aria-pressed="false">I</button></div><div class="sk-mode" role="group" aria-label="Align" data-attr="align"><button type="button" data-v="left" title="Align left" aria-label="Align left" aria-pressed="false">I</button><button type="button" data-v="center" title="Align center" aria-label="Align center" aria-pressed="true">I</button><button type="button" data-v="right" title="Align right" aria-label="Align right" aria-pressed="false">I</button></div><div class="sk-mode" role="group" aria-label="Width" data-attr="width"><button type="button" data-v="fixed" title="Fixed width" aria-label="Fixed width" aria-pressed="true">I</button><button type="button" data-v="full" title="Full bleed" aria-label="Full bleed" aria-pressed="false">I</button></div></div>"`,
      )
      const count = () => page.locator('details[open]').count()
      await page.click('[data-v="compact"]')
      expect(await count()).toBe(2)
      await page.click('[data-v="left"]')
      expect(await page.evaluate('__modes')).toEqual([
        { attr: 'density', v: 'compact' },
        { attr: 'align', v: 'left' },
      ])
      await page.reload()
      expect(await page.evaluate(`({ ...document.documentElement.dataset })`)).toEqual({
        density: 'compact',
        align: 'left',
        width: 'fixed',
      })
      expect(await count()).toBe(2)
      await page.click('[data-v="airy"]')
      expect(await count()).toBe(1)
    })

    it('leaves the folds of a report closed in Compact', async () => {
      const page = await open({
        body: `<main class="sheet" data-folds="keep">${fold('Show a')}</main>`,
      })
      await page.click('[data-v="compact"]')
      expect(await page.locator('details[open]').count()).toBe(0)
    })
  })

  it('shows the hover card beside its element, and hides it', async () => {
    const page = await open({
      body: sheet(
        '<div hidden><div id="tip"><b>Tip</b></div></div><span id="t" data-tip="tip" tabindex="0" style="margin-left:100px">T</span> <span id="n" data-tip="none">N</span><p id="p">p</p>',
      ),
    })
    const card = () =>
      page.evaluate(
        `(c => c && !c.hidden ? c.outerHTML.replace(/ style="[^"]*"/, '') : '')(document.getElementById('sk-tip'))`,
      )
    await page.hover('#n')
    expect(await card()).toBe('')
    await page.hover('#t')
    expect(await card()).toBe('<div class="sk-tip" id="sk-tip" role="tooltip"><b>Tip</b></div>')
    expect(await attrs(page, '#t', 'aria-describedby')).toEqual(['sk-tip'])
    await page.hover('#p')
    expect(await card()).toBe('')
    await page.focus('#t')
    expect(await card()).not.toBe('')
    await page.keyboard.press('Escape')
    expect(await card()).toBe('')
    await page.click('#t')
    expect(await card()).not.toBe('')
    await page.click('#p')
    expect(await card()).toBe('')
  })

  it('opens a picture large, with the pointer or the keyboard', async () => {
    const page = await open({
      body: sheet(`<img class="shot" src="${PIXEL}" alt="A shelf" width="50" height="50">`),
    })
    const dialog = '.sk-showcase'
    const isOpen = () => page.evaluate(`document.querySelector('${dialog}').open`)
    expect(await attrs(page, 'img.shot', 'aria-label')).toEqual(['Open the picture large: A shelf'])
    await page.click('img.shot')
    expect(await isOpen()).toBe(true)
    expect(await page.innerHTML(dialog)).toBe(
      `<button type="button">Close</button><img src="${PIXEL}" alt="A shelf"><p>A shelf</p>`,
    )
    await page.click(`${dialog} button`)
    expect(await isOpen()).toBe(false)
    expect(await page.evaluate('document.activeElement.className')).toBe('shot')
    await page.keyboard.press('x')
    expect(await isOpen()).toBe(false)
    await page.keyboard.press('Enter')
    expect(await isOpen()).toBe(true)
    await page.evaluate(`document.querySelector('${dialog}').click()`)
    expect(await isOpen()).toBe(false)
  })

  it('takes only a part and a layout that it knows from the viewer', async () => {
    const page = await open({ body: sheet('x') })
    const url = page.url()
    await page.setContent(`<iframe style="width:900px;height:300px"></iframe>`)
    await page.evaluate(`document.querySelector('iframe').src = ${JSON.stringify(url)} + '?kb=1'`)
    await page.waitForFunction(`document.querySelector('iframe').src.includes('kb=1')`)
    const frame = page.frames()[1]!
    await frame.waitForSelector('.sk-top', { state: 'attached' })
    const send = async (m: object) => {
      await page.evaluate(`frames[0].postMessage(${JSON.stringify({ skillsawKb: 1, ...m })}, '*')`)
      await page.waitForTimeout(80)
    }
    await frame.evaluate(`document.body.style.height = '3000px'; scrollTo(0, 500)`)
    await send({ go: 'none' })
    expect(await frame.evaluate('scrollY')).toBe(500)
    await send({ mode: { attr: 'density', v: 'odd' } })
    await send({ mode: { attr: 'odd', v: 'airy' } })
    expect(await frame.evaluate('({ ...document.documentElement.dataset }).density')).toBe('airy')
    await send({ mode: { attr: 'density', v: 'compact' } })
    expect(await frame.evaluate('document.documentElement.dataset.density')).toBe('compact')
    await send({ go: '' })
    await frame.waitForFunction('scrollY === 0')
  })

  it('shows one panel of a tab group, and lets the keyboard reach a table', async () => {
    const page = await open({
      body: sheet(
        `<div class="tabs" data-group="g"><button data-tab="a">A</button><button data-tab="b" aria-selected="true">B</button></div>
<div class="tab-panel" data-group="g" data-tab="a">PA</div><div class="tab-panel" data-group="g" data-tab="b">PB</div><div class="tab-panel" data-tab="a">Other</div>
<div class="table-wrap"></div><div class="table-wrap" tabindex="-1"></div>`,
      ),
    })
    const seen = () => page.locator('.tab-panel:visible').allInnerTexts()
    expect(await seen()).toEqual(['PB', 'Other'])
    await page.click('[data-tab="a"]')
    expect(await seen()).toEqual(['PA', 'Other'])
    expect(await attrs(page, '.tabs button', 'aria-selected')).toEqual(['true', 'false'])
    expect(await attrs(page, '.table-wrap', 'tabindex')).toEqual(['0', '-1'])
  })
})
