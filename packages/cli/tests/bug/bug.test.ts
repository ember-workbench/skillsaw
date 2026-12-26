import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  BUG_SECTIONS,
  BUG_STATUSES,
  buildBug,
  checkBug,
  newBug,
  setBugStatus,
} from '../../src/bug/bug'
import { COMMANDS } from '../../src/cli'
import { UsageError } from '../../src/core/command'
import { loadConfig } from '../../src/core/config'
import { parse } from '../../src/core/html'
import { isKind, KINDS } from '../../src/core/kinds'
import { RANK } from '../../src/tree/core'
import { bugPage, DIR, filled, makeRepo, PAGE, read, run } from './helpers'

describe('the bug kind', () => {
  it('is a kind with a folder, a label, an emoji, a skill and the rank of a leaf', () => {
    expect(isKind('bug')).toBe(true)
    expect(KINDS.bug).toEqual({
      label: 'Bug report',
      emoji: '\u{1F41E}',
      title: 'Bug reports',
      dir: 'docs/bugs',
      skill: 'bug-report',
    })
    expect(loadConfig(makeRepo()).docs.bug).toBe('docs/bugs')
    expect(COMMANDS.map(c => c.name)).toContain('bug')
    expect(RANK.bug).toBe(3)
  })

  it('has a folder in docs set and docs show, and an index command', async () => {
    const root = makeRepo()
    const set = await run(root, 'docs', 'set', '--bug', 'kb/bugs')
    expect(set.code).toBe(0)
    expect(JSON.parse(set.out).bug).toBe('kb/bugs')
    expect(await run(root, 'index', 'bug')).toMatchObject({
      code: 0,
      out: 'kb/bugs/index.html: 0 records',
    })
  })
})

describe('bug new', () => {
  it('makes the page with each section and the status Reported, and prints its path', async () => {
    const root = makeRepo()
    const made = await run(
      root,
      'bug',
      'new',
      'holds-vanish',
      '--title',
      'Holds vanish after a return',
      '--owner',
      'Ann',
      '--date',
      '2026-12-01',
    )
    expect(made).toEqual({ code: 0, out: PAGE, err: '' })
    const doc = parse(read(root))
    const ids = doc.findAll('section').map(s => s.attrs.id)
    expect(ids).toEqual(BUG_SECTIONS)
    const status = doc.findAll('dd').find(d => d.attrs['data-meta'] === 'status')!
    expect(status.attrs['data-status']).toBe('reported')
    expect(status.text()).toBe('Reported')
    expect(doc.findAll('h1')[0]!.text()).toBe('Holds vanish after a return')
    expect(
      doc
        .findAll('dd')
        .find(d => d.attrs['data-meta'] === 'owner')!
        .text(),
    ).toBe('Ann')
    // The runtime blocks stay empty until the build, and the index lists the page.
    expect(read(root)).toContain('<!-- skillsaw:style --><!-- /skillsaw:style -->')
    expect(read(root, 'docs/bugs/index.html')).toContain(
      '"href":"2026-12-01-holds-vanish/index.html"',
    )
  })

  it('refuses a page that exists, a bad slug and no title', async () => {
    const root = bugPage()
    const again = await run(root, 'bug', 'new', 'holds-vanish', '--title', 'T', '--owner', 'Ann')
    expect(again.code).toBe(0) // another date: today
    const same = await run(
      root,
      'bug',
      'new',
      'holds-vanish',
      '--title',
      'T',
      '--owner',
      'Ann',
      '--date',
      '2026-12-01',
    )
    expect(same).toMatchObject({ code: 2 })
    expect(same.err).toContain('exists')
    expect((await run(root, 'bug', 'new', 'Bad Slug', '--title', 'T', '--owner', 'A')).code).toBe(2)
    expect((await run(root, 'bug', 'new', 'no-title', '--owner', 'A')).code).toBe(2)
    expect(() => newBug(root, { slug: 'x', title: 'T', owner: ' ', date: '2026-12-01' })).toThrow(
      'a bug report needs a reporter',
    )
    expect(() => newBug(root, { slug: 'x', title: ' ', owner: 'A', date: '2026-12-01' })).toThrow(
      UsageError,
    )
  })

  it('links a related page of the repo, and refuses a folder that is not a page', async () => {
    const root = bugPage()
    const made = await run(
      root,
      'bug',
      'new',
      'second',
      '--title',
      'Second bug',
      '--owner',
      'Ann',
      '--date',
      '2026-12-02',
      '--related',
      DIR,
    )
    expect(made.code).toBe(0)
    expect(read(root, 'docs/bugs/2026-12-02-second/index.html')).toContain(
      '<a href="../2026-12-01-holds-vanish/index.html">Holds vanish after a return</a>',
    )
    const bad = await run(
      root,
      'bug',
      'new',
      'third',
      '--title',
      'T',
      '--owner',
      'A',
      '--related',
      'nope',
    )
    expect(bad.code).toBe(2)
  })
})

