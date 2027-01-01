// Reads the text of Mermaid sources: the diagram type, the elements and the bodies.
export const DIAGRAM_STATES = ['current', 'proposed']
export const MERMAID_TYPES = new Set([
  'flowchart',
  'graph',
  'sequenceDiagram',
  'classDiagram',
  'stateDiagram',
  'stateDiagram-v2',
  'erDiagram',
  'journey',
  'gantt',
  'pie',
  'quadrantChart',
  'requirementDiagram',
  'gitGraph',
  'C4Context',
  'C4Container',
  'C4Component',
  'C4Dynamic',
  'C4Deployment',
  'mindmap',
  'timeline',
  'sankey',
  'sankey-beta',
  'xychart',
  'xychart-beta',
  'block',
  'block-beta',
  'packet',
  'packet-beta',
  'kanban',
  'architecture',
  'architecture-beta',
  'radar-beta',
  'treemap-beta',
])
export const DIFF_MARK =
  /:::(added|changed|removed)\b|^\s*(class|cssClass)\s+.+\s(added|changed|removed)\b/m

export const braces = (line: string) =>
  (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0)

/** The source with no front matter. A front matter with no end hides all of the source. */
function withoutFrontMatter(code: string): string {
  const lines = code.split('\n')
  const isMark = (l: string) => l.trim() === '---'
  const start = lines.findIndex(l => l.trim())
  if (start === -1 || !isMark(lines[start]!)) return code
  const end = lines.findIndex((l, i) => i > start && isMark(l))
  return end === -1 ? '' : lines.slice(end + 1).join('\n')
}

/** The lines of the source that are not empty, after front matter, with no `%%` comments. */
const statements = (code: string): string[] =>
  withoutFrontMatter(code)
    .split('\n')
    .filter(l => l.trim() && !l.trim().startsWith('%%'))

/** The diagram type: the first word of the source, after front matter and `%%` comments. */
export function firstKeyword(code: string): string {
  const [line = ''] = statements(code)
  return line.trim().split(/\s+/)[0]!.replace(/;+$/, '')
}

/** The source lines after the line of the diagram type, with no empty lines and no `%%` comments. */
export function bodyLines(code: string): string[] {
  const [first = '', ...lines] = statements(code)
  const rest = first.split(';').slice(1).join(';') // the one-line form: `graph TD; A-->B`
  return [...(rest.trim() ? [rest] : []), ...lines]
}

/** The statements that name no node: styles, clicks and settings. */
// (?![\w-]) and not \b: `end-svc` and `style-guide` are node ids, not keywords
const FLOW_SKIP =
  /^\s*(classDef|class|style|linkStyle|click|direction|end|accTitle|accDescr)(?![\w-])/

/** The statement with no labels, no shapes and no classes: only ids and arrows. */
function withoutShapes(statement: string): string {
  let s = statement.replace(/"[^"]*"/g, '')
  s = s.replace(/\|[^|]*\|/g, '') // edge labels -->|x|
  // edge labels -- x -->, which can contain dashes; the start must be `--` alone, not a part of `---`
  s = s.replace(
    /(?<![-=.])(--|==|-\.)(?![->=.])\s+.+?\s+(-->|==>|\.->|---|===|-\.-|--[ox])/g,
    ' $2',
  )
  s = s.replace(/@\{[^}]*\}/g, '') // A@{ shape: cyl }
  s = s.replace(/(?<=\w)>[^[\]]*\]/g, '') // asymmetric A>flag]
  for (let prev = ''; prev !== s;) {
    prev = s // remove node shapes and their labels, from the inside
    s = s.replace(/\[[^[\]]*\]|\([^()]*\)|\{[^{}]*\}/g, '')
  }
  return s.replace(/:::[\w-]+/g, '')
}

