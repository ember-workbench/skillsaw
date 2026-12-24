// The markup contract of a PRD page. `skills/prd/reference/sections.md` and `diagrams.md` give the same
// rules for an author. `checkCommon`, `checkHeader` and `checkInterview` are for ADR pages too, and
// a note uses `placeholderErrors` and `duplicateIdErrors`.
import { withoutTests } from '../tests/markup'
import { prdTestErrors } from './tests'
import { readFileSync } from 'node:fs'
import { parse, type Node } from '../core/html'
import { DATE } from '../core/repo'
import { buildPage, SCRIPT_BLOCK, STYLE_BLOCK, vendorErrors, type PageKind } from './build'
import { checkDiagrams } from './diagrams'
import { IDEA_END, linkErrors, ONE_PAGER_END, PRD_END, PRD_IDEA_END } from './links'
import { proseErrors } from '../prose/prose'
import {
  broken,
  OPTIONAL_SECTIONS,
  prdConfig,
  sectionBody,
  sectionOf,
  SECTIONS_BY_KIND,
  STATUSES,
  words,
  type Rule,
} from './check-base'
import { checkUi, type UiCtx } from './check-ui'
import { checkCompliance, checkFuture } from './check-future'
import { checkDataApi } from './check-data'
import { checkDecisions } from './check-decisions'
import { checkReviews } from './check-review'
import { checkRequirements, checkWorkItems } from './check-work'

/** The error for a page whose runtime is absent or old. */
function runtimeErrors(text: string, root: string, kind: PageKind): string[] {
  if (!STYLE_BLOCK.test(text) || !SCRIPT_BLOCK.test(text)) {
    return [`missing runtime markers; start from the template of \`skillsaw ${kind} new\``]
  }
  // No folder: the test blocks change only on `build`, as on a Q/A steps page.
  return buildPage(text, root, kind) !== text
    ? [`runtime is missing or not current; run \`skillsaw ${kind} build\` on this file`]
    : []
}

/** Not after a word character, so that a Mermaid hexagon node `Hex{{Decide}}` is not a placeholder. */
export function placeholderErrors(authored: string): string[] {
  const holes = [...new Set(authored.match(/(?<![\w-])\{\{[^}]*\}\}/g) ?? [])].sort()
  return holes.slice(0, 10).map(ph => `unfilled placeholder ${ph}`)
}

/** Requirement links, the contents rail and the runtime find elements by id, so each id is there one time. */
export function duplicateIdErrors(doc: Node): string[] {
  const seen = new Map<string, number>()
  for (const el of doc.findAll())
    if (el.attrs.id) seen.set(el.attrs.id, (seen.get(el.attrs.id) ?? 0) + 1)
  return [...seen]
    .filter(([, n]) => n > 1)
    .map(([id, n]) => `duplicate id "${id}" appears ${n} times`)
}

/**
 * The checks that each page with this runtime needs: a current runtime, no placeholders, each id
 * one time, and STE prose. Returns the errors and the parsed page without its runtime blocks.
 */
export function checkCommon(
  text: string,
  root: string,
  kind: PageKind,
): { errors: string[]; doc: Node } {
  const errors = runtimeErrors(text, root, kind)
  const authored = withoutTests(text.replace(STYLE_BLOCK, '').replace(SCRIPT_BLOCK, ''))
  errors.push(...placeholderErrors(authored))
  const doc = parse(authored)
  errors.push(...duplicateIdErrors(doc), ...proseErrors(doc))
  return { errors, doc }
}

/** The header cells that each page has. Returns the errors and the cells by their `data-meta` name. */
export function checkHeader(
  doc: Node,
  statuses: string[],
): { errors: string[]; meta: Map<string, Node> } {
  const cells = doc.findAll('dd').filter(n => n.attrs['data-meta'])
  const meta = new Map(cells.map(n => [n.attrs['data-meta']!, n]))
  const text = (key: string) => meta.get(key)?.text().trim()
  const status = meta.get('status')
  const errors = broken([
    ...['status', 'owner', 'created', 'updated'].map((key): Rule => [
      text(key),
      `header is missing ${key}`,
    ]),
    [
      !status || statuses.includes(status.attrs['data-status'] ?? ''),
      `status must be one of ${statuses.join(', ')}`,
    ],
    ...['created', 'updated'].map((key): Rule => [
      !meta.has(key) || DATE.test(text(key)!),
      `${key} must be YYYY-MM-DD`,
    ]),
  ])
  return { errors, meta }
}

