// The feedback of an idea page. `feedback.json` in the folder of the idea is the record: one
// entry for each comment of a reviewer, with the state that the owner gave it. The build shows
// the record in the page. The page has no script and no store for it: a reviewer writes a
// comment where the page is published, and the agent records it with `idea feedback add`.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { UsageError } from '../core/command'
import { escapeHtml, parse, type Node } from '../core/html'
import { DATE } from '../core/repo'

/** What the owner did with a comment. Each state other than `open` has a result text. */
export const STATES = ['open', 'in-page', 'for-prd', 'declined'] as const
export type State = (typeof STATES)[number]

/** A comment is on one element of the page, or on the document. */
export const KINDS = ['element', 'document'] as const
export type Kind = (typeof KINDS)[number]

export interface Comment {
  /** FB-1, FB-2, … in the order of the record. */
  id: string
  kind: Kind
  /** element: the id of the element in the page. */
  anchor?: string
  /** element: the exact words that the comment is about. */
  quote?: string
  /** The name of the person. */
  reviewer: string
  date: string
  /** The comment, in the words of the person. */
  text: string
  state: State
  /** What the owner did, in the words of the owner. For `for-prd`, it is the open question. */
  result?: string
  /** Where the comment came from, for example the id of a thread. */
  source?: string
}

export interface Feedback {
  version: 1
  comments: Comment[]
}

export const FILE = 'feedback.json'

const STATE_LABELS: Record<State, string> = {
  open: 'Open',
  'in-page': 'In the page',
  'for-prd': 'For the PRD',
  declined: 'Declined',
}
const ID = /^FB-[1-9]\d*$/
const ANCHOR = /^[A-Za-z][\w.:-]*$/
const isState = (v: unknown): v is State => STATES.includes(v as State)
const filled = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function commentErrors(c: Record<string, unknown>, name: string): string[] {
  const out: string[] = []
  if (c.kind !== 'element' && c.kind !== 'document')
    out.push(`${name}: "kind" must be element or document`)
  if (c.kind === 'element' && !(typeof c.anchor === 'string' && ANCHOR.test(c.anchor)))
    out.push(`${name}: a comment on an element needs "anchor", the id of the element`)
  if (c.kind === 'document' && (c.anchor !== undefined || c.quote !== undefined))
    out.push(`${name}: a comment on the document has no "anchor" and no "quote"`)
  if (c.quote !== undefined && !filled(c.quote)) out.push(`${name}: "quote" is empty`)
  if (!filled(c.reviewer)) out.push(`${name}: "reviewer" is missing or empty`)
  if (!(typeof c.date === 'string' && DATE.test(c.date)))
    out.push(`${name}: "date" must be YYYY-MM-DD`)
  if (!filled(c.text)) out.push(`${name}: "text" is missing or empty`)
  if (!isState(c.state)) out.push(`${name}: "state" must be one of: ${STATES.join(', ')}`)
  else if (c.state !== 'open' && !filled(c.result))
    out.push(`${name}: the state ${c.state} needs "result", the words of the owner`)
  if (c.result !== undefined && typeof c.result !== 'string')
    out.push(`${name}: "result" must be text`)
  if (c.source !== undefined && typeof c.source !== 'string')
    out.push(`${name}: "source" must be text`)
  return out
}

/** Validates the value of a feedback file. Returns one line for each problem. */
export function feedbackErrors(value: unknown): string[] {
  const comments =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as { comments?: unknown }).comments
      : undefined
  if (!Array.isArray(comments)) return ['feedback.json must be an object with a "comments" list']
  const out: string[] = []
  const seen = new Set<string>()
  comments.forEach((raw: unknown, i) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      out.push(`comment ${i + 1}: must be an object`)
      return
    }
    const c = raw as Record<string, unknown>
    const name = filled(c.id) ? c.id : `comment ${i + 1}`
    if (!(typeof c.id === 'string' && ID.test(c.id)))
      out.push(`comment ${i + 1}: the id ${JSON.stringify(c.id ?? '')} must have the form FB-1`)
    else if (seen.has(c.id)) out.push(`${c.id}: two comments have this id`)
    if (typeof c.id === 'string') seen.add(c.id)
    out.push(...commentErrors(c, name))
  })
  return out
}

