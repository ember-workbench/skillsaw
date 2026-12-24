import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { checkIdea, STATUSES } from '../../src/idea/idea'

const EXAMPLE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../skills/idea/reference/example',
)
const example = readFileSync(join(EXAMPLE, 'index.html'), 'utf8')

async function run(argv: string[], cwd = mkdtempSync(join(tmpdir(), 'skillsaw-'))) {
  const out: string[] = []
  const err: string[] = []
  const code = await main(argv, { cwd, out: l => out.push(l), err: l => err.push(l) })
  return { code, out, err, cwd }
}

const NEW = ['idea', 'new', 'bulk-tags', '--title', 'Bulk tags', '--owner', 'Sam']
const DATE = ['--date', '2026-03-01']
const PAGE = 'docs/ideas/2026-03-01-bulk-tags/index.html'

/** A copy of the example in a new repo. */
function exampleRepo(): { cwd: string; dir: string } {
  const cwd = mkdtempSync(join(tmpdir(), 'skillsaw-'))
  const dir = join(cwd, 'docs/ideas/2026-03-01-bulk-tags')
  cpSync(EXAMPLE, dir, { recursive: true })
  return { cwd, dir }
}

const swap = (from: string | RegExp, to: string) => example.replace(from, to)

describe('idea new', () => {
  it('writes a draft page in the idea folder, builds it and lists it in the index', async () => {
    const r = await run([...NEW, ...DATE])
    expect(r.code).toBe(0)
    expect(r.out.join('\n')).toContain(PAGE)
    const html = readFileSync(join(r.cwd, PAGE), 'utf8')
    expect(html).toContain('<h1>Bulk tags</h1>')
    expect(html).toMatch(
      /<dd data-meta="status" data-status="draft"><span class="tag">Draft<\/span><\/dd>/,
    )
    expect(html).toContain('<dd data-meta="prd">None</dd>')
    expect(html).toContain('--accent:')
    expect(readFileSync(join(r.cwd, 'docs/ideas/index.html'), 'utf8')).toContain(
      '"href":"2026-03-01-bulk-tags/index.html"',
    )
  })

  it('gives each written section a free-text block for the words of the user', async () => {
    const r = await run([...NEW, ...DATE])
    const html = readFileSync(join(r.cwd, PAGE), 'utf8')
    for (const id of [
      'idea',
      'problem',
      'blast-radius',
      'worst-case',
      'success',
      'scope',
      'open-questions',
    ]) {
      expect(html).toMatch(
        new RegExp(
          `<section id="${id}">[\\s\\S]*?class="authored todo" data-author="human" data-ste="off"`,
        ),
      )
    }
  })

  it('makes a page that fails the check until the agent fills it', async () => {
    const r = await run([...NEW, ...DATE])
    const check = await run(['idea', 'check', PAGE], r.cwd)
    expect(check.code).toBe(1)
    expect(check.out.join('\n')).toContain('a placeholder (class "todo") is left')
  })

  it('refuses a bad slug and a page that is there, with code 2', async () => {
    expect((await run(['idea', 'new', 'Bad Slug', '--title', 'T', '--owner', 'O'])).code).toBe(2)
    const r = await run([...NEW, ...DATE])
    expect((await run([...NEW, ...DATE], r.cwd)).code).toBe(2)
  })
})

describe('idea ui', () => {
  it('writes a built mock-up page next to the idea', async () => {
    const r = await run([...NEW, ...DATE])
    const ui = await run(
      ['idea', 'ui', 'docs/ideas/2026-03-01-bulk-tags', 'tag-picker', '--title', 'The tag picker'],
      r.cwd,
    )
    expect(ui.code).toBe(0)
    const file = join(r.cwd, 'docs/ideas/2026-03-01-bulk-tags/ui/tag-picker.html')
    expect(existsSync(file)).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain('The tag picker')
  })
})

describe('the example', () => {
  it('passes the check after a build', async () => {
    const { cwd } = exampleRepo()
    expect((await run(['idea', 'build', 'docs/ideas/2026-03-01-bulk-tags'], cwd)).code).toBe(0)
    const check = await run(['idea', 'check', 'docs/ideas/2026-03-01-bulk-tags'], cwd)
    expect(check.out).toEqual(['docs/ideas/2026-03-01-bulk-tags: ok'])
    expect(check.code).toBe(0)
  })
})

describe('idea build', () => {
  it('names the mock-up page that has no runtime markers', async () => {
    const { cwd, dir } = exampleRepo()
    writeFileSync(join(dir, 'ui/hand-made.html'), '<p>hand made</p>')
    const r = await run(['idea', 'build', 'docs/ideas/2026-03-01-bulk-tags'], cwd)
    expect(r.code).toBe(2)
    expect(r.err.join('\n')).toContain('ui/hand-made.html: missing <!-- skillsaw:style -->')
  })
})