/**
 * The interview record, the same in each page kind: a table in `section#interview` with one row
 * or more of question, answer and source. An assumption is a row with the source "Assumption".
 */
export function checkInterview(doc: Node): string[] {
  const sec = sectionOf(doc, 'interview')
  if (!sec) return [] // the caller reports a missing section
  const rows = sec.findAll('tr').filter(tr => {
    const cells = tr.findAll('td')
    return cells.length >= 3 && cells.slice(0, 3).every(td => td.text().trim())
  })
  return rows.length
    ? []
    : [
        '#interview needs one row or more of question, answer and source (User, Code, a document, or Assumption)',
      ]
}

/** The kind of the PRD from its meta tag. A kind that is not known gives an error and the standard kind. */
function resolveKind(doc: Node): { kind: string; errors: string[] } {
  const kind =
    doc.findAll('meta').find(m => m.attrs.name === 'prd:kind')?.attrs.content ?? 'standard'
  if (Object.hasOwn(SECTIONS_BY_KIND, kind)) return { kind, errors: [] }
  return {
    kind: 'standard',
    errors: [
      `prd:kind must be one of ${Object.keys(SECTIONS_BY_KIND).sort().join(', ')}, not "${kind}"`,
    ],
  }
}

function onePagerErrors(onePager: Node | undefined, path: string, root: string): string[] {
  if (!onePager) return ['header is missing one-pager (a link to the feature one-pager, or None)']
  const errors: string[] = []
  const links = onePager.findAll('a').map(a => a.attrs.href ?? '')
  if (!links.length && onePager.text().trim() !== 'None') {
    errors.push('one-pager must link the index.html of the feature one-pager or say None')
  }
  return [...errors, ...linkErrors(root, { path, hrefs: links }, PRD_END, ONE_PAGER_END)]
}

/** The idea cell is optional: an older PRD has none. When it is there, the links go both ways. */
function ideaErrors(idea: Node | undefined, path: string, root: string): string[] {
  if (!idea) return []
  const links = idea.findAll('a').map(a => a.attrs.href ?? '')
  if (!links.length && idea.text().trim() !== 'None')
    return ['idea must link the index.html of the idea or say None']
  return linkErrors(root, { path, hrefs: links }, PRD_IDEA_END, IDEA_END)
}

/** The errors of the list of sections: each one is there, in order, with an h2. */
function sectionListErrors(sections: Node[], order: string[], hasRegimes: boolean): string[] {
  const ids = sections.map(n => n.attrs.id!)
  const isOptional = (sid: string) =>
    (sid === 'compliance' && !hasRegimes) || OPTIONAL_SECTIONS.includes(sid)
  const present = ids.filter(i => order.includes(i))
  const expected = order.filter(i => present.includes(i))
  return broken([
    ...order.map((sid): Rule => [
      isOptional(sid) || ids.includes(sid),
      `missing required section #${sid}`,
    ]),
    [present.join() === expected.join(), `sections are out of order; expected ${order.join(', ')}`],
    ...sections.map((sec): Rule => [
      sec.elements().some(c => c.tag === 'h2'),
      `section #${sec.attrs.id} has no <h2>`,
    ]),
  ])
}

/** True for `all`, or for one or more of the audiences of the config. */
function audiencesOk(customers: Node, audiences: string[]): boolean {
  const chosen = [customers, ...customers.findAll()].find(n => 'data-customers' in n.attrs)
  const list = chosen ? words(chosen, 'data-customers') : []
  if (list.includes('all')) return list.length === 1
  return list.length > 0 && list.every(c => audiences.includes(c))
}

function customersErrors(customers: Node | undefined, audiences: string[]): string[] {
  if (!customers) return []
  return broken([
    [sectionBody(customers), 'section #customers is empty; say who the change is for'],
    [
      !audiences.length || audiencesOk(customers, audiences),
      `#customers needs data-customers: all, or any of ${audiences.join(' ')}`,
    ],
  ])
}