describe('bug build and bug check', () => {
  it('fails a new page on its placeholders and its empty sections', async () => {
    const root = makeRepo()
    newBug(root, { slug: 'holds-vanish', title: 'Holds vanish', owner: 'Ann', date: '2026-12-01' })
    const checked = await run(root, 'bug', 'check', DIR)
    expect(checked.code).toBe(1)
    expect(checked.out).toContain('unfilled placeholder {{One paragraph')
    expect(checked.out).toContain('runtime is missing or not current')
  })

  it('builds a filled page, and the check passes it with a warning for the empty media section', async () => {
    const root = makeRepo()
    const path = newBug(root, {
      slug: 'holds-vanish',
      title: 'Holds vanish after a return',
      owner: 'Ann',
      date: '2026-12-01',
    })
    writeFileSync(path, filled(readFileSync(path, 'utf8')))
    expect(await run(root, 'bug', 'build', DIR)).toMatchObject({ code: 0, out: `built ${DIR}` })
    expect(read(root)).toContain('[data-status="reproduced"]')
    const checked = await run(root, 'bug', 'check', DIR)
    expect(checked.code).toBe(0)
    expect(checked.out).toContain(`${DIR}: ok (1 warning)`)
    expect(checked.out).toContain('the media section has no screenshot, video or log')
    // The knowledge base lists the page under the bug reports.
    expect(readFileSync(join(root, 'docs/index.html'), 'utf8')).toContain('Bug reports')
  })

  it('refuses an empty summary, what happened, what was expected and the steps', () => {
    const root = bugPage()
    const text = read(root)
      .replace(/(<section id="summary">\s*<h2>[^<]*<\/h2>)[\s\S]*?(<\/section>)/, '$1$2')
      .replace(/(<section id="happened">\s*<h2>[^<]*<\/h2>)[\s\S]*?(<\/section>)/, '$1<p> </p>$2')
      .replace(/(<section id="expected">\s*<h2>[^<]*<\/h2>)[\s\S]*?(<\/section>)/, '$1$2')
      .replace(
        /(<section id="steps">\s*<h2>[^<]*<\/h2>)[\s\S]*?(<\/section>)/,
        '$1<ol><li></li></ol>$2',
      )
    const { errors } = checkBug(buildBug(text, root), root, join(root, PAGE))
    expect(errors).toEqual(
      expect.arrayContaining([
        'section#summary is empty: write one paragraph',
        'section#happened is empty: write what happened',
        'section#expected is empty: write what the reporter expected',
        'section#steps needs an ol with one step or more',
      ]),
    )
  })

  it('refuses a missing section, a bad status and a bad frequency', () => {
    const root = bugPage()
    const text = read(root)
      .replace(/<section id="workaround">[\s\S]*?<\/section>/, '')
      .replace(
        'dd data-meta="status" data-status="reported"',
        'dd data-meta="status" data-status="open"',
      )
      .replace('data-frequency="unknown"', 'data-frequency="often"')
    const { errors } = checkBug(buildBug(text, root), root, join(root, PAGE))
    expect(errors).toEqual(
      expect.arrayContaining([
        'section#workaround is missing',
        `dd[data-meta="status"] must have a span.tag and a data-status from: ${BUG_STATUSES.join(', ')}`,
        'data-frequency must be one of: always, sometimes, once, unknown',
      ]),
    )
  })
})

