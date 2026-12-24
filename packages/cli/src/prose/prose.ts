// Finds text that is not ASD-STE100 in a page, a Markdown file or plain text. The patterns are in
// `patterns.ts`. Code, quotes, user data and the interview record are not in scope.
import { parse, type Node } from '../core/html'
import { MAX_WORDS, PATTERNS, type RuleId } from './patterns'

/** One block of text, and where it is: `line 12` or `#problem`. */
export interface Block {
  where: string
  text: string
}

/** One problem in one block. */
export interface ProseProblem {
  where: string
  id: RuleId
  excerpt: string
  fix: string
}

// The text of these elements is code, a quote, user data or an image.
const SKIP_TAGS = new Set([
  'code',
  'pre',
  'kbd',
  'samp',
  'var',
  'q',
  'blockquote',
  'svg',
  'math',
  'template',
  'iframe',
  'textarea',
  'noscript',
  'script',
  'style',
  'head',
  'nav',
])
// Inline code and quotes stay in the sentence as a mark with no letters, so the patterns around them work.
const INLINE = new Set(['code', 'kbd', 'samp', 'var', 'q'])
const MARK = '`…`'
// The interview record holds the words of the user; a Mermaid figure holds a diagram source.
const SKIP_IDS = new Set(['interview'])
const SKIP_CLASSES = ['uml', 'mermaid']

// Each of these ends a block, so that two cells or two items never join into one sentence.
const BLOCK_TAGS = new Set([
  'p',
  'li',
  'td',
  'th',
  'dd',
  'dt',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'figcaption',
  'caption',
  'summary',
  'div',
  'section',
  'article',
  'header',
  'footer',
  'aside',
  'tr',
  'br',
  'label',
  'button',
  'option',
])

function skipped(el: Node): boolean {
  if (SKIP_TAGS.has(el.tag)) return true
  if (el.attrs.id && SKIP_IDS.has(el.attrs.id)) return true
  if (el.attrs['data-ste'] === 'off') return true
  const cls = el.classes()
  return SKIP_CLASSES.some(c => cls.has(c))
}

/** The nearest id above a node, as `#id`, for the location of a problem. */
function placeOf(el: Node): string {
  for (let n: Node | null = el; n; n = n.parent) if (n.attrs.id) return `#${n.attrs.id}`
  return el.tag
}

/** The text of the block that `walk` reads now, and the place of its first text. */
interface Current {
  parts: string[]
  where?: string
}

/** Adds a text of `el` to the block. The first text that is not a space gives the place. */
function addText(el: Node, text: string, cur: Current): void {
  if (text.trim()) cur.where ??= placeOf(el)
  cur.parts.push(text)
}

function walk(el: Node, out: Block[], cur: Current): void {
  for (const c of el.children) {
    if (typeof c === 'string') {
      addText(el, c, cur)
      continue
    }
    if (skipped(c)) {
      addText(el, INLINE.has(c.tag) ? MARK : ' ', cur)
      continue
    }
    const block = BLOCK_TAGS.has(c.tag)
    if (block) flush(out, cur)
    walk(c, out, cur)
    if (block) flush(out, cur)
  }
}

function flush(out: Block[], cur: Current): void {
  const text = cur.parts.join('').replace(/\s+/g, ' ').trim()
  if (text) out.push({ where: cur.where ?? 'body', text })
  cur.parts = []
  cur.where = undefined
}

/** The blocks of the prose of a page. The location of each block is the nearest id. */
export function htmlBlocks(doc: Node): Block[] {
  const body = doc.findAll('body')[0] ?? doc
  const out: Block[] = []
  const cur: Current = { parts: [] }
  walk(body, out, cur)
  flush(out, cur)
  return out
}

/** Replaces each character of a match with a space, so that the columns and lines stay. */
const blank = (s: string): string => s.replace(/[^\n]/g, ' ')

