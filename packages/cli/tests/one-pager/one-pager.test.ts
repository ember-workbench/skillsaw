import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { parse } from '../../src/core/html'
import { newFromPrd } from '../../src/one-pager/from-prd'
import { authoredErrors, checkOnePager, STATUSES } from '../../src/one-pager/one-pager'
import { newPrd } from '../../src/prd/new'

const EXAMPLE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../skills/one-pager/reference/example',
)
const example = readFileSync(join(EXAMPLE, 'index.html'), 'utf8')

async function run(argv: string[], cwd = mkdtempSync(join(tmpdir(), 'skillsaw-'))) {
  const out: string[] = []
  const err: string[] = []
  const code = await main(['one-pager', ...argv], {
    cwd,
    out: l => out.push(l),
    err: l => err.push(l),
  })
  return { code, out, err, cwd }
}

const NEW = ['new', 'hold-queue', '--title', 'Hold queue', '--owner', 'Sam', '--date', '2026-03-01']
const PAGE = 'docs/one-pagers/2026-03-01-hold-queue/index.html'

/** A copy of the example in a new repo. */
function exampleRepo(): { cwd: string; dir: string } {
  const cwd = mkdtempSync(join(tmpdir(), 'skillsaw-'))
  const dir = join(cwd, 'docs/one-pagers/2026-03-01-hold-queue')
  cpSync(EXAMPLE, dir, { recursive: true })
  return { cwd, dir }
}

describe('one-pager new', () => {
  it('writes a draft page in the one-pager folder, builds it and lists it in the index', async () => {
    const r = await run(NEW)
    expect(r.code).toBe(0)
    expect(r.out.join('\n')).toContain(PAGE)
    const html = readFileSync(join(r.cwd, PAGE), 'utf8')
    expect(html).toContain('<h1>Hold queue</h1>')
    expect(html).toMatch(
      /<dd data-meta="status" data-status="draft"><span class="tag">Draft<\/span><\/dd>/,
    )
    expect(html).toContain('<dd data-meta="owner">Sam</dd>')
    expect(html).toContain('<dd data-meta="prd">None</dd>')
    expect(html).toContain('--accent:')
    expect(readFileSync(join(r.cwd, 'docs/one-pagers/index.html'), 'utf8')).toContain(
      '"href":"2026-03-01-hold-queue/index.html"',
    )
  })

  it('uses the folder from the config, and escapes the title', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    mkdirSync(join(cwd, '.skillsaw'))
    writeFileSync(
      join(cwd, '.skillsaw/config.json'),
      JSON.stringify({ docs: { 'one-pager': 'plans' } }),
    )
    const r = await run(
      ['new', 'a-b', '--title', 'A <b> & c', '--owner', 'Sam', '--date', '2026-03-01'],
      cwd,
    )
    expect(r.code).toBe(0)
    expect(readFileSync(join(cwd, 'plans/2026-03-01-a-b/index.html'), 'utf8')).toContain(
      '<h1>A &lt;b&gt; &amp; c</h1>',
    )
  })

  it('refuses a bad slug, a bad date, a missing flag and a page that is there, with code 2', async () => {
    expect((await run(['new', 'Hold Queue', '--title', 'T', '--owner', 'O'])).code).toBe(2)
    expect((await run(['new', 'x', '--title', 'T', '--owner', 'O', '--date', 'March'])).code).toBe(
      2,
    )
    expect((await run(['new', 'x', '--title', 'T'])).code).toBe(2)
    const first = await run(NEW)
    const again = await run(NEW, first.cwd)
    expect(again.code).toBe(2)
    expect(again.err.join('\n')).toContain('2026-03-01-hold-queue')
  })

  it('makes a page that fails the check until the agent fills it', async () => {
    const r = await run(NEW)
    const c = await run(['check', PAGE], r.cwd)
    expect(c.code).toBe(1)
    expect(c.out[0]).toMatch(new RegExp(`^${PAGE}: \\d+ problems?$`))
    expect(c.out.slice(1).every(l => l.startsWith('  - '))).toBe(true)
    expect(c.out.join('\n')).toContain('placeholder')
    expect(c.err).toEqual([])
  })
})

