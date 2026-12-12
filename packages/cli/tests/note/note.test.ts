import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { COMMANDS } from '../../src/cli'
import { UsageError } from '../../src/core/command'
import { loadConfig } from '../../src/core/config'
import { isKind, KINDS } from '../../src/core/kinds'
import { buildNote, checkNote, checkNoteFile, newNote, noteSlug } from '../../src/note/note'
import { newPrd } from '../../src/prd/new'
import { childCounts, RANK, type Page, type TreeNode } from '../../src/tree/core'
import { filled, fillNote, LEAD, makeRepo, notePage, run, SUMMARY } from './helpers'

const DIR = 'docs/notes/2026-12-01-hold-queue-notes'
const read = (root: string, path: string) => readFileSync(join(root, path), 'utf8')
const STYLE = /<!-- skillsaw:style -->[\s\S]*?<!-- \/skillsaw:style -->/
const SCRIPT = /<!-- skillsaw:script -->[\s\S]*?<!-- \/skillsaw:script -->/

/** The page with a change to its authored text, built again. */
const rebuild = (text: string, root: string, change: (t: string) => string) =>
  buildNote(
    change(
      text
        .replace(STYLE, '<!-- skillsaw:style --><!-- /skillsaw:style -->')
        .replace(SCRIPT, '<!-- skillsaw:script --><!-- /skillsaw:script -->'),
    ),
    root,
  )

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the note kind', () => {
  it('is a kind with a folder, a label, an index and the rank of a leaf', () => {
    expect(isKind('note')).toBe(true)
    expect(KINDS.note).toMatchObject({ label: 'Note', title: 'Notes', dir: 'docs/notes' })
    expect(loadConfig(makeRepo()).docs.note).toBe('docs/notes')
    expect(COMMANDS.map(c => c.name)).toContain('note')
    // A note is a leaf, as a walkthrough: it goes under a PRD, a one-pager, an ADR or a review.
    expect(RANK.note).toBe(3)
    for (const kind of ['one-pager', 'prd', 'adr', 'design-review'])
      expect(RANK[kind]!, kind).toBeLessThan(RANK.note!)
    const leaf = (key: string): TreeNode => ({
      key,
      page: { key, kind: key.split('/')[0]! } as Page,
      children: [],
      also: [],
    })
    const parent = { ...leaf('prd/x'), children: [leaf('note/a'), leaf('adr/b'), leaf('note/c')] }
    expect(childCounts(parent)).toBe('1 ADR · 2 notes')
  })

  it('has a folder in docs set and docs show, and an index command', async () => {
    const root = makeRepo()
    const set = await run(root, 'docs', 'set', '--note', 'kb/notes')
    expect(set.code).toBe(0)
    expect(JSON.parse(set.out).note).toBe('kb/notes')
    expect(set.err).toContain('note: kb/notes (config)')
    expect(await run(root, 'index', 'note')).toMatchObject({
      code: 0,
      out: 'kb/notes/index.html: 0 records',
    })
    // A kind with no key goes next to the folders of the other kinds.
    const nested = makeRepo()
    mkdirSync(join(nested, '.skillsaw'))
    writeFileSync(
      join(nested, '.skillsaw/config.json'),
      JSON.stringify({ docs: { adr: 'skillsaw/adr' } }),
    )
    expect(loadConfig(nested).docs.note).toBe('skillsaw/notes')
  })
})

