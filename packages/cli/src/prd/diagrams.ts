// The Mermaid sources of a page: which elements a reader can click, and the checks of each figure.uml.
// These are line rules, not a Mermaid parser. They can tell that an element has no explanation.
// They cannot tell that the syntax is correct.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import type { Node } from '../core/html'
import { broken, type Rule } from './check-base'

import {
  DIAGRAM_STATES,
  DIFF_MARK,
  MERMAID_TYPES,
  diagramElements,
  firstKeyword,
  sequenceAliases,
} from './diagrams-mermaid'

/** Returns an error for a `path[:line[-line]]` reference that is not in the repo, or undefined. */
export function checkPath(ref: string, root: string): string | undefined {
  const m = /^(.+?)(?::(\d+)(?:-(\d+))?)?$/.exec(ref.trim())
  if (!m) return `bad path reference ${JSON.stringify(ref)}`
  if (isAbsolute(m[1]!)) return `cited path must be relative to the repo root: ${ref}`
  const target = resolve(root, m[1]!)
  if (!inside(target, root)) return `cited path is outside the repo: ${ref}`
  if (!existsSync(target)) return `cited path does not exist: ${ref}`
  return lineRangeError(target, ref, m[2], m[3])
}

/** Returns an error for a cited line range that runs backwards or is past the end of the file. */
function lineRangeError(
  target: string,
  ref: string,
  from: string | undefined,
  to: string | undefined,
): string | undefined {
  if (from === undefined) return undefined
  const first = Number(from)
  const last = Number(to ?? from)
  if (first < 1) return `a cited line must be 1 or more: ${ref}`
  if (first > last) return `cited line range runs backwards: ${ref}`
  return statSync(target).isFile() && last > lineCount(target)
    ? `cited line is past the end of the file: ${ref}`
    : undefined
}

const lineCount = (file: string): number =>
  readFileSync(file, 'utf8')
    .replace(/\r?\n$/, '')
    .split('\n').length

/** True when `target` is `root` or a path in it. */
export function inside(target: string, root: string): boolean {
  const rel = relative(resolve(root), resolve(target))
  return !rel.startsWith('..') && !isAbsolute(rel)
}

export const mermaidSources = (fig: Node): Node[] =>
  fig.findAll('script').filter(s => s.attrs.type === 'text/x-mermaid')

/** The `uml-details` of a figure, or `{}` when the JSON is bad or is not an object. */
export function readDetails(fig: Node): { details: Record<string, unknown>; error?: string } {
  let read: ReturnType<typeof readDetails> = { details: {} }
  for (const sc of fig.findAll('script', 'uml-details')) {
    // An error stays when a later script is good.
    const { error } = read
    read = parseDetails(sc.text())
    if (error && !read.error) read = { details: {}, error }
  }
  return read
}