describe('the template', () => {
  const page = async () => {
    const r = await run(NEW)
    return {
      html: readFileSync(join(r.cwd, PAGE), 'utf8'),
      doc: parse(readFileSync(join(r.cwd, PAGE), 'utf8')),
    }
  }

  it('has the TL;DR: one sentence beside one picture', async () => {
    const { doc } = await page()
    const tldr = doc.findAll('header')[0]!.findAll('div', 'tldr')[0]!
    expect(tldr.elements().map(e => e.tag)).toEqual(['p', 'img'])
    expect(tldr.findAll('p', 'lead')).toHaveLength(1)
    expect(tldr.findAll('img', 'shot')).toHaveLength(1)
  })

  it('gives each section an h2 as the first child, the words of the user, then a one-line summary', async () => {
    const { doc } = await page()
    const written = [
      'change',
      'codebase',
      'release',
      'interface',
      'risks',
      'migrations',
      'infrastructure',
    ]
    for (const sec of doc.findAll('section')) {
      const [h2, ...rest] = sec.elements()
      expect(h2!.tag, sec.attrs.id).toBe('h2')
      const human = written.includes(sec.attrs.id ?? '')
      if (human) {
        expect(rest[0]!.attrs.class, sec.attrs.id).toBe('authored todo')
        expect(rest[0]!.attrs['data-author'], sec.attrs.id).toBe('human')
      }
      expect(rest[human ? 1 : 0]!.tag, sec.attrs.id).toBe('p')
    }
  })

  it('uses the headings of the release template, in Title Case', async () => {
    const { doc } = await page()
    expect(
      doc
        .findAll('h2')
        .map(h => h.text())
        .slice(0, 8),
    ).toEqual([
      'The Overall Change + Purpose',
      'How It Works',
      'Which Parts of the Codebase Are Involved',
      'Release Logistics',
      'Interface Components Being Changed',
      'Key Risks',
      'Migrations',
      'Infrastructure Changes',
    ])
  })

  it('teaches the stacked slices of How it works, with the link to the mock-up', async () => {
    const { html, doc } = await page()
    const slices = doc.byId('examples')!.findAll('article', 'slice')
    expect(slices.length).toBeGreaterThanOrEqual(1)
    for (const slice of slices) {
      expect(slice.attrs['data-slice']).toMatch(/^[a-z0-9-]+$/)
      expect(slice.findAll(undefined, 'viewer-say')).toHaveLength(1)
      expect(slice.findAll('img', 'shot').length + slice.findAll('iframe').length).toBeGreaterThan(
        0,
      )
    }
    // The link is in a comment until `one-pager ui` makes the file: a link to no file fails the check.
    expect(html).toMatch(
      /<!-- After `one-pager ui`, add the links: <p class="slice-links"><a href="ui\/slice-one\.html">/,
    )
  })

  it('shows the release as a stepper with a state on each step', async () => {
    const { doc } = await page()
    const release = doc.byId('release')!
    const steps = release.findAll('ol', 'stepper')[0]!.elements()
    expect(steps.length).toBeGreaterThanOrEqual(2)
    for (const li of steps) {
      expect(['shipped', 'building', 'planned']).toContain(li.attrs['data-state'])
      expect(li.findAll('div', 'node')[0]!.findAll('span', 'dot')).toHaveLength(1)
      expect(li.findAll('dl', 'parts')).toHaveLength(1)
    }
    expect(release.findAll('div', 'step-detail')).toHaveLength(1)
  })

  it('puts the detail in folds: scope, the other risks and the interview record', async () => {
    const { doc } = await page()
    for (const id of ['change', 'risks', 'interview']) {
      const fold = doc.byId(id)!.findAll('details', 'more')[0]
      expect(fold, id).toBeDefined()
      expect(fold!.attrs.open, id).toBeUndefined()
      expect(fold!.findAll('summary')[0]!.text(), id).toMatch(/^Show /)
    }
    expect(
      doc.byId('interview')!.findAll('details', 'more')[0]!.findAll('table', 'interview'),
    ).toHaveLength(1)
  })

  it('has no open decision: those go to the PRD and the ADRs', async () => {
    const { html } = await page()
    expect(html.slice(html.indexOf('<main'), html.indexOf('</main>'))).not.toMatch(/decision/i)
  })
})

