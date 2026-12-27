// Architecture decision records: `<docs folder>/<NNNN>-<slug>/index.html`. An ADR page uses the runtime
// of the PRD pages (diagrams, cited paths), so the two types look and work the same.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { escapeHtml, parse, type Node } from '../core/html'
import { updateIndex } from '../core/index-page'
import { assetDir } from '../core/paths'
import { addTrackerCell, trackerErrors, type TrackerTarget } from '../core/tracker'
import { buildPage, syncVendor, vendorErrors } from '../prd/build'
import { checkCommon, checkHeader, checkInterview, sectionBody } from '../prd/check'
import { checkDiagrams, inside } from '../prd/diagrams'
import { addDecisionAdr, backLink, linkedFile } from '../prd/links'
import { checkNames, pageLink, type NewPage } from '../prd/new'

export const SECTIONS = [
  'context',
  'drivers',
  'options',
  'decision',
  'consequences',
  'confirmation',
  'interview',
  'changelog',
]
const STATUSES = ['accepted', 'deprecated', 'proposed', 'rejected', 'superseded']
const SCORES = ['bad', 'good', 'neutral']
const FOLDER = /^(\d{4})-[a-z0-9]+(-[a-z0-9]+)*$/

type NewAdr = NewPage & { prd?: string; decision?: string; tracker?: TrackerTarget }

/**
 * Makes `<docs folder>/<NNNN>-<slug>/index.html` with empty runtime blocks and writes the ADR index again.
 * The number is one more than the highest folder number. Returns the path of the new page.
 *
 * @param opts.prd - The folder of the PRD that this ADR is for, relative to the repo root. The
 *   function also adds the ADR to `dd[data-meta="related"]` of that PRD and builds the PRD.
 * @param opts.decision - The id of a decision card of that PRD (`DEC-n`). The card gets the ADR link.
 * @throws UsageError when a name is bad, or the PRD is not there, has no Related cell or no such card.
 */
export function newAdr(root: string, opts: NewAdr): string {
  checkNames(opts)
  if (opts.decision && !opts.prd)
    throw new UsageError('--decision names a decision card of a PRD, so it needs --prd')
  const dir = join(root, docsDir(loadConfig(root), 'adr'))
  const number = nextNumber(dir)
  const path = join(dir, `${number}-${opts.slug}`, 'index.html')
  const text = newText(root, opts, number, path)
  buildPage(text, root, 'adr') // before mkdir: an error leaves no folder
  const linkBack = opts.prd
    ? backLink(root, {
        dir: opts.prd,
        cell: 'related',
        to: path,
        label: `ADR-${number} ${opts.title}`,
        build: page => buildPage(decisionLink(page, opts.decision, number), root, 'prd'),
      })
    : undefined
  mkdirSync(dirname(path), { recursive: true })
  // The runtime blocks stay empty, so the first file that the author reads is small. `build` fills them.
  writeFileSync(path, text)
  linkBack?.()
  if (opts.prd) syncVendor(resolve(root, opts.prd, 'index.html'))
  updateIndex(root, 'adr')
  return path
}

/** The highest number of a folder or a file of `dir` plus one, with four digits. */
function nextNumber(dir: string): string {
  const numbers = existsSync(dir)
    ? // Each number counts: of a Markdown ADR, and of a folder with a slug that the check refuses.
      readdirSync(dir).map(name => Number(/^(\d{4})-/.exec(name)?.[1] ?? 0))
    : []
  return String(Math.max(0, ...numbers) + 1).padStart(4, '0')
}

/** The text of a new page at `path`, from the template. */
function newText(root: string, opts: NewAdr, number: string, path: string): string {
  const template = readFileSync(assetDir('adr', 'template.html'), 'utf8')
  return addTrackerCell(template, opts.tracker)
    .replaceAll('{{NUMBER}}', number)
    .replaceAll('{{TITLE}}', () => escapeHtml(opts.title))
    .replaceAll('{{OWNER}}', () => escapeHtml(opts.owner))
    .replaceAll('{{DATE}}', opts.date)
    .replace('{{PRD}}', () => (opts.prd ? pageLink(root, opts.prd, path, 'PRD') : 'None'))
}

/** The PRD text with the link to ADR `number` on the decision card, when the user named one. */
function decisionLink(prd: string, decision: string | undefined, number: string): string {
  if (!decision) return prd
  // The ADR link in the Related cell is in the text already: the card gets the same href.
  const href = new RegExp(`href="([^"]*/${number}-[^"]*)"`).exec(prd)![1]!
  return addDecisionAdr(prd, decision, `<a href="${href}">ADR-${number}</a>`)
}