/** The feedback file of an idea folder, or the problems that it has. No file: no feedback. */
export function loadFeedback(dir: string): { feedback?: Feedback; errors: string[] } {
  const file = join(dir, FILE)
  if (!existsSync(file)) return { errors: [] }
  let value: unknown
  try {
    value = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    return { errors: [`${FILE} is not JSON: ${(e as Error).message}`] }
  }
  const errors = feedbackErrors(value).map(e => (e.startsWith(FILE) ? e : `${FILE}: ${e}`))
  return errors.length ? { errors } : { feedback: value as Feedback, errors }
}

/**
 * The feedback of an idea folder, for a command that changes or shows it.
 *
 * @throws UsageError when the file is invalid.
 */
export function readFeedback(dir: string): Feedback | undefined {
  const { feedback, errors } = loadFeedback(dir)
  if (errors.length) throw new UsageError(errors.join('\n'))
  return feedback
}

const write = (dir: string, feedback: Feedback) =>
  writeFileSync(join(dir, FILE), JSON.stringify(feedback, null, 2) + '\n')

/**
 * Adds one comment to the feedback file of an idea folder. Returns the comment, with its new id.
 *
 * @throws UsageError when the comment is invalid, or when a comment has its source already.
 */
export function addComment(
  dir: string,
  c: Pick<Comment, 'reviewer' | 'date' | 'text'> &
    Pick<Partial<Comment>, 'anchor' | 'quote' | 'source'>,
): Comment {
  const feedback = readFeedback(dir) ?? { version: 1, comments: [] }
  if (c.quote !== undefined && c.anchor === undefined)
    throw new UsageError('--quote needs --anchor: a quote is in one element')
  const same = c.source ? feedback.comments.find(o => o.source === c.source) : undefined
  if (same) throw new UsageError(`${same.id} has the source "${c.source}" already`)
  const last = Math.max(0, ...feedback.comments.map(o => Number(o.id.slice(3))))
  // The order of the keys is the order in the file.
  const comment: Comment = {
    id: `FB-${last + 1}`,
    kind: c.anchor === undefined ? 'document' : 'element',
    ...(c.anchor === undefined ? {} : { anchor: c.anchor }),
    ...(c.quote === undefined ? {} : { quote: c.quote }),
    reviewer: c.reviewer,
    date: c.date,
    text: c.text,
    state: 'open',
    ...(c.source === undefined ? {} : { source: c.source }),
  }
  const next = { ...feedback, comments: [...feedback.comments, comment] }
  const errors = feedbackErrors(next)
  if (errors.length) throw new UsageError(errors.join('\n'))
  write(dir, next)
  return comment
}

/**
 * Writes the state of one comment, and the result text of the owner.
 *
 * @throws UsageError for an unknown id or state, and for a closed state with no result.
 */
export function setState(dir: string, id: string, state: string, result?: string): Comment {
  const feedback = readFeedback(dir)
  const comment = feedback?.comments.find(c => c.id === id)
  if (!feedback || !comment) throw new UsageError(`${FILE} has no comment ${id}`)
  if (!isState(state)) throw new UsageError(`--state must be one of: ${STATES.join(', ')}`)
  if (state !== 'open' && !filled(result))
    throw new UsageError(`the state ${state} needs --result, the words of the owner`)
  comment.state = state
  if (state === 'open') delete comment.result
  else comment.result = result
  write(dir, feedback)
  return comment
}

// ---- The page ----

