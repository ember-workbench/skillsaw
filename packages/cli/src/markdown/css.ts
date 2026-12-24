// The CSS of a built page, read in Node, for `skillsaw markdown`. base.js reads three things from
// the live page with getComputedStyle: the text of each `::before` and `::after`, the display of
// each element, and the side margins of an inline element. This file gets the same three things
// from the `<style>` of the page, so the command writes the text of the Markdown view of the page.
//
// It is not a CSS engine. It reads only the rules that set `content`, `display`, a side margin,
// `float` or `position`. It applies the `@media` rules of a screen 1280 pixels wide in light mode.
// A selector that needs a pointer, a focus or `:has()` does not apply. The cascade uses the
// importance, then the specificity, then the order in the page.
import type { Node } from '../core/html'
import type { MdNode } from './core'

// ---------- text ----------

/** Removes the escapes of a CSS identifier or string: `\2197 ` is "↗", `\"` is `"`. */
function unescapeCss(text: string): string {
  return text.replace(
    /\\([0-9a-fA-F]{1,6})[ \t\n\r\f]?|\\([\s\S])/g,
    (_, hex?: string, ch?: string) => {
      if (hex === undefined) return ch === '\n' ? '' : ch!
      const code = Number.parseInt(hex, 16)
      const surrogate = code >= 0xd800 && code <= 0xdfff
      return code === 0 || code > 0x10ffff || surrogate ? '�' : String.fromCodePoint(code)
    },
  )
}

/** Splits the text at each `sep` that is not in quotes, brackets or parentheses. */
function splitTop(text: string, sep: RegExp): string[] {
  const out: string[] = []
  let depth = 0
  let quote = ''
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
    } else if (ch === '\\') i++
    else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    else if (depth === 0 && sep.test(ch)) {
      out.push(text.slice(start, i))
      start = i + 1
    }
  }
  out.push(text.slice(start))
  return out
}

// ---------- selectors ----------

interface Attr {
  name: string
  op: string
  value: string
  fold: boolean
}

interface Pseudo {
  name: string
  /** a and b of an+b, for the nth- pseudo-classes. */
  nth?: [number, number]
  list?: Selector[]
}

interface Compound {
  tag: string
  ids: string[]
  classes: string[]
  attrs: Attr[]
  pseudos: Pseudo[]
}

type PseudoElement = '' | 'before' | 'after'

/** A complex selector: its compounds from left to right, and the combinator after each but the last. */
export interface Selector {
  parts: Compound[]
  joins: string[]
  element: PseudoElement
  /** The specificity as one number: ids, then classes, then tags, two digits each. */
  spec: number
}

const IDENT =
  /^(?:--|-?(?:[_a-zA-Z -￿]|\\(?:[0-9a-fA-F]{1,6}[ \t\n\r\f]?|[\s\S])))(?:[-\w -￿]|\\(?:[0-9a-fA-F]{1,6}[ \t\n\r\f]?|[\s\S]))*/

/** Pseudo-classes that a page at rest does not have: no pointer, no focus, no target. */
const NEVER = new Set(
  'active autofill focus focus-visible focus-within fullscreen hover invalid modal paused placeholder-shown playing popover-open scope target target-within user-invalid user-valid valid visited'.split(
    ' ',
  ),
)
const PLAIN = new Set(
  'any-link checked defined disabled empty enabled first-child first-of-type last-child last-of-type link only-child only-of-type open root'.split(
    ' ',
  ),
)
const NTH = new Set(['nth-child', 'nth-last-child', 'nth-of-type', 'nth-last-of-type'])
const LISTS = new Set(['not', 'is', 'where', 'matches', 'any', '-webkit-any'])

class Reader {
  i = 0
  constructor(readonly s: string) {}

  get ch(): string {
    return this.s[this.i] ?? ''
  }

  ident(): string | undefined {
    const m = IDENT.exec(this.s.slice(this.i))
    if (!m) return undefined
    this.i += m[0].length
    return unescapeCss(m[0])
  }