describe('note new', () => {
  it('makes the page from the title, with empty runtime blocks, and prints its path', async () => {
    const root = makeRepo()
    const made = await run(
      root,
      'note',
      'new',
      'Hold queue notes',
      '--owner',
      'Ann',
      '--date',
      '2026-12-01',
    )
    expect(made).toMatchObject({ code: 0, out: `${DIR}/index.html` })
    const text = read(root, `${DIR}/index.html`)
    expect(text).toContain('<!-- skillsaw:style --><!-- /skillsaw:style -->')
    expect(text).toContain('<!-- skillsaw:script --><!-- /skillsaw:script -->')
    expect(text).toContain('<title>Hold queue notes</title>')
    expect(text).toContain('<h1>Hold queue notes</h1>')
    expect(text).toContain(
      '<dd data-meta="status" data-status="draft"><span class="tag">Draft</span></dd>',
    )
    expect(text).toContain('<dd data-meta="owner">Ann</dd>')
    expect(text).toContain('<dd data-meta="date"><time>2026-12-01</time></dd>')
    expect(text).toContain('<dd data-meta="related">None</dd>')
    expect(text).toContain('<section id="summary">')
    expect(text).toContain('<tr><td>2026-12-01</td><td>Ann</td><td>Made the first draft.</td></tr>')
    expect(text.length).toBeLessThan(4000)
    // The words of a title with no quotes are one title.
    expect(
      await run(root, 'note', 'new', 'Shelf', 'rules', '--owner', 'Ann', '--date', '2026-12-02'),
    ).toMatchObject({ code: 0, out: 'docs/notes/2026-12-02-shelf-rules/index.html' })
  })

  it('writes the note index and the knowledge base', async () => {
    const root = makeRepo()
    await run(root, 'note', 'new', 'Hold queue notes', '--owner', 'Ann', '--date', '2026-12-01')
    const index = read(root, 'docs/notes/index.html')
    expect(index).toContain('"href":"2026-12-01-hold-queue-notes/index.html"')
    expect(index).toContain('<h1>\u{1F5D2}️ Notes</h1>')
    expect(index).toContain(
      'The <code>note</code> command of skillsaw writes this index. Do not edit it by hand: run <code>skillsaw index note</code>.',
    )
    expect(index).toContain('The note command adds a row each time it writes a page.')
    expect(existsSync(join(root, 'docs/index.html'))).toBe(true)
    // The index of a kind with a skill names the skill, as before.
    await run(root, 'index', 'adr')
    expect(read(root, 'docs/adr/index.html')).toContain(
      'The <code>adr</code> skill of skillsaw writes this index.',
    )
  })

  it('escapes the title and the owner', () => {
    const root = makeRepo()
    const path = newNote(root, { title: 'Holds <b> & fees', owner: 'Ann & Bo', date: '2026-12-01' })
    expect(path).toBe(join(root, 'docs/notes/2026-12-01-holds-b-fees/index.html'))
    const text = readFileSync(path, 'utf8')
    expect(text).toContain('<h1>Holds &lt;b&gt; &amp; fees</h1>')
    expect(text).toContain('<dd data-meta="owner">Ann &amp; Bo</dd>')
  })

  it('makes the slug from the title, or takes --slug', async () => {
    expect(noteSlug('Hold queue: what we learned!')).toBe('hold-queue-what-we-learned')
    expect(noteSlug('  Café déjà vu  ')).toBe('cafe-deja-vu')
    expect(noteSlug('日本語')).toBe('')
    const long = noteSlug('one two three four five six seven eight nine ten eleven twelve thirteen')
    expect(long.length).toBeLessThanOrEqual(60)
    expect(long).toMatch(/^one-two-.*-[a-z]+$/)
    const root = makeRepo()
    const none = await run(root, 'note', 'new', '日本語', '--owner', 'Ann')
    expect(none.code).toBe(2)
    expect(none.err).toContain('--slug')
    expect(
      await run(
        root,
        'note',
        'new',
        '日本語',
        '--slug',
        'japan-notes',
        '--owner',
        'Ann',
        '--date',
        '2026-12-01',
      ),
    ).toMatchObject({ code: 0, out: 'docs/notes/2026-12-01-japan-notes/index.html' })
    expect((await run(root, 'note', 'new', 'X', '--slug', 'Bad Slug', '--owner', 'Ann')).code).toBe(
      2,
    )
  })

  it('takes the owner from git when there is no --owner, and refuses a note with no owner', async () => {
    const root = makeRepo()
    execFileSync('git', ['init', '-q', root])
    execFileSync('git', ['-C', root, 'config', 'user.name', 'Dana Lee'])
    expect((await run(root, 'note', 'new', 'Hold queue notes', '--date', '2026-12-01')).code).toBe(
      0,
    )
    expect(read(root, `${DIR}/index.html`)).toContain('<dd data-meta="owner">Dana Lee</dd>')

    vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null')
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
    const bare = makeRepo()
    const none = await run(bare, 'note', 'new', 'Hold queue notes', '--date', '2026-12-01')
    expect(none.code).toBe(2)
    expect(none.err).toContain('--owner')
    expect(existsSync(join(bare, 'docs'))).toBe(false)
  })

  it('refuses a bad date, a page that exists and no title, and then writes no folder', async () => {
    const root = makeRepo()
    const date = await run(
      root,
      'note',
      'new',
      'Hold queue notes',
      '--owner',
      'Ann',
      '--date',
      '1 Dec',
    )
    expect(date.code).toBe(2)
    expect(date.err).toContain('YYYY-MM-DD')
    expect(existsSync(join(root, 'docs'))).toBe(false)
    expect((await run(root, 'note', 'new', '--owner', 'Ann')).code).toBe(2)
    const args = ['note', 'new', 'Hold queue notes', '--owner', 'Ann', '--date', '2026-12-01']
    expect((await run(root, ...args)).code).toBe(0)
    const again = await run(root, ...args)
    expect(again.code).toBe(2)
    expect(again.err).toContain('exists')
    expect(() => newNote(root, { title: '  ', owner: 'Ann', date: '2026-12-01' })).toThrow(
      UsageError,
    )
  })

  it('links a page of the repo with --related, and refuses a folder that is not a page', async () => {
    const root = makeRepo()
    newPrd(root, { slug: 'hold-queue', title: 'Hold queue', owner: 'Ann', date: '2026-11-30' })
    const link =
      '<dd data-meta="related"><a href="../../prd/2026-11-30-hold-queue/index.html">Hold queue</a></dd>'
    const made = await run(
      root,
      'note',
      'new',
      'Hold queue notes',
      '--owner',
      'Ann',
      '--date',
      '2026-12-01',
      '--related',
      'docs/prd/2026-11-30-hold-queue',
    )
    expect(made.code).toBe(0)
    expect(read(root, `${DIR}/index.html`)).toContain(link)
    // The index.html of the page works too.
    const file = newNote(root, {
      title: 'Second notes',
      owner: 'Ann',
      date: '2026-12-01',
      related: 'docs/prd/2026-11-30-hold-queue/index.html',
    })
    expect(readFileSync(file, 'utf8')).toContain(link)

    mkdirSync(join(root, 'other/x'), { recursive: true })
    writeFileSync(join(root, 'other/x/index.html'), '<h1>X</h1>')
    for (const bad of ['docs/prd/nope', 'other/x', '../outside']) {
      const r = await run(root, 'note', 'new', 'Bad link', '--owner', 'Ann', '--related', bad)
      expect(r.code, bad).toBe(2)
      expect(r.err, bad).toContain('--related')
    }
    expect(readdirSync(join(root, 'docs/notes')).filter(n => n.endsWith('-bad-link'))).toEqual([])
  })
})