// A block that the build writes on its own lines, and a part that it writes in a line of the page.
const BLOCK = ['<!-- skillsaw:feedback -->', '<!-- /skillsaw:feedback -->\n'] as const
const PART = ['<!-- skillsaw:fb -->', '<!-- /skillsaw:fb -->'] as const
const BLOCKS = /<!-- skillsaw:feedback -->[\s\S]*?<!-- \/skillsaw:feedback -->\n/g
const PARTS = /<!-- skillsaw:fb -->[\s\S]*?<!-- \/skillsaw:fb -->/g
const QUOTES = /<mark class="fb-quote">([\s\S]*?)<\/mark>/g
const block = (html: string) => `${BLOCK[0]}\n${html}\n${BLOCK[1]}`
const part = (html: string) => `${PART[0]}${html}${PART[1]}`
const insert = (text: string, at: number, html: string) => text.slice(0, at) + html + text.slice(at)
const regexText = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Removes each part that an earlier build wrote for the feedback. The ids stay. */
function strip(text: string): string {
  return text
    .replace(BLOCKS, '')
    .replace(PARTS, '')
    .replace(QUOTES, (_, inner: string) => inner)
}

/** An element in the page text: its tag, and where its open tag, its content and its close tag start. */
interface Span {
  tag: string
  open: number
  inner: number
  close: number
}

/** Finds the element that starts with the open tag `m`. Undefined: the element has no close tag. */
function spanAt(text: string, m: RegExpExecArray): Span | undefined {
  const tag = m[1]!.toLowerCase()
  const inner = m.index + m[0].length
  const tags = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi')
  tags.lastIndex = inner
  let depth = 1
  for (let t = tags.exec(text); t; t = tags.exec(text)) {
    depth += t[1] ? -1 : 1
    if (depth === 0) return { tag, open: m.index, inner, close: t.index }
  }
  return undefined
}

function spanOf(text: string, id: string): Span | undefined {
  const m = new RegExp(`<([a-z][a-z0-9]*)\\b[^>]*\\sid="${regexText(id)}"[^>]*>`, 'i').exec(text)
  return m ? spanAt(text, m) : undefined
}

const hasId = (attrs: string) => /\sid\s*=/.test(attrs)

/** Gives an id to each paragraph, list item and figure of one free-text block that has none. */
function blockIds(html: string, section: string): string {
  const used = [...html.matchAll(new RegExp(`\\sid="${section}-p(\\d+)"`, 'g'))]
  let n = Math.max(0, ...used.map(m => Number(m[1])))
  return html.replace(/<(p|li|figure)\b([^>]*)>/gi, (all, tag: string, attrs: string) =>
    hasId(attrs) ? all : `<${tag}${attrs} id="${section}-p${++n}">`,
  )
}

/**
 * Gives a stable id to each element that can take a comment: each paragraph, list item and figure
 * of the words of the user (`<section>-p<n>`), and each mock-up (`mockup-<name>`). An element
 * keeps the id that it has, and a new element gets the next number of its section.
 */
function withIds(text: string): string {
  let out = text
  const blocks = /<(div)\b[^>]*\bclass="[^"]*\bauthored\b[^"]*"[^>]*>/gi
  for (let m = blocks.exec(out); m; m = blocks.exec(out)) {
    const div = spanAt(out, m)
    // The section of the block is the last section that starts before it.
    const section = [...out.slice(0, m.index).matchAll(/<section\b[^>]*\sid="([\w-]+)"/gi)].pop()
    if (!div || !section) continue
    const next = blockIds(out.slice(div.inner, div.close), section[1]!)
    out = out.slice(0, div.inner) + next + out.slice(div.close)
    blocks.lastIndex = div.inner + next.length
  }
  return out.replace(/<article\b([^>]*)>/gi, (all, attrs: string) => {
    const name = /\bdata-mockup="([\w-]+)"/.exec(attrs)?.[1]
    return name && /\bclass="[^"]*\bmockup\b/.test(attrs) && !hasId(attrs)
      ? `<article${attrs} id="mockup-${name}">`
      : all
  })
}

// How the page can write one character of a quote.
const FORMS: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '(?:"|&quot;)',
  "'": "(?:'|&#39;|&#x27;|&apos;)",
}

