import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { parse, type Node } from '../../src/core/html'
import { makeRepo, notePage, run } from '../note/helpers'

const DIR = 'docs/qa-steps/2026-12-01-hold-queue'
const FILE = `${DIR}/index.html`
const PRD = 'docs/prd/2026-11-20-hold-queue'
const ONE_PAGER = 'docs/one-pagers/2026-11-10-hold-queue'
const LOOM = 'https://www.loom.com/share/0a1b2c3d4e5f'

/** A small page of a kind, with an h1 and, for a PRD, the requirement FR-1. */
function stubPage(root: string, dir: string, h1: string, body = ''): void {
  mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(join(root, dir, 'index.html'), `<html><body><h1>${h1}</h1>${body}</body></html>`)
}

/** Fills each placeholder of a new page with text that passes the check. */
export function fillQa(text: string): string {
  return text
    .replace(/data-test="\{\{[^}]*\}\}"/g, 'data-test="manual"')
    .replaceAll('{{FR-n}}', 'FR-1')
    .replaceAll('{{N}}', '1')
    .replace(/\{\{The id of the area[^}]*\}\}/, 'place-hold')
    .replace(/\{\{[^}]*\}\}/g, 'The reader places a hold on a book.')
}

let root: string
const read = () => readFileSync(join(root, FILE), 'utf8')
const write = (text: string) => writeFileSync(join(root, FILE), text)
const newPage = (...extra: string[]) =>
  run(
    root,
    'qa-steps',
    'new',
    'hold-queue',
    '--title',
    'Q/A steps: Hold queue',
    '--owner',
    'Sam',
    '--date',
    '2026-12-01',
    '--prd',
    PRD,
    '--one-pager',
    ONE_PAGER,
    ...extra,
  )
/** Fills, builds and checks the page. Returns the result of the check. */
async function fillBuildCheck(change: (text: string) => string = t => t) {
  write(change(fillQa(read())))
  expect((await run(root, 'qa-steps', 'build', DIR)).code).toBe(0)
  return run(root, 'qa-steps', 'check', DIR)
}

beforeEach(() => {
  root = makeRepo()
  stubPage(root, PRD, 'Hold queue PRD', '<article class="req" id="FR-1">FR-1</article>')
  stubPage(root, ONE_PAGER, 'Hold queue')
})

describe('qa-steps new', () => {
  it('writes the page with empty runtime blocks, the links and the index', async () => {
    expect(await newPage()).toEqual({ code: 0, out: FILE, err: '' })
    const text = read()
    expect(text).toContain('<!-- skillsaw:script --><!-- /skillsaw:script -->')
    expect(text).toContain('<h1>Q/A steps: Hold queue</h1>')
    expect(text).toContain('<a href="../../one-pagers/2026-11-10-hold-queue/index.html">')
    expect(text).toContain('<a href="../../prd/2026-11-20-hold-queue/index.html">')
    expect(text).toContain('href="../../prd/2026-11-20-hold-queue/index.html#{{FR-n}}"')
    expect(existsSync(join(root, 'docs/qa-steps/index.html'))).toBe(true)
    expect((await newPage()).code).toBe(2) // the page exists
  })

  it('teaches the house style: an h2, a one-line p, then a fold, and a closed interview fold', async () => {
    await newPage()
    const sections = parse(read()).findAll('section')
    const folded = sections.filter(s => s.findAll('details', 'more').length)
    expect(folded.map(s => s.attrs.id)).toEqual(['before', 'coverage', 'interview'])
    for (const s of folded) {
      const kids = s.elements().map((n: Node) => n.tag)
      expect(kids.slice(0, 3), s.attrs.id).toEqual(['h2', 'p', 'details'])
    }
    const interview = sections.find(s => s.attrs.id === 'interview')!
    const fold = interview.findAll('details', 'more')[0]!
    expect('open' in fold.attrs).toBe(false)
    expect(fold.findAll('summary')[0]!.text()).toBe('Show the {{N}} questions')
    for (const s of sections) expect(s.elements()[0]?.tag, s.attrs.id).toBe('h2')
  })

  it('links a Loom video, and refuses a link that is not a Loom share link', async () => {
    expect((await newPage('--loom', 'https://example.com/v/1')).code).toBe(2)
    expect(existsSync(join(root, FILE))).toBe(false)
    await newPage('--loom', LOOM)
    expect(read()).toContain(`<a class="loom" href="${LOOM}">`)
    expect(await fillBuildCheck()).toEqual({ code: 0, out: `${DIR}: ok`, err: '' })
  })

  it('refuses a --prd folder that is not a PRD', async () => {
    const r = await run(
      root,
      'qa-steps',
      'new',
      'x',
      '--title',
      'T',
      '--owner',
      'S',
      '--prd',
      ONE_PAGER,
    )
    expect(r.code).toBe(2)
    expect(r.err).toContain('not a PRD')
  })
})

