// A template is a Markdown page that the team edits in its doc target. Each heading 2 is one
// section of the page. An `<agent>` block holds the instructions for the agent that does the
// interview, as labelled lines. A `[…]` spot holds example text in the form of the answer.
import { readFileSync } from 'node:fs'
import { SECTIONS as ADR } from '../adr/adr'
import { BUG_SECTIONS } from '../bug/bug'
import { assetDir } from '../core/paths'
import { SECTIONS as IDEA } from '../idea/idea'
import { SECTIONS as ONE_PAGER } from '../one-pager/one-pager'
import { OPTIONAL_SECTIONS, SECTIONS as PRD } from '../prd/check-base'

/** The kinds of page that can have a template. */
export const TEMPLATE_KINDS = ['idea', 'prd', 'adr', 'one-pager', 'bug'] as const
export type TemplateKind = (typeof TEMPLATE_KINDS)[number]

export const TEMPLATE_DIR = '.skillsaw/templates'

// The CLI or a later skill writes these sections, so a template does not have them.
const MANAGED = ['interview', 'changelog', 'mockups', 'media', 'repro', 'fix']
const ALL: Record<TemplateKind, string[]> = {
  idea: IDEA,
  prd: PRD,
  adr: ADR,
  'one-pager': ONE_PAGER,
  bug: BUG_SECTIONS,
}
// `compliance` is necessary only when the config has regimes, and `check` decides that.
const OPTIONAL = [...OPTIONAL_SECTIONS, 'compliance']

export interface Question {
  ask: string
  options: string[]
  followUp: string[]
  skip: string[]
}
export interface AgentBlock {
  read: string[]
  write: string[]
  skip: string[]
  questions: Question[]
}
export interface TemplateSection {
  /** The id of the section on the page: the id of the kind, or `t-<title>` for a new section. */
  id: string
  title: string
  emoji: string
  /** True when the kind has this section. */
  known: boolean
  optional: boolean
  agent?: AgentBlock
  /** The example text of each `[…]` spot. */
  spots: string[]
}
export interface Template {
  kind: TemplateKind
  /** The block before the first section: it applies to all the interview. */
  page?: AgentBlock
  sections: TemplateSection[]
  /** The necessary sections of the kind that the template does not have. The page keeps them. */
  kept: string[]
  problems: string[]
}

const flat = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** The id of each section of the kind, by its id and by its title on the page, with no case. */
function knownIds(kind: TemplateKind): Map<string, string> {
  const html = readFileSync(assetDir(kind, 'template.html'), 'utf8')
  const out = new Map<string, string>()
  for (const id of ALL[kind].filter(s => !MANAGED.includes(s))) {
    out.set(flat(id), id)
    const title = new RegExp(`<section id="${id}"[^>]*>\\s*<h2[^>]*>([^<]+)</h2>`).exec(html)
    if (title) out.set(flat(title[1]!), id)
  }
  return out
}

const LABELS = ['Read', 'Ask', 'Options', 'Skip when', 'Follow-up', 'Write']
const LABEL = new RegExp(`^(${LABELS.join('|')}):\\s*(.*)$`, 'i')
const OTHER_LABEL = /^(\p{Lu}[\p{L} -]{0,20}):(\s|$)/u
// A tool can give the tags with a backslash or as entities.
const TAG = (close: string) =>
  new RegExp(`^\\s*(?:\\\\?<|&lt;)${close}agent(?:\\\\?>|&gt;)\\s*$`, 'i')
