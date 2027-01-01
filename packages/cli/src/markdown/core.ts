// The Markdown of a skillsaw page, for an LLM: the text, the lists, the tables and the Mermaid
// source of each diagram, with no styles and no scripts. The page uses a browser copy,
// `assets/runtime/markdown.js`, that `scripts/markdown-core.mjs` writes from this file. So this
// file has no import, and each export is a function or a constant.
//
// The input is a plain tree: the parser of `src/core/html.ts` gives one, and base.js makes one
// from the live page. base.js adds three things that only a browser knows:
// - `#before` and `#after` children: the text of the `::before` and `::after` of an element,
//   for example "Chosen" or "+". A label that ends in ":" does not come through.
// - the attribute `#display`: the CSS display of an element that shows.
// - the attribute `#space` (before, after or both): an inline element with a side margin, such as
//   the id badge of a requirement, where the HTML has no space next to it.
// - `#md` elements: Markdown that a kind script gives for an element (SKILLSAW.markdownFor).

/** An element of the tree. A string child is text. */
export interface MdNode {
  tag: string
  attrs: Record<string, string>
  children: (MdNode | string)[]
}

const tagSet = (list: string): Set<string> => new Set(list.split(' '))

/** Elements that are blocks, when the tree has no CSS display for them. */
const BLOCK = tagSet(
  'address article aside blockquote details div dl fieldset figcaption figure footer form header hgroup hr main nav ol p pre section summary table ul h1 h2 h3 h4 h5 h6 #md',
)

/** Blocks for their structure, whatever their CSS display is. */
const STRUCTURE = tagSet('dl figure hr ol pre table ul h1 h2 h3 h4 h5 h6 #md')

/** Elements with no text for a reader. */
const SKIP = tagSet(
  'canvas dialog head input link meta noscript option select source style template textarea title track',
)

const BLOCK_DISPLAY = /^(block|flex|grid|list-item|table|flow-root)$/
/** The children of a flex or grid box are apart on the screen, with no space in the HTML. */
const BOX_DISPLAY = /(^|-)(flex|grid)$/
/**
 * Text elements. In a flex or grid box the CSS display of each child is a block, so a text
 * element there stays in the line of the text, with a space between the children.
 */