describe('checkIdea', () => {
  const problems = (text: string) => checkIdea(text)

  it('accepts the example', () => {
    expect(problems(example)).toEqual([])
  })

  it('has the statuses of an idea', () => {
    expect(STATUSES).toEqual(['draft', 'in-review', 'accepted', 'rejected', 'superseded'])
  })

  it('wants each section', () => {
    expect(problems(swap(/<section id="worst-case">[\s\S]*?<\/section>/, ''))).toContain(
      'section#worst-case is missing',
    )
  })

  it('wants the words of the user, marked with data-author, in each written section', () => {
    const errors = problems(swap('data-author="human" data-ste="off"', 'data-ste="off"'))
    expect(errors.some(e => e.includes('section#idea') && e.includes('data-author'))).toBe(true)
    const bad = problems(
      swap('data-author="human" data-ste="off"', 'data-author="bot" data-ste="off"'),
    )
    expect(bad.some(e => e.includes('data-author="human" or "agent"'))).toBe(true)
  })

  it('wants text in each section: "none" and a reason are text', () => {
    const empty = swap(
      /(<section id="success">[\s\S]*?<div class="authored" data-author="human" data-ste="off">)[\s\S]*?(<\/div>)/,
      '$1$2',
    )
    expect(problems(empty).some(e => e.includes('section#success') && e.includes('empty'))).toBe(
      true,
    )
  })

  it('wants alt text on an image in the words of the user', () => {
    const page = swap(
      /(<section id="success">[\s\S]*?<div class="authored" data-author="human" data-ste="off">)/,
      '$1<figure><img src="images/success-1.png"><figcaption>The goal</figcaption></figure>',
    )
    expect(problems(page).some(e => e.includes('section#success') && e.includes('alt'))).toBe(true)
  })

  it('wants a mock-up for each screen, or data-ui="none" on the mock-up section', () => {
    const none = swap(/<article class="mockup"[\s\S]*?<\/article>/g, '')
    expect(problems(none)).toContain(
      'section#mockups has no article.mockup; write one for each screen, or put data-ui="none" on the section',
    )
    const noUi = none.replace('<section id="mockups">', '<section id="mockups" data-ui="none">')
    expect(problems(noUi)).toEqual([])
  })

  it('shows each mock-up on the page in an iframe, not only as a link', () => {
    expect(problems(example)).toEqual([])
    const linkOnly = swap(/<iframe[^>]*><\/iframe>/g, '')
    expect(problems(linkOnly)).toContain(
      'the mock-up "tag-picker" has no iframe of its ui/ page and no img.shot',
    )
  })

  it('finds the file of a mock-up link that has a hash or a query', () => {
    const { dir } = exampleRepo()
    const link = (href: string) =>
      checkIdea(
        swap('<a href="ui/tag-picker.html">', `<a href="${href}">`).replace(
          'src="ui/tag-picker.html"',
          `src="${href}"`,
        ),
        dir,
      )
    expect(link('ui/tag-picker.html#empty')).toEqual([])
    expect(link('ui/tag-picker.html?state=empty')).toEqual([])
    const missing = 'the mock-up "tag-picker" links ui/gone.html#empty, but that file is missing'
    expect(link('ui/gone.html#empty')).toEqual([missing, missing])
  })

  it('refuses a mock-up in a section with data-ui="none", and a mock-up with no text', () => {
    expect(
      problems(swap('<section id="mockups">', '<section id="mockups" data-ui="none">')),
    ).toEqual(['section#mockups has data-ui="none", but it has article.mockup'])
    expect(problems(swap(/<p class="viewer-say">[\s\S]*?<\/p>/, ''))).toEqual([
      'the mock-up "tag-picker" has no .viewer-say that says what the screen shows',
    ])
    expect(problems(swap(' data-mockup="tag-picker"', '').replace(/<iframe[^>]*>/g, ''))).toEqual([
      'the mock-up "mockup" has no iframe of its ui/ page and no img.shot',
    ])
  })

  it('names each missing part of the header, in order', () => {
    const bare = example.replace(/<header[\s\S]*?<\/header>/, '')
    expect(problems(bare).slice(0, 5)).toEqual([
      'the header has no h1',
      'the header has no p.lead with the idea in one sentence',
      'dd[data-meta="status"] must have a span.tag and a data-status from: draft, in-review, accepted, rejected, superseded',
      'dd[data-meta="owner"] is missing or empty',
      'dd[data-meta="prd"] is missing or empty; write "None" until a PRD links the idea',
    ])
    expect(problems(swap(/<span class="tag">[^<]*<\/span>/, ''))[0]).toContain('span.tag')
  })

  it('wants the sections in order, each with an h2', () => {
    const scope = /<section id="scope">[\s\S]*?<\/section>/.exec(example)![0]
    const moved = example.replace(scope, '').replace('<section id="idea">', `${scope}$&`)
    expect(problems(moved)).toEqual(['section#scope must come after #success'])
    expect(problems(swap(/(<section id="scope">\s*)<h2>[\s\S]*?<\/h2>/, '$1'))).toEqual([
      'section#scope has no h2',
    ])
  })

  it('wants a row in the interview and in the change log', () => {
    expect(problems(example.replace(/<td>/g, '<th>').replace(/<\/td>/g, '</th>'))).toEqual([
      'section#interview needs one row or more of question, answer and source',
      'section#changelog needs one row or more of date, author and change',
    ])
  })

  it('wants the header contract and a status of the kind', () => {
    const errors = problems(swap('data-status="in-review"', 'data-status="building"'))
    expect(errors.some(e => e.includes('data-status'))).toBe(true)
  })
})

