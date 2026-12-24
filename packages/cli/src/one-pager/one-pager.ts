import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { escapeHtml, parse, type Node } from '../core/html'
import { assetDir } from '../core/paths'
import { DATE, SLUG, today } from '../core/repo'
import { buildText } from '../core/runtime'
import { addTrackerCell, trackerErrors, type TrackerTarget } from '../core/tracker'
import { inboundErrors } from '../design-review/links'
import { linkErrors, ONE_PAGER_END, PRD_END } from '../prd/links'
import { proseErrors } from '../prose/prose'

/** The life of a one-pager. The user approves the page before the build work starts. */
export const STATUSES = ['draft', 'in-review', 'approved', 'building', 'shipped', 'superseded']

/** The seven sections that each one-pager has, in this order. */
export const SECTIONS = [
  'change',
  'codebase',
  'release',
  'interface',
  'risks',
  'migrations',
  'infrastructure',
]

const asset = (name: string) => readFileSync(assetDir('one-pager', name), 'utf8')
const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')

/** Fills the `__NAME__` slots of a template. The values go into HTML content. */
function fill(template: string, values: Record<string, string>): string {
  return template.replace(/__([A-Z]+)__/g, (all, key: string) =>
    key in values ? escapeHtml(values[key]!) : all,
  )
}

/** Builds the one-pager text: the runtime, then the styles and the script of the kind. */
export function buildPageText(text: string, root: string): string {
  return buildText(text, { root, css: [asset('one-pager.css')], js: [asset('one-pager.js')] })
}

/** Builds the text of one mock-up page in `ui/`. */
export function buildUiText(text: string, root: string): string {
  // A mock-up is a screen, not a document: it has no Markdown view.
  return buildText(text, {
    root,
    css: [asset('ui.css')],
    js: [asset('ui.js')],
    markdown: false,
  })
}

/** The `index.html` of a one-pager, from its path or the path of its folder. */
export function pageFile(root: string, path: string): string {
  const full = resolve(root, path)
  const file = existsSync(full) && statSync(full).isDirectory() ? join(full, 'index.html') : full
  if (!existsSync(file)) throw new UsageError(`${path} is not a one-pager: no file ${file}`)
  return file
}

/** Makes a new draft one-pager from the template. Returns the path of its `index.html`. */
export function newOnePager(
  root: string,
  {
    slug,
    title,
    owner,
    date = today(),
    tracker,
  }: { slug: string; title: string; owner: string; date?: string; tracker?: TrackerTarget },
): string {
  if (!SLUG.test(slug))
    throw new UsageError(
      `the slug "${slug}" must be lower case words with hyphens, such as hold-queue`,
    )
  if (!DATE.test(date)) throw new UsageError(`--date "${date}" must be YYYY-MM-DD`)
  const dir = join(root, docsDir(loadConfig(root), 'one-pager'), `${date}-${slug}`)
  const file = join(dir, 'index.html')
  if (existsSync(file)) throw new UsageError(`${file} is there already`)
  const text = buildPageText(
    addTrackerCell(
      fill(asset('template.html'), { TITLE: title, OWNER: owner, DATE: date }),
      tracker,
    ),
    root,
  )
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, text)
  return file
}

/** Makes a new mock-up page `ui/<name>.html` in the folder of a one-pager. Returns its path. */
export function newUi(root: string, path: string, name: string, title: string): string {
  if (!SLUG.test(name))
    throw new UsageError(
      `the name "${name}" must be lower case words with hyphens, such as place-hold`,
    )
  const dir = join(dirname(pageFile(root, path)), 'ui')
  const file = join(dir, `${name}.html`)
  if (existsSync(file)) throw new UsageError(`${file} is there already`)
  const text = buildUiText(fill(asset('ui-template.html'), { TITLE: title }), root)
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, text)
  return file
}