const PHRASING = tagSet(
  'a abbr b cite code data del dfn em i img ins kbd mark q s samp small span strong sub sup svg time u var',
)
/** The mark of a hard line break, until the context of the text is known. */
const BR = '\u2028'
const FORM_CONTROL = tagSet('input select textarea')
const PSEUDO = tagSet('#before #after')
/** A block that cannot follow text on one line: a list, a heading, code, a table or a quote. */
const OWN_LINE = /^(?:[-*+] |\d+\. |#|```|~~~|\||>)/

interface Ctx {
  /** The level of the last heading, for the heading of a tab panel. */
  level: number
  /** The label of each tab, by group and tab name. */
  tabs: Map<string, string>
}

const elements = (n: MdNode): MdNode[] =>
  n.children.filter((c): c is MdNode => typeof c !== 'string')

function descendants(n: MdNode): MdNode[] {
  return elements(n).flatMap(c => [c, ...descendants(c)])
}

const classes = (n: MdNode): string[] => (n.attrs.class ?? '').split(/\s+/).filter(Boolean)
const hasClass = (n: MdNode, cls: string): boolean => classes(n).includes(cls)

/** All the text in the element, as it is. */
export function textOf(n: MdNode | string): string {
  return typeof n === 'string' ? n : n.children.map(textOf).join('')
}

const isMermaid = (n: MdNode): boolean => n.tag === 'script' && n.attrs.type === 'text/x-mermaid'

/** True for an element that the page hides from its reader. */
function hiddenOnPage(n: MdNode): boolean {
  if (n.attrs['data-md'] === 'skip' || n.attrs['aria-hidden'] === 'true') return true
  // A hidden element is not relevant now, for example the message of a filter with no match.
  // A tab panel is the exception: only the tabs hide it.
  return n.attrs.hidden !== undefined && !hasClass(n, 'tab-panel')
}

function skipped(n: MdNode): boolean {
  if (SKIP.has(n.tag) || hiddenOnPage(n)) return true
  switch (n.tag) {
    case 'script':
      return !isMermaid(n)
    case 'nav':
      return hasClass(n, 'toc')
    // A form control and its label are for the reader of the page, not for the text.
    case 'label':
      return descendants(n).some(d => FORM_CONTROL.has(d.tag))
    // A button is a control, unless it holds a picture, for example a screenshot to zoom.
    case 'button':
      return !descendants(n).some(d => d.tag === 'img')
  }
  return false
}

function isBlock(n: MdNode): boolean {
  if (STRUCTURE.has(n.tag) || isMermaid(n)) return true
  const display = n.attrs['#display']
  if (display) return BLOCK_DISPLAY.test(display)
  return BLOCK.has(n.tag)
}

// ---------- inline text ----------

/** Escapes the characters that make Markdown in running text. */
export function escapeText(text: string): string {
  return text
    .replace(/[\\`*]/g, '\\$&')
    .replace(/(^|[^\p{L}\p{N}])_|_(?=[^\p{L}\p{N}]|$)/gu, (m: string) => m.replace('_', '\\_'))
    .replace(/<(?=[a-zA-Z/!?])/g, '\\<')
}

/** Escapes a line that Markdown reads as a heading, a quote or a list item. */
function escapeStart(line: string): string {
  return line
    .replace(/^(\s*)(#{1,6}(?=\s|$)|>|[-+*](?=\s|$))/, '$1\\$2')
    .replace(/^(\s*\d+)([.)])(?=\s|$)/, '$1\\$2')
}

const collapse = (text: string): string => text.replace(/[ \t\n\r\f]+/g, ' ')

/** The fence for a code span or a code block: longer than each run of backticks in the text. */
function fenceFor(text: string, min: number): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(m => m[0].length))
  return '`'.repeat(Math.max(min, longest + 1))
}

function codeSpan(text: string): string {
  const body = collapse(text).trim()
  if (!body) return ''
  const fence = fenceFor(body, 1)
  const pad = body.startsWith('`') || body.endsWith('`') ? ' ' : ''
  return `${fence}${pad}${body}${pad}${fence}`
}

/** Puts the marks around the text, and keeps the spaces at its two ends outside the marks. */
function wrap(mark: string, text: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!
  return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : text
}

/** A link target: in angle brackets when it has a space or a bracket. */
const target = (href: string): string =>
  /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, encodeURIComponent)}>` : href

/** The text of a `::before` or `::after`: a word is a label in brackets, a sign stays a sign. */
function pseudo(n: MdNode): string {
  const text = textOf(n).trim()
  if (text.endsWith(':') || !/[\p{L}\p{N}+\-−~·]/u.test(text)) return ''
  const shown = /\p{L}/u.test(text) ? `[${escapeText(text)}]` : escapeText(text)
  return n.tag === '#before' ? `${shown} ` : ` ${shown}`
}

function image(n: MdNode): string {
  const alt = collapse(n.attrs.alt ?? '')
    .trim()
    .replace(/[\\[\]]/g, '\\$&')
  const src = n.attrs.src ?? ''
  if (!src) return alt ? `[Image: ${alt}]` : ''
  // An inline copy has its pictures in data URLs: they are large and an LLM cannot read them.
  if (src.startsWith('data:')) return `[Image: ${alt || 'no description'}]`
  return `![${alt}](${target(src)})`
}

/** The address of a frame, a video or a sound, from the element or from its first source. */
const mediaSource = (n: MdNode): string =>
  n.attrs.src || elements(n).find(c => c.tag === 'source')?.attrs.src || ''

function media(n: MdNode, name: string): string {
  const src = mediaSource(n)
  const title = collapse(n.attrs.title ?? n.attrs['aria-label'] ?? '').trim()
  const label = title ? `${name}: ${escapeText(title)}` : name
  return src && !src.startsWith('data:') ? `[${label}](${target(src)})` : `[${label}]`
}

/** A chart or a picture in SVG: its label, if it has one. */
function svgText(n: MdNode): string {
  const label = collapse(
    n.attrs['aria-label'] ?? textOf(elements(n).find(c => c.tag === 'title') ?? ''),
  ).trim()
  return label ? `[Graphic: ${escapeText(label)}]` : ''
}

/** The space between the children of a flex or grid box, or '' for another box. */
const gapOf = (n: MdNode): string => (BOX_DISPLAY.test(n.attrs['#display'] ?? '') ? ' ' : '')

function link(n: MdNode, ctx: Ctx): string {
  const href = (n.attrs.href ?? '').trim()
  const dead = !href || /^javascript:/i.test(href)
  // The `::after` of a link is an icon or a hint for the pointer, such as "Open ↗". A link with
  // no target keeps it: there it tells the state, such as "Not made yet".
  const kept = n.children.filter(c => dead || typeof c === 'string' || !PSEUDO.has(c.tag))
  const text = kept
    .map(c => inline(c, ctx))
    .join(gapOf(n))
    .trim()
  if (dead) return text
  return !text || text === escapeText(href) ? `<${href}>` : `[${text}](${target(href)})`
}

function inlineChildren(n: MdNode, ctx: Ctx): string {
  return n.children.map(c => inline(c, ctx)).join(gapOf(n))
}

/** The Markdown of an element in running text. */
function inline(n: MdNode | string, ctx: Ctx): string {
  if (typeof n === 'string') return escapeText(collapse(n))
  if (skipped(n)) return ''
  const text = inlineBody(n, ctx)
  return text ? badge(text, n.attrs['#space'] ?? '') : text
}

/** A badge, such as the id of a requirement, has a margin and no space next to it in the HTML. */
function badge(text: string, space: string): string {
  const before = space === 'before' || space === 'both' ? ' ' : ''
  const after = space === 'after' || space === 'both' ? ' ' : ''
  return before + text + after
}

const code = (n: MdNode): string => codeSpan(textOf(n))

/** The elements whose text does not come from the running text in them. */
const INLINE_LEAF = new Map<string, (n: MdNode) => string>([
  ['#before', pseudo],
  ['#after', pseudo],
  ['#md', textOf],
  ['br', () => BR],
  ['wbr', () => ''],
  ['img', image],
  ['iframe', n => media(n, 'Embedded page')],
  ['video', n => media(n, 'Video')],
  ['audio', n => media(n, 'Audio')],
  ['svg', svgText],
  ['code', code],
  ['kbd', code],
  ['samp', code],
])

/** The Markdown mark on the two sides of an element. */
const MARKS = new Map([
  ['strong', '**'],
  ['b', '**'],
  ['em', '*'],
  ['i', '*'],
  ['cite', '*'],
  ['del', '~~'],
  ['s', '~~'],
])

function inlineBody(n: MdNode, ctx: Ctx): string {
  const leaf = INLINE_LEAF.get(n.tag)
  if (leaf) return leaf(n)
  if (n.tag === 'a') return link(n, ctx)
  const mark = MARKS.get(n.tag)
  const text = inlineChildren(n, ctx)
  return mark ? wrap(mark, text) : text
}

/** Running text, with no line break: for a heading or a label. */
function flat(text: string): string {
  return text.split(BR).join(' ').replace(/ {2,}/g, ' ').trim()
}

/** A paragraph from running text, or '' when it has no text. */
function paragraph(text: string): string {
  return text
    .split(BR)
    .map(line => escapeStart(line.replace(/ {2,}/g, ' ').trim()))
    .filter(Boolean)
    .join('  \n')
}

// ---------- blocks ----------

/** True for a child that is a block. In a flex or grid box, a text element is not one. */
const isBlockChild = (c: MdNode | string, inBox: boolean): c is MdNode =>
  typeof c !== 'string' && !skipped(c) && isBlock(c) && !(inBox && PHRASING.has(c.tag))

/** The Markdown blocks of the children of an element. Text between blocks becomes a paragraph. */
function blocks(n: MdNode, ctx: Ctx): string[] {
  const out: string[] = []
  const gap = gapOf(n)
  let run = ''
  const flush = () => {
    const p = paragraph(run)
    if (p) out.push(p)
    run = ''
  }
  for (const c of n.children) {
    if (isBlockChild(c, !!gap)) {
      flush()
      out.push(...block(c, ctx))
    } else run += (run && gap) + inline(c, ctx)
  }
  flush()
  return out
}

/** Indents each line after the first, for the body of a list item. */
function indentAfterFirst(text: string, pad: string): string {
  return text
    .split('\n')
    .map((line, i) => (i === 0 || line === '' ? line : pad + line))
    .join('\n')
}

function item(marker: string, body: string[]): string {
  if (!body.length) return marker.trimEnd()
  return marker + indentAfterFirst(body.join('\n\n'), ' '.repeat(marker.length))
}

function list(n: MdNode, ctx: Ctx): string {
  const ordered = n.tag === 'ol'
  const start = Number.parseInt(n.attrs.start ?? '1', 10)
  let k = Number.isFinite(start) ? start : 1
  return elements(n)
    .filter(c => !skipped(c) && !PSEUDO.has(c.tag))
    .map(c => item(ordered ? `${k++}. ` : '- ', c.tag === 'li' ? blocks(c, ctx) : block(c, ctx)))
    .join('\n')
}

/** The terms and the descriptions of a list, also in a `div` that groups them. */
function dlParts(n: MdNode, out: MdNode[] = []): MdNode[] {
  for (const c of elements(n)) {
    if (skipped(c)) continue
    if (c.tag === 'div') dlParts(c, out)
    else if (c.tag === 'dt' || c.tag === 'dd') out.push(c)
  }
  return out
}

/** The item of a description: its first block is on the line of its term when it can be. */
function description(term: string, body: string[]): string[] {
  const head = term ? `**${term}:**` : ''
  const [first = '', ...rest] = body
  const parts =
    head && OWN_LINE.test(first)
      ? [head, ...body]
      : [[head, first].filter(Boolean).join(' '), ...rest]
  return parts[0] ? [item('- ', parts)] : []
}

/** A description list: one item for each description, with its term in bold. */
function definitions(n: MdNode, ctx: Ctx): string {
  const items: string[] = []
  let term = ''
  // A term with no description until now.
  let open = ''
  const close = () => {
    if (open) items.push(item('- ', [`**${open}**`]))
    open = ''
  }
  for (const c of dlParts(n)) {
    if (c.tag === 'dt') {
      close()
      open = term = flat(inlineChildren(c, ctx)).replace(/:$/, '')
    } else {
      items.push(...description(term, blocks(c, ctx)))
      open = ''
    }
  }
  close()
  return items.join('\n')
}

/** The text of a table cell: one line, with `<br>` between its parts. */
function cell(n: MdNode, ctx: Ctx): string {
  return escapeTablePipes(
    blocks(n, ctx)
      .join('\n')
      .split('\n')
      .map(s => s.trim())
      .filter(Boolean)
      .join('<br>'),
  )
}

/** Escapes table separators in Markdown that may already contain pipe escapes. */
export function escapeTablePipes(text: string): string {
  return text.replace(/\\+\|?|\|/g, run =>
    run.endsWith('|') && run.length % 2 === 1 ? run.slice(0, -1) + '\\|' : run,
  )
}

interface Row {
  row: MdNode
  head: boolean
}

/** The rows of a table, not of a table in a table. */
function tableRows(n: MdNode, head = false, out: Row[] = []): Row[] {
  for (const c of elements(n)) {
    if (c.tag === 'tr') out.push({ row: c, head })
    else if (/^t(head|body|foot)$/.test(c.tag)) tableRows(c, c.tag === 'thead', out)
  }
  return out
}

/** The cells of a row: a cell over many columns has an empty cell for each more column. */
function rowCells(row: MdNode, ctx: Ctx): string[] {
  const cells: string[] = []
  for (const c of elements(row).filter(c => c.tag === 'td' || c.tag === 'th')) {
    cells.push(cell(c, ctx))
    const span = Number.parseInt(c.attrs.colspan ?? '1', 10)
    for (let i = 1; i < span && i < 50; i++) cells.push('')
  }
  return cells
}

function table(n: MdNode, ctx: Ctx): string[] {
  const rows: { cells: string[]; head: boolean }[] = []
  for (const { row, head } of tableRows(n))
    rows.push({
      cells: rowCells(row, ctx),
      head: head || elements(row).every(c => c.tag === 'th'),
    })
  if (!rows.length) return []
  const width = Math.max(1, ...rows.map(r => r.cells.length))
  const line = (cells: string[]) =>
    `| ${[...cells, ...Array<string>(width - cells.length).fill('')].join(' | ')} |`
  const [first, ...rest] = rows[0]!.head ? rows : [{ cells: [], head: true }, ...rows]
  const caption = elements(n).find(c => c.tag === 'caption')
  const out = [
    line(first!.cells),
    `|${' --- |'.repeat(width)}`,
    ...rest.map(r => line(r.cells)),
  ].join('\n')
  return caption ? [paragraph(`**${flat(inlineChildren(caption, ctx))}**`), out] : [out]
}

/** Removes the common indent and the blank lines at the two ends. */
export function dedent(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  while (lines.length && !lines[0]!.trim()) lines.shift()
  while (lines.length && !lines.at(-1)!.trim()) lines.pop()
  const indent = Math.min(...lines.filter(l => l.trim()).map(l => /^[ \t]*/.exec(l)![0].length))
  return lines.map(l => l.slice(Number.isFinite(indent) ? indent : 0).trimEnd()).join('\n')
}

function fence(lang: string, code: string): string {
  const f = fenceFor(code, 3)
  return `${f}${lang}\n${code}\n${f}`
}

const ADD = '\u0001'
const DEL = '\u0002'
const LINE_MARKS = new Map([
  ['ins', ADD],
  ['del', DEL],
])

/** Puts the mark before each line that has text. */
const markLines = (text: string, mark: string): string =>
  text
    .split('\n')
    .map(l => (l ? mark + l : l))
    .join('\n')

/** The text of an element in a `pre`, from the text of its children and its mark. */
function preLines(c: MdNode, inner: string, mark: string): string {
  const text = mark ? markLines(inner, mark) : inner
  // A line of an excerpt can be a block `span` with no newline in the HTML.
  const isLine = BLOCK_DISPLAY.test(c.attrs['#display'] ?? '') && !text.endsWith('\n')
  return isLine ? `${text}\n` : text
}

/** A line of a diff, from a line with marks in it. */
function diffLine(line: string): string {
  const mark = line.includes(ADD) ? '+' : line.includes(DEL) ? '-' : ' '
  return mark + line.replace(/[\u0001\u0002]/g, '')
}

/** The text of a `pre`, with a mark on each line that is in an `ins` (+) or a `del` (-). */
function preText(n: MdNode): { text: string; diff: boolean } {
  let diff = false
  const walk = (c: MdNode | string): string => {
    if (typeof c === 'string') return c
    if (PSEUDO.has(c.tag) || skipped(c)) return ''
    if (c.tag === 'br') return '\n'
    const mark = LINE_MARKS.get(c.tag) ?? ''
    if (mark) diff = true
    return preLines(c, c.children.map(walk).join(''), mark)
  }
  const raw = n.children.map(walk).join('').replace(/^\n/, '').replace(/\s+$/, '')
  return { text: diff ? raw.split('\n').map(diffLine).join('\n') : raw, diff }
}

function codeBlock(n: MdNode): string {
  const { text, diff } = preText(n)
  if (!text.trim()) return ''
  const inner = elements(n).find(c => c.tag === 'code')
  const names = `${inner?.attrs.class ?? ''} ${n.attrs.class ?? ''}`
  const lang = /(?:^|\s)lang(?:uage)?-(\S+)/.exec(names)?.[1] ?? ''
  return fence(diff ? 'diff' : lang, text)
}

const stateName = (state: string): string => state.charAt(0).toUpperCase() + state.slice(1)

/** The text of a value of `uml-details`: a string, or a list of strings. */
function words(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (Array.isArray(value)) return value.filter(v => typeof v === 'string').join(', ')
  return ''
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

/** The data of the `uml-details` of a diagram, or no data when it cannot be read. */
function detailData(fig: MdNode): Record<string, unknown> {
  const script = descendants(fig).find(d => d.tag === 'script' && hasClass(d, 'uml-details'))
  if (!script) return {}
  try {
    const value: unknown = JSON.parse(textOf(script))
    return isRecord(value) && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

/** One fact of a diagram element, such as `Why: …`, or no fact when it has no text. */
const detailFact = (name: string, value: unknown, write = escapeText): string[] => {
  const text = words(value)
  return text ? [`${name}: ${write(text)}`] : []
}

const codePaths = (text: string): string => text.split(', ').map(codeSpan).join(', ')

/** The list item of one element of a diagram. */
function detail(key: string, raw: unknown): string {
  const d = isRecord(raw) ? raw : {}
  const title = words(d.title) || key
  const name = `**${escapeText(title)}**${title === key ? '' : ` (\`${key}\`)`}`
  const summary = words(d.summary)
  const body = words(d.body)
    .split(/\n{2,}/)
    .map(p => paragraph(escapeText(p).replace(/\n/g, BR)))
  return item('- ', [
    summary ? `${name}: ${escapeText(summary)}` : name,
    ...body.filter(Boolean),
    ...detailFact('Why', d.why),
    ...detailFact('Requirements', d.reqs),
    ...detailFact('Paths', d.paths, codePaths),
  ])
}

/** The explanation of each element of a diagram, from its `uml-details`. */
function details(fig: MdNode): string {
  const items = Object.entries(detailData(fig)).map(([key, raw]) => detail(key, raw))
  return items.length ? `Elements of the diagram:\n\n${items.join('\n')}` : ''
}

const mermaid = (script: MdNode): string => fence('mermaid', dedent(textOf(script)))

/** A diagram of a PRD or an ADR: its title, the Mermaid source of each state, and its elements. */
function umlFigure(fig: MdNode): string[] {
  const out: string[] = []
  const title = collapse(fig.attrs['data-title'] ?? '').trim()
  if (title) out.push(`**Diagram: ${escapeText(title)}**`)
  const sources = descendants(fig).filter(isMermaid)
  for (const s of sources) {
    if (sources.length > 1) out.push(`*${stateName(s.attrs['data-state'] || 'current')}:*`)
    out.push(mermaid(s))
  }
  // The work items chart of a PRD explains its bars with the cards of the work items, which the
  // text has after it: the explanation would only repeat them.
  const text = hasClass(fig, 'work-graph') ? '' : details(fig)
  if (text) out.push(text)
  return out
}

/** The parts as a quote. */
const quote = (parts: string[]): string[] => {
  const text = parts.join('\n\n')
  const lines = text.split('\n').map(l => (l ? `> ${l}` : '>'))
  return text ? [lines.join('\n')] : []
}

/** The parts of a header: the title comes first, then the overline and the facts of the page. */
function titleFirst(parts: string[]): string[] {
  const title = parts.findIndex(p => p.startsWith('# '))
  return title > 0 ? [parts[title]!, ...parts.filter((_, i) => i !== title)] : parts
}

const tabKey = (group: string | undefined, tab: string | undefined): string =>
  `${group ?? ''}\u0000${tab ?? ''}`

function tabLabels(n: MdNode, ctx: Ctx): void {
  for (const b of descendants(n).filter(d => d.attrs['data-tab'] !== undefined))
    ctx.tabs.set(tabKey(n.attrs['data-group'], b.attrs['data-tab']), flat(inlineChildren(b, ctx)))
}

function headingBlock(n: MdNode, ctx: Ctx): string {
  const text = flat(inlineChildren(n, ctx))
  if (!text) return ''
  ctx.level = Number(n.tag.slice(1))
  return `${'#'.repeat(ctx.level)} ${text}`
}

function summary(n: MdNode, ctx: Ctx): string {
  const text = flat(inlineChildren(n, ctx))
  return text && paragraph(`**${text}**`)
}

const inlineBlock = (n: MdNode, ctx: Ctx): string => paragraph(inline(n, ctx))

/** The elements that give one Markdown block, or no block for ''. */
const ONE_BLOCK = new Map<string, (n: MdNode, ctx: Ctx) => string>([
  ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map(h => [h, headingBlock] as const),
  ...['a', 'img', 'iframe', 'video', 'audio', 'svg'].map(t => [t, inlineBlock] as const),
  ['#md', n => textOf(n).trim()],
  ['script', mermaid],
  ['p', (n, ctx) => paragraph(inlineChildren(n, ctx))],
  ['ul', list],
  ['ol', list],
  ['dl', definitions],
  ['pre', codeBlock],
  ['hr', () => '---'],
  ['summary', summary],
])

/** The heading of a tab panel: the label of its tab, one level below the heading before it. */
function panelHeading(n: MdNode, ctx: Ctx): string[] {
  const label = ctx.tabs.get(tabKey(n.attrs['data-group'], n.attrs['data-tab']))
  return label ? [`${'#'.repeat(Math.min(ctx.level + 1, 6))} ${label}`] : []
}

/** What a container does with the blocks of its children. */
function container(n: MdNode, ctx: Ctx): (parts: string[]) => string[] {
  if (n.tag === 'blockquote') return quote
  if (n.tag === 'header') return titleFirst
  if (n.tag !== 'figure' && hasClass(n, 'callout')) return quote
  if (n.tag === 'figure' || !hasClass(n, 'tab-panel')) return parts => parts
  // The level comes from the heading before the panel, not from the headings in it.
  const heading = panelHeading(n, ctx)
  return parts => [...heading, ...parts]
}

/** The blocks of an element that has a form of its own, or undefined for a container. */
function ownForm(n: MdNode, ctx: Ctx): string[] | undefined {
  if (n.tag === 'figure') return hasClass(n, 'uml') ? umlFigure(n) : undefined
  if (n.tag === 'blockquote' || n.tag === 'header') return undefined
  if (hasClass(n, 'tabs')) {
    tabLabels(n, ctx)
    return []
  }
  return undefined
}

/**
 * True for a text element that the CSS shows as a block, such as a `b` on its own line: it keeps
 * its marks.
 */
const isTextBlock = (n: MdNode): boolean =>
  !BLOCK.has(n.tag) &&
  !hasClass(n, 'callout') &&
  !hasClass(n, 'tab-panel') &&
  !elements(n).some(c => !skipped(c) && isBlock(c))

/** The Markdown blocks of one block element. */
function block(n: MdNode, ctx: Ctx): string[] {
  if (n.tag === 'table') return table(n, ctx)
  const one = ONE_BLOCK.get(n.tag)
  if (one) return [one(n, ctx)].filter(Boolean)
  const own = ownForm(n, ctx)
  if (own) return own
  if (isTextBlock(n)) return [inlineBlock(n, ctx)].filter(Boolean)
  const finish = container(n, ctx)
  return finish(blocks(n, ctx))
}

/** The Markdown of the element and all that is in it. */
export function toMarkdown(root: MdNode): string {
  const ctx: Ctx = { level: 1, tabs: new Map() }
  const text = (isBlock(root) ? block(root, ctx) : [paragraph(inline(root, ctx))]).join('\n\n')
  return `${text.trim()}\n`
}