/** Marks the quote in the element, when the text of the element has it one time. */
function markQuote(text: string, id: string, quote: string): string {
  const span = spanOf(text, id)
  const words = quote.trim()
  if (!span || !words) return text
  const pattern = new RegExp(
    [...words.replace(/\s+/g, ' ')]
      .map(ch => (ch === ' ' ? '\\s+' : (FORMS[ch] ?? regexText(ch))))
      .join(''),
    'g',
  )
  const hits: { at: number; length: number }[] = []
  // Only the text between the tags: a quote never matches an attribute.
  for (const run of text.slice(span.inner, span.close).matchAll(/<[^>]*>|[^<]+/g)) {
    if (run[0].startsWith('<')) continue
    for (const hit of run[0].matchAll(pattern))
      hits.push({ at: span.inner + run.index + hit.index, length: hit[0].length })
  }
  if (hits.length !== 1) return text
  const { at, length } = hits[0]!
  return `${text.slice(0, at)}<mark class="fb-quote">${text.slice(at, at + length)}</mark>${text.slice(at + length)}`
}

/** The link with the count of comments on one element. It goes to the first of its rows. */
const marker = (on: Comment[]) =>
  `<a class="fb-n" href="#${on[0]!.id}">${count(on.length, 'comment')}</a>`

// The marker goes at the end of the text of these elements. In each other element it is a line.
const TEXT_TAGS = new Set(['p', 'li', 'figcaption', 'td', 'dd', 'h3', 'h4', 'span'])

/** Puts the marker on the element with the id. */
function addMarker(text: string, id: string, on: Comment[]): string {
  const span = spanOf(text, id)
  if (!span) return text
  if (TEXT_TAGS.has(span.tag)) return insert(text, span.close, part(` ${marker(on)}`))
  const line = part(`<p class="fb-at">${marker(on)}</p>`)
  const h2 = span.tag === 'section' ? text.indexOf('</h2>', span.inner) : -1
  return insert(text, h2 !== -1 && h2 < span.close ? h2 + '</h2>'.length : span.inner, line)
}

const NOUNS: Record<string, string> = { p: 'paragraph', li: 'item', figure: 'figure' }

/** The name of the place of an element for a reader: the title of its section, then its part. */
function placeName(node: Node): string {
  let section: Node | null = node
  while (section && section.tag !== 'section') section = section.parent
  const title = flat(section?.findAll('h2')[0]?.text() ?? '') || `#${node.attrs.id}`
  if (node === section) return title
  if (node.attrs['data-mockup']) return `${title}, mock-up ${node.attrs['data-mockup']}`
  const noun = NOUNS[node.tag]
  if (!noun || !section) return `${title}, ${node.attrs.id}`
  // The number is the position in the section now, so it is the number that a reader counts.
  const same = section
    .findAll(node.tag)
    .filter(n => n.attrs.id?.startsWith(`${section.attrs.id}-p`))
  return `${title}, ${noun} ${same.indexOf(node) + 1}`
}

const person = (c: Comment) => `<span data-ste="off">${escapeHtml(c.reviewer)}</span>`
const questionId = (c: Comment) => `oq-${c.id}`

/** The open questions that came from comments: the words of the owner, and who gave the comment. */
function questionList(questions: Comment[], onElement: (id: string) => Comment[]): string {
  const items = questions.map(c => {
    const on = onElement(questionId(c))
    return (
      `<li id="${questionId(c)}"><span data-ste="off">${escapeHtml(c.result ?? '')}</span> ` +
      `<a class="fb-from" href="#${c.id}">From feedback: ${person(c)}</a>` +
      `${on.length ? ` ${marker(on)}` : ''}</li>`
    )
  })
  return `<ul class="fb-questions">\n${items.join('\n')}\n</ul>`
}

function row(c: Comment, where: string): string {
  const quote = c.quote ? `<span class="fb-q">“${escapeHtml(c.quote)}”</span> ` : ''
  return (
    `<tr id="${c.id}"><td>${where}</td>` +
    `<td>${person(c)} <time>${escapeHtml(c.date)}</time></td>` +
    `<td class="fb-text" data-ste="off">${quote}${escapeHtml(c.text)}</td>` +
    `<td><span class="fb-state" data-state="${c.state}">${STATE_LABELS[c.state]}</span></td>` +
    `<td class="fb-text" data-ste="off">${escapeHtml(c.result ?? '')}</td></tr>`
  )
}

