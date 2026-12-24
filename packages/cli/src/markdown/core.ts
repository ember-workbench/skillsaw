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

function skipped(n: MdNode): boolean {
  if (SKIP.has(n.tag) || n.attrs['data-md'] === 'skip' || n.attrs['aria-hidden'] === 'true')
    return true
  // A hidden element is not relevant now, for example the message of a filter with no match.
  // A tab panel is the exception: only the tabs hide it.
  if (n.attrs.hidden !== undefined && !hasClass(n, 'tab-panel')) return true
  if (n.tag === 'script') return !isMermaid(n)
  if (n.tag === 'nav' && hasClass(n, 'toc')) return true
  // A form control and its label are for the reader of the page, not for the text.
  if (n.tag === 'label') return descendants(n).some(d => FORM_CONTROL.has(d.tag))
  // A button is a control, unless it holds a picture, for example a screenshot to zoom.
  if (n.tag === 'button') return !descendants(n).some(d => d.tag === 'img')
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
  if (!text || text.endsWith(':') || !/[\p{L}\p{N}+\-−~·]/u.test(text)) return ''
  const shown = /\p{L}/u.test(text) ? `[${escapeText(text)}]` : escapeText(text)
  return n.tag === '#before' ? `${shown} ` : ` ${shown}`
}

function image(n: MdNode): string {
  const alt = collapse(n.attrs.alt ?? '')
    .trim()
    .replace(/[[\]]/g, '\\$&')
  const src = n.attrs.src ?? ''
  if (!src) return alt ? `[Image: ${alt}]` : ''
  // An inline copy has its pictures in data URLs: they are large and an LLM cannot read them.
  if (src.startsWith('data:')) return `[Image: ${alt || 'no description'}]`
  return `![${alt}](${target(src)})`
}

