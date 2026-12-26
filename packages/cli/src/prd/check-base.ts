import { UsageError } from '../core/command'
import { loadConfig } from '../core/config'
import { type Node } from '../core/html'

export const SECTIONS = [
  'summary',
  'glossary',
  'problem',
  'goals',
  'customers',
  'stakeholders',
  'users',
  'current-state',
  'proposed',
  'ui',
  'requirements',
  'tests',
  'data-api',
  'security',
  'compliance',
  'observability',
  'rollout',
  'work-items',
  'future-work',
  'alternatives',
  'risks',
  'open-questions',
  'interview',
  'changelog',
]
// A greenfield PRD has no current state: the landscape that the work connects to replaces it.
export const SECTIONS_BY_KIND: Record<string, string[]> = {
  standard: SECTIONS,
  greenfield: SECTIONS.map(s => (s === 'current-state' ? 'landscape' : s)),
}
/** A PRD can leave out these sections. A section that is there keeps its rules. */
export const OPTIONAL_SECTIONS = [
  'glossary',
  'customers',
  'stakeholders',
  'current-state',
  'observability',
  'future-work',
  'alternatives',
  'tests',
]
export const STATUSES = ['approved', 'building', 'draft', 'in-review', 'shipped', 'superseded']
/** No regime applies unless `.skillsaw/config.json` names it: a repo with no personal data gets no compliance table. */
export const DEFAULT_REGIMES: string[] = []
export const REQ_ID = /^(FR|NFR)-\d+$/
export const GHERKIN = ['Given', 'When', 'Then', 'And', 'But']
export const PRIMARY = ['Given', 'When', 'Then']
export const HTTP_METHODS = ['DELETE', 'GET', 'PATCH', 'POST', 'PUT']
/** What a card of the API subsection describes. `http` is the default. */
export const API_KINDS = ['command', 'function', 'http']
export const CHANGE_KINDS = ['added', 'changed', 'removed']
export const DECISION_KINDS = ['product', 'technical'] // the cards are in this order
export const HTTPS = /^https:\/\/[^\s"'<>]+$/
export const ADR_HREF = /^(\.\.\/)+[\w./-]*\d{4}-[a-z0-9-]+\/index\.html$/

export const words = (el: Node, name: string): string[] =>
  (el.attrs[name] ?? '').split(/\s+/).filter(Boolean)
export const hasText = (nodes: Node[]): boolean => nodes.some(n => n.text().trim() !== '')
export const sectionOf = (doc: Node, id: string): Node | undefined =>
  doc.findAll('section').find(s => s.attrs.id === id)

/** One rule of a check: true when it is met, and the error when it is not. */
export type Rule = [ok: unknown, error: string]

/** The errors of the rules that are not met, in the order of the list. */
export const broken = (rules: Rule[]): string[] => rules.filter(([ok]) => !ok).map(([, e]) => e)

/** The text of an attribute with no space at its ends, or ''. */
export const attrText = (el: Node, name: string): string => (el.attrs[name] ?? '').trim()

/** The text of a section without its `h2`. */
export function sectionBody(sec: Node): string {
  return sec.children
    .filter(c => typeof c === 'string' || c.tag !== 'h2')
    .map(c => (typeof c === 'string' ? c : c.text()))
    .join('')
    .trim()
}

/** The key of a compliance regime in `data-regime`: "CCPA/CPRA" gives `ccpa-cpra`. */
export const regimeKey = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** The `prd` keys of `.skillsaw/config.json`: the audience list (empty: free text) and the compliance regimes (empty: none). */
export function prdConfig(root: string): { audiences: string[]; regimes: string[] } {
  const raw = (loadConfig(root).raw.prd ?? {}) as Record<string, unknown>
  const list = (key: string, fallback: string[]): string[] => {
    const value = raw[key] ?? fallback
    if (Array.isArray(value) && value.every(v => typeof v === 'string' && v.trim()))
      return value as string[]
    throw new UsageError(`.skillsaw/config.json: prd.${key} must be a list of names`)
  }
  return { audiences: list('audiences', []), regimes: list('regimes', DEFAULT_REGIMES) }
}

/** Errors for each requirement id in `data-reqs` of an element that no requirement has. */
export function unknownReqErrors(el: Node, who: string, reqIds: string[]): string[] {
  return words(el, 'data-reqs')
    .filter(r => !reqIds.includes(r))
    .map(r => `${who} links unknown requirement ${r}`)
}