/** The node ids, or the subgraph id, of one statement of a flowchart. */
function flowchartIds(statement: string): string[] {
  if (FLOW_SKIP.test(statement)) return []
  if (/^\s*subgraph\s+"/.test(statement)) return [] // a quoted title has no id for an explanation
  const sub = /^\s*subgraph\s+([\w-]+)/.exec(statement)
  if (sub) return [sub[1]!]
  // An x/o arrowhead before the arrow counts only when it is alone (`A x--x B`), so Repo-->Inbox keeps its o.
  return withoutShapes(statement)
    .split(/(?:(?<=\s)[xo]|<)?[-=.]{2,}[->xo]?|&|\s+/)
    .filter(tok => /^[A-Za-z_][\w-]*$/.test(tok))
}

export function flowchartElements(lines: string[]): Set<string> {
  // A `;` in a quoted label does not end the statement. The quotes stay for the subgraph rule.
  const masked = lines.map(l => l.replace(/"[^"]*"/g, m => m.replaceAll(';', ',')))
  const all = masked.flatMap(l => l.split(';')).filter(st => st.trim())
  return new Set(all.flatMap(flowchartIds))
}

const SEQ_STROKE = '-{1,2}'
const SEQ_HEAD = '(?:>>?|x|\\))'
export const SEQ_ARROW = `(?:<<)?${SEQ_STROKE}${SEQ_HEAD}[+-]?`
export const SEQ_MESSAGE = new RegExp(`^\\s*([^\\s:]+?)\\s*${SEQ_ARROW}\\s*([^\\s:]+)\\s*:`)

/** Participant or actor id to its label, for `participant API as UploadService`. */
export function sequenceAliases(code: string): Map<string, string> {
  return new Map(
    [...code.matchAll(/^\s*(?:participant|actor)\s+(\S+)\s+as\s+(.+)$/gm)].map(m => [
      m[1]!,
      m[2]!.trim(),
    ]),
  )
}

export function sequenceElements(lines: string[]): Set<string> {
  const found = new Set<string>()
  let messages = 0
  for (const ln of lines) {
    const who = /^\s*(?:participant|actor)\s+(\S+)/.exec(ln)
    const msg = who ? null : SEQ_MESSAGE.exec(ln)
    if (who) found.add(who[1]!)
    else if (msg) {
      found.add(msg[1]!).add(msg[2]!)
      messages++
    }
  }
  for (let i = 1; i <= messages; i++) found.add(String(i))
  return found
}

export const CLASS_REL =
  '<\\|--|--\\|>|\\*--|--\\*|o--|--o|<--|-->|<\\.\\.|\\.\\.>|\\.\\.\\|>|<\\|\\.\\.|--|\\.\\.'
export const CLASS_LINK = new RegExp(
  `^\\s*(\\w+)\\s*(?:"[^"]*"\\s*)?(?:${CLASS_REL})\\s*(?:"[^"]*"\\s*)?(\\w+)`,
)

/** The class names that one line of a class diagram gives. */
export function classNames(ln: string): string[] {
  const cls = /^\s*class\s+(\w+)/.exec(ln)
  if (cls) return [cls[1]!]
  const rel = CLASS_LINK.exec(ln)
  if (rel) return [rel[1]!, rel[2]!]
  const member = /^\s*(\w+)\s*:/.exec(ln)
  return member ? [member[1]!] : []
}

export function classElements(lines: string[]): Set<string> {
  const found = new Set<string>()
  let depth = 0
  for (const ln of lines) {
    if (depth) {
      depth += braces(ln)
      continue
    }
    if (
      /^\s*(cssClass|classDef|note|style|direction|click|link|callback|accTitle|accDescr)\b/.test(
        ln,
      )
    )
      continue
    for (const name of classNames(ln)) found.add(name)
    depth += braces(ln)
  }
  return found
}

export const STATE_SKIP = /^((classDef|class|note|direction|accTitle|accDescr)\b|end note|--$|\})/

/** The state names that one line of a state diagram gives. */
export function stateNames(s: string): string[] {
  const named = /^state\s+"[^"]*"\s+as\s+(\w+)/.exec(s) ?? /^state\s+(\w+)/.exec(s)
  if (named) return [named[1]!]
  const move = /^(\[\*\]|\w+)\s*-->\s*(\[\*\]|\w+)/.exec(s)
  if (move) return [move[1]!, move[2]!].filter(x => x !== '[*]')
  const label = /^(\w+)\s*:/.exec(s)
  return label ? [label[1]!] : []
}