/** The blocks of one line of Markdown: each cell of a table row is a block. */
function lineBlocks(line: string, where: string): Block[] {
  const t = line.trim()
  if (!t || t.startsWith('>')) return []
  if (!t.startsWith('|')) return [{ where, text: t }]
  if (/^\|[\s|:-]+\|?$/.test(t)) return []
  return t
    .split('|')
    .map(cell => cell.trim())
    .filter(Boolean)
    .map(text => ({ where, text }))
}

/**
 * The blocks of Markdown or plain text: one for each line, and one for each table cell. Front
 * matter, fenced and inline code, link targets, HTML comments and quoted lines (`>`) are not in scope.
 */
export function markdownBlocks(text: string): Block[] {
  const clean = text
    .replace(/^---\n[\s\S]*?\n---(?=\n|$)/, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/^([ \t]*)(`{3,}|~{3,})[\s\S]*?^\1\2[^\n]*$/gm, blank)
    .replace(/`[^`\n]*`/g, MARK)
    .replace(/\]\([^)\s]*\)/g, ']')
    .replace(/<?https?:\/\/[^\s>)]+>?/g, ' ')
  return clean.split('\n').flatMap((line, i) => lineBlocks(line, `line ${i + 1}`))
}

// A full stop ends a sentence before a space and a character that is not a lower-case letter: a
// capital, a digit, inline code, a quote or a symbol. "e.g." does not end one.
const SENTENCE_END = /(?<=[.!?])(?<!\b(?:e\.g|i\.e|etc|vs|cf)\.)\s+(?=[^\p{Ll}\s])/u

const wordCount = (s: string): number => s.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length

function excerpt(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 30)
  const end = Math.min(text.length, index + length + 30)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`
}

/** The problems of one block. A sentence gets one problem for each rule at most. */
export function lintBlock(block: Block): ProseProblem[] {
  const problems: ProseProblem[] = []
  const seen = new Set<RuleId>()
  for (const p of PATTERNS) {
    if (seen.has(p.id)) continue
    const m = p.re.exec(block.text)
    if (!m) continue
    seen.add(p.id)
    problems.push({
      where: block.where,
      id: p.id,
      excerpt: excerpt(block.text, m.index, m[0].length),
      fix: p.fix,
    })
  }
  for (const sentence of block.text.split(SENTENCE_END)) {
    const n = wordCount(sentence)
    if (n > MAX_WORDS)
      problems.push({
        where: block.where,
        id: 'STE-LENGTH',
        excerpt: excerpt(sentence, 0, 50),
        fix: `${n} words > ${MAX_WORDS}; write two sentences`,
      })
  }
  return problems
}

export const lintBlocks = (blocks: Block[]): ProseProblem[] => blocks.flatMap(lintBlock)

/** The problems of an HTML page, a Markdown file or plain text. The file name decides the form. */
export function lintText(text: string, file = ''): ProseProblem[] {
  const html = /\.html?$/i.test(file) || /^\s*<(?:!doctype|html)\b/i.test(text)
  return lintBlocks(html ? htmlBlocks(parse(text)) : markdownBlocks(text))
}

/** The blocks of one text field, such as a field of a JSON file. The text is Markdown. */
export const textBlocks = (where: string, value: string | undefined): Block[] =>
  value ? markdownBlocks(value).map(b => ({ where, text: b.text })) : []

/** The prose problems of text fields: each field is its place and its text. */
export const fieldErrors = (fields: [string, string | undefined][]): string[] =>
  lintBlocks(fields.flatMap(([where, value]) => textBlocks(where, value))).map(formatProblem)

/** One line for a problem, in the form of the other checks. */
export const formatProblem = (p: ProseProblem): string =>
  `${p.where}: ${p.id} "${p.excerpt}": ${p.fix}`

/** The prose problems of a parsed page, as lines for `printCheck`. */
export const proseErrors = (doc: Node): string[] => lintBlocks(htmlBlocks(doc)).map(formatProblem)