describe('note build', () => {
  it('fills the runtime blocks, writes the index, and gives the same text on a second build', async () => {
    const root = makeRepo()
    await run(root, 'note', 'new', 'Hold queue notes', '--owner', 'Ann', '--date', '2026-12-01')
    const path = join(root, DIR, 'index.html')
    writeFileSync(path, filled(readFileSync(path, 'utf8')))
    expect(await run(root, 'note', 'build', DIR)).toMatchObject({ code: 0, out: `built ${DIR}` })
    const text = readFileSync(path, 'utf8')
    expect(text).toContain('--accent:')
    expect(text).toContain('window.SKILLSAW=')
    expect(text).toContain('[data-status="current"] .tag')
    expect(text).toContain('<!-- skillsaw:crumbs -->')
    // No Mermaid: a note has no vendor folder.
    expect(text).not.toContain('_assets/mermaid')
    expect(existsSync(join(root, 'docs/notes/_assets'))).toBe(false)
    expect(await run(root, 'note', 'build', `${DIR}/index.html`)).toMatchObject({ code: 0 })
    expect(readFileSync(path, 'utf8')).toBe(text)
    expect(read(root, 'docs/notes/index.html')).toContain(`"summary":"${LEAD}"`)
  })

  it('keeps the note:source meta as it is', async () => {
    const root = makeRepo()
    const path = notePage(root)
    const meta = '<meta name="note:source" content="kb:doc:0f0e5a2c-1d2b-4c3d-9e8f-7a6b5c4d3e2f">'
    writeFileSync(path, readFileSync(path, 'utf8').replace('<title>', `${meta}\n<title>`))
    expect((await run(root, 'note', 'build', DIR)).code).toBe(0)
    expect(readFileSync(path, 'utf8')).toContain(meta)
    expect(await run(root, 'note', 'check', DIR)).toMatchObject({ code: 0, out: `${DIR}: ok` })
  })

  it('refuses a file that is not there, no file and an action that it does not know', async () => {
    const root = makeRepo()
    expect((await run(root, 'note', 'build', 'docs/notes/nope')).code).toBe(2)
    expect((await run(root, 'note', 'build')).code).toBe(2)
    expect((await run(root, 'note', 'check')).code).toBe(2)
    expect((await run(root, 'note', 'publish')).code).toBe(2)
    expect((await run(root, 'note')).code).toBe(2)
  })
})

