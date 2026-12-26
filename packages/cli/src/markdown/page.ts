// The Markdown of a skillsaw page with no browser, for `skillsaw markdown`. It is the same text as
// the Markdown view of the page (base.js): this file parses the page, reads its CSS (css.ts), adds
// what the kind scripts add before the view reads the page, and converts the tree (core.ts).
//
// It also gives the context of one work item of a PRD: the item and the parts of the PRD that an
// agent needs to do it, with no other part of the page.
import { UsageError } from '../core/command'
import { escapeHtml as esc, Node, parse } from '../core/html'
import { pageData } from '../design-review/build'
import {
  latest,
  reviewMarkdown,
  shownName,
  type ResponseRecord,
  type Review,
} from '../design-review/core'
import { workGantt } from '../prd/diagrams-mermaid'
import { textOf, toMarkdown, type MdNode } from './core'
import { styledTree, type Override } from './css'

const QUALITY =
  'a quality report gets its text from its script, so this command cannot read it. ' +
  'For its data, run `skillsaw quality measure --json`. ' +
  'For its text, open the page in a browser and use its Markdown view.'

/** The ids in a space-separated attribute, such as `data-reqs`. */
const words = (attrs: Record<string, string>, name: string): string[] =>
  (attrs[name] ?? '').split(/\s+/).filter(Boolean)

/** Adds the HTML at the end of the element, as `insertAdjacentHTML('beforeend', …)` does. */
function append(parent: Node, html: string): void {
  const copy = (n: Node | string, p: Node): Node | string => {
    if (typeof n === 'string') return n
    const c = new Node(n.tag, n.attrs, p)
    c.children = n.children.map(k => copy(k, c))
    return c
  }
  for (const k of parse(html).children) parent.children.push(copy(k, parent))
}

const idLinks = (ids: string[]): string =>
  ids.map(r => `<a href="#${esc(r)}"><code>${esc(r)}</code></a>`).join(' ')

/**
 * The estimate of a work item in days, with its range when it has one: "5 days (range 3 to 8)",
 * or "No estimate".
 */
function estimateText(a: Record<string, string>): string {
  if (!a['data-estimate']) return 'No estimate'
  const min = a['data-estimate-min']
  const max = a['data-estimate-max']
  const range = min && max ? ` (range ${min} to ${max})` : ''
  return `${a['data-estimate'] || '?'} days${range}`
}