describe('bug status', () => {
  it('moves the page to Reproduced with the failing test, then to Fixed with the PR', async () => {
    const root = bugPage()
    const repro = await run(
      root,
      'bug',
      'status',
      DIR,
      'reproduced',
      '--test',
      'tests/holds.test.ts',
      '--by',
      'Bo',
      '--date',
      '2026-12-02',
    )
    expect(repro).toEqual({ code: 0, out: `${PAGE}: Reproduced`, err: '' })
    let doc = parse(read(root))
    expect(
      doc
        .findAll('dd')
        .find(d => d.attrs['data-meta'] === 'status')!
        .text(),
    ).toBe('Reproduced')
    expect(doc.byId('repro')!.findAll('code')[0]!.text()).toBe('tests/holds.test.ts')
    expect(read(root)).toContain(
      '<tr><td>2026-12-02</td><td>Bo</td><td>Set the status to Reproduced.</td></tr>',
    )
    const url = 'https://github.com/acme/library/pull/12'
    const fixed = await run(root, 'bug', 'status', DIR, 'Fixed', '--pr', url, '--by', 'Bo')
    expect(fixed.code).toBe(0)
    doc = parse(read(root))
    expect(doc.byId('fix')!.findAll('a')[0]!.attrs.href).toBe(url)
    expect((await run(root, 'bug', 'check', DIR)).code).toBe(0)
    expect(read(root, 'docs/bugs/index.html')).toContain('"state":"fixed"')
  })

  it('refuses a status it does not know, Reproduced with no test and Fixed with no https PR', async () => {
    const root = bugPage()
    const before = read(root)
    expect((await run(root, 'bug', 'status', DIR, 'open')).code).toBe(2)
    const noTest = await run(root, 'bug', 'status', DIR, 'reproduced', '--by', 'Bo')
    expect(noTest.code).toBe(2)
    expect(noTest.err).toContain('--test')
    const http = await run(
      root,
      'bug',
      'status',
      DIR,
      'fixed',
      '--pr',
      'http://x.test/1',
      '--by',
      'Bo',
    )
    expect(http.code).toBe(2)
    expect(read(root)).toBe(before)
  })

  it('makes the check refuse a reproduced page with no test and a fixed page with no fix link', () => {
    const root = bugPage()
    const at = (status: string) =>
      checkBug(
        buildBug(
          read(root).replace(
            'dd data-meta="status" data-status="reported"',
            `dd data-meta="status" data-status="${status}"`,
          ),
          root,
        ),
        root,
        join(root, PAGE),
      ).errors
    expect(at('reproduced')).toContain(
      'a reproduced bug names its failing test in section#repro: run `skillsaw bug status <page> reproduced --test <path>`',
    )
    expect(at('released')).toContain(
      'a fixed bug links the fix in section#fix: run `skillsaw bug status <page> fixed --pr <url>`',
    )
  })
})

