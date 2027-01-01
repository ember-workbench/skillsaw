// A small, tolerant HTML parser for the checks and the index. It has no dependencies.
// It is not a browser parser: it builds a tree that is good for `findAll`, `text` and attributes.

const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
])
const RAW_CLOSE = new Map([
  ['script', /<\/script(?=[\t\n\f\r />])/gi],
  ['style', /<\/style(?=[\t\n\f\r />])/gi],
])
const ENTITIES = new Map(
  Object.entries({
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    middot: '·',
    hellip: '…',
    mdash: '—',
    ndash: '–',
    times: '×',
    rarr: '→',
    larr: '←',
    para: '¶',
    copy: '©',
  }),
)

/** The character of a numeric reference such as `#39` or `#x27`, or undefined when there is none. */
function numericEntity(body: string): string | undefined {
  const code = /^#x/i.test(body) ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : undefined
}

/** Changes character references (`&amp;`, `&#39;`, `&#x27;`) to their characters. */
export function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (all, body: string) =>
      (body.startsWith('#') ? numericEntity(body) : ENTITIES.get(body.toLowerCase())) ?? all,
  )
}

/** Makes text safe to put into HTML content or an attribute value. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * A fold of the house style (`details.more` of base.css): a "Show …" control, then the body.
 * It is closed, unless `open` is true for a part that the reader must see.
 */
export const fold = (label: string, body: string, open = false): string =>
  `<details class="more"${open ? ' open' : ''}><summary>${escapeHtml(label)}</summary><div class="more-body">${body}</div></details>`

export class Node {
  children: (Node | string)[] = []
  constructor(
    readonly tag: string,
    readonly attrs: Record<string, string> = {},
    readonly parent: Node | null = null,
  ) {}

  /** The text of the element and of all elements in it. */
  text(): string {
    return this.children.map(c => (typeof c === 'string' ? c : c.text())).join('')
  }

  classes(): Set<string> {
    return new Set((this.attrs.class ?? '').split(/\s+/).filter(Boolean))
  }

  /** All elements below this one, in document order, that have the tag and the class. */
  findAll(tag?: string, cls?: string): Node[] {
    const found: Node[] = []
    for (const c of this.children) {
      if (typeof c === 'string') continue
      if ((tag === undefined || c.tag === tag) && (cls === undefined || c.classes().has(cls)))
        found.push(c)
      found.push(...c.findAll(tag, cls))
    }
    return found
  }

  byId(id: string): Node | undefined {
    return this.findAll().find(n => n.attrs.id === id)
  }

  /** The child elements, without the text between them. */
  elements(): Node[] {
    return this.children.filter((c): c is Node => typeof c !== 'string')
  }
}

const ATTR = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

function readAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const m of source.matchAll(ATTR)) {
    attrs[m[1]!.toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '')
  }
  return attrs
}

/** The position in the text and the open element, while the parser runs. */
interface Cursor {
  text: string
  i: number
  cur: Node
}

const pushText = (c: Cursor, s: string) => {
  if (s) c.cur.children.push(decodeEntities(s))
}

/** Skips a comment, a doctype or a processing instruction that starts at `lt`. */
function skipMarkup(c: Cursor, lt: number): boolean {
  const { text } = c
  if (text.startsWith('<!--', lt)) {
    const end = text.indexOf('-->', lt + 4)
    c.i = end === -1 ? text.length : end + 3
    return true
  }
  if (text[lt + 1] !== '!' && text[lt + 1] !== '?') return false
  const end = text.indexOf('>', lt)
  c.i = end === -1 ? text.length : end + 1
  return true
}

/** Reads a closing tag at `lt`. The open element moves up to the parent of the element that it closes. */
function readClose(c: Cursor, lt: number): boolean {
  const close = /^<\/([a-zA-Z][^\s>/]*)\s*>/.exec(c.text.slice(lt, lt + 80))
  if (!close) return false
  const tag = close[1]!.toLowerCase()
  let n: Node | null = c.cur
  while (n && n.tag !== tag) n = n.parent
  if (n?.parent) c.cur = n.parent
  c.i = lt + close[0].length
  return true
}

const OPEN_NAME = /<([a-zA-Z][^\s<>/"']*)/y

function openEnd(text: string, from: number): number {
  for (let i = from; i < text.length; i++) {
    const char = text[i]
    if (char === '>') return i
    if (char === '<') break
    if (char === '"' || char === "'") {
      i = text.indexOf(char, i + 1)
      if (i === -1) break
    }
  }
  return -1
}

/** Reads an opening tag at `lt`. A text `<` that starts no tag becomes text. */
function readOpen(c: Cursor, lt: number): void {
  const { text } = c
  OPEN_NAME.lastIndex = lt
  const name = OPEN_NAME.exec(text)?.[1]
  const from = OPEN_NAME.lastIndex
  const end = name ? openEnd(text, from) : -1
  if (!name || end === -1) {
    pushText(c, '<')
    c.i = lt + 1
    return
  }
  const tag = name.toLowerCase()
  const attrs = text.slice(from, end)
  const node = new Node(tag, readAttrs(attrs.replace(/\/\s*$/, '')), c.cur)
  c.cur.children.push(node)
  c.i = end + 1
  const close = RAW_CLOSE.get(tag)
  if (close) readRawBody(c, node, close)
  else if (!VOID.has(tag) && !/\/\s*$/.test(attrs)) c.cur = node
}

/** Reads the body of a raw text element, such as `script`, up to its closing tag. */
function readRawBody(c: Cursor, node: Node, close: RegExp): void {
  const { text, i } = c
  // A search from `i`: a lower-case copy of a page with a large inline script is slow.
  close.lastIndex = i
  const end = close.exec(text)?.index ?? -1
  const stop = end === -1 ? text.length : end
  if (stop > i) node.children.push(text.slice(i, stop))
  const gt = text.indexOf('>', stop)
  c.i = end === -1 || gt === -1 ? text.length : gt + 1
}

/** Parses HTML text into a tree. The root has the tag `#root`. */
export function parse(text: string): Node {
  const root = new Node('#root')
  const c: Cursor = { text, i: 0, cur: root }
  while (c.i < text.length) {
    const lt = text.indexOf('<', c.i)
    if (lt === -1) {
      pushText(c, text.slice(c.i))
      break
    }
    pushText(c, text.slice(c.i, lt))
    if (!skipMarkup(c, lt) && !readClose(c, lt)) readOpen(c, lt)
  }
  return root
}

const CHIP = /(^|\s)(work-id|req-id|future-id|decision-id|pts)(\s|$)/

/**
 * The title in the h3 of a card: its text with no id chip, no status pill (`[data-status]`) and
 * no points (`.pts`), with the spaces made one.
 */
export function cardTitle(h: Node | undefined): string {
  const keep = (c: Node | string): string =>
    typeof c === 'string'
      ? c
      : CHIP.test(c.attrs.class ?? '') || 'data-status' in c.attrs
        ? ' '
        : c.children.map(keep).join('')
  return (h?.children.map(keep).join('') ?? '').split(/\s+/).filter(Boolean).join(' ')
}
