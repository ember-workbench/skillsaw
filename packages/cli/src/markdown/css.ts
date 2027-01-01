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

/** The index of the quote that closes the string at `i`, or `i` when no string starts there. */
function stringEnd(s: string, i: number): number {
  const quote = s[i]
  if (quote !== '"' && quote !== "'") return i
  for (let k = i + 1; k < s.length; k++) {
    if (s[k] === '\\') k++
    else if (s[k] === quote) return k
  }
  return s.length
}

/** The index of the last character of the escape or the string at `i`, or `i` for other text. */
const tokenEnd = (s: string, i: number): number => (s[i] === '\\' ? i + 1 : stringEnd(s, i))

/** Splits the text at each `sep` that is not in quotes, brackets or parentheses. */
function splitTop(text: string, sep: RegExp): string[] {
  const out: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    const end = tokenEnd(text, i)
    if (end > i) i = end
    else if (depth === 0 && sep.test(ch)) {
      out.push(text.slice(start, i))
      start = i + 1
    } else depth += Number('(['.includes(ch)) - Number(')]'.includes(ch))
  }
  out.push(text.slice(start))
  return out
}

/**
 * The index of the bracket that closes the open bracket before `from`, or the length of the text.
 * `pair` has the two brackets, and `skip` gives the end of a token that has no brackets.
 */