  space(): boolean {
    const start = this.i
    while (/\s/.test(this.ch)) this.i++
    return this.i > start
  }

  /** The text up to the bracket that closes the open bracket before the cursor. */
  group(close: string): string | undefined {
    const open = close === ')' ? '(' : '['
    let depth = 1
    let quote = ''
    const start = this.i
    for (; this.i < this.s.length; this.i++) {
      const c = this.s[this.i]!
      if (quote) {
        if (c === '\\') this.i++
        else if (c === quote) quote = ''
      } else if (c === '\\') this.i++
      else if (c === '"' || c === "'") quote = c
      else if (c === open) depth++
      else if (c === close && --depth === 0) {
        this.i++
        return this.s.slice(start, this.i - 1)
      }
    }
    return undefined
  }
}

function attribute(body: string): Attr | undefined {
  const m =
    /^\s*([^\s~|^$*=!]+)\s*(?:([~|^$*]?=)\s*("(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|[^\s"']+)\s*([iIsS])?)?\s*$/.exec(
      body,
    )
  if (!m || m[1]!.includes('|')) return undefined
  const raw = m[3] ?? ''
  const value = /^["']/.test(raw) ? raw.slice(1, -1) : raw
  return {
    name: m[1]!.toLowerCase(),
    op: m[2] ?? '',
    value: unescapeCss(value),
    fold: m[4]?.toLowerCase() === 'i',
  }
}

/** a and b of `an+b`, `odd` or `even`. */
function nth(arg: string): [number, number] | undefined {
  const text = arg.replace(/\s+/g, '').toLowerCase()
  if (text === 'odd') return [2, 1]
  if (text === 'even') return [2, 0]
  if (/^[+-]?\d+$/.test(text)) return [0, Number(text)]
  const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(text)
  if (!m) return undefined
  const a = m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : Number(m[1])
  return [a, m[2] ? Number(m[2]) : 0]
}

function pseudoClass(name: string, arg: string): Pseudo | undefined {
  if (NEVER.has(name)) return { name: 'never' }
  if (PLAIN.has(name)) return arg ? undefined : { name }
  if (NTH.has(name)) {
    const ab = nth(arg)
    return ab ? { name, nth: ab } : undefined
  }
  if (!LISTS.has(name)) return undefined
  const list = splitTop(arg, /,/).map(parseSelector)
  // A selector in :not() that this file cannot read could match: the rule does not apply.
  if (name === 'not' && list.some(s => !s)) return undefined
  const read = list.filter((s): s is Selector => !!s && !s.element)
  return { name: name === 'not' || name === 'where' ? name : 'is', list: read }
}

/** Reads one compound selector, such as `a.walkthrough[href=""]::after`. */
function compound(r: Reader): { c: Compound; element: PseudoElement } | undefined {
  const c: Compound = { tag: '', ids: [], classes: [], attrs: [], pseudos: [] }
  let element: PseudoElement = ''
  const start = r.i
  if (r.ch === '*') r.i++
  else c.tag = r.ident()?.toLowerCase() ?? ''
  for (;;) {
    const ch = r.ch
    if (ch === '.' || ch === '#') {
      r.i++
      const name = r.ident()
      if (!name) return undefined
      ;(ch === '.' ? c.classes : c.ids).push(name)
    } else if (ch === '[') {
      r.i++
      const body = r.group(']')
      const a = body === undefined ? undefined : attribute(body)
      if (!a) return undefined
      c.attrs.push(a)
    } else if (ch === ':') {
      const double = r.s[r.i + 1] === ':'
      r.i += double ? 2 : 1
      const name = r.ident()?.toLowerCase()
      if (!name || element) return undefined
      let arg = ''
      if (r.ch === '(') {
        r.i++
        const g = r.group(')')
        if (g === undefined) return undefined
        arg = g.trim()
      }
      if (name === 'before' || name === 'after') {
        if (arg) return undefined
        element = name
      } else {
        const p = double ? undefined : pseudoClass(name, arg)
        if (!p) return undefined
        c.pseudos.push(p)
      }
    } else break
  }
  return r.i > start ? { c, element } : undefined
}

function specificity(parts: Compound[]): number {
  let spec = 0
  for (const p of parts) {
    spec += p.ids.length * 10000 + (p.classes.length + p.attrs.length) * 100 + (p.tag ? 1 : 0)
    for (const ps of p.pseudos) {
      if (ps.name === 'where') continue
      spec += ps.list ? Math.max(0, ...ps.list.map(s => s.spec)) : 100
    }
  }
  return spec
}

/** Reads a complex selector. Undefined: this file cannot match it. */
export function parseSelector(text: string): Selector | undefined {
  const r = new Reader(text.trim())
  if (!r.s) return undefined
  const parts: Compound[] = []
  const joins: string[] = []
  let element: PseudoElement = ''
  for (;;) {
    const read = compound(r)
    if (!read) return undefined
    parts.push(read.c)
    element = read.element
    const spaced = r.space()
    if (r.i >= r.s.length) break
    if (element) return undefined
    let join = ' '
    if ('>+~'.includes(r.ch)) {
      join = r.ch
      r.i++
      r.space()
    } else if (!spaced) return undefined
    joins.push(join)
  }
  return { parts, joins, element, spec: specificity(parts) + (element ? 1 : 0) }
}

// ---------- matching ----------

const FORM = new Set(['button', 'input', 'select', 'textarea', 'option', 'optgroup', 'fieldset'])

const parentOf = (n: Node): Node | undefined =>
  n.parent && n.parent.tag !== '#root' ? n.parent : undefined

const siblings = (n: Node): Node[] => (n.parent ? n.parent.elements() : [n])

function nthOk([a, b]: [number, number], index: number): boolean {
  if (a === 0) return index === b
  const k = (index - b) / a
  return Number.isInteger(k) && k >= 0
}

function attrOk(n: Node, a: Attr): boolean {
  const raw = n.attrs[a.name]
  if (raw === undefined) return false
  const have = a.fold ? raw.toLowerCase() : raw
  const want = a.fold ? a.value.toLowerCase() : a.value
  switch (a.op) {
    case '':
      return true
    case '=':
      return have === want
    case '~=':
      return have.split(/\s+/).includes(want)
    case '|=':
      return have === want || have.startsWith(`${want}-`)
    case '^=':
      return !!want && have.startsWith(want)
    case '$=':
      return !!want && have.endsWith(want)
    default:
      return !!want && have.includes(want)
  }
}

function pseudoOk(n: Node, p: Pseudo): boolean {
  const all = siblings(n)
  const same = () => all.filter(s => s.tag === n.tag)
  switch (p.name) {
    case 'never':
      return false
    case 'first-child':
      return all[0] === n
    case 'last-child':
      return all.at(-1) === n
    case 'only-child':
      return all.length === 1
    case 'first-of-type':
      return same()[0] === n
    case 'last-of-type':
      return same().at(-1) === n
    case 'only-of-type':
      return same().length === 1
    case 'nth-child':
      return nthOk(p.nth!, all.indexOf(n) + 1)
    case 'nth-last-child':
      return nthOk(p.nth!, all.length - all.indexOf(n))
    case 'nth-of-type':
      return nthOk(p.nth!, same().indexOf(n) + 1)
    case 'nth-last-of-type': {
      const s = same()
      return nthOk(p.nth!, s.length - s.indexOf(n))
    }
    case 'root':
      return n.tag === 'html'
    case 'empty':
      return n.children.every(c => c === '')
    case 'link':
    case 'any-link':
      return (n.tag === 'a' || n.tag === 'area') && n.attrs.href !== undefined
    case 'checked':
      return n.attrs.checked !== undefined || (n.tag === 'option' && n.attrs.selected !== undefined)
    case 'disabled':
      return FORM.has(n.tag) && n.attrs.disabled !== undefined
    case 'enabled':
      return FORM.has(n.tag) && n.attrs.disabled === undefined
    case 'open':
      return (n.tag === 'details' || n.tag === 'dialog') && n.attrs.open !== undefined
    case 'defined':
      return true
    case 'not':
      return !p.list!.some(s => matches(n, s))
    default:
      return p.list!.some(s => matches(n, s))
  }
}

const classCache = new WeakMap<Node, Set<string>>()
function classesOf(n: Node): Set<string> {
  let set = classCache.get(n)
  if (!set) classCache.set(n, (set = n.classes()))
  return set
}

function compoundOk(n: Node, c: Compound): boolean {
  if (c.tag && c.tag !== n.tag) return false
  if (c.ids.some(id => n.attrs.id !== id)) return false
  if (c.classes.length && c.classes.some(x => !classesOf(n).has(x))) return false
  return c.attrs.every(a => attrOk(n, a)) && c.pseudos.every(p => pseudoOk(n, p))
}

/** True when the element matches the selector, from its compound `i` to the left. */
export function matches(n: Node, s: Selector, i = s.parts.length - 1): boolean {
  if (!compoundOk(n, s.parts[i]!)) return false
  if (i === 0) return true
  const join = s.joins[i - 1]
  if (join === '>') {
    const p = parentOf(n)
    return !!p && matches(p, s, i - 1)
  }
  if (join === ' ') {
    for (let p = parentOf(n); p; p = parentOf(p)) if (matches(p, s, i - 1)) return true
    return false
  }
  const all = siblings(n)
  const at = all.indexOf(n)
  if (join === '+') return at > 0 && matches(all[at - 1]!, s, i - 1)
  for (let k = at - 1; k >= 0; k--) if (matches(all[k]!, s, i - 1)) return true
  return false
}

// ---------- rules ----------

type Prop = 'display' | 'marginLeft' | 'marginRight' | 'float' | 'position' | 'content'

interface Decl {
  value: string
  important: boolean
}

interface Rule {
  sel: Selector
  order: number
  decls: Partial<Record<Prop, Decl>>
}

/** The rules of a page that matter for its text, by their pseudo-element. */
export interface Sheet {
  element: Rule[]
  before: Rule[]
  after: Rule[]
  /** The custom properties of `:root`, for a margin such as `var(--space-2)`. */
  vars: Map<string, string>
}

/** The screen that the media queries test: the size of the window of the browser test. */
const SCREEN = { width: 1280, height: 900 }

const FEATURES: Record<string, (value: string) => boolean> = {
  'prefers-color-scheme': v => v === 'light',
  'prefers-reduced-motion': v => v === 'no-preference',
  'prefers-contrast': v => v === 'no-preference',
  'forced-colors': v => v === 'none',
  hover: v => v === 'hover',
  'any-hover': v => v === 'hover',
  pointer: v => v === 'fine',
  'any-pointer': v => v === 'fine',
  orientation: v => v === 'landscape',
}

/** A length in a media query, in pixels. */
const px = (v: string): number => Number.parseFloat(v) * (/em$/.test(v) ? 16 : 1)

function featureOk(text: string): boolean {
  const range = /^(width|height)\s*(<=|>=|<|>|=)\s*([\d.]+(?:px|r?em)?)$/.exec(text)
  if (range) {
    const have = SCREEN[range[1] as 'width' | 'height']
    const want = px(range[3]!)
    return {
      '<=': have <= want,
      '>=': have >= want,
      '<': have < want,
      '>': have > want,
      '=': have === want,
    }[range[2]!]!
  }
  const m = /^([\w-]+)\s*(?::\s*(.+))?$/.exec(text)
  if (!m) return false
  const [, name, value = ''] = m
  const size = /^(min|max)-(width|height)$/.exec(name!)
  if (size) {
    const have = SCREEN[size[2] as 'width' | 'height']
    return size[1] === 'min' ? have >= px(value) : have <= px(value)
  }
  const test = FEATURES[name!]
  return test ? test(value.trim()) : false
}

/** True when the media query matches the screen of SCREEN. */
function mediaOk(query: string): boolean {
  return splitTop(query, /,/).some(part => {
    let text = part.trim().toLowerCase()
    const negate = text.startsWith('not ')
    if (negate) text = text.slice(4)
    text = text.replace(/^only\s+/, '')
    const ok = text.split(/\s+and\s+/).every(term => {
      const t = term.trim()
      if (t.startsWith('(')) return featureOk(t.slice(1, t.lastIndexOf(')')).trim())
      return t === 'all' || t === 'screen'
    })
    return negate ? !ok : ok
  })
}

/** Calls `onRule` for each style rule of the CSS, inside the at-rules that apply. */
function walk(css: string, onRule: (prelude: string, body: string) => void): void {
  let i = 0
  while (i < css.length) {
    let open = -1
    let quote = ''
    for (let k = i; k < css.length; k++) {
      const ch = css[k]!
      if (quote) {
        if (ch === '\\') k++
        else if (ch === quote) quote = ''
      } else if (ch === '"' || ch === "'") quote = ch
      else if (ch === '{' || ch === ';') {
        open = k
        break
      }
    }
    if (open === -1) return
    const prelude = css.slice(i, open).trim()
    if (css[open] === ';') {
      i = open + 1
      continue
    }
    let depth = 0
    let close = css.length
    quote = ''
    for (let k = open; k < css.length; k++) {
      const ch = css[k]!
      if (quote) {
        if (ch === '\\') k++
        else if (ch === quote) quote = ''
      } else if (ch === '"' || ch === "'") quote = ch
      else if (ch === '{') depth++
      else if (ch === '}' && --depth === 0) {
        close = k
        break
      }
    }
    const body = css.slice(open + 1, close)
    const at = /^@([\w-]+)\s*([\s\S]*)$/.exec(prelude)
    if (!at) onRule(prelude, body)
    else {
      const name = at[1]!.toLowerCase()
      if ((name === 'media' && mediaOk(at[2]!)) || name === 'supports' || name === 'layer')
        walk(body, onRule)
    }
    i = close + 1
  }
}

/** The four values of `margin`, or the two of `margin-inline`, as left and right. */
function sides(name: string, value: string): Partial<Record<Prop, string>> {
  const v = splitTop(value.trim(), /\s/).filter(Boolean)
  switch (name) {
    case 'margin':
      return { marginRight: v[1] ?? v[0], marginLeft: v[3] ?? v[1] ?? v[0] }
    case 'margin-inline':
      return { marginLeft: v[0], marginRight: v[1] ?? v[0] }
    case 'margin-left':
    case 'margin-inline-start':
      return { marginLeft: value }
    case 'margin-right':
    case 'margin-inline-end':
      return { marginRight: value }
    case 'display':
    case 'float':
    case 'position':
    case 'content':
      return { [name]: value.trim() }
  }
  return {}
}

/** The declarations of a rule body (or a `style` attribute) that matter for the text. */
function declarations(body: string, onVar?: (name: string, value: string) => void) {
  const decls: Partial<Record<Prop, Decl>> = {}
  for (const part of splitTop(body, /;/)) {
    const colon = part.indexOf(':')
    if (colon === -1) continue
    const name = part.slice(0, colon).trim()
    let value = part.slice(colon + 1).trim()
    if (name.startsWith('--')) {
      onVar?.(name, value)
      continue
    }
    const important = /!\s*important\s*$/i.test(value)
    if (important) value = value.replace(/!\s*important\s*$/i, '').trim()
    for (const [prop, v] of Object.entries(sides(name.toLowerCase(), value)))
      if (v !== undefined) decls[prop as Prop] = { value: v, important }
  }
  return decls
}

/** Reads the rules of the CSS that set the content, the display or the side margins. */
export function readSheet(css: string): Sheet {
  const sheet: Sheet = { element: [], before: [], after: [], vars: new Map() }
  let order = 0
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ''), (prelude, body) => {
    const root = /^\s*(?::root|html)\s*$/.test(prelude)
    const decls = declarations(body, root ? (k, v) => sheet.vars.set(k, v) : undefined)
    if (!Object.keys(decls).length) return
    order++
    for (const text of splitTop(prelude, /,/)) {
      const sel = parseSelector(text)
      if (!sel) continue
      const list = sel.element ? sheet[sel.element] : sheet.element
      // The content of an element and the box of a pseudo-element have no part in the text.
      const keep = Object.entries(decls).filter(([k]) => (k === 'content') === !!sel.element)
      if (keep.length) list.push({ sel, order, decls: Object.fromEntries(keep) })
    }
  })
  return sheet
}