describe('qa-steps build and check', () => {
  beforeEach(async () => {
    await newPage()
  })

  it('passes a filled page, and the build adds the Q/A steps runtime', async () => {
    expect(await fillBuildCheck()).toEqual({ code: 0, out: `${DIR}: ok`, err: '' })
    expect(read()).toContain('skillsaw-qa-steps:')
  })

  it('reports each placeholder and a runtime that is not current', async () => {
    const r = await run(root, 'qa-steps', 'check', DIR)
    expect(r.code).toBe(1)
    expect(r.out).toContain('unfilled placeholder {{FR-n}}')
    expect(r.out).toContain('runtime is missing or not current')
  })

  const cases: [string, (t: string) => string, string][] = [
    [
      'no check card',
      t => t.replace(/<article class="check"[\s\S]*?<\/article>/, ''),
      'one article.check or more',
    ],
    ['a bad id', t => t.replaceAll('id="QA-1"', 'id="Q1"'), 'QA-n'],
    [
      'no Expect',
      t => t.replace('<dt>Expect</dt>', '<dt>Then</dt>'),
      'QA-1 needs a Do and an Expect',
    ],
    [
      'a missing button',
      t => t.replace(/<button[^>]*data-result="blocked"[^>]*>[^<]*<\/button>/, ''),
      'QA-1 needs the result buttons pass, fail and blocked',
    ],
    [
      'a not-ready check with live buttons',
      t => t.replace('data-covers="FR-1"', 'data-covers="FR-1" data-ready="no"'),
      'QA-1 is not ready (data-ready="no"), so each result button',
    ],
    [
      'a ready check with a disabled button',
      t => t.replace('data-result="pass"', 'data-result="pass" disabled'),
      'QA-1 is ready, so its controls must not be disabled',
    ],
    [
      'a chip that is not in data-covers',
      t => t.replace('data-covers="FR-1"', 'data-covers="FR-2"'),
      'QA-1: data-covers',
    ],
    [
      'a link to no PRD',
      t => t.replaceAll('2026-11-20-hold-queue/index.html#FR-1', 'x/index.html#FR-1'),
      'does not point to the index.html of a PRD',
    ],
    [
      'a requirement link in a different case, which a browser does not follow',
      t => t.replaceAll('index.html#FR-1', 'index.html#fr-1'),
      'must end with #FR-1',
    ],
    [
      'a requirement that the PRD does not have',
      t => t.replaceAll('FR-1', 'FR-9'),
      'has no requirement FR-9',
    ],
    [
      'a bad Loom link',
      t =>
        t.replace(
          '<p class="qa-progress" aria-live',
          `<p><a class="loom" href="https://example.com/v">Video</a></p><p class="qa-progress" aria-live`,
        ),
      'a.loom must link a Loom share URL',
    ],
    [
      'an open interview fold',
      t =>
        t.replace(
          '<details class="more"><summary>Show the 1',
          '<details class="more" open><summary>Show the 1',
        ),
      'the interview record must be in a closed details.more',
    ],
    [
      'no results section',
      t => t.replace(/<section id="results">[\s\S]*?<\/section>/, ''),
      'section#results is missing',
    ],
    [
      'an h2 that is not a direct child',
      t => t.replace('<h2>Coverage</h2>', '<div><h2>Coverage</h2></div>'),
      'section #coverage has no <h2>',
    ],
    [
      'an id chip that is not the id of the check',
      t => t.replace(/(class="qa-id"[^>]*>)QA-1/, '$1QA-2'),
      'QA-1: span.qa-id in the h3 must say QA-1',
    ],
    [
      'a check with no title',
      t => t.replace(/<span class="qa-title">[^<]*<\/span>/, ''),
      'QA-1: span.qa-title in the h3 is missing or empty',
    ],
    [
      'an empty Do',
      t => t.replace(/<dt>Do<\/dt>\s*<dd>[\s\S]*?<\/dd>/, '<dt>Do</dt><dd></dd>'),
      'QA-1 needs a Do and an Expect',
    ],
    [
      'an unknown value of data-ready',
      t => t.replace('data-covers="FR-1"', 'data-covers="FR-1" data-ready="yes"'),
      'QA-1: data-ready must be "no", or the check has no data-ready',
    ],
    [
      'a not-ready check with no pill',
      t => t.replace('data-covers="FR-1"', 'data-covers="FR-1" data-ready="no"'),
      'QA-1 is not ready: put the pill',
    ],
    [
      'data-covers with a word that is not a requirement',
      t => t.replace('data-covers="FR-1"', 'data-covers="FR-1 all"'),
      'QA-1: data-covers must list the requirement IDs',
    ],
    [
      'an empty data-covers',
      t => t.replace('data-covers="FR-1"', 'data-covers=""'),
      'QA-1: data-covers must list the requirement IDs',
    ],
    [
      'two videos',
      t =>
        t.replace(
          '<p class="qa-progress" aria-live',
          `<p>${`<a class="loom" href="${LOOM}">Video</a>`.repeat(2)}</p><p class="qa-progress" aria-live`,
        ),
      'the page has more than one a.loom',
    ],
    [
      'a section with no id',
      t => t.replace('</main>', '<section><h2>More</h2></section></main>'),
      'a section has no id',
    ],
    [
      'a page with no main.sheet',
      t => t.replace('<main class="sheet', '<main class="paper'),
      'the page has no main.sheet',
    ],
    [
      'prose that is not STE',
      t => t.replace('Made the first draft.', 'We utilize the queue in order to facilitate holds.'),
      'utilize',
    ],
  ]
  it('passes a check that waits: disabled controls and the pill in the h3', async () => {
    const r = await fillBuildCheck(t =>
      t
        .replace('data-covers="FR-1"', 'data-covers="FR-1" data-ready="no"')
        .replace(/(<button\b[^>]*data-result|<input\b[^>]*qa-note)/g, m =>
          m.replace(/^<\w+/, '$& disabled'),
        )
        .replace(
          '</h3>',
          '<span data-status="planned"><span class="tag">Not ready yet</span></span></h3>',
        ),
    )
    expect(r.out).toBe(`${DIR}: ok`)
  })

  it('refuses a chip that links a file of the PRD folder other than index.html', async () => {
    writeFileSync(join(root, PRD, 'notes.html'), '<p id="FR-1">FR-1</p>')
    const r = await fillBuildCheck(t => t.replaceAll('index.html#FR-1', 'notes.html#FR-1'))
    expect(r.out).toContain('notes.html#FR-1 does not point to the index.html of a PRD')
  })

  it('reports a page with no runtime markers', async () => {
    write(fillQa(read()).replace('<!-- skillsaw:style -->', ''))
    expect((await run(root, 'qa-steps', 'check', DIR)).out).toContain('missing runtime markers')
  })

  for (const [name, change, message] of cases)
    it(`reports ${name}`, async () => {
      const r = await fillBuildCheck(change)
      expect(r.code, r.out).toBe(1)
      expect(r.out).toContain(message)
    })
})