const tally = (comments: Comment[]) => {
  const open = comments.filter(c => c.state === 'open').length
  return `${open} open, ${comments.length - open} closed`
}

function section(comments: Comment[], where: (c: Comment) => string): string {
  return `<section id="feedback">
  <h2>Feedback</h2>
  <p>${count(comments.length, 'comment')}: ${tally(comments)}.</p>
  <div class="table-wrap"><table class="fb-table">
    <thead><tr><th scope="col">Where</th><th scope="col">From</th><th scope="col">Comment</th><th scope="col">State</th><th scope="col">Result</th></tr></thead>
    <tbody>
${comments.map(c => `      ${row(c, where(c))}`).join('\n')}
    </tbody>
  </table></div>
</section>`
}

/** What the page has for the anchors of the comments: its elements, and the questions from comments. */
function places(text: string, feedback: Feedback) {
  const doc = parse(text)
  const nodes = new Map<string, Node>()
  for (const n of doc.findAll()) if (n.attrs.id && !nodes.has(n.attrs.id)) nodes.set(n.attrs.id, n)
  const questions = feedback.comments.filter(c => c.state === 'for-prd')
  const fromQuestion = new Map(questions.map(c => [questionId(c), c]))
  return { doc, nodes, questions, fromQuestion }
}

/** One line for each comment whose anchor is the id of no element of the page. */
export function unknownAnchors(text: string, feedback: Feedback): string[] {
  const { nodes, fromQuestion } = places(withIds(strip(text)), feedback)
  return feedback.comments
    .filter(c => c.anchor !== undefined && !nodes.has(c.anchor) && !fromQuestion.has(c.anchor))
    .map(c => `${c.id}: no element has the id "${c.anchor}"`)
}

/**
 * Returns the idea page with the stable ids of its elements and with the feedback of the record:
 * the count in the header, the marker on each element with comments, the quoted words, the open
 * questions from comments, and the section "Feedback". It first removes what an earlier build
 * wrote, so a second build gives the same text. With no comment, the page gets only the ids.
 */
export function applyFeedback(text: string, feedback: Feedback | undefined): string {
  let out = withIds(strip(text))
  const comments = feedback?.comments ?? []
  if (!feedback || !comments.length) return out
  const { doc, nodes, questions, fromQuestion } = places(out, feedback)
  const onElement = (id: string) => comments.filter(c => c.anchor === id)
  const title = (id: string) => flat(doc.byId(id)?.findAll('h2')[0]?.text() ?? '')
  const where = (c: Comment): string => {
    if (c.anchor === undefined) return 'The document'
    const node = nodes.get(c.anchor)
    const from = fromQuestion.get(c.anchor)
    const name = node
      ? placeName(node)
      : from && `${title('open-questions') || 'Open questions'}, question from ${from.id}`
    return name
      ? `<a href="#${escapeHtml(c.anchor)}">${escapeHtml(name)}</a>`
      : `<code>${escapeHtml(c.anchor)}</code>: element not found`
  }
  const rows = section(comments, where)

  // The quotes first: a marker adds text to its element.
  for (const c of comments)
    if (c.anchor && c.quote && nodes.has(c.anchor)) out = markQuote(out, c.anchor, c.quote)
  for (const id of new Set(comments.flatMap(c => (c.anchor ? [c.anchor] : []))))
    if (nodes.has(id)) out = addMarker(out, id, onElement(id))

  const header = out.indexOf('</header>')
  if (header !== -1)
    out = insert(
      out,
      header,
      block(`<p class="fb-count"><a href="#feedback">Feedback: ${tally(comments)}</a></p>`),
    )
  const open = spanOf(out, 'open-questions')
  if (open && questions.length)
    out = insert(out, open.close, block(questionList(questions, onElement)))
  const next =
    /<section\b[^>]*\sid="(?:interview|changelog)"/.exec(out)?.index ?? out.indexOf('</main>')
  return next === -1 ? out : insert(out, next, block(rows))
}
