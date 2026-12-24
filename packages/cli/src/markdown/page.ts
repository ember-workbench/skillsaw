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

/**
 * What prd.js adds to a PRD when it loads: the facts of each work item and each future item, and
 * the Mermaid gantt of the work items. The HTML is the same as the HTML of prd.js.
 */
function preparePrd(root: Node): void {
  const items = root.findAll('article', 'work')
  let points = 0
  for (const el of items) {
    const a = el.attrs
    points += Number(a['data-estimate']) || 0
    const issue = a['data-issue'] ?? ''
    const name = issue.split(/[?#]/)[0]!.split('/').filter(Boolean).pop() || 'Issue'
    const link = /^https:\/\//.test(issue)
      ? `<a href="${esc(issue)}">${esc(name)}</a>`
      : '<span class="work-new">No issue yet</span>'
    append(
      el,
      `<dl class="work-meta"><div><dt>Covers</dt><dd>${idLinks(words(a, 'data-reqs'))}</dd></div>` +
        `<div><dt>Depends on</dt><dd>${idLinks(words(a, 'data-depends')) || 'None'}</dd></div>` +
        `<div><dt>Estimate</dt><dd>${esc(estimateText(a))}</dd></div>` +
        // A card with a status pill shows its state there, as in prd.js.
        (a['data-state'] && !hasPill(el)
          ? `<div><dt>State</dt><dd>${esc(stateText(a['data-state']))}</dd></div>`
          : '') +
        `<div><dt>Team</dt><dd>${esc(a['data-team'] ?? '')}</dd></div>` +
        `<div><dt>Issue</dt><dd>${link}</dd></div></dl>`,
    )
  }
  if (items.length)
    for (const fig of root.findAll('figure', 'work-graph')) {
      const code = workGantt(
        items.map(el => ({
          id: el.attrs.id ?? '',
          team: el.attrs['data-team'] || 'Unassigned',
          estimate: Number(el.attrs['data-estimate']) || 0,
          depends: words(el.attrs, 'data-depends'),
        })),
      )
      fig.attrs.class = `${fig.attrs.class ?? ''} uml`.trim()
      fig.attrs['data-title'] =
        `${fig.attrs['data-title'] || 'Work items'} · ${items.length} items · ${points} days · bar length is days`
      const script = new Node('script', { type: 'text/x-mermaid' }, fig)
      script.children.push(code)
      fig.children.push(script)
    }
  for (const el of root.findAll('article', 'future')) {
    const a = el.attrs
    const kind = a['data-kind'] === 'spike' ? 'Spike' : 'Stretch goal'
    const box = a['data-timebox']
    append(
      el,
      `<dl class="work-meta"><div><dt>Kind</dt><dd>${kind}</dd></div>` +
        (box ? `<div><dt>Time box</dt><dd>${esc(box)}</dd></div>` : '') +
        `<div><dt>Covers</dt><dd>${idLinks(words(a, 'data-reqs')) || 'None'}</dd></div>` +
        `<div><dt>After</dt><dd>${idLinks(words(a, 'data-depends')) || 'None'}</dd></div></dl>`,
    )
  }
}

/** What the script of an index page draws: the count of the pages and one row for each. */
function prepareIndex(root: Node): void {
  const data = root.byId('records')
  const rows = root.byId('rows')
  if (data?.tag !== 'script' || !rows) return
  let read: unknown
  try {
    read = JSON.parse(data.text())
  } catch {
    return
  }
  if (!Array.isArray(read)) return
  const records = read as Record<string, unknown>[]
  const t = (v: unknown) => (v === undefined || v === null ? '' : esc(String(v)))
  append(
    rows,
    records
      .map(r => {
        const meta = [r.author, r.updated, r.change].filter(
          v => v !== undefined && v !== null && v !== '',
        )
        return (
          `<li class="idx-row"><div class="idx-head"><a href="${t(r.href)}">${t(r.title || r.id)}</a>` +
          `<span data-status="${esc(String(r.state ?? '').replace(/[^a-z-]/g, ''))}"><span class="tag">${t(r.status || 'Unknown')}</span></span></div>` +
          (r.summary ? `<p class="idx-sum">${t(r.summary)}</p>` : '') +
          `<p class="idx-meta">${meta.map(t).join(' · ')}</p></li>`
        )
      })
      .join(''),
  )
  const n = records.length
  root.byId('count')?.children.push(`${n} ${n === 1 ? 'page' : 'pages'}`)
  const empty = root.byId('empty')
  if (empty && !records.length) {
    const skill = root.findAll('p', 'foot')[0]?.findAll('code')[0]?.text() ?? ''
    delete empty.attrs.hidden
    empty.children.push(`No pages yet. The ${skill} skill adds a row each time it writes a page.`)
  }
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

/** The tree of the sheet of the page, with its CSS, as base.js gives it to the converter. */
function pageTree(html: string): MdNode {
  const root = parse(html)
  if (root.byId('quality-data')) throw new UsageError(QUALITY)
  preparePrd(root)
  prepareIndex(root)
  const own = root.byId('review-data') ? [reviewOverride(html)] : []
  const mains = root.findAll('main')
  const sheet =
    mains.find(m => m.classes().has('sheet')) ?? mains[0] ?? root.findAll('body')[0] ?? root
  const css = root
    .findAll('style')
    .map(s => s.text())
    .join('\n')
  return styledTree(sheet, css, own)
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

/** True when a diagram explains an element with one of the requirements. */
function diagramCites(fig: MdNode, reqs: Set<string>): boolean {
  const all = (n: MdNode): MdNode[] =>
    n.children.flatMap(c => (typeof c === 'string' ? [] : [c, ...all(c)]))
  const script = all(fig).find(
    d => d.tag === 'script' && (d.attrs.class ?? '').split(/\s+/).includes('uml-details'),
  )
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
  const tree = pageTree(html)
  const parent = new Map<MdNode, MdNode>()
  const all: MdNode[] = []
  const visit = (n: MdNode) => {
    for (const c of n.children)
      if (typeof c !== 'string') {
        parent.set(c, n)
        all.push(c)
        visit(c)
      }
  }
  visit(tree)
  const cls = (n: MdNode) => (n.attrs.class ?? '').split(/\s+/)
  const isItem = (n: MdNode) =>
    n.tag === 'article' && (cls(n).includes('work') || cls(n).includes('future'))
  const items = all.filter(isItem)
  const card = items.find(n => n.attrs.id === id)
  if (!card) {
    throw new UsageError(
      items.length
        ? `the PRD has no item ${id}. Its items: ${items.map(n => n.attrs.id).join(', ')}`
        : `the page has no work items: --item is for a PRD`,
    )
  }
  const byId = (x: string) => all.find(n => n.attrs.id === x)
  const top = (n: MdNode): MdNode => {
    let at = n
    while (parent.get(at) && parent.get(at) !== tree) at = parent.get(at)!
    return at
  }
  const section = (x: string) => all.find(n => parent.get(n) === tree && n.attrs.id === x)
  const reqs = new Set(words(card.attrs, 'data-reqs'))
  const deps = words(card.attrs, 'data-depends').flatMap(d => byId(d) ?? [])
  // The requirements of the items that it waits for: their endpoints, data and diagrams are the
  // interfaces that the item uses, for example the endpoint that a dialog calls.
  const used = new Set(deps.flatMap(d => words(d.attrs, 'data-reqs')).filter(r => !reqs.has(r)))
  const dataApi = section('data-api')
  const isDiagram = (n: MdNode) =>
    n.tag === 'figure' && cls(n).includes('uml') && !cls(n).includes('work-graph')

  // The requirements, then each element that cites one of them, in the order of the page.
  const picked = new Set<MdNode>([...reqs].flatMap(r => byId(r) ?? []))
  for (const n of all) {
    if (isItem(n)) continue
    const cited = words(n.attrs, 'data-reqs')
    const cites = cited.some(r => reqs.has(r))
    const diagram = isDiagram(n) && diagramCites(n, reqs)
    const iface =
      (isDiagram(n) && (cited.some(r => used.has(r)) || diagramCites(n, used))) ||
      (dataApi !== undefined && top(n) === dataApi && cited.some(r => used.has(r)))
    if (cites || diagram || iface) picked.add(n)
  }
  const rollout = section('rollout')
  if (rollout) picked.add(rollout)
  const inPicked = (n: MdNode) => {
    for (let p = parent.get(n); p; p = parent.get(p)) if (picked.has(p)) return true
    return false
  }
  const context = all.filter(n => picked.has(n) && !inPicked(n))

  const out: MdNode[] = []
  const header = all.find(n => parent.get(n) === tree && n.tag === 'header')
  if (header) out.push(header)
  out.push({
    tag: '#md',
    attrs: {},
    children: [
      `> The context of ${id}: the item, the items that it waits for, the requirements that it covers and each part of the PRD that cites them, the endpoints, the data and the diagrams of the items that it waits for, and the rollout. The last section tells what is not in this text.`,
    ],
  })
  for (const x of ['summary', 'glossary']) out.push(...[section(x)].flatMap(s => s ?? []))
  out.push(heading(cls(card).includes('future') ? 'Future item' : 'Work item'), card)
  if (deps.length) out.push(heading('Depends on'), ...deps)
  let group: MdNode | undefined
  for (const n of context) {
    const sec = top(n)
    if (sec !== group) {
      group = sec
      const h2 = sec.children.find((c): c is MdNode => typeof c !== 'string' && c.tag === 'h2')
      if (h2 && n !== sec) out.push(h2)
    }
    out.push(n)
  }
  for (const x of ['risks', 'open-questions']) out.push(...[section(x)].flatMap(s => s ?? []))

  // What is not in the text: the requirements, decisions and items, and each section with no part here.
  const shown = new Set<MdNode>()
  const mark = (n: MdNode) => {
    shown.add(n)
    for (const c of n.children) if (typeof c !== 'string') mark(c)
  }
  out.forEach(mark)
  const cards = (kind: string) =>
    all.filter(n => n.tag === 'article' && cls(n).includes(kind) && !shown.has(n))
  const named = (n: MdNode) => {
    const h = n.children.find((c): c is MdNode => typeof c !== 'string' && /^h[2-4]$/.test(c.tag))
    return h ? title(h) : (n.attrs.id ?? '')
  }
  const touched = new Set([...shown].map(top))
  const sections = tree.children.filter(
    (n): n is MdNode => typeof n !== 'string' && n.tag === 'section' && !touched.has(n),
  )
  const lines = [
    ['Requirements', cards('req').map(named).join('; ')],
    ['Decisions', cards('decision').map(named).join('; ')],
    [
      'Items',
      items
        .filter(n => !shown.has(n))
        .map(n => n.attrs.id)
        .join(', '),
    ],
    [
      'Sections',
      sections
        .flatMap(s =>
          s.children.filter((c): c is MdNode => typeof c !== 'string' && c.tag === 'h2'),
        )
        .map(title)
        .join('; '),
    ],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `- **${k}:** ${v}`)
  const rest = [lines.join('\n'), full && `The full PRD: ${full}.`].filter(Boolean)
  if (rest.length)
    out.push(heading('Not in this text'), { tag: '#md', attrs: {}, children: [rest.join('\n\n')] })
  return toMarkdown({ tag: 'main', attrs: { '#display': 'block' }, children: out })
}
