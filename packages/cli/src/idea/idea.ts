// The idea one-pager: the first page of a feature. The user writes each section in free text in
// the interview, and the agent proposes a polished version. The PRD comes after it.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { escapeHtml, parse, type Node } from '../core/html'
import { assetDir } from '../core/paths'
import { DATE, SLUG, today } from '../core/repo'
import { buildText } from '../core/runtime'
import { authoredErrors, buildUiText, pageFile } from '../one-pager/one-pager'
import { IDEA_END, linkErrors, PRD_IDEA_END } from '../prd/links'
import { proseErrors } from '../prose/prose'
import { applyFeedback, loadFeedback, readFeedback, unknownAnchors } from './feedback'
import { linkedKey } from '../tree/tree'

/** The life of an idea. A PRD starts from an accepted idea. */
export const STATUSES = ['draft', 'in-review', 'accepted', 'rejected', 'superseded']

/** The sections of an idea, in this order. The user writes each one in the interview. */
export const SECTIONS = [
  'idea',
  'problem',
  'blast-radius',
  'worst-case',
  'success',
  'scope',
  'mockups',
  'open-questions',
]

/** The sections with a free-text block of the user. The mock-ups section has pictures. */
export const AUTHORED = SECTIONS.filter(s => s !== 'mockups')

const asset = (kind: string, name: string) => readFileSync(assetDir(kind, name), 'utf8')
const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')
const text0 = (node: Node | undefined) => flat(node?.text() ?? '')

/**
 * Builds the idea text: the stable ids and the feedback of `feedback.json` in `dir`, the folder
 * of the idea, then the runtime with the styles and the script of the one-pager kind. A new idea
 * has no folder.
 *
 * @throws UsageError when the feedback file is invalid.
 */
export function buildIdeaText(text: string, root: string, dir: string | undefined): string {
  return buildText(applyFeedback(text, dir ? readFeedback(dir) : undefined), {
    root,
    css: [asset('one-pager', 'one-pager.css'), asset('idea', 'feedback.css')],
    js: [asset('one-pager', 'one-pager.js')],
  })
}

/** Makes a new draft idea from the template. Returns the path of its `index.html`. */
export function newIdea(
  root: string,
  {
    slug,
    title,
    owner,
    date = today(),
  }: { slug: string; title: string; owner: string; date?: string },
): string {
  if (!SLUG.test(slug))
    throw new UsageError(
      `the slug "${slug}" must be lower case words with hyphens, such as bulk-tags`,
    )
  if (!DATE.test(date)) throw new UsageError(`--date "${date}" must be YYYY-MM-DD`)
  const dir = join(root, docsDir(loadConfig(root), 'idea'), `${date}-${slug}`)
  const file = join(dir, 'index.html')
  if (existsSync(file)) throw new UsageError(`${file} is there already`)
  const values: Record<string, string> = { TITLE: title, OWNER: owner, DATE: date }
  const text = asset('idea', 'template.html').replace(/__([A-Z]+)__/g, (all, key: string) =>
    key in values ? escapeHtml(values[key]!) : all,
  )
  const built = buildIdeaText(text, root, undefined)
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, built)
  return file
}

/** Builds one file in place. An error of the user names the file. */
function buildFile(file: string, build: (text: string) => string): void {
  try {
    writeFileSync(file, build(readFileSync(file, 'utf8')))
  } catch (e) {
    if (e instanceof UsageError) throw new UsageError(`${file}: ${e.message}`)
    throw e
  }
}

/** Builds an idea and each `ui/*.html` page next to it. Returns the paths that it writes. */
export function buildIdea(root: string, path: string): string[] {
  const file = pageFile(root, path)
  buildFile(file, text => buildIdeaText(text, root, dirname(file)))
  const ui = join(dirname(file), 'ui')
  const pages = existsSync(ui)
    ? readdirSync(ui)
        .filter(n => n.endsWith('.html'))
        .sort()
        .map(n => join(ui, n))
    : []
  for (const page of pages) buildFile(page, text => buildUiText(text, root))
  return [file, ...pages]
}