function parseDetails(text: string): ReturnType<typeof readDetails> {
  try {
    const value: unknown = JSON.parse(text)
    return isObject(value)
      ? { details: value }
      : { details: {}, error: 'details must be an object keyed by node id or label' }
  } catch (e) {
    return { details: {}, error: `details are not valid JSON: ${(e as Error).message}` }
  }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const filled = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

/** Records that a node cites a path. The section of the node keeps the citation. */
type Cite = (node: Node, ref: string) => void

/** What the check of one entry of `uml-details` reads. */
interface DetailCtx {
  reqIds: string[]
  cite: Cite
}

/** True when the source marks changes and the reader has no current source to compare with. */
function needsCurrent(fig: Node, sources: Node[], kind: string): boolean {
  // `data-new` on the figure: the part is all new, so there is nothing to compare with.
  if (kind !== 'standard' || 'data-new' in fig.attrs) return false
  const hasCurrent = sources.some(s => s.attrs['data-state'] === 'current')
  return !hasCurrent && sources.some(s => DIFF_MARK.test(s.text()))
}

/** The errors of the data-state of each source, the default state and the diff marks. */
function stateErrors(fig: Node, fid: string, sources: Node[], kind: string): string[] {
  const states = sources.map(s => s.attrs['data-state'] ?? 'current')
  const start = fig.attrs['data-default']
  return broken([
    ...states.map((st): Rule => [
      DIAGRAM_STATES.includes(st),
      `${fid} has unknown data-state "${st}"`,
    ]),
    [states.length === new Set(states).size, `${fid} repeats a data-state`],
    [!start || states.includes(start), `${fid} data-default="${start}" has no matching source`],
    [
      !needsCurrent(fig, sources, kind),
      `${fid} marks elements added, changed or removed but has no current source; ` +
        'add a data-state="current" source so that readers can compare, or data-new if all of the diagram is new',
    ],
  ])
}

/** The errors of the figure itself: id, title, sources, states and Mermaid types. */
function figureShapeErrors(fig: Node, fid: string, sources: Node[], kind: string): string[] {
  const types = sources.map(sc => firstKeyword(sc.text()))
  return [
    ...broken([
      [fig.attrs.id, 'a figure.uml has no id'],
      [fig.attrs['data-title'], `${fid} has no data-title`],
      [sources.length, `${fid} has no <script type="text/x-mermaid"> source`],
    ]),
    ...stateErrors(fig, fid, sources, kind),
    ...types
      .filter(kw => !MERMAID_TYPES.has(kw))
      .map(kw => `${fid} starts with unknown Mermaid diagram type "${kw}"`),
  ]
}

/** The errors of one entry of `uml-details`. A cited path goes to `ctx.cite`. */
function detailErrors(fig: Node, at: string, d: unknown, ctx: DetailCtx): string[] {
  if (!isObject(d)) return [`${at} must be an object`]
  // Only a string with text shows on the page: null, a number or a list is a missing field.
  const missing = ['title', 'summary', 'body'].filter(f => !filled(d[f]))
  const errors = missing.length ? [`${at} is missing ${missing.join(', ')}`] : []
  const list = (name: string): string[] => {
    const value = d[name] ?? []
    if (Array.isArray(value) && value.every(v => typeof v === 'string')) return value as string[]
    errors.push(`${at}.${name} must be a list of strings`)
    return []
  }
  const unknown = list('reqs').filter(r => !ctx.reqIds.includes(r))
  errors.push(...unknown.map(r => `${at} links unknown requirement ${r}`))
  for (const p of list('paths')) ctx.cite(fig, p)
  return errors
}

/** A reader can click each element, so each element needs an explanation. */
function explanationErrors(
  fid: string,
  sources: Node[],
  details: Record<string, unknown>,
): string[] {
  return sources.flatMap(sc => {
    const elements = diagramElements(sc.text())
    if (!elements) return []
    const aliases = sequenceAliases(sc.text())
    const missing = [...elements]
      .filter(k => !Object.hasOwn(details, k) && !Object.hasOwn(details, aliases.get(k) ?? ''))
      .sort()
    if (!missing.length) return []
    const names = missing.map(k => (/^\d+$/.test(k) ? `step ${k}` : k)).join(', ')
    return [
      `${fid} (${sc.attrs['data-state'] ?? 'current'}) has no explanation in uml-details for: ${names}`,
    ]
  })
}

function figureErrors(fig: Node, kind: string, ctx: DetailCtx): string[] {
  const fid = fig.attrs.id || '(figure without id)'
  const sources = mermaidSources(fig)
  const errors = figureShapeErrors(fig, fid, sources, kind)
  const { details, error } = readDetails(fig)
  if (error) errors.push(`${fid} ${error}`)
  for (const [key, d] of Object.entries(details))
    errors.push(...detailErrors(fig, `${fid} details[${JSON.stringify(key)}]`, d, ctx))
  return [...errors, ...explanationErrors(fid, sources, details)]
}

/**
 * Checks each `figure.uml` and each cited path of a page.
 * Returns the errors and the cited paths of each section id.
 */
export function checkDiagrams(
  doc: Node,
  root: string,
  reqIds: string[],
  kind = 'standard',
): { errors: string[]; cited: Map<string, string[]> } {
  const cited = new Map<string, string[]>()
  const cite: Cite = (node, ref) => {
    let n: Node | null = node
    while (n && !(n.tag === 'section' && n.attrs.id)) n = n.parent
    const where = n?.attrs.id ?? ''
    cited.set(where, [...(cited.get(where) ?? []), ref])
  }
  for (const code of doc.findAll('code', 'path')) cite(code, code.text())

  const errors = doc
    .findAll('figure', 'uml')
    .flatMap(fig => figureErrors(fig, kind, { reqIds, cite }))
  errors.push(...[...cited.values()].flat().flatMap(ref => checkPath(ref, root) ?? []))
  return { errors, cited }
}

export {
  DIAGRAM_STATES,
  diagramBodies,
  diagramDiff,
  diagramElements,
  firstKeyword,
  sequenceAliases,
} from './diagrams-mermaid'