function media(n: MdNode, name: string): string {
  const src = n.attrs.src || elements(n).find(c => c.tag === 'source')?.attrs.src || ''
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

function link(n: MdNode, ctx: Ctx): string {
  const href = (n.attrs.href ?? '').trim()
  const dead = !href || /^javascript:/i.test(href)
  // The `::after` of a link is an icon or a hint for the pointer, such as "Open ↗". A link with
  // no target keeps it: there it tells the state, such as "Not made yet".
  const text = n.children
    .filter(c => dead || typeof c === 'string' || !PSEUDO.has(c.tag))
    .map(c => inline(c, ctx))
    .join(BOX_DISPLAY.test(n.attrs['#display'] ?? '') ? ' ' : '')
    .trim()
  if (dead) return text
  if (!text) return `<${href}>`
  if (text === escapeText(href)) return `<${href}>`
  return `[${text}](${target(href)})`
}

function inlineChildren(n: MdNode, ctx: Ctx): string {
  const gap = BOX_DISPLAY.test(n.attrs['#display'] ?? '') ? ' ' : ''
  return n.children.map(c => inline(c, ctx)).join(gap)
}

/** The Markdown of an element in running text. */
function inline(n: MdNode | string, ctx: Ctx): string {
  if (typeof n === 'string') return escapeText(collapse(n))
  if (skipped(n)) return ''
  const text = inlineBody(n, ctx)
  // A badge, such as the id of a requirement, has a margin and no space next to it in the HTML.
  const space = n.attrs['#space'] ?? ''
  const before = space === 'before' || space === 'both' ? ' ' : ''
  const after = space === 'after' || space === 'both' ? ' ' : ''
  return text ? before + text + after : text
}

function inlineBody(n: MdNode, ctx: Ctx): string {
  switch (n.tag) {
    case '#before':
    case '#after':
      return pseudo(n)
    case '#md':
      return textOf(n)
    case 'br':
      return BR
    case 'wbr':
      return ''
    case 'img':
      return image(n)
    case 'iframe':
      return media(n, 'Embedded page')
    case 'video':
      return media(n, 'Video')
    case 'audio':
      return media(n, 'Audio')
    case 'svg':
      return svgText(n)
    case 'code':
    case 'kbd':
    case 'samp':
      return codeSpan(textOf(n))
    case 'strong':
    case 'b':
      return wrap('**', inlineChildren(n, ctx))
    case 'em':
    case 'i':
    case 'cite':
      return wrap('*', inlineChildren(n, ctx))
    case 'del':
    case 's':
      return wrap('~~', inlineChildren(n, ctx))
    case 'a':
      return link(n, ctx)
  }
  return inlineChildren(n, ctx)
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

/** The Markdown blocks of the children of an element. Text between blocks becomes a paragraph. */
function blocks(n: MdNode, ctx: Ctx): string[] {
  const out: string[] = []
  const gap = BOX_DISPLAY.test(n.attrs['#display'] ?? '') ? ' ' : ''
  let run = ''
  const flush = () => {
    const p = paragraph(run)
    if (p) out.push(p)
    run = ''
  }
  for (const c of n.children) {
    if (typeof c !== 'string' && !skipped(c) && isBlock(c) && !(gap && PHRASING.has(c.tag))) {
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

/** A description list: one item for each description, with its term in bold. */
function definitions(n: MdNode, ctx: Ctx): string {
  const items: string[] = []
  let term = ''
  let open = false
  const visit = (parent: MdNode) => {
    for (const c of elements(parent)) {
      if (skipped(c)) continue
      if (c.tag === 'div') visit(c)
      else if (c.tag === 'dt') {
        if (open) items.push(item('- ', [`**${term}**`]))
        term = flat(inlineChildren(c, ctx)).replace(/:$/, '')
        open = !!term
      } else if (c.tag === 'dd') {
        const body = blocks(c, ctx)
        const head = term ? `**${term}:**` : ''
        const parts =
          head && body[0] && OWN_LINE.test(body[0])
            ? [head, ...body]
            : [[head, body[0] ?? ''].filter(Boolean).join(' '), ...body.slice(1)]
        if (parts[0]) items.push(item('- ', parts))
        open = false
      }
    }
  }
  visit(n)
  if (open) items.push(item('- ', [`**${term}**`]))
  return items.join('\n')
}

/** The text of a table cell: one line, with `<br>` between its parts. */
function cell(n: MdNode, ctx: Ctx): string {
  return blocks(n, ctx)
    .join('\n')
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean)
    .join('<br>')
    .replace(/\|/g, '\\|')
}

/** The rows of a table, not of a table in a table. */
function tableRows(n: MdNode): { row: MdNode; head: boolean }[] {
  const rows: { row: MdNode; head: boolean }[] = []
  const visit = (parent: MdNode, head: boolean) => {
    for (const c of elements(parent)) {
      if (c.tag === 'tr') rows.push({ row: c, head })
      else if (c.tag === 'thead') visit(c, true)
      else if (c.tag === 'tbody' || c.tag === 'tfoot') visit(c, false)
    }
  }
  visit(n, false)
  return rows
}

function table(n: MdNode, ctx: Ctx): string[] {
  const rows = tableRows(n).map(({ row, head }) => {
    const cells: string[] = []
    for (const c of elements(row).filter(c => c.tag === 'td' || c.tag === 'th')) {
      cells.push(cell(c, ctx))
      const span = Number.parseInt(c.attrs.colspan ?? '1', 10)
      for (let i = 1; i < span && i < 50; i++) cells.push('')
    }
    return { cells, head: head || elements(row).every(c => c.tag === 'th') }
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

/** The text of a `pre`, with a mark on each line that is in an `ins` (+) or a `del` (-). */
function preText(n: MdNode): { text: string; diff: boolean } {
  const ADD = '\u0001'
  const DEL = '\u0002'
  let diff = false
  const walk = (c: MdNode | string): string => {
    if (typeof c === 'string') return c
    if (PSEUDO.has(c.tag) || skipped(c)) return ''
    if (c.tag === 'br') return '\n'
    let text = c.children.map(walk).join('')
    if (c.tag === 'ins' || c.tag === 'del') {
      diff = true
      const mark = c.tag === 'ins' ? ADD : DEL
      text = text
        .split('\n')
        .map(l => (l ? mark + l : l))
        .join('\n')
    }
    // A line of an excerpt can be a block `span` with no newline in the HTML.
    if (BLOCK_DISPLAY.test(c.attrs['#display'] ?? '') && !text.endsWith('\n')) text += '\n'
    return text
  }
  const raw = n.children.map(walk).join('').replace(/^\n/, '').replace(/\s+$/, '')
  if (!diff) return { text: raw, diff }
  const lines = raw.split('\n').map(line => {
    const mark = line.includes(ADD) ? '+' : line.includes(DEL) ? '-' : ' '
    return mark + line.replace(/[\u0001\u0002]/g, '')
  })
  return { text: lines.join('\n'), diff }
}

function codeBlock(n: MdNode): string {
  const code = elements(n).find(c => c.tag === 'code')
  const lang = /(?:^|\s)lang(?:uage)?-(\S+)/.exec(
    `${code?.attrs.class ?? ''} ${n.attrs.class ?? ''}`,
  )?.[1]
  const { text, diff } = preText(n)
  return text.trim() ? fence(diff ? 'diff' : (lang ?? ''), text) : ''
}

const stateName = (state: string): string => state.charAt(0).toUpperCase() + state.slice(1)

/** The text of a value of `uml-details`: a string, or a list of strings. */
function words(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (Array.isArray(value)) return value.filter(v => typeof v === 'string').join(', ')
  return ''
}

/** The explanation of each element of a diagram, from its `uml-details`. */
function details(fig: MdNode): string {
  const script = descendants(fig).find(d => d.tag === 'script' && hasClass(d, 'uml-details'))
  if (!script) return ''
  let value: unknown
  try {
    value = JSON.parse(textOf(script))
  } catch {
    return ''
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return ''
  const items = Object.entries(value as Record<string, unknown>).map(([key, raw]) => {
    const d = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
    const title = words(d.title)
    const name =
      title && title !== key ? `**${escapeText(title)}** (\`${key}\`)` : `**${escapeText(key)}**`
    const summary = words(d.summary)
    const body = words(d.body)
      .split(/\n{2,}/)
      .map(p => paragraph(escapeText(p).replace(/\n/g, BR)))
      .filter(Boolean)
    const facts = [
      ['Why', words(d.why)],
      ['Requirements', words(d.reqs)],
      ['Paths', words(d.paths)],
    ]
      .filter(([, v]) => v)
      .map(
        ([k, v]) =>
          `${k}: ${k === 'Paths' ? v!.split(', ').map(codeSpan).join(', ') : escapeText(v!)}`,
      )
    return item('- ', [summary ? `${name}: ${escapeText(summary)}` : name, ...body, ...facts])
  })
  return items.length ? `Elements of the diagram:\n\n${items.join('\n')}` : ''
}

/** A diagram of a PRD or an ADR: its title, the Mermaid source of each state, and its elements. */
function umlFigure(fig: MdNode): string[] {
  const out: string[] = []
  const title = collapse(fig.attrs['data-title'] ?? '').trim()
  if (title) out.push(`**Diagram: ${escapeText(title)}**`)
  const sources = descendants(fig).filter(isMermaid)
  for (const s of sources) {
    const state = s.attrs['data-state'] || 'current'
    if (sources.length > 1) out.push(`*${stateName(state)}:*`)
    out.push(fence('mermaid', dedent(textOf(s))))
  }
  // The work items chart of a PRD explains its bars with the cards of the work items, which the
  // text has after it: the explanation would only repeat them.
  const text = hasClass(fig, 'work-graph') ? '' : details(fig)
  if (text) out.push(text)
  return out
}

function figure(n: MdNode, ctx: Ctx): string[] {
  if (hasClass(n, 'uml')) return umlFigure(n)
  return blocks(n, ctx)
}

const quote = (parts: string[]): string[] => {
  const text = parts.join('\n\n')
  return text
    ? [
        text
          .split('\n')
          .map(l => (l ? `> ${l}` : '>'))
          .join('\n'),
      ]
    : []
}

function tabLabels(n: MdNode, ctx: Ctx): void {
  const group = n.attrs['data-group'] ?? ''
  for (const b of descendants(n).filter(d => d.attrs['data-tab'] !== undefined))
    ctx.tabs.set(`${group}\u0000${b.attrs['data-tab']}`, flat(inlineChildren(b, ctx)))
}

/** The Markdown blocks of one block element. */
function block(n: MdNode, ctx: Ctx): string[] {
  const heading = /^h([1-6])$/.exec(n.tag)
  if (heading) {
    const text = flat(inlineChildren(n, ctx))
    if (!text) return []
    ctx.level = Number(heading[1])
    return [`${'#'.repeat(ctx.level)} ${text}`]
  }
  switch (n.tag) {
    case '#md':
      return [textOf(n).trim()].filter(Boolean)
    case 'script':
      return [fence('mermaid', dedent(textOf(n)))]
    case 'p':
      return [paragraph(inlineChildren(n, ctx))].filter(Boolean)
    case 'ul':
    case 'ol':
      return [list(n, ctx)].filter(Boolean)
    case 'dl':
      return [definitions(n, ctx)].filter(Boolean)
    case 'table':
      return table(n, ctx)
    case 'pre':
      return [codeBlock(n)].filter(Boolean)
    case 'hr':
      return ['---']
    case 'blockquote':
      return quote(blocks(n, ctx))
    case 'figure':
      return figure(n, ctx)
    case 'summary': {
      const text = flat(inlineChildren(n, ctx))
      return text ? [paragraph(`**${text}**`)] : []
    }
    case 'header': {
      // The title comes first, then the overline and the facts of the page.
      const parts = blocks(n, ctx)
      const title = parts.findIndex(p => p.startsWith('# '))
      return title > 0 ? [parts[title]!, ...parts.filter((_, i) => i !== title)] : parts
    }
    case 'a':
    case 'img':
    case 'iframe':
    case 'video':
    case 'audio':
    case 'svg':
      return [paragraph(inline(n, ctx))].filter(Boolean)
  }
  if (hasClass(n, 'tabs')) {
    tabLabels(n, ctx)
    return []
  }
  if (hasClass(n, 'callout')) return quote(blocks(n, ctx))
  if (hasClass(n, 'tab-panel')) {
    const label = ctx.tabs.get(`${n.attrs['data-group'] ?? ''}\u0000${n.attrs['data-tab'] ?? ''}`)
    // The level comes from the heading before the panel, not from the headings in it.
    const level = Math.min(ctx.level + 1, 6)
    const body = blocks(n, ctx)
    return label ? [`${'#'.repeat(level)} ${label}`, ...body] : body
  }
  // A text element that the CSS shows as a block, such as a `b` on its own line, keeps its marks.
  if (!BLOCK.has(n.tag) && !elements(n).some(c => !skipped(c) && isBlock(c)))
    return [paragraph(inline(n, ctx))].filter(Boolean)
  return blocks(n, ctx)
}

/** The Markdown of the element and all that is in it. */
export function toMarkdown(root: MdNode): string {
  const ctx: Ctx = { level: 1, tabs: new Map() }
  const text = (isBlock(root) ? block(root, ctx) : [paragraph(inline(root, ctx))]).join('\n\n')
  return `${text.trim()}\n`
}