/** The messages of the rows whose value is empty. */
const missing = (rows: [found: string, message: string][]): string[] =>
  rows.filter(([found]) => !found).map(([, message]) => message)

const hasStatus = (status: Node | undefined): boolean =>
  STATUSES.includes(status?.attrs['data-status'] ?? '') &&
  text0(status!.findAll('span', 'tag')[0]) !== ''

function headerErrors(doc: Node): string[] {
  const meta = (name: string) => doc.findAll('dd').find(n => n.attrs['data-meta'] === name)
  const statusError = `dd[data-meta="status"] must have a span.tag and a data-status from: ${STATUSES.join(', ')}`
  return [
    ...missing([
      [text0(doc.findAll('h1')[0]), 'the header has no h1'],
      [
        text0(doc.findAll('p', 'lead')[0]),
        'the header has no p.lead with the idea in one sentence',
      ],
    ]),
    ...(hasStatus(meta('status')) ? [] : [statusError]),
    ...missing([
      [text0(meta('owner')), 'dd[data-meta="owner"] is missing or empty'],
      [
        text0(meta('prd')),
        'dd[data-meta="prd"] is missing or empty; write "None" until a PRD links the idea',
      ],
    ]),
  ]
}

function sectionErrors(doc: Node): string[] {
  const out: string[] = []
  const sections = doc.findAll('section')
  const at = (id: string) => sections.findIndex(s => s.attrs.id === id)
  let before = ''
  for (const id of SECTIONS) {
    const i = at(id)
    if (i === -1) {
      out.push(`section#${id} is missing`)
      continue
    }
    if (before && i < at(before)) out.push(`section#${id} must come after #${before}`)
    before = id
    if (!text0(sections[i]!.findAll('h2')[0])) out.push(`section#${id} has no h2`)
  }
  return out
}

/** The values of an attribute that are pages in `ui/`. */
const uiPages = (nodes: Node[], attr: 'src' | 'href'): string[] =>
  nodes.map(n => n.attrs[attr] ?? '').filter(h => h.startsWith('ui/'))