describe('the pages that note new made in the Q/A steps folder', () => {
  it('build with qa-steps build, and note check still passes them', async () => {
    const r = makeRepo()
    notePage(r)
    const qa = 'docs/qa-steps/2026-12-01-hold-queue-notes'
    cpSync(join(r, 'docs/notes/2026-12-01-hold-queue-notes'), join(r, qa), { recursive: true })
    expect((await run(r, 'qa-steps', 'build', qa)).code).toBe(0)
    expect(await run(r, 'note', 'check', qa)).toEqual({ code: 0, out: `${qa}: ok`, err: '' })
  })
})

const EXAMPLE = join(homedir(), 'dev/doc-levels-designs/pipeline-d')
describe.runIf(existsSync(EXAMPLE))('the finished example page', () => {
  it('passes qa-steps check after a build', async () => {
    const copy = mkdtempSync(join(tmpdir(), 'skillsaw-qa-example-'))
    cpSync(EXAMPLE, copy, { recursive: true, filter: src => !src.includes('node_modules') })
    const page = 'docs/qa-steps/2026-03-01-hold-queue'
    expect((await run(copy, 'qa-steps', 'build', page)).code).toBe(0)
    expect(await run(copy, 'qa-steps', 'check', page)).toEqual({
      code: 0,
      out: `${page}: ok`,
      err: '',
    })
  })
})