/** Builds a one-pager and each `ui/*.html` page next to it. Returns the paths that it writes. */
export function buildOnePager(root: string, path: string): string[] {
  const file = pageFile(root, path)
  const ui = join(dirname(file), 'ui')
  const pages = existsSync(ui)
    ? readdirSync(ui)
        .filter(n => n.endsWith('.html'))
        .sort()
    : []
  const jobs: [string, (text: string, root: string) => string][] = [
    [file, buildPageText],
    ...pages.map((n): [string, typeof buildUiText] => [join(ui, n), buildUiText]),
  ]
  for (const [target, build] of jobs) {
    try {
      writeFileSync(target, build(readFileSync(target, 'utf8'), root))
    } catch (e) {
      if (e instanceof UsageError) throw new UsageError(`${target}: ${e.message}`)
      throw e
    }
  }
  return jobs.map(j => j[0])
}

/** The text of an element without its `h2`. */
function bodyText(section: Node): string {
  return flat(
    section.children
      .map(c => (typeof c === 'string' ? c : c.tag === 'h2' ? '' : c.text()))
      .join(' '),
  )
}

const part = (node: Node, name: string) => node.findAll().find(n => n.attrs['data-part'] === name)
const MARKERS = [
  '<!-- skillsaw:style -->',
  '<!-- /skillsaw:style -->',
  '<!-- skillsaw:script -->',
  '<!-- /skillsaw:script -->',
]