/** One mock-up: what it shows, its picture, and the files that it links. */
function mockupError(article: Node, dir: string | undefined): string[] {
  const name = article.attrs['data-mockup'] || 'mockup'
  const frames = uiPages(article.findAll('iframe'), 'src')
  const links = [...frames, ...uiPages(article.findAll('a'), 'href')]
  // A link can have a query or a hash: a state or a section of the mock-up.
  const gone = (href: string) => !!dir && !existsSync(join(dir, href.replace(/[?#].*$/, '')))
  // The page shows the mock-up itself: a link alone makes the reader leave the page.
  const shown = frames.length > 0 || article.findAll('img', 'shot').length > 0
  return [
    ...missing([
      [
        text0(article.findAll(undefined, 'viewer-say')[0]),
        `the mock-up "${name}" has no .viewer-say that says what the screen shows`,
      ],
    ]),
    ...(shown ? [] : [`the mock-up "${name}" has no iframe of its ui/ page and no img.shot`]),
    ...links
      .filter(gone)
      .map(href => `the mock-up "${name}" links ${href}, but that file is missing`),
  ]
}

/** One article.mockup for each screen: what it shows, and its `ui/` page in an iframe, or a picture. */
function mockupErrors(doc: Node, dir: string | undefined): string[] {
  const section = doc.byId('mockups')
  if (!section) return []
  const articles = section.findAll('article', 'mockup')
  if (section.attrs['data-ui'] === 'none') {
    return articles.length ? ['section#mockups has data-ui="none", but it has article.mockup'] : []
  }
  if (!articles.length)
    return [
      'section#mockups has no article.mockup; write one for each screen, or put data-ui="none" on the section',
    ]
  return articles.flatMap(a => mockupError(a, dir))
}

function tableErrors(doc: Node): string[] {
  const rows = (id: string) =>
    (doc.byId(id)?.findAll('tr') ?? []).filter(
      tr => tr.findAll('td').filter(td => flat(td.text())).length >= 3,
    )
  const out: string[] = []
  if (!rows('interview').length)
    out.push('section#interview needs one row or more of question, answer and source')
  if (!rows('changelog').length)
    out.push('section#changelog needs one row or more of date, author and change')
  return out
}

/** Checks the markup contract of an idea. Returns one line for each problem. */
export function checkIdea(text: string, dir?: string): string[] {
  const doc = parse(text)
  return [
    ...['<!-- skillsaw:style -->', '<!-- skillsaw:script -->']
      .filter(m => !text.includes(m))
      .map(m => `the runtime marker ${m} is missing`),
    ...headerErrors(doc),
    ...doc
      .findAll(undefined, 'todo')
      .map(n => `a placeholder (class "todo") is left: "${flat(n.text()).slice(0, 60)}"`),
    ...sectionErrors(doc),
    ...authoredErrors(doc, AUTHORED, true, dir),
    ...mockupErrors(doc, dir),
    ...tableErrors(doc),
    ...proseErrors(doc),
  ]
}

/** Checks an idea file and its links to the PRD pages. */
export function checkFile(root: string, path: string): string[] {
  const file = pageFile(root, path)
  const text = readFileSync(file, 'utf8')
  const hrefs = parse(text)
    .findAll('dd')
    .filter(dd => dd.attrs['data-meta'] === 'prd')
    .flatMap(dd => dd.findAll('a').map(a => a.attrs.href ?? ''))
  // The Needs cell is optional: an idea from before 2026-12 has none. It uses the rule of the tree.
  const ideas = join(root, docsDir(loadConfig(root), 'idea'))
  const repoPath = (f: string) => relative(root, f).split(sep).join('/')
  const byPath = new Map(
    (existsSync(ideas) ? readdirSync(ideas) : [])
      .map(n => join(ideas, n, 'index.html'))
      .filter(f => existsSync(f) && f !== file)
      .map(f => [repoPath(f), f] as const),
  )
  const needs = parse(text)
    .findAll('dd')
    .filter(dd => dd.attrs['data-meta'] === 'needs')
    .flatMap(dd => dd.findAll('a').map(a => a.attrs.href ?? ''))
    .filter(href => !linkedKey(repoPath(file), href, byPath))
    .map(href => `dd[data-meta="needs"] links ${href}, but that is not an idea page`)
  return [
    ...checkIdea(text, dirname(file)),
    ...needs,
    ...linkErrors(root, { path: file, hrefs }, IDEA_END, PRD_IDEA_END),
    ...feedbackProblems(text, dirname(file)),
  ]
}

/** The problems of the feedback file, and a page that does not show its comments. */
function feedbackProblems(text: string, dir: string): string[] {
  const { feedback, errors } = loadFeedback(dir)
  if (!feedback) return errors
  return applyFeedback(text, feedback) === text
    ? []
    : ['the page does not show feedback.json; run `idea build`']
}

/** The warnings of an idea: each comment whose element is not in the page. The comment stays. */
export function checkWarnings(root: string, path: string): string[] {
  const file = pageFile(root, path)
  const { feedback } = loadFeedback(dirname(file))
  return feedback
    ? unknownAnchors(readFileSync(file, 'utf8'), feedback).map(w => `feedback.json: ${w}`)
    : []
}

/** The notice for a PRD whose idea is not accepted, or undefined. */
export function ideaNotice(root: string, dir: string): string | undefined {
  const status =
    parse(readFileSync(join(root, dir, 'index.html'), 'utf8'))
      .findAll('dd')
      .find(dd => dd.attrs['data-meta'] === 'status')?.attrs['data-status'] ?? ''
  return status === 'accepted'
    ? undefined
    : `the idea ${dir} has the status ${status || '(none)'}: it is not accepted. Keep the PRD in the status Draft until the user accepts the idea.`
}