function closing(s: string, from: number, pair: string, skip = tokenEnd): number {
  let depth = 1
  for (let k = from; k < s.length; k++) {
    const end = skip(s, k)
    if (end > k) k = end
    else depth += [1, -1][pair.indexOf(s[k]!)] ?? 0
    if (depth === 0) return k
  }
  return s.length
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
  /^(?:--|-?(?:[_a-zA-Z\u00a0-\uffff]|\\(?:[0-9a-fA-F]{1,6}[ \t\n\r\f]?|[\s\S])))(?:[-\w\u00a0-\uffff]|\\(?:[0-9a-fA-F]{1,6}[ \t\n\r\f]?|[\s\S]))*/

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
  group(pair: string): string | undefined {
    const end = closing(this.s, this.i, pair)
    if (end === this.s.length) return undefined
    const text = this.s.slice(this.i, end)
    this.i = end + 1
    return text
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
  // `n` is 1n, and `-n` is -1n.
  const a = Number(/\d/.test(m[1]!) ? m[1] : `${m[1]}1`)
  return [a, Number(m[2] ?? 0)]
}

/** A pseudo-class with no selector in its argument. */
function plainPseudo(name: string, arg: string): Pseudo | undefined {
  if (NEVER.has(name)) return { name: 'never' }
  if (PLAIN.has(name)) return arg ? undefined : { name }
  const ab = NTH.has(name) ? nth(arg) : undefined
  return ab && { name, nth: ab }
}

function pseudoClass({ name, arg }: RawPseudo): Pseudo | undefined {
  if (!LISTS.has(name)) return plainPseudo(name, arg)
  const list = splitTop(arg, /,/).map(parseSelector)
  // A selector in :not() that this file cannot read could match: the rule does not apply.
  if (name === 'not' && list.some(s => !s)) return undefined
  const read = list.filter((s): s is Selector => !!s && !s.element)
  return { name: name === 'not' || name === 'where' ? name : 'is', list: read }
}

/** A pseudo-class as the CSS has it: its name, and the text in its parentheses. */
interface RawPseudo {
  name: string
  arg: string
}

/** A compound selector while the reader goes through its parts. */
interface Draft {
  c: Compound
  raw: RawPseudo[]
  element: PseudoElement
}

/** Reads `.name` or `#name` into the list. False: there is no name. */
function readName(r: Reader, to: string[]): boolean {
  r.i++
  const name = r.ident()
  if (name) to.push(name)
  return !!name
}

function readAttribute(r: Reader, c: Compound): boolean {
  r.i++
  const body = r.group('[]')
  const a = body === undefined ? undefined : attribute(body)
  if (a) c.attrs.push(a)
  return !!a
}

/** The text in the parentheses at the cursor, '' with no parentheses, undefined with no end. */
function argument(r: Reader): string | undefined {
  if (r.ch !== '(') return ''
  r.i++
  return r.group('()')?.trim()
}

/** Reads `:name`, `:name(arg)` or a pseudo-element. False: this file cannot match it. */
function readPseudo(r: Reader, d: Draft): boolean {
  const double = r.s[r.i + 1] === ':'
  r.i += double ? 2 : 1
  const name = r.ident()?.toLowerCase()
  const arg = argument(r)
  if (!name || d.element || arg === undefined) return false
  if (name === 'before' || name === 'after') d.element = name
  else d.raw.push({ name, arg })
  return d.element ? !arg : !double
}

/** Reads the part at the cursor. False: this file cannot match it. Undefined: no part is there. */
function readPart(r: Reader, d: Draft): boolean | undefined {
  switch (r.ch) {
    case '.':
      return readName(r, d.c.classes)
    case '#':
      return readName(r, d.c.ids)
    case '[':
      return readAttribute(r, d.c)
    case ':':
      return readPseudo(r, d)
  }
  return undefined
}

/** The tag at the cursor, or '' for `*` and for a compound that starts with another part. */
function readTag(r: Reader): string {
  if (r.ch !== '*') return r.ident()?.toLowerCase() ?? ''
  r.i++
  return ''
}

/** Reads one compound selector, such as `a.walkthrough[href=""]::after`. */
function compound(r: Reader): Draft | undefined {
  const c: Compound = { tag: '', ids: [], classes: [], attrs: [], pseudos: [] }
  const d: Draft = { c, raw: [], element: '' }
  const start = r.i
  c.tag = readTag(r)
  let part = readPart(r, d)
  while (part) part = readPart(r, d)
  if (part === false || r.i === start) return undefined
  for (const raw of d.raw) {
    const p = pseudoClass(raw)
    if (!p) return undefined
    c.pseudos.push(p)
  }
  return d
}

/** The specificity of a pseudo-class: of the selector in its list that has the most. */
function pseudoSpec(p: Pseudo): number {
  if (p.name === 'where') return 0
  return p.list ? Math.max(0, ...p.list.map(s => s.spec)) : 100
}

function specificity(parts: Compound[], element: PseudoElement): number {
  let spec = element ? 1 : 0
  for (const p of parts) {
    spec += p.ids.length * 10000 + (p.classes.length + p.attrs.length) * 100 + (p.tag ? 1 : 0)
    for (const ps of p.pseudos) spec += pseudoSpec(ps)
  }
  return spec
}

/** Reads the combinator at the cursor: '' at the end, undefined when there is none. */
function combinator(r: Reader): string | undefined {
  const spaced = r.space()
  const ch = r.ch
  if (!ch) return ''
  if (!'>+~'.includes(ch)) return spaced ? ' ' : undefined
  r.i++
  r.space()
  return ch
}

/** Reads a complex selector. Undefined: this file cannot match it. */
export function parseSelector(text: string): Selector | undefined {
  const r = new Reader(text.trim())
  const parts: Compound[] = []
  const joins: string[] = []
  for (;;) {
    const read = compound(r)
    if (!read) return undefined
    const { c, element } = read
    parts.push(c)
    const join = combinator(r)
    if (join === '') return { parts, joins, element, spec: specificity(parts, element) }
    if (!join || element) return undefined
    joins.push(join)
  }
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

/** How each operator of an attribute selector compares the value that is there with its own. */
const ATTR = new Map<string, (have: string, want: string) => boolean>([
  ['', () => true],
  ['=', (have, want) => have === want],
  ['~=', (have, want) => have.split(/\s+/).includes(want)],
  ['|=', (have, want) => have === want || have.startsWith(`${want}-`)],
  ['^=', (have, want) => !!want && have.startsWith(want)],
  ['$=', (have, want) => !!want && have.endsWith(want)],
  ['*=', (have, want) => !!want && have.includes(want)],
])

function attrOk(n: Node, a: Attr): boolean {
  const raw = n.attrs[a.name]
  if (raw === undefined) return false
  const fold = (s: string) => (a.fold ? s.toLowerCase() : s)
  return ATTR.get(a.op)!(fold(raw), fold(a.value))
}

/** The siblings of the element with the same tag, and the element. */
const sameTag = (n: Node): Node[] => siblings(n).filter(s => s.tag === n.tag)
/** The positions of the element in the list, from its start and from its end. */
const fromStart = (n: Node, all: Node[]): number => all.indexOf(n) + 1
const fromEnd = (n: Node, all: Node[]): number => all.length - all.indexOf(n)

/** The test of each pseudo-class that has no selector in it. */
const PSEUDO = new Map<string, (n: Node, ab: [number, number]) => boolean>([
  ['never', () => false],
  ['first-child', n => siblings(n)[0] === n],
  ['last-child', n => siblings(n).at(-1) === n],
  ['only-child', n => siblings(n).length === 1],
  ['first-of-type', n => sameTag(n)[0] === n],
  ['last-of-type', n => sameTag(n).at(-1) === n],
  ['only-of-type', n => sameTag(n).length === 1],
  ['nth-child', (n, ab) => nthOk(ab, fromStart(n, siblings(n)))],
  ['nth-last-child', (n, ab) => nthOk(ab, fromEnd(n, siblings(n)))],
  ['nth-of-type', (n, ab) => nthOk(ab, fromStart(n, sameTag(n)))],
  ['nth-last-of-type', (n, ab) => nthOk(ab, fromEnd(n, sameTag(n)))],
  ['root', n => n.tag === 'html'],
  ['empty', n => n.children.every(c => c === '')],
  ['link', isLink],
  ['any-link', isLink],
  [
    'checked',
    n => n.attrs.checked !== undefined || (n.tag === 'option' && n.attrs.selected !== undefined),
  ],
  ['disabled', n => FORM.has(n.tag) && n.attrs.disabled !== undefined],
  ['enabled', n => FORM.has(n.tag) && n.attrs.disabled === undefined],
  ['open', n => (n.tag === 'details' || n.tag === 'dialog') && n.attrs.open !== undefined],
  ['defined', () => true],
])

function isLink(n: Node): boolean {
  return (n.tag === 'a' || n.tag === 'area') && n.attrs.href !== undefined
}

function pseudoOk(n: Node, p: Pseudo): boolean {
  if (!p.list) return PSEUDO.get(p.name)!(n, p.nth!)
  const hit = p.list.some(s => matches(n, s))
  return p.name === 'not' ? !hit : hit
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
  if (c.classes.some(x => !classesOf(n).has(x))) return false
  return c.attrs.every(a => attrOk(n, a)) && c.pseudos.every(p => pseudoOk(n, p))
}

/** The elements that the combinator puts to the left of the element, the near ones first. */
function leftOf(n: Node, join: string): Node[] {
  if (join === '>' || join === ' ') {
    const up: Node[] = []
    for (let p = parentOf(n); p; p = parentOf(p)) up.push(p)
    return join === '>' ? up.slice(0, 1) : up
  }
  const all = siblings(n)
  const before = all.slice(0, all.indexOf(n)).reverse()
  return join === '+' ? before.slice(0, 1) : before
}

/** True when the element matches the selector, from its compound `i` to the left. */
export function matches(n: Node, s: Selector, i = s.parts.length - 1): boolean {
  if (!compoundOk(n, s.parts[i]!)) return false
  if (i === 0) return true
  for (const left of leftOf(n, s.joins[i - 1]!)) if (matches(left, s, i - 1)) return true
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

/** The value of each media feature that this screen has. */
const FEATURES = new Map([
  ['prefers-color-scheme', 'light'],
  ['prefers-reduced-motion', 'no-preference'],
  ['prefers-contrast', 'no-preference'],
  ['forced-colors', 'none'],
  ['hover', 'hover'],
  ['any-hover', 'hover'],
  ['pointer', 'fine'],
  ['any-pointer', 'fine'],
  ['orientation', 'landscape'],
])

/** A length in a media query, in pixels. */
const px = (v: string): number => Number.parseFloat(v) * (/em$/.test(v) ? 16 : 1)

const COMPARE = new Map<string, (have: number, want: number) => boolean>([
  ['<=', (have, want) => have <= want],
  ['>=', (have, want) => have >= want],
  ['<', (have, want) => have < want],
  ['>', (have, want) => have > want],
  ['=', (have, want) => have === want],
])

/** Compares a side of the screen with a length: `width`, `>=`, `600px`. */
const sizeOk = (side: string, op: string, length: string): boolean =>
  COMPARE.get(op)!(SCREEN[side as 'width' | 'height'], px(length))

function featureOk(text: string): boolean {
  const range = /^(width|height)\s*(<=|>=|<|>|=)\s*([\d.]+(?:px|r?em)?)$/.exec(text)
  if (range) return sizeOk(range[1]!, range[2]!, range[3]!)
  const m = /^([\w-]+)\s*(?::\s*(.+))?$/.exec(text)
  if (!m) return false
  const [, name, value = ''] = m
  const size = /^(min|max)-(width|height)$/.exec(name!)
  if (size) return sizeOk(size[2]!, size[1] === 'min' ? '>=' : '<=', value)
  return FEATURES.get(name!) === value.trim()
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

/** Each statement of the CSS with a body: the text before its brace, and the text in it. */
function* statements(css: string): Generator<[prelude: string, body: string]> {
  let i = 0
  while (i < css.length) {
    let open = i
    while (open < css.length && !'{;'.includes(css[open]!)) open = stringEnd(css, open) + 1
    if (open >= css.length) return
    if (css[open] === ';') {
      i = open + 1
      continue
    }
    const close = closing(css, open + 1, '{}', stringEnd)
    yield [css.slice(i, open).trim(), css.slice(open + 1, close)]
    i = close + 1
  }
}

/** True for an at-rule whose rules apply to the page. */
function atRuleOk(name: string, query: string): boolean {
  return name === 'media' ? mediaOk(query) : name === 'supports' || name === 'layer'
}

/** Calls `onRule` for each style rule of the CSS, inside the at-rules that apply. */
function walk(css: string, onRule: (prelude: string, body: string) => void): void {
  for (const [prelude, body] of statements(css)) {
    const at = /^@([\w-]+)\s*([\s\S]*)$/.exec(prelude)
    if (!at) onRule(prelude, body)
    else if (atRuleOk(at[1]!.toLowerCase(), at[2]!)) walk(body, onRule)
  }
}

/** The properties with one value, by the name that the CSS has. */
const SINGLE = new Map<string, Prop>([
  ['margin-left', 'marginLeft'],
  ['margin-inline-start', 'marginLeft'],
  ['margin-right', 'marginRight'],
  ['margin-inline-end', 'marginRight'],
  ['display', 'display'],
  ['float', 'float'],
  ['position', 'position'],
  ['content', 'content'],
])

/** The four values of `margin`, or the two of `margin-inline`, as left and right. */
function sides(name: string, value: string): Partial<Record<Prop, string>> {
  const prop = SINGLE.get(name)
  if (prop) return { [prop]: value }
  const v = splitTop(value, /\s/).filter(Boolean)
  if (name === 'margin') return { marginRight: v[1] ?? v[0], marginLeft: v[3] ?? v[1] ?? v[0] }
  if (name === 'margin-inline') return { marginLeft: v[0], marginRight: v[1] ?? v[0] }
  return {}
}

/** The left and right values of one declaration, with its `!important`. */
function marked(name: string, text: string): [Prop, Decl][] {
  const value = text.replace(/!\s*important\s*$/i, '').trim()
  const important = value !== text
  return Object.entries(sides(name.toLowerCase(), value)).flatMap(([prop, v]) =>
    v === undefined ? [] : [[prop as Prop, { value: v, important }]],
  )
}

/** The declarations of a rule body (or a `style` attribute) that matter for the text. */
function declarations(body: string, onVar?: (name: string, value: string) => void) {
  const decls: Partial<Record<Prop, Decl>> = {}
  for (const part of splitTop(body, /;/)) {
    const colon = part.indexOf(':')
    if (colon === -1) continue
    const name = part.slice(0, colon).trim()
    const value = part.slice(colon + 1).trim()
    if (name.startsWith('--')) onVar?.(name, value)
    else for (const [prop, decl] of marked(name, value)) decls[prop] = decl
  }
  return decls
}

/** Adds the declarations that matter for the selector: `content` for a pseudo-element. */
function addRule(sheet: Sheet, sel: Selector, order: number, decls: Rule['decls']): void {
  // The content of an element and the box of a pseudo-element have no part in the text.
  const keep = Object.entries(decls).filter(([k]) => (k === 'content') === !!sel.element)
  if (keep.length)
    sheet[sel.element || 'element'].push({ sel, order, decls: Object.fromEntries(keep) })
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
      if (sel) addRule(sheet, sel, order, decls)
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

/** True for an element that the browser style sheet hides for its attributes. */
function uaHidden(n: Node): boolean {
  if ((n.attrs.hidden ?? 'until-found') !== 'until-found') return true
  if (n.tag === 'dialog') return n.attrs.open === undefined
  return n.tag === 'input' && n.attrs.type?.toLowerCase() === 'hidden'
}

/** The display of the browser style sheet, when no rule of the page sets one. */
const uaDisplay = (n: Node): string => (uaHidden(n) ? 'none' : (UA_DISPLAY.get(n.tag) ?? 'inline'))

const INLINE_BOX = new Set(['inline-flex', 'inline-grid', 'inline-table'])

/** The display of a child of a flex or grid box, or of a box out of the flow: a block. */
function blockify(display: string): string {
  if (INLINE_BOX.has(display)) return display.slice(7)
  return /^(inline|inline-block|table-.*)$/s.test(display) ? 'block' : display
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

type Style = Partial<Record<Prop, string>>

/** The display that the page asks for, with the words such as `inherit` as a display. */
function wantedDisplay(el: Node, value: string | undefined, parentDisplay: string): string {
  switch (value) {
    case undefined:
    case 'revert':
      return uaDisplay(el)
    case 'initial':
    case 'unset':
      return 'inline'
    case 'inherit':
      return parentDisplay || 'inline'
  }
  return value
}

/** True for a box out of the flow of its line. */
const outOfFlow = (style: Style): boolean =>
  (style.float || 'none') !== 'none' || /^(absolute|fixed)$/.test(style.position ?? '')

/** The display of the element as `getComputedStyle` gives it. */
function displayOf(el: Node, style: Style, parentDisplay: string): string {
  const display = wantedDisplay(el, style.display, parentDisplay)
  if (display === 'none') return display
  const box = outOfFlow(style) || /(^|-)(flex|grid)$/.test(parentDisplay)
  return box ? blockify(display) : display
}

/** The sides of an inline element that have a margin: before, after, both or ''. */
function spaceOf(display: string, style: Style, vars: Map<string, string>): string {
  if (!display.startsWith('inline')) return ''
  const left = marginSize(style.marginLeft, vars) > 0
  const right = marginSize(style.marginRight, vars) > 0
  if (left && right) return 'both'
  if (left) return 'before'
  return right ? 'after' : ''
}

/** Gives an SVG its title as its label, when it has no label. */
function labelSvg(el: Node, node: MdNode): MdNode {
  const title = el.elements().find(c => c.tag === 'title')
  if (!node.attrs['aria-label'] && title) node.attrs['aria-label'] = title.text()
  return node
}

/** The `#before` or `#after` child for a text, or no child. */
const pseudoNode = (tag: string, text: string): MdNode[] =>
  text ? [{ tag, attrs: {}, children: [text] }] : []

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
  /** The node of an element whose children have no part in the text, or undefined. */
  const leaf = (el: Node, node: MdNode): MdNode | undefined => {
    if (node.attrs['data-md'] === 'skip') return node
    const o = overrides.find(x => matches(el, x.sel))
    if (o) return { tag: '#md', attrs: {}, children: [o.markdown(el)] }
    // A chart or a drawing in SVG: only its label, as base.js gives it.
    return el.tag === 'svg' || el.tag === 'math' ? labelSvg(el, node) : undefined
  }
  /** Puts the display and the margins on the node, and gives the display, '' for none. */
  const styleNode = (el: Node, node: MdNode, parentDisplay: string): string => {
    const style = cascade(el, sheet.element, el.attrs.style)
    const shown = displayOf(el, style, parentDisplay)
    if (shown === 'none') return ''
    node.attrs['#display'] = shown
    const space = spaceOf(shown, style, sheet.vars)
    if (space) node.attrs['#space'] = space
    return shown
  }
  const build = (el: Node, inPre: boolean, parentDisplay: string): MdNode => {
    const node: MdNode = { tag: el.tag, attrs: { ...el.attrs }, children: [] }
    const alone = leaf(el, node)
    if (alone) return alone
    const display = styleNode(el, node, parentDisplay)
    const pre = inPre || el.tag === 'pre'
    const text = (rules: Rule[]) => (pre ? '' : contentText(cascade(el, rules).content, el))
    node.children.push(...pseudoNode('#before', text(sheet.before)))
    for (const c of el.children)
      node.children.push(typeof c === 'string' ? c : build(c, pre, display))
    node.children.push(...pseudoNode('#after', text(sheet.after)))
    return node
  }
  return build(root, false, '')
}