describe('one-pager ui', () => {
  it('writes a built mock-up page with a banner next to the one-pager', async () => {
    const r = await run(NEW)
    const u = await run(['ui', dirname(PAGE), 'place-hold', '--title', 'Place a hold'], r.cwd)
    expect(u.code).toBe(0)
    const html = readFileSync(join(r.cwd, dirname(PAGE), 'ui/place-hold.html'), 'utf8')
    expect(html).toContain('<title>Place a hold</title>')
    expect(html).toContain('class="ui-banner"')
    expect(html).toContain('--accent:')
    expect(html).toContain('data-set')
  })

  it('refuses a bad name, a folder with no one-pager and a mock-up that is there', async () => {
    const r = await run(NEW)
    expect((await run(['ui', dirname(PAGE), '../x', '--title', 'T'], r.cwd)).code).toBe(2)
    expect((await run(['ui', 'docs/nope', 'x', '--title', 'T'], r.cwd)).code).toBe(2)
    expect((await run(['ui', dirname(PAGE), 'x', '--title', 'T'], r.cwd)).code).toBe(0)
    expect((await run(['ui', dirname(PAGE), 'x', '--title', 'T'], r.cwd)).code).toBe(2)
  })
})

describe('one-pager build', () => {
  it('builds the page and the mock-up pages next to it, two times with the same result', async () => {
    const { cwd, dir } = exampleRepo()
    expect(readFileSync(join(dir, 'index.html'), 'utf8')).not.toContain('--accent:')
    const r = await run(['build', 'docs/one-pagers/2026-03-01-hold-queue/index.html'], cwd)
    expect(r.code).toBe(0)
    const page = readFileSync(join(dir, 'index.html'), 'utf8')
    const ui = readFileSync(join(dir, 'ui/place-hold.html'), 'utf8')
    expect(page).toContain('--accent:')
    expect(page).toContain('.viewer')
    expect(ui).toContain('--accent:')
    expect(ui).toContain('.ui-banner')
    expect(existsSync(join(cwd, 'docs/one-pagers/index.html'))).toBe(true)
    await run(['build', 'docs/one-pagers/2026-03-01-hold-queue'], cwd)
    expect(readFileSync(join(dir, 'index.html'), 'utf8')).toBe(page)
    expect(readFileSync(join(dir, 'ui/place-hold.html'), 'utf8')).toBe(ui)
  })

  it('fails with code 2 for a file that is not there', async () => {
    expect((await run(['build', 'docs/one-pagers/nope/index.html'])).code).toBe(2)
    expect((await run(['build'])).code).toBe(2)
  })
})

describe('newFromPrd', () => {
  const page = { slug: 'hold-queue', title: 'Hold queue', owner: 'Sam', date: '2026-03-01' }
  /** A repo with an approved PRD. `change` edits its text. */
  function prdRepo(change: (text: string) => string = t => t) {
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    const file = newPrd(root, { ...page, date: '2026-02-01' })
    const text = readFileSync(file, 'utf8').replace(
      'data-status="draft"><span class="tag">Draft',
      'data-status="approved"><span class="tag">Approved',
    )
    writeFileSync(file, change(text))
    return { root, prd: 'docs/prd/2026-02-01-hold-queue' }
  }

  it('leaves no page when the PRD has no cell for the link', () => {
    const { root, prd } = prdRepo(t => t.replace('data-meta="one-pager"', 'data-meta="other"'))
    expect(() => newFromPrd(root, { ...page, prd })).toThrow(
      /docs\/prd\/2026-02-01-hold-queue\/index\.html: the page has no dd\[data-meta="one-pager"\]/,
    )
    expect(existsSync(join(root, 'docs/one-pagers/2026-03-01-hold-queue'))).toBe(false)
  })

  it('keeps the files that were in the folder of the page', () => {
    const { root, prd } = prdRepo(t => t.replace('data-meta="one-pager"', 'data-meta="other"'))
    const dir = join(root, 'docs/one-pagers/2026-03-01-hold-queue')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'mine.txt'), 'x')
    expect(() => newFromPrd(root, { ...page, prd })).toThrow(/has no dd/)
    expect(readdirSync(dir)).toEqual(['mine.txt'])
  })

  it('links the page of an approved PRD, and refuses no PRD and a PRD with no status', () => {
    const { root, prd } = prdRepo()
    expect(readFileSync(newFromPrd(root, { ...page, prd }), 'utf8')).toContain(
      '<a href="../../prd/2026-02-01-hold-queue/index.html">',
    )
    expect(() => newFromPrd(root, { ...page, prd: 'docs/prd/gone' })).toThrow(
      'no PRD at docs/prd/gone/index.html',
    )
    const none = prdRepo(t => t.replace(' data-status="approved"', ''))
    expect(() => newFromPrd(none.root, { ...page, prd: none.prd })).toThrow(
      'has the status (none): it is not approved',
    )
  })
})