const OPEN = TAG('')
const CLOSE = TAG('/')
const HEADING = /^##\s+(.+?)\s*#*\s*$/
const EMOJI = /^(\p{Extended_Pictographic}️?)\s*/u
const OPTIONAL_MARK = /\s*\(optional\)\s*$/i
// Not a link `[a](b)`, not a reference `[a][b]`, and not a task box `[ ]` or `[x]`.
const SPOT = /\[([^[\]]{2,})\](?![([])/g

const emptyBlock = (): AgentBlock => ({ read: [], write: [], skip: [], questions: [] })

/** Reads one line of an agent block into `block`. Returns the problem of the line, or ''. */
function readLine(block: AgentBlock, last: { list?: string[] }, raw: string): string {
  const line = raw
    .trim()
    .replace(/^[-*]\s+/, '')
    .replace(/\\$/, '')
    .trim()
  if (!line) return ''
  const m = LABEL.exec(line)
  if (!m) {
    const other = OTHER_LABEL.exec(line)
    if (other)
      return `"${other[1]}:" is not a label of an agent block; use ${LABELS.slice(0, -1).join(', ')} or Write`
    if (!last.list?.length) return 'an agent block starts with a label, for example "Ask:"'
    last.list[last.list.length - 1] += ` ${line}`
    return ''
  }
  const label = LABELS.find(l => l.toLowerCase() === m[1]!.toLowerCase())!
  const value = m[2]!.trim()
  const question = block.questions.at(-1)
  if (label === 'Ask') {
    block.questions.push({ ask: value, options: [], followUp: [], skip: [] })
    last.list = undefined
    return ''
  }
  if ((label === 'Options' || label === 'Follow-up') && !question)
    return `"${label}:" must come after an "Ask:" line`
  if (label === 'Options') {
    question!.options.push(...value.split('|').flatMap(o => (o.trim() ? [o.trim()] : [])))
    last.list = undefined
    return ''
  }
  last.list =
    label === 'Read'
      ? block.read
      : label === 'Write'
        ? block.write
        : label === 'Follow-up'
          ? question!.followUp
          : (question ?? block).skip
  last.list.push(value)
  return ''
}

function heading(text: string, known: Map<string, string>): TemplateSection {
  const emoji = EMOJI.exec(text)?.[1] ?? ''
  const rest = text.replace(EMOJI, '')
  const title = rest.replace(OPTIONAL_MARK, '').trim()
  const id = known.get(flat(title))
  const slug = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
    .replace(/^-|-$/g, '')
  return {
    id: id ?? `t-${slug}`,
    title,
    emoji,
    known: id !== undefined,
    optional: OPTIONAL_MARK.test(rest),
    spots: [],
  }
}

/** Reads the Markdown of a template. A template with `problems` is not valid. */
export function parseTemplate(text: string, kind: TemplateKind): Template {
  const known = knownIds(kind)
  const out: Template = { kind, sections: [], kept: [], problems: [] }
  let section: TemplateSection | undefined
  let open = 0
  let fence = false
  let last: { list?: string[] } = {}
  const problem = (n: number, message: string) => out.problems.push(`line ${n}: ${message}`)

  text.split('\n').forEach((line, i) => {
    const n = i + 1
    if (open) {
      if (CLOSE.test(line)) return void (open = 0)
      const target = section ? (section.agent ??= emptyBlock()) : (out.page ??= emptyBlock())
      const bad = readLine(target, last, line)
      if (bad) problem(n, bad)
      return
    }
    if (/^\s*(```|~~~)/.test(line)) return void (fence = !fence)
    if (fence) return
    if (OPEN.test(line)) {
      open = n
      last = {}
      return
    }
    const h = HEADING.exec(line)
    if (h) {
      section = heading(h[1]!, known)
      if (out.sections.some(s => s.id === section!.id))
        problem(n, `the section "${section.title}" is in the template two times`)
      out.sections.push(section)
      return
    }
    const plain = line.replace(/`[^`]*`/g, '').replace(/\\([[\]])/g, '$1')
    for (const m of plain.matchAll(SPOT)) section?.spots.push(m[1]!.trim())
  })
  if (open) problem(open, 'the <agent> block has no </agent>')

  const have = new Set(out.sections.map(s => s.id))
  out.kept = ALL[kind].filter(
    id => !MANAGED.includes(id) && !have.has(id) && !(kind === 'prd' && OPTIONAL.includes(id)),
  )
  return out
}

/** The default template of a kind: the sections of the page and the questions of its skill. */
export function defaultTemplate(kind: TemplateKind): string {
  return readFileSync(assetDir('template', `${kind}.md`), 'utf8')
}