/** The requirement ids of the PRDs that the ADR links. A diagram of the ADR can name them in `reqs`. */
function prdReqIds(prd: Node | undefined, path: string, root: string): string[] {
  return (prd?.findAll('a') ?? [])
    .map(a => linkedFile(a.attrs.href ?? '', path, root))
    .filter(file => file !== undefined)
    .flatMap(file => idsOf(parse(readFileSync(file, 'utf8')).findAll('article', 'req')))
}

/** Says why an ADR diagram cannot name a requirement, after the error of the diagram check. */
function reqNote(error: string, hasPrd: boolean): string {
  if (!/ links unknown requirement \S+$/.test(error)) return error
  const why = hasPrd ? 'the linked PRD has no such requirement' : 'this ADR links no PRD'
  return `${error}: \`reqs\` in an ADR names requirement ids of its linked PRD only, and ${why}`
}

const idsOf = (nodes: Node[]) => nodes.map(n => n.attrs.id ?? '')

/** The errors of the pros and cons lists of the option articles. */
function prosConsErrors(articles: Node[]): string[] {
  return articles.flatMap(art =>
    ['pros', 'cons']
      .filter(
        kind =>
          !art
            .findAll('ul', kind)
            .flatMap(ul => ul.findAll('li'))
            .some(li => li.text().trim()),
      )
      .map(kind => `${art.attrs.id ?? ''} needs at least one item in ul.${kind}`),
  )
}

/** The errors of one driver row of the score matrix. */
function driverRowErrors(d: string, cells: Node[] | undefined, cols: string[]): string[] {
  if (!cells) return [`matrix has no row for driver ${d}`]
  return cols.flatMap((col, i) => {
    if (!cells[i]) return [`matrix row ${d} has no cell for ${col}`]
    return SCORES.includes(cells[i].attrs['data-score'] ?? '')
      ? []
      : [`matrix cell ${d} × ${col} needs data-score: ${SCORES.join(', ')}`]
  })
}

function matrixErrors(matrix: Node, drivers: string[], options: string[]): string[] {
  const errors: string[] = []
  const cols = matrix
    .findAll('th')
    .filter(th => 'data-option' in th.attrs)
    .map(th => th.attrs['data-option']!)
  if ([...cols].sort().join() !== [...options].sort().join()) {
    errors.push(`matrix columns ${cols.join(', ')} must be the options ${options.join(', ')}`)
  }
  const rows = new Map(
    matrix
      .findAll('tr')
      .filter(tr => 'data-driver' in tr.attrs)
      .map(tr => [tr.attrs['data-driver']!, tr]),
  )
  for (const d of drivers) errors.push(...driverRowErrors(d, rows.get(d)?.findAll('td'), cols))
  for (const d of rows.keys())
    if (!drivers.includes(d)) errors.push(`matrix row ${d} is not a driver`)
  return errors
}

function chosenErrors(doc: Node, options: string[]): string[] {
  const chosen = doc.findAll('p', 'chosen')[0]
  if (!chosen) return ['#decision needs p.chosen with data-option="OPT-n"']
  const picked = chosen.attrs['data-option'] ?? ''
  return options.includes(picked) ? [] : [`#decision chooses "${picked}", which is not an option`]
}

function checkOptions(doc: Node): string[] {
  const errors: string[] = []
  const drivers = idsOf(doc.findAll('ol', 'drivers').flatMap(ol => ol.findAll('li'))).filter(d =>
    /^D-\d+$/.test(d),
  )
  if (!drivers.length) errors.push('#drivers needs at least one li with an id such as D-1')
  const articles = doc.findAll('article', 'option')
  const options = idsOf(articles)
  for (const o of options)
    if (!/^OPT-\d+$/.test(o)) errors.push(`option id "${o}" must look like OPT-1`)
  if (options.length < 2) errors.push('#options needs at least two options (article.option)')
  errors.push(...prosConsErrors(articles))

  const matrix = doc.findAll('table', 'matrix')[0]
  if (matrix) errors.push(...matrixErrors(matrix, drivers, options))
  else errors.push('#options needs a table.matrix with a score for each option and each driver')
  return [...errors, ...chosenErrors(doc, options)]
}

const hrefs = (cell: Node) => cell.findAll('a').map(a => a.attrs.href ?? '')

/** The files that the links of a page point to. */
interface Linked {
  path: string
  root: string
  /** True when the file is in the folder of the kind. */
  within(file: string | undefined, kind: 'adr' | 'prd'): file is string
}