describe('each rule of the page', () => {
  const errorsOf = (change: (t: string) => string) => {
    const root = bugPage()
    return checkBug(buildBug(change(read(root)), root), root, join(root, PAGE)).errors
  }

  it('names each missing part of the header, in order', () => {
    const header = (t: string) => t.replace(/<header[\s\S]*?<\/header>/, '')
    expect(errorsOf(header)).toEqual([
      'the header has no h1',
      `dd[data-meta="status"] must have a span.tag and a data-status from: ${BUG_STATUSES.join(', ')}`,
      'dd[data-meta="owner"] is missing or empty',
      'dd[data-meta="date"] must be YYYY-MM-DD, not ""',
    ])
    expect(errorsOf(t => t.replace('<span class="tag">Reported</span>', 'Reported'))).toEqual([
      `dd[data-meta="status"] must have a span.tag and a data-status from: ${BUG_STATUSES.join(', ')}`,
    ])
  })

  it('wants a related cell with None or with a page of the repo', () => {
    const related = (html: string) =>
      errorsOf(t => t.replace(/(<dd data-meta="related">)[\s\S]*?(<\/dd>)/, `$1${html}$2`))
    expect(related('None')).toEqual([])
    const root = bugPage()
    newBug(root, { slug: 'other', title: 'Other', owner: 'Ann', date: '2026-12-02' })
    const linked = read(root).replace(
      /(<dd data-meta="related">)[\s\S]*?(<\/dd>)/,
      '$1<a href="../2026-12-02-other/index.html">Other</a>$2',
    )
    expect(checkBug(buildBug(linked, root), root, join(root, PAGE)).errors).toEqual([])
    expect(related('Later')).toEqual([
      'dd[data-meta="related"] must link a page of the repo or say None',
    ])
    expect(related('<a href="../gone/index.html">x</a>')).toEqual([
      'the related link ../gone/index.html does not point to the index.html of a page of the repo',
    ])
  })

  it('wants an h2 in each section, the main sheet and the runtime', () => {
    expect(errorsOf(t => t.replace('</main>', '<section></section></main>'))).toEqual([
      'section #(no id) has no <h2>',
    ])
    expect(
      errorsOf(t => t.replace('</main>', '<section id="x"><p>a</p></section></main>')),
    ).toEqual(['section #x has no <h2>'])
    expect(errorsOf(t => t.replace('<main class="sheet', '<main class="paper'))).toEqual([
      'the page has no main.sheet; start from the template of `skillsaw bug new`',
    ])
    const root = bugPage()
    const text = read(root).replace('<!-- skillsaw:style -->', '')
    expect(checkBug(text, root, join(root, PAGE)).errors).toContain(
      'missing runtime markers; start from the template of `skillsaw bug new`',
    )
  })

  it('accepts a page with no media section only with the error for the section', () => {
    const root = bugPage()
    const text = read(root).replace(/<section id="media">[\s\S]*?<\/section>/, '')
    const checked = checkBug(buildBug(text, root), root, join(root, PAGE))
    expect(checked).toEqual({ errors: ['section#media is missing'], warnings: [] })
  })
})

describe('setBugStatus', () => {
  const change = { status: 'reproduced', test: ' a  b ', by: 'Bo', date: '2026-12-02' }

  it('refuses a bad change, and a page that has no place for it', () => {
    const root = bugPage()
    const path = join(root, PAGE)
    const text = read(root)
    expect(() => setBugStatus(root, path, { ...change, by: ' ' })).toThrow('give --by')
    expect(() => setBugStatus(root, path, { ...change, date: 'now' })).toThrow(
      'date must be YYYY-MM-DD: now',
    )
    const without = (from: string | RegExp, to = '') => {
      writeFileSync(path, text.replace(from, to))
      return () => setBugStatus(root, path, change)
    }
    expect(without('dd data-meta="status"')).toThrow('the page has no dd[data-meta="status"]')
    expect(without('<section id="repro">', '<section id="x">')).toThrow(
      'the page has no section#repro',
    )
    expect(without('<section id="changelog"', '<section id="x"')).toThrow(
      'the page has no table in section#changelog',
    )
    expect(without(/<section id="changelog">[\s\S]*$/, '<section id="changelog">')).toThrow(
      'the page has no table in section#changelog',
    )
  })

  it('writes the test in one line, and leaves the section for an empty test', () => {
    const root = bugPage()
    expect(setBugStatus(root, join(root, PAGE), change)).toBe('Reproduced')
    expect(read(root)).toContain('<p>The failing test: <code>a b</code></p>')
    const again = { ...change, status: 'reported', test: ' ' }
    expect(setBugStatus(root, join(root, PAGE), again)).toBe('Reported')
    expect(read(root)).toContain('<p>The failing test: <code>a b</code></p>')
  })
})

describe('the page', () => {
  it('has no unexpected file beside it before an attach', () => {
    const root = bugPage()
    expect(existsSync(join(root, DIR, 'media'))).toBe(false)
  })
})