describe('note check', () => {
  it('passes a filled and built note, with no warning', async () => {
    const root = makeRepo()
    notePage(root)
    expect(await run(root, 'note', 'check', DIR)).toEqual({ code: 0, out: `${DIR}: ok`, err: '' })
  })

  it('fails a new note: its placeholders are there and its runtime is empty', async () => {
    const root = makeRepo()
    await run(root, 'note', 'new', 'Hold queue notes', '--owner', 'Ann', '--date', '2026-12-01')
    const r = await run(root, 'note', 'check', DIR)
    expect(r.code).toBe(1)
    expect(r.out).toMatch(new RegExp(`^${DIR}: \\d+ problems`))
    expect(r.out).toContain('unfilled placeholder {{One or two sentences')
    expect(r.out).toContain('runtime is missing or not current; run `skillsaw note build`')
  })

  it('gives one clear problem for each broken rule', () => {
    const root = makeRepo()
    newPrd(root, { slug: 'hold-queue', title: 'Hold queue', owner: 'Ann', date: '2026-11-30' })
    const path = notePage(root)
    const base = readFileSync(path, 'utf8')
    expect(checkNote(base, root, path)).toEqual({ errors: [], warnings: [] })
    const cases: [string, (t: string) => string, string][] = [
      [
        'no status cell',
        t => t.replace(/<div><dt>Status<\/dt>.*?<\/div>\n/, ''),
        'dd[data-meta="status"] must have a span.tag and a data-status from: draft, in-review, current, superseded',
      ],
      [
        'a status that is not known',
        t => t.replace('data-status="draft"', 'data-status="done"'),
        'dd[data-meta="status"] must have a span.tag and a data-status from: draft, in-review, current, superseded',
      ],
      [
        'a status with no tag',
        t => t.replace('<span class="tag">Draft</span>', 'Draft'),
        'dd[data-meta="status"] must have a span.tag and a data-status from: draft, in-review, current, superseded',
      ],
      [
        'no owner',
        t => t.replace('<dd data-meta="owner">Ann</dd>', '<dd data-meta="owner"></dd>'),
        'dd[data-meta="owner"] is missing or empty',
      ],
      [
        'no date',
        t => t.replace(/<div><dt>Date<\/dt>.*?<\/div>\n/, ''),
        'dd[data-meta="date"] is missing or empty',
      ],
      [
        'a date in a different form',
        t => t.replace('<time>2026-12-01</time>', '<time>1 Dec 2026</time>'),
        'dd[data-meta="date"] must be YYYY-MM-DD, not "1 Dec 2026"',
      ],
      ['no h1', t => t.replace(/<h1>.*?<\/h1>/, ''), 'the header has no h1'],
      [
        'no lead and no first paragraph in #summary',
        t =>
          t
            .replace(/<p class="lead">.*?<\/p>/, '')
            .replace(`<p>${SUMMARY}</p>`, `<ul><li>${SUMMARY}</li></ul>`),
        'the note has no summary: write a p.lead in the header, or a first paragraph in section#summary',
      ],
      [
        'no content section',
        t => t.replace(/<section id="summary">[\s\S]*?<\/section>/, ''),
        'the note has no content section: add a section with an id, an h2 and text, such as section#summary',
      ],
      [
        'a duplicate id',
        t =>
          t.replace(
            '<section id="changelog">',
            '<section id="summary"><h2>More</h2><p>More text.</p></section>\n<section id="changelog">',
          ),
        'duplicate id "summary" appears 2 times',
      ],
      [
        'a section with no h2',
        t => t.replace('<h2>Summary</h2>', '<h3>Summary</h3>'),
        'section #summary has no <h2>',
      ],
      [
        'a section with no id',
        t =>
          t.replace(
            '<section id="changelog">',
            '<section><h2>Loose</h2><p>Loose text.</p></section>\n<section id="changelog">',
          ),
        'a section has no id: give each section an id, such as <section id="details">',
      ],
      [
        'no changelog',
        t => t.replace(/<section id="changelog">[\s\S]*?<\/section>/, ''),
        'section#changelog is missing: it needs one row or more of date, author and change',
      ],
      [
        'a changelog with no row',
        t => t.replace(/<tbody>[\s\S]*?<\/tbody>/, '<tbody></tbody>'),
        'section#changelog needs one row or more of date, author and change',
      ],
      [
        'a changelog row with a bad date',
        t => t.replace('<td>2026-12-01</td><td>Ann</td>', '<td>yesterday</td><td>Ann</td>'),
        'section#changelog row 1: the date "yesterday" must be YYYY-MM-DD',
      ],
      [
        'a changelog row with two cells',
        t => t.replace('<td>Made the first draft.</td>', ''),
        'section#changelog row 1 must have three cells: date, author and change',
      ],
      [
        'a changelog row with no author',
        t => t.replace('<td>2026-12-01</td><td>Ann</td>', '<td>2026-12-01</td><td> </td>'),
        'section#changelog row 1 has no author',
      ],
      [
        'a placeholder',
        t => t.replace(`<p>${SUMMARY}</p>`, `<p>${SUMMARY}</p><p>{{Write more}}</p>`),
        'unfilled placeholder {{Write more}}',
      ],
      [
        'a superseded note with no link to its replacement',
        t =>
          t.replace(
            'data-status="draft"><span class="tag">Draft</span>',
            'data-status="superseded"><span class="tag">Superseded</span>',
          ),
        'a superseded note links the page that replaced it in the status cell',
      ],
      [
        'a related link that is not a page',
        t =>
          t.replace(
            '<dd data-meta="related">None</dd>',
            '<dd data-meta="related"><a href="../../../src/app.py">App</a></dd>',
          ),
        'the related link ../../../src/app.py does not point to the index.html of a page of the repo',
      ],
      [
        'a related cell with text and no link',
        t =>
          t.replace('<dd data-meta="related">None</dd>', '<dd data-meta="related">Hold queue</dd>'),
        'dd[data-meta="related"] must link a page of the repo or say None',
      ],
      [
        'an empty note:source',
        t => t.replace('<title>', '<meta name="note:source" content=" ">\n<title>'),
        'meta note:source has no content: give the id of the source, or remove the meta',
      ],
    ]
    for (const [name, change, message] of cases) {
      const text = rebuild(base, root, change)
      expect(text, name).not.toBe(base)
      expect(checkNote(text, root, path).errors, name).toContain(message)
    }
  })

  it('needs a current runtime', () => {
    const root = makeRepo()
    const path = notePage(root)
    const base = readFileSync(path, 'utf8')
    expect(checkNote(base.replace('<style>\n', '<style>\n/* old */'), root, path).errors).toEqual([
      'runtime is missing or not current; run `skillsaw note build` on this file',
    ])
    expect(checkNote(base.replace(SCRIPT, ''), root, path).errors).toEqual([
      'missing runtime markers; start from the template of `skillsaw note new`',
    ])
  })

  it('passes a free-form note: sections in any order, with any ids and no #summary', () => {
    const root = makeRepo()
    const path = notePage(root)
    const text = rebuild(readFileSync(path, 'utf8'), root, t =>
      t
        .replace(/<section id="summary">[\s\S]*?<\/section>/, '')
        .replace(
          /(<section id="changelog">[\s\S]*?<\/section>)/,
          '$1\n<section id="steps"><h2>Steps</h2><ol><li>Open the shelf list.</li></ol></section>' +
            '\n<section id="context"><h2>Context</h2><p>Each branch has one shelf.</p>' +
            '<section id="context-more"><h2>More context</h2><p>A shelf has ten slots.</p></section></section>',
        ),
    )
    expect(checkNote(text, root, path)).toEqual({ errors: [], warnings: [] })
  })

  it('accepts a related page and a superseded note that links the page that replaced it', () => {
    const root = makeRepo()
    newPrd(root, { slug: 'hold-queue', title: 'Hold queue', owner: 'Ann', date: '2026-11-30' })
    const old = notePage(root, { related: 'docs/prd/2026-11-30-hold-queue' })
    notePage(root, { title: 'Hold queue notes two' })
    const text = rebuild(readFileSync(old, 'utf8'), root, t =>
      t.replace(
        'data-status="draft"><span class="tag">Draft</span>',
        'data-status="superseded"><span class="tag">Superseded</span> by <a href="../2026-12-01-hold-queue-notes-two/index.html">the second notes</a>',
      ),
    )
    expect(checkNote(text, root, old)).toEqual({ errors: [], warnings: [] })
  })

  it('gives a warning for text that is not ASD-STE100, and passes the page', async () => {
    const root = makeRepo()
    const path = notePage(root)
    const text = rebuild(readFileSync(path, 'utf8'), root, t =>
      t.replace(SUMMARY, 'We utilize the queue for each hold.'),
    )
    writeFileSync(path, text)
    const result = checkNoteFile(path, root)
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([expect.stringMatching(/^#summary: STE-WORD "We utilize/)])
    const r = await run(root, 'note', 'check', DIR)
    expect(r.code).toBe(0)
    expect(r.out).toBe(`${DIR}: ok`)
    expect(r.err).toMatch(new RegExp(`^warning: ${DIR}: #summary: STE-WORD`))
  })

  it('gives the page as Markdown', async () => {
    const root = makeRepo()
    notePage(root)
    const md = await run(root, 'markdown', DIR)
    expect(md.code).toBe(0)
    expect(md.out).toContain('# Hold queue notes')
    expect(md.out).toContain('- **Status:** Draft')
    expect(md.out).toContain(`## Summary\n\n${SUMMARY}`)
    expect(md.out).toContain(LEAD)
  })
})

describe('the fill helper', () => {
  it('leaves no placeholder', () => {
    const root = makeRepo()
    const path = newNote(root, { title: 'Hold queue notes', owner: 'Ann', date: '2026-12-01' })
    expect(fillNote(path, root)).not.toMatch(/\{\{/)
  })
})