/** The words of a state category of the Kiln tracker: "in-release" is "In release". */
function stateText(state: string): string {
  const text = state.replace(/-/g, ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** True when the element or an element in it has a status pill (`[data-status]`). */
const hasPill = (n: Node): boolean => 'data-status' in n.attrs || n.elements().some(hasPill)

/** A term and its description in the facts of a card. */
const fact = (name: string, html: string): string => `<div><dt>${name}</dt><dd>${html}</dd></div>`

/** The link to the issue of a work item, with the last part of its path as the text. */
function issueLink(issue: string): string {
  if (!/^https:\/\//.test(issue)) return '<span class="work-new">No issue yet</span>'
  const name = issue.split(/[?#]/)[0]!.split('/').filter(Boolean).pop()!
  return `<a href="${esc(issue)}">${esc(name)}</a>`
}

/** The facts of a work item, as prd.js writes them. */
function workFacts(el: Node): string {
  const a = el.attrs
  // A card with a status pill shows its state there, as in prd.js.
  const state = hasPill(el) ? '' : (a['data-state'] ?? '')
  return (
    fact('Covers', idLinks(words(a, 'data-reqs'))) +
    fact('Depends on', idLinks(words(a, 'data-depends')) || 'None') +
    fact('Estimate', esc(estimateText(a))) +
    (state && fact('State', esc(stateText(state)))) +
    fact('Team', esc(a['data-team'] ?? '')) +
    fact('Issue', issueLink(a['data-issue'] ?? ''))
  )
}

/** The facts of a future item, as prd.js writes them. */
function futureFacts(a: Record<string, string>): string {
  const box = a['data-timebox']
  return (
    fact('Kind', a['data-kind'] === 'spike' ? 'Spike' : 'Stretch goal') +
    (box ? fact('Time box', esc(box)) : '') +
    fact('Covers', idLinks(words(a, 'data-reqs')) || 'None') +
    fact('After', idLinks(words(a, 'data-depends')) || 'None')
  )
}

const daysOf = (el: Node): number => Number(el.attrs['data-estimate']) || 0

const ganttRow = ({ attrs }: Node, estimate: number) => ({
  id: attrs.id ?? '',
  team: attrs['data-team'] || 'Unassigned',
  estimate,
  depends: words(attrs, 'data-depends'),
})

/** Makes a diagram of the figure: the Mermaid gantt of the work items. */
function drawGantt(fig: Node, items: Node[]): void {
  const code = workGantt(items.map(el => ganttRow(el, daysOf(el))))
  const days = items.reduce((sum, el) => sum + daysOf(el), 0)
  fig.attrs.class = `${fig.attrs.class ?? ''} uml`.trim()
  fig.attrs['data-title'] =
    `${fig.attrs['data-title'] || 'Work items'} · ${items.length} items · ${days} days · bar length is days`
  const script = new Node('script', { type: 'text/x-mermaid' }, fig)
  script.children.push(code)
  fig.children.push(script)
}

/**
 * What prd.js adds to a PRD when it loads: the facts of each work item and each future item, and
 * the Mermaid gantt of the work items. The HTML is the same as the HTML of prd.js.
 */
function preparePrd(root: Node): void {
  const items = root.findAll('article', 'work')
  for (const el of items) append(el, `<dl class="work-meta">${workFacts(el)}</dl>`)
  if (items.length) for (const fig of root.findAll('figure', 'work-graph')) drawGantt(fig, items)
  for (const el of root.findAll('article', 'future'))
    append(el, `<dl class="work-meta">${futureFacts(el.attrs)}</dl>`)
}

type IndexRecord = Record<string, unknown>

/** The records of an index page. Undefined: the page has none that this file can read. */
function indexRecords(data: Node | undefined): IndexRecord[] | undefined {
  if (data?.tag !== 'script') return undefined
  try {
    const read: unknown = JSON.parse(data.text())
    return Array.isArray(read) ? (read as IndexRecord[]) : undefined
  } catch {
    return undefined
  }
}

/** One row of an index page, as its script draws it. */
function indexRow(r: IndexRecord): string {
  const t = (v: unknown) => esc(String(v ?? ''))
  const meta = [r.author, r.updated, r.change].filter(v => (v ?? '') !== '')
  const state = String(r.state ?? '').replace(/[^a-z-]/g, '')
  return (
    `<li class="idx-row"><div class="idx-head"><a href="${t(r.href)}">${t(r.title || r.id)}</a>` +
    `<span data-status="${esc(state)}"><span class="tag">${t(r.status || 'Unknown')}</span></span></div>` +
    (r.summary ? `<p class="idx-sum">${t(r.summary)}</p>` : '') +
    `<p class="idx-meta">${meta.map(t).join(' · ')}</p></li>`
  )
}

/** Shows the message of an index page with no pages. */
function showEmpty(root: Node, empty: Node): void {
  const skill = root.findAll('p', 'foot')[0]?.findAll('code')[0]?.text() ?? ''
  delete empty.attrs.hidden
  empty.children.push(`No pages yet. The ${skill} skill adds a row each time it writes a page.`)
}

/** What the script of an index page draws: the count of the pages and one row for each. */
function prepareIndex(root: Node): void {
  const rows = root.byId('rows')
  const records = indexRecords(root.byId('records'))
  if (!records || !rows) return
  append(rows, records.map(indexRow).join(''))
  const n = records.length
  root.byId('count')?.children.push(`${n} ${n === 1 ? 'page' : 'pages'}`)
  const empty = root.byId('empty')
  if (empty && !n) showEmpty(root, empty)
}

/**
 * A design review shows one step at a time, so review.js gives the Markdown of `#app` from the
 * data of the page. This does the same with the records of the closed rounds in the page.
 */
function reviewOverride(html: string): Override {
  const data = pageData(html) as unknown as { review: Review; responses: ResponseRecord[] | null }
  const records = latest(data.responses ?? []).records
  const anon = new Map<string, number>()
  const display = (r: ResponseRecord): string => {
    if (r.signedIn !== true || /^Reviewer \d+$/.test(r.reviewer)) return shownName(r.reviewer)
    if (!anon.has(r.reviewer)) anon.set(r.reviewer, anon.size + 1)
    return `Signed-in reviewer ${anon.get(r.reviewer)}`
  }
  const names = new Map(records.map(r => [r.reviewer, display(r)]))
  return {
    selector: '#app',
    markdown: () => reviewMarkdown(data.review, records, id => names.get(id) || shownName(id)),
  }
}

/** The part of the page that its Markdown view reads. */
function sheetOf(root: Node): Node {
  const mains = root.findAll('main')
  const sheet = mains.find(m => m.classes().has('sheet'))
  return sheet ?? mains[0] ?? root.findAll('body')[0] ?? root
}

/** The last page and its tree. A publish reads one page for its text and for each work item. */
let last: { html: string; tree: MdNode } | undefined

/** The tree of the sheet of the page. Do not change it: the next call for the page gets it too. */
function pageTree(html: string): MdNode {
  if (last?.html !== html) last = { html, tree: readTree(html) }
  return last.tree
}

/** Reads the sheet of the page, with its CSS, as base.js gives it to the converter. */
function readTree(html: string): MdNode {
  const root = parse(html)
  if (root.byId('quality-data')) throw new UsageError(QUALITY)
  preparePrd(root)
  prepareIndex(root)
  const own = root.byId('review-data') ? [reviewOverride(html)] : []
  const css = root.findAll('style').map(s => s.text())
  return styledTree(sheetOf(root), css.join('\n'), own)
}

/** The Markdown of a page: the same text as the Markdown view of the page in a browser. */
export function pageMarkdown(html: string): string {
  return toMarkdown(pageTree(html))
}

// ---------- the context of one work item ----------

const heading = (text: string): MdNode => ({
  tag: 'h2',
  attrs: { '#display': 'block' },
  children: [text],
})

const elementsOf = (n: MdNode): MdNode[] =>
  n.children.filter((c): c is MdNode => typeof c !== 'string')

const classesOf = (n: MdNode): string[] => (n.attrs.class ?? '').split(/\s+/)

/** True when a diagram explains an element with one of the requirements. */
function diagramCites(fig: MdNode, reqs: Set<string>): boolean {
  const all = (n: MdNode): MdNode[] => elementsOf(n).flatMap(c => [c, ...all(c)])
  const script = all(fig).find(d => d.tag === 'script' && classesOf(d).includes('uml-details'))
  if (!script) return false
  try {
    const details = JSON.parse(textOf(script)) as Record<string, { reqs?: unknown }>
    return Object.values(details).some(
      d => Array.isArray(d?.reqs) && d.reqs.some(r => typeof r === 'string' && reqs.has(r)),
    )
  } catch {
    return false
  }
}

/** The text of a heading with no `#` and no state label, such as `[As-is] `. */
const title = (n: MdNode): string =>
  toMarkdown({ tag: 'main', attrs: { '#display': 'block' }, children: [n] })
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/^\[[^\]]*\]\s*/, '')

const isArticle = (n: MdNode, kind: string): boolean =>
  n.tag === 'article' && classesOf(n).includes(kind)
const isItem = (n: MdNode): boolean => isArticle(n, 'work') || isArticle(n, 'future')
const isDiagram = (n: MdNode): boolean =>
  n.tag === 'figure' && classesOf(n).includes('uml') && !classesOf(n).includes('work-graph')

/** The tree of a PRD, with its elements in the order of the page and the parent of each. */
class PrdTree {
  readonly all: MdNode[] = []
  private readonly parent = new Map<MdNode, MdNode>()

  constructor(readonly tree: MdNode) {
    this.visit(tree)
  }

  private visit(n: MdNode): void {
    for (const c of elementsOf(n)) {
      this.parent.set(c, n)
      this.all.push(c)
      this.visit(c)
    }
  }

  byId(id: string): MdNode[] {
    return this.all.filter(n => n.attrs.id === id).slice(0, 1)
  }

  /** The child of the page with the id: a section. */
  section(id: string): MdNode[] {
    return elementsOf(this.tree)
      .filter(n => n.attrs.id === id)
      .slice(0, 1)
  }

  /** The child of the page that has the element in it, or that is the element. */
  top(n: MdNode): MdNode {
    let at = n
    for (let up = this.parent.get(at); up && up !== this.tree; up = this.parent.get(at)) at = up
    return at
  }

  /** True when an element of the set has the element in it. */
  isIn(n: MdNode, set: Set<MdNode>): boolean {
    for (let p = this.parent.get(n); p; p = this.parent.get(p)) if (set.has(p)) return true
    return false
  }
}

/** The item with the id. An error names the items that the page has. */
function itemCard(items: MdNode[], id: string): MdNode {
  const card = items.find(n => n.attrs.id === id)
  if (card) return card
  throw new UsageError(
    items.length
      ? `the PRD has no item ${id}. Its items: ${items.map(n => n.attrs.id).join(', ')}`
      : `the page has no work items: --item is for a PRD`,
  )
}

/**
 * The parts of the PRD for the item, in the order of the page: the requirements that it covers
 * (`reqs`), each element that cites one of them, and the interfaces that it uses. These are the
 * endpoints, the data and the diagrams that cite a requirement of an item that it waits for
 * (`used`), for example the endpoint that a dialog calls.
 */
function contextOf(prd: PrdTree, reqs: Set<string>, used: Set<string>): MdNode[] {
  const [dataApi] = prd.section('data-api')
  const cites = (n: MdNode, set: Set<string>) =>
    words(n.attrs, 'data-reqs').some(r => set.has(r)) || (isDiagram(n) && diagramCites(n, set))
  const isInterface = (n: MdNode) =>
    isDiagram(n) || (dataApi !== undefined && prd.top(n) === dataApi)
  const cited = prd.all.filter(
    n => !isItem(n) && (cites(n, reqs) || (isInterface(n) && cites(n, used))),
  )
  const picked = new Set([
    ...[...reqs].flatMap(r => prd.byId(r)),
    ...cited,
    ...prd.section('rollout'),
  ])
  return prd.all.filter(n => picked.has(n) && !prd.isIn(n, picked))
}

/** Puts the heading of its section before the first part of each section. */
function withHeadings(prd: PrdTree, context: MdNode[]): MdNode[] {
  let group: MdNode | undefined
  return context.flatMap(n => {
    const sec = prd.top(n)
    const h2 = sec !== group && sec !== n ? elementsOf(sec).find(c => c.tag === 'h2') : undefined
    group = sec
    return h2 ? [h2, n] : [n]
  })
}

/** The elements of the parts, with the parts. */
function withDescendants(parts: MdNode[]): Set<MdNode> {
  const shown = new Set<MdNode>()
  const mark = (n: MdNode) => {
    shown.add(n)
    for (const c of elementsOf(n)) mark(c)
  }
  parts.forEach(mark)
  return shown
}

/** The name of a requirement or a decision: its heading, or its id. */
function named(n: MdNode): string {
  const h = elementsOf(n).find(c => /^h[2-4]$/.test(c.tag))
  return h ? title(h) : (n.attrs.id ?? '')
}

/** What the text does not have: the requirements, decisions and items, and whole sections. */
function missing(prd: PrdTree, shown: Set<MdNode>): string {
  const hidden = prd.all.filter(n => !shown.has(n))
  const names = (kind: string) =>
    hidden
      .filter(n => isArticle(n, kind))
      .map(named)
      .join('; ')
  const touched = new Set([...shown].map(n => prd.top(n)))
  const sections = elementsOf(prd.tree).filter(n => n.tag === 'section' && !touched.has(n))
  const headings = sections.flatMap(s => elementsOf(s).filter(c => c.tag === 'h2'))
  const items = hidden.filter(isItem).map(n => n.attrs.id)
  return [
    ['Requirements', names('req')],
    ['Decisions', names('decision')],
    ['Items', items.join(', ')],
    ['Sections', headings.map(title).join('; ')],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `- **${k}:** ${v}`)
    .join('\n')
}

const note = (markdown: string): MdNode => ({ tag: '#md', attrs: {}, children: [markdown] })

/**
 * The context of one work item (`WI-n`) or future item (`FW-n`) of a PRD, as Markdown: the
 * header, the summary and the glossary; the item and the items that it waits for; the
 * requirements that it covers; each screen, endpoint, decision and diagram that cites one of
 * them; the endpoints, the data model and the diagrams that cite a requirement of an item that
 * it waits for (the interfaces that it uses); the rollout; the risks and the open questions. The
 * last section names what is not in the text. `full` tells where the full PRD is, in Markdown,
 * for example `` `skillsaw markdown docs/prd/x` ``.
 */
export function itemMarkdown(html: string, id: string, full = ''): string {
  const prd = new PrdTree(pageTree(html))
  const card = itemCard(prd.all.filter(isItem), id)
  const reqs = new Set(words(card.attrs, 'data-reqs'))
  const deps = words(card.attrs, 'data-depends').flatMap(d => prd.byId(d))
  const used = new Set(deps.flatMap(d => words(d.attrs, 'data-reqs')).filter(r => !reqs.has(r)))
  const header = elementsOf(prd.tree).filter(n => n.tag === 'header')
  const out: MdNode[] = [
    ...header.slice(0, 1),
    note(
      `> The context of ${id}: the item, the items that it waits for, the requirements that it covers and each part of the PRD that cites them, the endpoints, the data and the diagrams of the items that it waits for, and the rollout. The last section tells what is not in this text.`,
    ),
    ...prd.section('summary'),
    ...prd.section('glossary'),
    heading(isArticle(card, 'future') ? 'Future item' : 'Work item'),
    card,
    ...(deps.length ? [heading('Depends on'), ...deps] : []),
    ...withHeadings(prd, contextOf(prd, reqs, used)),
    ...prd.section('risks'),
    ...prd.section('open-questions'),
  ]
  const rest = [missing(prd, withDescendants(out)), full && `The full PRD: ${full}.`]
  const tail = rest.filter(Boolean).join('\n\n')
  if (tail) out.push(heading('Not in this text'), note(tail))
  return toMarkdown({ tag: 'main', attrs: { '#display': 'block' }, children: out })
}