/** A superseded ADR names the ADR that replaced it. */
function statusErrors(status: Node | undefined, at: Linked): string[] {
  if (status?.attrs['data-status'] !== 'superseded') return []
  const replaced = hrefs(status)
    .map(h => linkedFile(h, at.path, at.root))
    .some(file => at.within(file, 'adr') && file !== resolve(at.path))
  return replaced ? [] : ['a superseded ADR links the ADR that replaced it in the status cell']
}

/** The page of the PRD link lists the ADR in its Related cell. */
function prdLinkErrors(href: string, at: Linked): string[] {
  const target = linkedFile(href, at.path, at.root)
  if (!at.within(target, 'prd'))
    return [`PRD link ${href} does not point to the index.html of a PRD`]
  const related = parse(readFileSync(target, 'utf8'))
    .findAll('dd')
    .filter(n => n.attrs['data-meta'] === 'related')
  const back = related.flatMap(hrefs).map(h => resolve(dirname(target), h.split(/[?#]/)[0]!))
  return back.includes(resolve(at.path))
    ? []
    : [`the PRD at ${href} does not list this ADR under Related; link it in the two directions`]
}

/** The PRD link goes in the two directions. */
function checkLinks(meta: Map<string, Node>, path: string, root: string): string[] {
  const config = loadConfig(root)
  const at: Linked = {
    path,
    root,
    within: (file, kind): file is string =>
      !!file && inside(file, join(root, docsDir(config, kind))),
  }
  const errors = statusErrors(meta.get('status'), at)
  const prd = meta.get('prd')
  if (!prd) return [...errors, 'header is missing prd (a PRD link, or None)']
  const links = hrefs(prd)
  if (!links.length && prd.text().trim() !== 'None')
    errors.push('prd must link the index.html of a PRD or say None')
  return [...errors, ...links.flatMap(href => prdLinkErrors(href, at))]
}

/** The number in the head of the page is the number of its folder. */
function numberErrors(doc: Node, path: string): string[] {
  const number = doc.findAll('meta').find(m => m.attrs.name === 'adr:number')?.attrs.content ?? ''
  const folder = basename(dirname(path))
  return number && FOLDER.exec(folder)?.[1] === number
    ? []
    : [`adr:number "${number}" must be the number of the folder (${folder})`]
}

/** Each section is there, has text and is in order. */
function sectionErrors(doc: Node): string[] {
  const sections = new Map(
    doc
      .findAll('section')
      .filter(s => s.attrs.id)
      .map(s => [s.attrs.id!, s]),
  )
  const errors = SECTIONS.flatMap(sid => {
    const sec = sections.get(sid)
    if (!sec) return [`missing required section #${sid}`]
    return sectionBody(sec) ? [] : [`section #${sid} is empty`]
  })
  const present = [...sections.keys()].filter(s => SECTIONS.includes(s))
  if (present.join() !== SECTIONS.filter(s => present.includes(s)).join())
    errors.push(`sections are out of order; expected ${SECTIONS.join(', ')}`)
  return errors
}

function consequenceErrors(doc: Node): string[] {
  const items = doc.findAll('ul', 'consequences').flatMap(ul => ul.findAll('li'))
  if (!items.length) return ['#consequences needs ul.consequences with at least one item']
  return items.some(li => !SCORES.includes(li.attrs['data-kind'] ?? ''))
    ? [`each consequence needs data-kind: ${SCORES.join(', ')}`]
    : []
}

/**
 * Validates a built ADR page at `path`. Returns one line for each problem, or an empty list.
 * Cited paths start at `root`.
 */
export function checkText(text: string, root: string, path: string): string[] {
  const { errors, doc } = checkCommon(text, root, 'adr')
  const header = checkHeader(doc, STATUSES)
  const prd = header.meta.get('prd')
  return [
    ...errors,
    ...vendorErrors(path, 'adr'),
    ...numberErrors(doc, path),
    ...header.errors,
    ...sectionErrors(doc),
    ...checkOptions(doc),
    ...consequenceErrors(doc),
    ...checkInterview(doc),
    ...checkDiagrams(doc, root, prdReqIds(prd, path, root)).errors.map(e =>
      reqNote(e, !!prd?.findAll('a').length),
    ),
    ...checkLinks(header.meta, path, root),
    ...trackerErrors(doc),
  ]
}

export function checkFile(path: string, root: string): string[] {
  return checkText(readFileSync(path, 'utf8'), root, path)
}