describe('the example', () => {
  it('passes the check after a build, and has two mock-up pages or more', async () => {
    const { cwd, dir } = exampleRepo()
    await run(['build', dir], cwd)
    const c = await run(['check', dir], cwd)
    expect(c.out).toEqual([`${dir}: ok`])
    expect(c.code).toBe(0)
    expect(example.match(/<iframe /g)!.length).toBeGreaterThanOrEqual(2)
  })

  it('is committed without the runtime', () => {
    expect(example).toContain('<!-- skillsaw:style --><!-- /skillsaw:style -->')
    expect(example).toContain('<!-- skillsaw:script --><!-- /skillsaw:script -->')
  })
})

describe('the free text of a one-pager', () => {
  it('warns over 500 words of free text, and does not fail the check', async () => {
    const { cwd, dir } = exampleRepo()
    const file = join(dir, 'index.html')
    const plain = await run(['check', 'docs/one-pagers/2026-03-01-hold-queue'], cwd)
    expect(plain.err.join('\n')).not.toContain('warning')
    const words = Array.from({ length: 520 }, () => 'word').join(' ')
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        '<section id="change">\n  <h2>',
        `<section id="change">\n  <div class="authored" data-author="human" data-ste="off"><p>${words}</p></div>\n  <h2>`,
      ),
    )
    const r = await run(['check', 'docs/one-pagers/2026-03-01-hold-queue'], cwd)
    expect(r.err.join('\n')).toMatch(
      /warning: .*the free text has 7\d\d words; keep it at 500 words or fewer/,
    )
  })

  it('refuses an empty free-text block or one with no author', () => {
    const empty = example.replace(
      '<section id="risks">',
      '<section id="risks"><div class="authored" data-author="human"></div>',
    )
    expect(checkOnePager(empty).some(e => e.includes('section#risks') && e.includes('empty'))).toBe(
      true,
    )
    const noAuthor = example.replace(
      '<section id="risks">',
      '<section id="risks"><div class="authored"><p>x</p></div>',
    )
    expect(checkOnePager(noAuthor).some(e => e.includes('data-author'))).toBe(true)
  })

  it('asks for a free-text block only when the kind of the page needs one', () => {
    const doc = parse('<section id="a"><h2>A</h2></section>')
    expect(authoredErrors(doc, ['a', 'b'], false)).toEqual([])
    expect(authoredErrors(doc, ['a', 'b'], true)).toEqual([
      'section#a has no div.authored with the words of the user (data-author="human")',
    ])
  })

  it('refuses an image in the free text with no alt text', () => {
    const page = example.replace(
      '<section id="risks">',
      '<section id="risks"><div class="authored" data-author="human"><figure><img src="images/risks-1.png"><figcaption>The old screen</figcaption></figure></div>',
    )
    expect(checkOnePager(page).some(e => e.includes('section#risks') && e.includes('alt'))).toBe(
      true,
    )
  })

  it('refuses an image in the free text whose file is missing', () => {
    const { dir } = exampleRepo()
    const page = example.replace(
      '<section id="risks">',
      '<section id="risks"><div class="authored" data-author="human"><figure><img src="images/risks-1.png" alt="The old screen"><figcaption>The old screen</figcaption></figure></div>',
    )
    const missing = (errors: string[]) =>
      errors.some(e => e.includes('images/risks-1.png') && e.includes('missing'))
    expect(missing(checkOnePager(page, dir))).toBe(true)
    mkdirSync(join(dir, 'images'))
    writeFileSync(join(dir, 'images/risks-1.png'), 'png')
    expect(missing(checkOnePager(page, dir))).toBe(false)
    expect(checkOnePager(page, dir).some(e => e.includes('section#risks'))).toBe(false)
  })
})