describe('the links: idea, then PRD, then one-pager', () => {
  async function repo() {
    const r = await run([...NEW, ...DATE])
    const idea = join(r.cwd, PAGE)
    return { cwd: r.cwd, idea }
  }

  it('prd new --idea links the two pages in the two directions', async () => {
    const { cwd, idea } = await repo()
    const r = await run(
      [
        'prd',
        'new',
        'bulk-tags',
        '--title',
        'Bulk tags',
        '--owner',
        'Sam',
        '--date',
        '2026-03-02',
        '--idea',
        'docs/ideas/2026-03-01-bulk-tags',
      ],
      cwd,
    )
    expect(r.code).toBe(0)
    const prd = readFileSync(join(cwd, 'docs/prd/2026-03-02-bulk-tags/index.html'), 'utf8')
    expect(prd).toContain(
      '<dd data-meta="idea"><a href="../../ideas/2026-03-01-bulk-tags/index.html">Bulk tags</a></dd>',
    )
    expect(readFileSync(idea, 'utf8')).toContain(
      '<dd data-meta="prd"><a href="../../prd/2026-03-02-bulk-tags/index.html">Bulk tags</a></dd>',
    )
    expect(r.err.join('\n')).toContain('is not accepted')
    const check = await run(['idea', 'check', 'docs/ideas/2026-03-01-bulk-tags'], cwd)
    // The new idea has placeholders; only the PRD link must be clean.
    expect(check.out.filter(l => /link/.test(l) && !/mock-up/.test(l))).toEqual([])
  })

  it('one-pager new --prd refuses a PRD that is not approved', async () => {
    const { cwd } = await repo()
    await run(
      ['prd', 'new', 'bulk-tags', '--title', 'Bulk tags', '--owner', 'Sam', '--date', '2026-03-02'],
      cwd,
    )
    const r = await run(
      [
        'one-pager',
        'new',
        'bulk-tags',
        '--title',
        'Bulk tags',
        '--owner',
        'Sam',
        '--prd',
        'docs/prd/2026-03-02-bulk-tags',
      ],
      cwd,
    )
    expect(r.code).toBe(2)
    expect(r.err.join('\n')).toContain('is not approved')
  })

  it('one-pager new --prd refuses a PRD with a proposed ADR, and links an approved PRD', async () => {
    const { cwd } = await repo()
    await run(
      ['prd', 'new', 'bulk-tags', '--title', 'Bulk tags', '--owner', 'Sam', '--date', '2026-03-02'],
      cwd,
    )
    const prdFile = join(cwd, 'docs/prd/2026-03-02-bulk-tags/index.html')
    writeFileSync(
      prdFile,
      readFileSync(prdFile, 'utf8').replace(
        '<dd data-meta="status" data-status="draft"><span class="tag">Draft</span></dd>',
        '<dd data-meta="status" data-status="approved"><span class="tag">Approved</span></dd>',
      ),
    )
    const adr = await run(
      [
        'adr',
        'new',
        'ask-first',
        '--title',
        'Ask first',
        '--owner',
        'Sam',
        '--prd',
        'docs/prd/2026-03-02-bulk-tags',
      ],
      cwd,
    )
    expect(adr.code).toBe(0)
    const argv = [
      'one-pager',
      'new',
      'bulk-tags',
      '--title',
      'Bulk tags',
      '--owner',
      'Sam',
      '--date',
      '2026-03-03',
      '--prd',
      'docs/prd/2026-03-02-bulk-tags',
    ]
    const refused = await run(argv, cwd)
    expect(refused.code).toBe(2)
    expect(refused.err.join('\n')).toContain('is proposed')
    const adrFile = join(cwd, adr.out[0]!)
    writeFileSync(
      adrFile,
      readFileSync(adrFile, 'utf8').replace(
        /data-status="proposed"><span class="tag">Proposed/,
        'data-status="accepted"><span class="tag">Accepted',
      ),
    )
    const ok = await run(argv, cwd)
    expect(ok.code).toBe(0)
    const page = readFileSync(join(cwd, 'docs/one-pagers/2026-03-03-bulk-tags/index.html'), 'utf8')
    expect(page).toContain(
      '<dd data-meta="prd"><a href="../../prd/2026-03-02-bulk-tags/index.html">Bulk tags</a></dd>',
    )
    expect(readFileSync(prdFile, 'utf8')).toContain(
      '<dd data-meta="one-pager"><a href="../../one-pagers/2026-03-03-bulk-tags/index.html">Bulk tags</a></dd>',
    )
  })
})