export function stateElements(lines: string[]): Set<string> {
  const found = new Set<string>()
  let inNote = false
  for (const ln of lines) {
    const s = ln.trim()
    if (inNote || /^note\b[^:]*$/.test(s)) {
      inNote = s !== 'end note' // a block note goes to `end note`; its text is not states
      continue
    }
    if (!s || STATE_SKIP.test(s)) continue
    for (const name of stateNames(s)) found.add(name)
  }
  return found
}

export function erElements(lines: string[]): Set<string> {
  const found = new Set<string>()
  let depth = 0
  for (const ln of lines) {
    if (depth) {
      depth += braces(ln)
      continue
    }
    const rel = /^\s*"?([\w-]+)"?\s+\S*(?:--|\.\.)\S*\s+"?([\w-]+)"?\s*:/.exec(ln)
    if (rel) {
      found.add(rel[1]!).add(rel[2]!)
      continue // cardinality marks such as o{ are not blocks
    }
    const entity = /^\s*([\w-]+)\s*\{/.exec(ln)
    if (entity) found.add(entity[1]!)
    depth += braces(ln)
  }
  return found
}

export const GANTT_SETTINGS =
  /^\s*(title|dateFormat|axisFormat|tickInterval|excludes|includes|todayMarker|weekday|inclusiveEndDates|topAxis|displayMode|accTitle|accDescr)\b/

/** Section names and task names (the text before the colon). */
export function ganttElements(lines: string[]): Set<string> {
  const found = new Set<string>()
  for (const ln of lines) {
    if (GANTT_SETTINGS.test(ln)) continue
    const m = /^\s*section\s+(.+?)\s*$/.exec(ln) ?? /^\s*([^:]+?)\s*:/.exec(ln)
    if (m) found.add(m[1]!)
  }
  return found
}

export const EXTRACTORS: Record<string, (lines: string[]) => Set<string>> = {
  flowchart: flowchartElements,
  graph: flowchartElements,
  sequenceDiagram: sequenceElements,
  classDiagram: classElements,
  stateDiagram: stateElements,
  'stateDiagram-v2': stateElements,
  erDiagram: erElements,
  gantt: ganttElements,
}

/**
 * Each element that a reader can click, as a `uml-details` key. Sequence messages are "1", "2", ….
 * Returns null for a diagram type that has no element rules (C4, journey and others).
 */
export function diagramElements(code: string): Set<string> | null {
  const extract = EXTRACTORS[firstKeyword(code)]
  return extract ? extract(bodyLines(code)) : null
}

export const WORD = '[A-Za-z_][\\w-]*'
export const ARROW =
  '(?:<\\|--|\\*--|o--|-->|--\\*|--o|--\\|>|--|\\.\\.>|\\.\\.\\|>|<\\.\\.|\\.\\.)'

/** Adds an entity or a class, with a part of its body when the match has one. */
type AddBody = (name: string, body?: string) => void
type FindAll = (source: string) => Iterable<RegExpMatchArray>

const flat = (s: string): string => s.split(/\s+/).filter(Boolean).join(' ')

function erBodies(all: FindAll, add: AddBody): void {
  for (const m of all(`^\\s*(${WORD})\\s+[|}{o.\\-]+\\s+(${WORD})\\s*:`)) {
    add(m[1]!)
    add(m[2]!)
  }
  for (const m of all(`^\\s*(${WORD})(?:\\[[^\\]]*\\])?\\s*\\{([^}]*)\\}`)) add(m[1]!, flat(m[2]!))
}

function classBodies(all: FindAll, add: AddBody): void {
  for (const m of all(`^\\s*class\\s+(${WORD})(?:\\s*\\{([^}]*)\\})?`))
    add(m[1]!, m[2] === undefined ? undefined : flat(m[2]))
  for (const m of all(`^\\s*(${WORD})\\s*:\\s*(.+)$`)) add(m[1]!, m[2]!.trim())
  for (const m of all(`^\\s*(${WORD})\\s*(?:"[^"]*"\\s*)?${ARROW}\\s*(?:"[^"]*"\\s*)?(${WORD})`)) {
    add(m[1]!)
    add(m[2]!)
  }
}

/** The ER entities or classes of a source, and the attributes or members of each as one string. */
export function diagramBodies(
  type: string,
  code: string,
): { names: Set<string>; bodies: Map<string, string> } {
  const names = new Set<string>()
  const bodies = new Map<string, string>()
  const add: AddBody = (n, body) => {
    names.add(n)
    if (body !== undefined) bodies.set(n, [bodies.get(n), body].filter(Boolean).join(' '))
  }
  const text = withoutFrontMatter(code)
  const all: FindAll = source => text.matchAll(new RegExp(source, 'gm'))
  if (type === 'erDiagram') erBodies(all, add)
  else {
    classBodies(all, add)
    names.delete('class')
    names.delete('cssClass')
  }
  return { names, bodies }
}

/** The ER entities or classes that two sources add, change and remove. `diagramDiff` in prd.js does the same. */
export function diagramDiff(
  type: string,
  current: string,
  proposed: string,
): Record<'added' | 'changed' | 'removed', string[]> {
  const c = diagramBodies(type, current)
  const p = diagramBodies(type, proposed)
  return {
    added: [...p.names].filter(n => !c.names.has(n)).sort(),
    changed: [...p.names]
      .filter(n => c.names.has(n) && (c.bodies.get(n) ?? '') !== (p.bodies.get(n) ?? ''))
      .sort(),
    removed: [...c.names].filter(n => !p.names.has(n)).sort(),
  }
}

/** A work item of a PRD, as the gantt of the work items reads it. */
export interface GanttItem {
  id: string
  team: string
  estimate: number
  depends: string[]
}

/**
 * The work items as a Mermaid gantt: one section for each team, each bar as long as its points,
 * after the items that it depends on. `workGantt` in prd.js does the same.
 */
export function workGantt(items: GanttItem[]): string {
  const teams = [...new Set(items.map(teamOf))]
  const sections = teams.flatMap(team => [
    `  section ${team.replace(/[:;#]/g, ' -').replace(/\s+/g, ' ').trim()}`,
    ...items.filter(i => teamOf(i) === team).map(ganttBar),
  ])
  return [...GANTT_HEAD, ...sections].join('\n')
}

const teamOf = (item: GanttItem): string => item.team || 'Unassigned'

/** One bar: it starts after the items that it depends on, or on a date that the page hides. */
function ganttBar(i: GanttItem): string {
  const gid = (id: string) => id.toLowerCase().replace(/[^a-z0-9]/g, '')
  const start = i.depends.length ? `after ${i.depends.map(gid).join(' ')}` : '2026-01-05'
  return `  ${i.id} :${gid(i.id)}, ${start}, ${Math.max(1, +i.estimate || 0)}d`
}

const GANTT_HEAD = [
  '---',
  'config:',
  '  gantt:',
  '    barHeight: 22',
  '    barGap: 6',
  '    fontSize: 13',
  '    sectionFontSize: 13',
  '    leftPadding: 110',
  '    rightPadding: 40',
  '    topPadding: 36',
  '    useWidth: 1100',
  '---',
  'gantt',
  '  dateFormat YYYY-MM-DD',
  '  axisFormat %d',
  '  todayMarker off',
]