describe('checkOnePager', () => {
  const problems = (text: string) => checkOnePager(text, EXAMPLE).join('\n')
  /** The example with no UI examples section. */
  const backend = example.replace(/<section id="examples">[\s\S]*?<\/section>\n/, '')

  it('accepts the example', () => {
    expect(checkOnePager(example, EXAMPLE)).toEqual([])
  })

  it('wants each of the seven sections', () => {
    for (const id of [
      'change',
      'codebase',
      'release',
      'interface',
      'risks',
      'migrations',
      'infrastructure',
    ]) {
      expect(problems(example.replace(`<section id="${id}"`, `<section id="x-${id}"`))).toContain(
        `#${id}`,
      )
    }
  })

  it('wants the seven sections in their order', () => {
    const risks = /<section id="risks">[\s\S]*?<\/section>\n/.exec(example)![0]
    const moved = example
      .replace(risks, '')
      .replace('<section id="codebase">', risks + '<section id="codebase">')
    expect(problems(moved)).toMatch(/#risks.*after #interface/)
  })

  it('wants text in each section, but accepts one sentence that says nothing changes', () => {
    const empty = example.replace(
      /(<section id="migrations">\s*<h2>[^<]*<\/h2>)[\s\S]*?(<\/section>)/,
      '$1$2',
    )
    expect(problems(empty)).toMatch(/#migrations.*empty/)
    const none = example.replace(
      /(<section id="migrations">\s*<h2>[^<]*<\/h2>)[\s\S]*?(<\/section>)/,
      '$1<p>This feature has no migration.</p>$2',
    )
    expect(checkOnePager(none, EXAMPLE)).toEqual([])
  })

  it('accepts slices with a screen picture and a link to the mock-up in place of tabs', () => {
    const slices = example.replace(
      /<section id="examples">[\s\S]*?<\/section>\n/,
      `<section id="examples"><h2>Screens and how it works</h2>
<article class="slice" data-slice="place-hold"><p class="viewer-say">The title page.</p>
<img class="shot" src="screens/place-hold.png" alt="The title page"><a href="ui/place-hold.html">Open the mock-up</a></article>
</section>\n`,
    )
    expect(checkOnePager(slices, EXAMPLE)).toEqual([])
    expect(
      problems(
        slices.replace('<img class="shot" src="screens/place-hold.png" alt="The title page">', ''),
      ),
    ).toMatch(/"place-hold" has no iframe and no img.shot/)
    expect(problems(slices.replace('<p class="viewer-say">The title page.</p>', ''))).toMatch(
      /"place-hold" has no .viewer-say/,
    )
    expect(problems(slices.replace('ui/place-hold.html', 'ui/gone.html'))).toMatch(/ui\/gone.html/)
  })

  it('finds the file of a link or an image that has a hash or a query', () => {
    const { dir } = exampleRepo()
    const page = (href: string, src: string) =>
      checkOnePager(
        example
          .replace(
            /<section id="examples">[\s\S]*?<\/section>\n/,
            `<section id="examples"><h2>Screens</h2>
<article class="slice"><p class="viewer-say">The title page.</p><img class="shot" src="x.png" alt="x"><a href="${href}">Open</a></article>
</section>\n`,
          )
          .replace(
            /(<section id="change">\s*<h2>[^<]*<\/h2>)/,
            `$1<div class="authored" data-author="human"><img src="${src}" alt="A shelf">A shelf</div>`,
          ),
        dir,
      )
    writeFileSync(join(dir, 'sheet.svg'), '<svg/>')
    expect(page('ui/place-hold.html#empty', 'sheet.svg#shelf')).toEqual([])
    expect(page('ui/place-hold.html?state=empty', 'sheet.svg?v=2')).toEqual([])
    expect(page('ui/gone.html#empty', 'gone.svg#shelf')).toEqual([
      'section#change: the image gone.svg#shelf is missing; put the file in the folder of the page',
      'the UI example "slice" links ui/gone.html#empty, but that file is missing',
    ])
  })

  it('names each missing part of the header, in order', () => {
    const bare = example.replace(/<header[\s\S]*?<\/header>/, '')
    expect(checkOnePager(bare, EXAMPLE).slice(0, 5)).toEqual([
      'the header has no h1',
      'the header has no p.lead with the summary',
      'dd[data-meta="status"] must have a span.tag and a data-status from: draft, in-review, approved, building, shipped, superseded',
      'dd[data-meta="owner"] is missing or empty',
      'dd[data-meta="prd"] is missing or empty; write "None" until a PRD links the page',
    ])
  })

  it('names a UI example with no tab, no iframe and no banner', () => {
    const { dir } = exampleRepo()
    writeFileSync(join(dir, 'ui/place-hold.html'), '<p>no banner</p>')
    expect(checkOnePager(example, dir)).toEqual([
      'ui/place-hold.html has no .ui-banner that says what the page shows',
    ])
    expect(
      checkOnePager(example.replace(/<iframe src="ui\/place-hold[^>]*><\/iframe>/, ''), EXAMPLE),
    ).toEqual(['the UI example "place-hold" has no iframe'])
    expect(checkOnePager(example.replaceAll('ui/place-hold.html', 'ui/gone.html'), dir)).toEqual([
      'the UI example "place-hold" embeds ui/gone.html, but that file is missing',
    ])
    expect(checkOnePager(example.replace(/<button[^>]*data-tab[^>]*>/g, '<b>'), EXAMPLE)).toEqual([
      'section#examples has no tab: it needs .tabs with one button[data-tab] for each slice',
    ])
    expect(problems(example.replace(/(<section id="risks">\s*)<h2>[^<]*<\/h2>/, '$1'))).toBe(
      'section#risks has no h2',
    )
  })

  it('accepts no UI examples only when the interface section says that no interface changes', () => {
    expect(problems(backend)).toMatch(/#examples/)
    const said = backend.replace(
      '<section id="interface">',
      '<section id="interface" data-ui="none">',
    )
    expect(checkOnePager(said, EXAMPLE)).toEqual([])
    expect(
      problems(
        example.replace('<section id="interface">', '<section id="interface" data-ui="none">'),
      ),
    ).toMatch(/data-ui="none"/)
  })

  it('wants a panel, a banner, a full-page link and a file for each UI example', () => {
    expect(
      problems(
        example.replace('<div class="tab-panel" data-group="ui" data-tab="place-hold">', '<div>'),
      ),
    ).toMatch(/place-hold.*panel/)
    expect(problems(example.replace('src="ui/place-hold.html"', 'src="ui/gone.html"'))).toMatch(
      /ui\/gone\.html/,
    )
    expect(
      problems(example.replace('src="ui/place-hold.html"', 'src="https://example.com/x.html"')),
    ).toMatch(/ui\//)
    expect(problems(example.replace('<a href="ui/place-hold.html"', '<a href="#"'))).toMatch(
      /full page/,
    )
    expect(
      problems(example.replace(/<p class="viewer-say">[^<]*<\/p>/, '<p class="viewer-say"></p>')),
    ).toMatch(/says what/)
  })

  it('wants what ships and the rollback for each release step, and the point of no rollback', () => {
    expect(problems(example.replace(/<dd data-part="rollback">[\s\S]*?<\/dd>/, ''))).toMatch(
      /step 1.*rollback/,
    )
    expect(problems(example.replace(/<dd data-part="ships">[\s\S]*?<\/dd>/, ''))).toMatch(
      /step 1.*ships/,
    )
    expect(problems(example.replace('data-part="no-return"', ''))).toMatch(/no rollback/)
    expect(problems(example.replace(/<ol class="steps">[\s\S]*?<\/ol>/, ''))).toMatch(
      /#release.*step/,
    )
  })

  it('wants a path in the codebase section', () => {
    const noCode = example.replace(
      /(<section id="codebase">)[\s\S]*?(<\/section>)/,
      '$1<h2>Codebase</h2><p>Some code.</p>$2',
    )
    expect(problems(noCode)).toMatch(/#codebase.*path/)
  })

  it('wants the header contract and a status of the kind', () => {
    expect(STATUSES).toEqual([
      'draft',
      'in-review',
      'approved',
      'building',
      'shipped',
      'superseded',
    ])
    expect(problems(example.replace(/data-status="[a-z-]+"/, 'data-status="done"'))).toMatch(
      /status/,
    )
    expect(problems(example.replace(/<p class="lead">[\s\S]*?<\/p>/, ''))).toMatch(/lead/)
    expect(problems(example.replace(/<dd data-meta="prd">[\s\S]*?<\/dd>/, ''))).toMatch(/prd/)
    expect(
      problems(
        example.replace(/<dd data-meta="owner">[\s\S]*?<\/dd>/, '<dd data-meta="owner"></dd>'),
      ),
    ).toMatch(/owner/)
  })

  it('wants the interview record and the changelog', () => {
    expect(
      problems(
        example.replace(
          /(<section id="interview">)[\s\S]*?(<\/section>)/,
          '$1<h2>Interview</h2>$2',
        ),
      ),
    ).toMatch(/#interview/)
    expect(
      problems(
        example.replace(/(<section id="changelog">)[\s\S]*?(<\/section>)/, '$1<h2>Changes</h2>$2'),
      ),
    ).toMatch(/#changelog/)
  })

  it('finds a placeholder and a missing runtime marker', () => {
    expect(problems(example.replace('<p class="lead">', '<p class="lead todo">'))).toMatch(
      /placeholder/,
    )
    expect(
      problems(example.replace('<!-- skillsaw:script --><!-- /skillsaw:script -->', '')),
    ).toMatch(/skillsaw:script/)
  })
})