/** The winning value of each property, for one element and one pseudo-element. */
function cascade(n: Node, rules: Rule[], inline = ''): Partial<Record<Prop, string>> {
  const best: Partial<Record<Prop, { value: string; rank: number[] }>> = {}
  const take = (decls: Partial<Record<Prop, Decl>>, spec: number, order: number) => {
    for (const [prop, d] of Object.entries(decls) as [Prop, Decl][]) {
      const rank = [d.important ? 1 : 0, spec, order]
      const old = best[prop]?.rank
      if (!old || later(rank, old)) best[prop] = { value: d.value, rank }
    }
  }
  for (const r of rules) if (matches(n, r.sel)) take(r.decls, r.sel.spec, r.order)
  if (inline) take(declarations(inline), 1e9, 0)
  return Object.fromEntries(Object.entries(best).map(([k, v]) => [k, v.value]))
}

/** True when the rank `a` beats or equals the rank `b`: importance, then specificity, then order. */
function later(a: number[], b: number[]): boolean {
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k]! > b[k]!
  return true
}

// ---------- the computed style ----------

const UA_DISPLAY = new Map<string, string>(
  Object.entries({
    li: 'list-item',
    summary: 'list-item',
    table: 'table',
    caption: 'table-caption',
    colgroup: 'table-column-group',
    col: 'table-column',
    thead: 'table-header-group',
    tbody: 'table-row-group',
    tfoot: 'table-footer-group',
    tr: 'table-row',
    td: 'table-cell',
    th: 'table-cell',
    button: 'inline-block',
    input: 'inline-block',
    select: 'inline-block',
    textarea: 'inline-block',
    meter: 'inline-block',
    progress: 'inline-block',
    ruby: 'ruby',
    rt: 'ruby-text',
    slot: 'contents',
    // The root of a parsed page with no <html> element.
    '#root': 'block',
  }),
)
for (const tag of 'address article aside blockquote body center dd details dialog dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr html legend listing main menu nav ol optgroup p plaintext pre search section ul xmp'.split(
  ' ',
))
  UA_DISPLAY.set(tag, 'block')