function glossaryErrors(section: Node | undefined): string[] {
  if (!section) return []
  const [glossary] = section.findAll('dl', 'glossary')
  const texts = (tag: string) => (glossary?.findAll(tag) ?? []).map(n => n.text().trim())
  const terms = texts('dt')
  const defs = texts('dd')
  if (!terms.length)
    return ['#glossary needs a dl.glossary with at least one term (dt) and its definition (dd)']
  return broken([
    [
      defs.length === terms.length && defs.every(Boolean),
      '#glossary: each term (dt) needs a definition (dd) with text',
    ],
  ])
}

/** The errors of the sections of the page, before the content checks. */
function structureErrors(
  doc: Node,
  order: string[],
  config: ReturnType<typeof prdConfig>,
): string[] {
  const sections = doc.findAll('section').filter(n => n.attrs.id)
  const byId = new Map(sections.map(s => [s.attrs.id!, s]))
  const stakeholders = byId.get('stakeholders')
  return [
    ...sectionListErrors(sections, order, config.regimes.length > 0),
    ...customersErrors(byId.get('customers'), config.audiences),
    ...(stakeholders && !sectionBody(stakeholders)
      ? ['section #stakeholders is empty; name the internal stakeholders or write None']
      : []),
    ...glossaryErrors(byId.get('glossary')),
  ]
}

/**
 * Validates a built PRD page. Returns one line for each problem, or an empty list.
 *
 * @param path - The file of the page. Relative links (one-pager, screens, walkthrough) start there.
 * @param root - The repo root. Cited paths start there, and its config gives the audiences and regimes.
 */
export function checkText(text: string, root: string, path: string): string[] {
  const { errors, doc } = checkCommon(text, root, 'prd')
  errors.push(...vendorErrors(path, 'prd'), ...prdTestErrors(text, root))
  const config = prdConfig(root)
  const { kind, errors: kindErrors } = resolveKind(doc)
  const { errors: headerErrors, meta } = checkHeader(doc, STATUSES)
  const status = meta.get('status')?.attrs['data-status'] ?? ''
  return [
    ...errors,
    ...kindErrors,
    ...broken([[doc.findAll('title')[0]?.text().trim(), 'missing <title>']]),
    ...headerErrors,
    ...onePagerErrors(meta.get('one-pager'), path, root),
    ...ideaErrors(meta.get('idea'), path, root),
    ...structureErrors(doc, SECTIONS_BY_KIND[kind]!, config),
    ...contentErrors(doc, { kind, status, path, root }, config.regimes),
  ]
}

/** The errors of the content: the requirements, the parts that cite them, and the diagrams. */
function contentErrors(doc: Node, page: Omit<UiCtx, 'reqIds'>, regimes: string[]): string[] {
  const { kind, status, path, root } = page
  const { errors, reqIds } = checkRequirements(doc)
  const future = checkFuture(doc, reqIds)
  const diagrams = checkDiagrams(doc, root, reqIds, kind)
  return [
    ...errors,
    ...future.errors,
    ...checkWorkItems(doc, reqIds, future.covered),
    ...checkDecisions(doc, reqIds),
    ...checkDataApi(doc, reqIds),
    ...checkCompliance(doc, reqIds, status, regimes),
    ...checkUi(doc, { ...page, reqIds }),
    ...checkInterview(doc),
    ...checkReviews(doc, path, root, status),
    ...diagrams.errors,
    ...(kind === 'standard' ? currentStateErrors(doc, diagrams.cited) : []),
  ]
}

/** The current state is a claim about the code: it cites a path. */
const currentStateErrors = (doc: Node, cited: Map<string, string[]>): string[] =>
  broken([
    [
      !sectionOf(doc, 'current-state') || cited.get('current-state')?.length,
      'current-state must cite at least one verified code path (code.path or the paths of diagram details)',
    ],
  ])

export function checkFile(path: string, root: string): string[] {
  return checkText(readFileSync(path, 'utf8'), root, path)
}

export { DEFAULT_REGIMES, prdConfig, regimeKey, sectionBody } from './check-base'