/** True when the folder has the file of a relative link. A query or a hash is not in the file name. */
const hasFile = (dir: string, href: string) => existsSync(join(dir, href.replace(/[?#].*$/, '')))

const text0 = (node: Node | undefined) => flat(node?.text() ?? '')

/** The values of `data-author` on a free-text block. */
export const AUTHORS = ['human', 'agent']

/**
 * The free-text blocks of the sections: `div.authored`, with `data-author="human"` for the words of
 * the user and `"agent"` for a section that the user asked the agent to write. With `required`,
 * each section must have one. Each image in a block needs alt text. When `dir` is the folder of
 * the page, the file of each image with a relative path must exist.
 */
export function authoredErrors(
  doc: Node,
  ids: string[],
  required: boolean,
  dir?: string,
): string[] {
  return ids.flatMap(id => {
    const section = doc.byId(id)
    if (!section) return []
    const blocks = section.findAll(undefined, 'authored')
    if (!blocks.length && required)
      return [`section#${id} has no div.authored with the words of the user (data-author="human")`]
    return blocks.flatMap(block => blockErrors(id, block, dir))
  })
}

/** One free-text block: its author, its text and its images. */
function blockErrors(id: string, block: Node, dir: string | undefined): string[] {
  const out: string[] = []
  if (!AUTHORS.includes(block.attrs['data-author'] ?? ''))
    out.push(`section#${id}: div.authored needs data-author="human" or "agent"`)
  if (!text0(block))
    out.push(
      `section#${id}: the free-text block is empty; if the section does not apply, write "none" and the reason`,
    )
  return [...out, ...imageErrors(id, block, dir)]
}

/** The images of one free-text block: each needs alt text, and its file when it is in the repo. */
function imageErrors(id: string, block: Node, dir: string | undefined): string[] {
  const missing = (src: string) =>
    !!dir && !!src && !/^(data:|https?:)/.test(src) && !hasFile(dir, src)
  return block
    .findAll('img')
    .flatMap(({ attrs: { src = '', alt = '' } }) => [
      ...(alt.trim()
        ? []
        : [`section#${id}: the image ${src} has no alt text; say what the image shows`]),
      ...(missing(src)
        ? [`section#${id}: the image ${src} is missing; put the file in the folder of the page`]
        : []),
    ])
}

/** The count of words in the free-text blocks of a page. */
export function authoredWords(text: string): number {
  return parse(text)
    .findAll(undefined, 'authored')
    .reduce((n, block) => n + flat(block.text()).split(' ').filter(Boolean).length, 0)
}

/** The most words of free text that a one-pager can have before the check gives a warning. */
export const WORD_LIMIT = 500

/** The warnings of a one-pager: they do not make the check fail. */
export function onePagerWarnings(text: string): string[] {
  const words = authoredWords(text)
  return words > WORD_LIMIT
    ? [`the free text has ${words} words; keep it at ${WORD_LIMIT} words or fewer`]
    : []
}

const hasStatus = (status: Node | undefined): boolean =>
  STATUSES.includes(status?.attrs['data-status'] ?? '') &&
  text0(status!.findAll('span', 'tag')[0]) !== ''

/** The header contract, which the index reads. */
function headerErrors(doc: Node): string[] {
  const meta = (name: string) => doc.findAll('dd').find(n => n.attrs['data-meta'] === name)
  const rules: [ok: unknown, message: string][] = [
    [text0(doc.findAll('h1')[0]), 'the header has no h1'],
    [text0(doc.findAll('p', 'lead')[0]), 'the header has no p.lead with the summary'],
    [
      hasStatus(meta('status')),
      `dd[data-meta="status"] must have a span.tag and a data-status from: ${STATUSES.join(', ')}`,
    ],
    [text0(meta('owner')), 'dd[data-meta="owner"] is missing or empty'],
    [
      text0(meta('prd')),
      'dd[data-meta="prd"] is missing or empty; write "None" until a PRD links the page',
    ],
  ]
  return rules.filter(([ok]) => !ok).map(([, message]) => message)
}

/** The h2 and the text of one section. */
function contentErrors(id: string, section: Node): string[] {
  const out: string[] = []
  if (!text0(section.findAll('h2')[0])) out.push(`section#${id} has no h2`)
  if (!bodyText(section))
    out.push(`section#${id} is empty; if it does not apply, say so in one sentence`)
  return out
}

/** The seven sections, in order, each with text. */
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
    out.push(...contentErrors(id, sections[i]!))
  }
  return out
}

function releaseErrors(release: Node): string[] {
  const out: string[] = []
  const steps = release
    .findAll('ol', 'steps')
    .flatMap(ol => ol.elements().filter(n => n.tag === 'li'))
  if (!steps.length)
    out.push('section#release has no step: it needs ol.steps with one li for each step')
  steps.forEach((li, i) => {
    for (const name of ['ships', 'rollback']) {
      if (!text0(part(li, name)))
        out.push(`section#release step ${i + 1} has no [data-part="${name}"]`)
    }
  })
  if (!text0(part(release, 'no-return'))) {
    out.push(
      'section#release has no [data-part="no-return"]: name the point after which there is no rollback',
    )
  }
  return out
}

/** The page of a frame: its file is there and has a banner. */
function pageErrors(name: string, src: string, dir: string): string[] {
  const file = join(dir, src)
  if (!existsSync(file)) return [`the UI example "${name}" embeds ${src}, but that file is missing`]
  const banner = parse(readFileSync(file, 'utf8')).findAll(undefined, 'ui-banner')[0]
  return text0(banner) ? [] : [`${src} has no .ui-banner that says what the page shows`]
}

function frameErrors(name: string, panel: Node, frame: Node, dir: string | undefined): string[] {
  const src = frame.attrs.src ?? ''
  if (!/^ui\/[a-z0-9-]+\.html$/.test(src)) {
    return [
      `the UI example "${name}" must embed a page in ui/, such as ui/${name}.html, not "${src}"`,
    ]
  }
  const linked = panel.findAll('a').some(a => a.attrs.href === src)
  return [
    ...(dir ? pageErrors(name, src, dir) : []),
    ...(linked ? [] : [`the UI example "${name}" has no "open full page" link to ${src}`]),
  ]
}

function panelErrors(name: string, panel: Node | undefined, dir: string | undefined): string[] {
  if (!panel) return [`the UI example "${name}" has no .tab-panel[data-tab="${name}"]`]
  const frames = panel.findAll('iframe')
  const out = frames.length ? [] : [`the UI example "${name}" has no iframe`]
  for (const frame of frames) out.push(...frameErrors(name, panel, frame, dir))
  if (!text0(panel.findAll(undefined, 'viewer-say')[0])) {
    out.push(`the UI example "${name}" has no .viewer-say that says what the page shows`)
  }
  return out
}

/** The links of a slice to a mock-up that is not there. */
const goneLinks = (slice: Node, dir: string): string[] =>
  slice
    .findAll('a')
    .map(a => a.attrs.href ?? '')
    .filter(href => href.startsWith('ui/') && !hasFile(dir, href))

/** One slice of the stacked form: a screen picture or a mock-up, what it shows, and its mock-up links. */
function sliceErrors(slice: Node, dir: string | undefined): string[] {
  const name = slice.attrs['data-slice'] || 'slice'
  const out: string[] = []
  const shown = slice.findAll('iframe').length || slice.findAll('img', 'shot').length
  if (!shown) out.push(`the UI example "${name}" has no iframe and no img.shot`)
  if (!text0(slice.findAll(undefined, 'viewer-say')[0]))
    out.push(`the UI example "${name}" has no .viewer-say that says what the page shows`)
  const gone = dir ? goneLinks(slice, dir) : []
  return [
    ...out,
    ...gone.map(href => `the UI example "${name}" links ${href}, but that file is missing`),
  ]
}

function exampleErrors(examples: Node, dir: string | undefined): string[] {
  const slices = examples.findAll('article', 'slice')
  if (slices.length) return slices.flatMap(s => sliceErrors(s, dir))
  const out: string[] = []
  const tabs = examples
    .findAll('div', 'tabs')
    .flatMap(t => t.findAll('button'))
    .filter(b => b.attrs['data-tab'])
  if (!tabs.length)
    out.push('section#examples has no tab: it needs .tabs with one button[data-tab] for each slice')
  const panels = examples.findAll('div', 'tab-panel')
  for (const tab of tabs) {
    const name = tab.attrs['data-tab']!
    out.push(
      ...panelErrors(
        name,
        panels.find(p => p.attrs['data-tab'] === name),
        dir,
      ),
    )
  }
  return out
}

/** UI examples: optional, but only when the interface section says that no interface changes. */
function uiErrors(doc: Node, dir: string | undefined): string[] {
  const out: string[] = []
  const examples = doc.byId('examples')
  const noUi = doc.byId('interface')?.attrs['data-ui'] === 'none'
  if (!examples && !noUi) {
    out.push(
      'section#examples is missing; a page with no UI examples needs data-ui="none" on section#interface',
    )
  }
  if (examples && noUi)
    out.push('section#interface has data-ui="none", but the page has UI examples')
  if (examples) out.push(...exampleErrors(examples, dir))
  return out
}

function tableErrors(doc: Node): string[] {
  const out: string[] = []
  const rows = (id: string) =>
    (doc.byId(id)?.findAll('tr') ?? []).filter(
      tr => tr.findAll('td').filter(td => flat(td.text())).length >= 3,
    )
  if (!rows('interview').length) {
    out.push(
      'section#interview needs one row or more of question, answer and source; record each assumption too',
    )
  }
  if (!rows('changelog').length)
    out.push('section#changelog needs one row or more of date, author and change')
  return out
}

/**
 * Checks the markup contract of a one-pager. Returns one line for each problem.
 * When `dir` is the folder of the page, the check also reads the mock-up files that the page embeds.
 */
export function checkOnePager(text: string, dir?: string): string[] {
  const doc = parse(text)
  const codebase = doc.byId('codebase')
  const release = doc.byId('release')
  return [
    ...MARKERS.filter(m => !text.includes(m)).map(m => `the runtime marker ${m} is missing`),
    ...headerErrors(doc),
    ...trackerErrors(doc),
    ...doc
      .findAll(undefined, 'todo')
      .map(n => `a placeholder (class "todo") is left: "${flat(n.text()).slice(0, 60)}"`),
    ...sectionErrors(doc),
    ...authoredErrors(doc, SECTIONS, false, dir),
    ...(codebase && !codebase.findAll('code').length
      ? ['section#codebase names no path; put each path in a <code> element']
      : []),
    ...(release ? releaseErrors(release) : []),
    ...uiErrors(doc, dir),
    ...tableErrors(doc),
    ...proseErrors(doc),
  ]
}

/** Checks a one-pager file and its links to the PRD pages. */
export function checkFile(root: string, path: string): string[] {
  const file = pageFile(root, path)
  const text = readFileSync(file, 'utf8')
  const hrefs = parse(text)
    .findAll('dd')
    .filter(dd => dd.attrs['data-meta'] === 'prd')
    .flatMap(dd => dd.findAll('a').map(a => a.attrs.href ?? ''))
  const links = linkErrors(root, { path: file, hrefs }, ONE_PAGER_END, PRD_END)
  // The review cell is optional: an older one-pager has none. `review new` adds it.
  const reviews = inboundErrors(root, file, 'onePager').errors
  return [...checkOnePager(text, dirname(file)), ...links, ...reviews]
}