for (const tag of 'area base datalist head link meta noembed noframes param rp script style template title'.split(
  ' ',
))
  UA_DISPLAY.set(tag, 'none')

/** The display of the browser style sheet, when no rule of the page sets one. */
function uaDisplay(n: Node): string {
  if (n.attrs.hidden !== undefined && n.attrs.hidden !== 'until-found') return 'none'
  if (n.tag === 'dialog' && n.attrs.open === undefined) return 'none'
  if (n.tag === 'input' && n.attrs.type?.toLowerCase() === 'hidden') return 'none'
  return UA_DISPLAY.get(n.tag) ?? 'inline'
}

/** The display of a child of a flex or grid box, or of a box out of the flow: a block. */
function blockify(display: string): string {
  if (display === 'inline-flex' || display === 'inline-grid' || display === 'inline-table')
    return display.slice(7)
  if (display === 'inline' || display === 'inline-block' || display.startsWith('table-'))
    return 'block'
  return display
}

/** A margin as a number: more than 0 is a gap. `var()` comes from the `:root` of the page. */
function marginSize(value: string | undefined, vars: Map<string, string>): number {
  if (!value) return 0
  let v = value
  for (let k = 0; k < 8 && v.includes('var('); k++)
    v = v.replace(
      /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g,
      (_, name: string, fallback?: string) => vars.get(name) ?? fallback ?? '0',
    )
  const n = Number.parseFloat(v.replace(/^calc\(\s*/, ''))
  return Number.isFinite(n) ? n : 0
}

/**
 * The text of `content`, as base.js reads it: the strings and the values of `attr()`, which the
 * browser gives as strings, and not a `counter()`.
 */
function contentText(value: string | undefined, el: Node): string {
  if (!value) return ''
  const parts = /"((?:[^"\\]|\\[\s\S])*)"|'((?:[^'\\]|\\[\s\S])*)'|attr\(\s*([\w-]+)[^)]*\)/g
  return [...value.matchAll(parts)]
    .map(m => (m[3] ? (el.attrs[m[3].toLowerCase()] ?? '') : unescapeCss(m[1] ?? m[2] ?? '')))
    .join('')
}

/** Markdown that a kind gives for an element in place of its content, as SKILLSAW.markdownFor. */
export interface Override {
  selector: string
  markdown: (n: Node) => string
}

/**
 * The tree that `toMarkdown` reads, from a parsed page and its CSS: the same tree as `mdTree` in
 * base.js gives from the live page.
 */
export function styledTree(root: Node, css: string, own: Override[] = []): MdNode {
  const sheet = readSheet(css)
  const overrides = own.flatMap(o => {
    const sel = parseSelector(o.selector)
    return sel ? [{ sel, markdown: o.markdown }] : []
  })
  const build = (el: Node, inPre: boolean, parentDisplay: string): MdNode => {
    const node: MdNode = { tag: el.tag, attrs: { ...el.attrs }, children: [] }
    if (node.attrs['data-md'] === 'skip') return node
    const o = overrides.find(x => matches(el, x.sel))
    if (o) return { tag: '#md', attrs: {}, children: [o.markdown(el)] }
    // A chart or a drawing in SVG: only its label, as base.js gives it.
    if (el.tag === 'svg' || el.tag === 'math') {
      const title = el.elements().find(c => c.tag === 'title')
      if (!node.attrs['aria-label'] && title) node.attrs['aria-label'] = title.text()
      return node
    }
    const style = cascade(el, sheet.element, el.attrs.style)
    let display = style.display ?? uaDisplay(el)
    if (display === 'initial' || display === 'unset') display = 'inline'
    if (display === 'revert') display = uaDisplay(el)
    if (display === 'inherit') display = parentDisplay || 'inline'
    const out =
      (style.float && style.float !== 'none') || /^(absolute|fixed)$/.test(style.position ?? '')
    if (display !== 'none' && (out || /(^|-)(flex|grid)$/.test(parentDisplay)))
      display = blockify(display)
    if (display !== 'none') node.attrs['#display'] = display
    if (/^inline/.test(display)) {
      const left = marginSize(style.marginLeft, sheet.vars) > 0
      const right = marginSize(style.marginRight, sheet.vars) > 0
      if (left || right) node.attrs['#space'] = left && right ? 'both' : left ? 'before' : 'after'
    }
    const pre = inPre || el.tag === 'pre'
    const before = pre ? '' : contentText(cascade(el, sheet.before).content, el)
    const after = pre ? '' : contentText(cascade(el, sheet.after).content, el)
    if (before) node.children.push({ tag: '#before', attrs: {}, children: [before] })
    for (const c of el.children)
      node.children.push(
        typeof c === 'string' ? c : build(c, pre, display === 'none' ? '' : display),
      )
    if (after) node.children.push({ tag: '#after', attrs: {}, children: [after] })
    return node
  }
  return build(root, false, '')
}
