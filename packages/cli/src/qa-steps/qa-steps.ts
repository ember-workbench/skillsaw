// Q/A steps: `<docs folder>/<date>-<slug>/index.html`. The `qa-steps` skill writes the page from the
// one-pager and the PRD: one check card for each test, with its steps, the expected result, the
// requirement IDs and the result buttons. The page has the runtime of a note and the Q/A steps
// assets, so a page that `note new` made in the folder builds the same way.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { escapeHtml, parse, type Node } from '../core/html'
import { updateIndex } from '../core/index-page'
import { assetDir } from '../core/paths'
import { buildQaText, changelogErrors, headerErrors, pageKind } from '../note/note'
import { proseErrors } from '../prose/prose'
import { SCRIPT_BLOCK, STYLE_BLOCK } from '../prd/build'
import { checkInterview, duplicateIdErrors, placeholderErrors } from '../prd/check'
import { linkedFile } from '../prd/links'
import { checkNames, pageLink, type NewPage } from '../prd/new'
import { withoutTests } from '../tests/markup'
import { qaTestErrors } from './tests'

/** The sections that each Q/A steps page has. The check sections go between #run and #results. */
export const SECTIONS = ['run', 'results', 'coverage', 'interview', 'changelog']

/** A Loom share link. qa-steps.js uses the same pattern. */
export const LOOM = /^https:\/\/(?:www\.)?loom\.com\/share\/([A-Za-z0-9]+)\/?(?:[?#].*)?$/

const RESULTS = ['blocked', 'fail', 'pass']
const REQ = /^N?FR-\d+$/
const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')

export interface NewQaSteps extends NewPage {
  /** The folder of the feature one-pager, relative to the repo root. */
  onePager?: string
  /** The folder of the PRD. The chips of the check cards link its requirements. */
  prd?: string
  /** The Loom share link of the video of the test. */
  loom?: string
}

/** The kinds of the pages that a new page can link, with the flag that names each one. */
const LINKED = {
  'one-pager': { flag: '--one-pager', what: 'a one-pager' },
  prd: { flag: '--prd', what: 'a PRD' },
}

/** The folder `dir` as the index.html of a page of `kind`, else a UsageError. */
function pageOf(root: string, dir: string, kind: keyof typeof LINKED): string {
  const file = resolve(root, dir, 'index.html')
  const { flag, what } = LINKED[kind]
  if (!existsSync(file) || pageKind(root, file) !== kind)
    throw new UsageError(`${flag} ${dir} is not ${what}: give the folder of the page`)
  return file
}

/** The links of the header of a new page at `path`, and the link of its chips to the PRD. */
function pageLinks(root: string, { onePager, prd }: NewQaSteps, path: string) {
  const links: string[] = []
  if (onePager) {
    pageOf(root, onePager, 'one-pager')
    links.push(pageLink(root, onePager, path, 'one-pager'))
  }
  let prdHref = '{{The link to the index.html of the PRD, relative to this page}}'
  if (prd) {
    const file = pageOf(root, prd, 'prd')
    links.push(pageLink(root, prd, path, 'PRD'))
    prdHref = relative(dirname(path), file).split(sep).join('/')
  }
  return { related: links.join(' ') || 'None', prdHref }
}

const videoHtml = (loom: string) =>
  `<p class="qa-video">The video of the test: <a class="loom" href="${escapeHtml(loom)}">${escapeHtml(loom)}</a></p>`

/**
 * Makes `<docs folder>/<date>-<slug>/index.html` from the template, with empty runtime blocks, and
 * writes the Q/A steps index again. Returns the path of the new page.
 *
 * @throws UsageError when a name is bad, the page exists, a linked folder is not a page of its
 *   kind, or the Loom link is not a share link.
 */
export function newQaSteps(root: string, opts: NewQaSteps): string {
  checkNames(opts)
  if (opts.loom && !LOOM.test(opts.loom))
    throw new UsageError(
      `--loom ${opts.loom} is not a Loom share link, such as https://www.loom.com/share/<id>`,
    )
  const path = join(
    root,
    docsDir(loadConfig(root), 'qa-steps'),
    `${opts.date}-${opts.slug}`,
    'index.html',
  )
  if (existsSync(path)) throw new UsageError(`${relative(root, path)} exists`)
  const { related, prdHref } = pageLinks(root, opts, path)
  const text = readFileSync(assetDir('qa-steps', 'template.html'), 'utf8')
    .replaceAll('{{TITLE}}', () => escapeHtml(opts.title))
    .replaceAll('{{OWNER}}', () => escapeHtml(opts.owner))
    .replaceAll('{{DATE}}', opts.date)
    .replace('{{RELATED}}', () => related)
    .replace('{{VIDEO}}', () => (opts.loom ? videoHtml(opts.loom) : ''))
    .replaceAll('{{PRD}}', () => prdHref)
  buildQaText(text, root) // before mkdir: an error leaves no folder
  mkdirSync(dirname(path), { recursive: true })
  // The runtime blocks stay empty, so the first file that the agent reads is small. `build` fills them.
  writeFileSync(path, text)
  updateIndex(root, 'qa-steps')
  return path
}

function runtimeErrors(text: string, root: string): string[] {
  if (!STYLE_BLOCK.test(text) || !SCRIPT_BLOCK.test(text))
    return ['missing runtime markers; start from the template of `skillsaw qa-steps new`']
  return buildQaText(text, root) !== text
    ? ['runtime is missing or not current; run `skillsaw qa-steps build` on this file']
    : []
}

/** Each section has an id and an h2 as a direct child, and the fixed sections are there. */
function sectionErrors(sections: Node[]): string[] {
  const out: string[] = []
  if (sections.some(s => !s.attrs.id))
    out.push('a section has no id: give each section an id, such as <section id="place-hold">')
  for (const s of sections.filter(s => s.attrs.id))
    if (!s.elements().some(c => c.tag === 'h2')) out.push(`section #${s.attrs.id} has no <h2>`)
  const ids = new Set(sections.map(s => s.attrs.id))
  for (const id of SECTIONS) if (!ids.has(id)) out.push(`section#${id} is missing`)
  return out
}

/** The text of the dd after each dt of the card, by the dt text. */
function terms(card: Node): Map<string, string> {
  const out = new Map<string, string>()
  for (const dl of card.findAll('dl')) {
    let term = ''
    for (const el of dl.elements()) {
      if (el.tag === 'dt') term = flat(el.text())
      else if (el.tag === 'dd' && term) out.set(term, flat(el.text()))
    }
  }
  return out
}

const text0 = (node: Node | undefined) => flat(node?.text() ?? '')

/** The controls of a check that waits are disabled, and its h3 has a pill. */
function waitErrors(card: Node, id: string, controls: Node[]): string[] {
  const out: string[] = []
  if (controls.some(c => !('disabled' in c.attrs)))
    out.push(
      `${id} is not ready (data-ready="no"), so each result button and its note field must be disabled`,
    )
  const pill = card
    .findAll('h3')[0]
    ?.findAll('span')
    .find(s => s.attrs['data-status'])
  if (!text0(pill?.findAll('span', 'tag')[0]))
    out.push(
      `${id} is not ready: put the pill <span data-status="planned"><span class="tag">Not ready yet</span></span> in its h3`,
    )
  return out
}

/** The controls agree with `data-ready`: live on a ready check, disabled on a check that waits. */
function readyErrors(card: Node, id: string, controls: Node[]): string[] {
  const ready = card.attrs['data-ready']
  if (ready === 'no') return waitErrors(card, id, controls)
  if (ready !== undefined) return [`${id}: data-ready must be "no", or the check has no data-ready`]
  return controls.some(c => 'disabled' in c.attrs)
    ? [
        `${id} is ready, so its controls must not be disabled; give data-ready="no" to a check that waits`,
      ]
    : []
}

/** The result buttons and the note field of a card. */
function stateErrors(card: Node, id: string): string[] {
  const buttons = card.findAll('button').filter(b => b.attrs['data-result'])
  const results = buttons.map(b => b.attrs['data-result']).sort()
  return [
    ...(results.join() === RESULTS.join()
      ? []
      : [
          `${id} needs the result buttons pass, fail and blocked (button[data-result]), one of each`,
        ]),
    ...readyErrors(card, id, [...buttons, ...card.findAll('input', 'qa-note')]),
  ]
}

/** `data-covers` and the chips of `p.covers` name the same requirements. */
function coverErrors(card: Node, id: string): string[] {
  const out: string[] = []
  const covers = (card.attrs['data-covers'] ?? '').split(/\s+/).filter(Boolean)
  if (!covers.length || covers.some(r => !REQ.test(r)))
    out.push(`${id}: data-covers must list the requirement IDs that it tests, such as "FR-1 NFR-2"`)
  const chips = card
    .findAll('p', 'covers')
    .flatMap(p => p.findAll('a', 'chip'))
    .map(a => flat(a.text()))
  const same = (names: string[]) => [...new Set(names)].sort().join()
  if (same(chips) !== same(covers))
    out.push(
      `${id}: data-covers "${covers.join(' ')}" and the chips of p.covers (${chips.join(' ') || 'none'}) must name the same requirements`,
    )
  return out
}

/** The errors of one check card: its id, title, steps, result, and the requirements it covers. */
function cardErrors(card: Node): string[] {
  const id = card.attrs.id ?? ''
  if (!/^QA-\d+$/.test(id)) return [`check id "${id}" must look like QA-n`]
  const out: string[] = []
  if (text0(card.findAll('span', 'qa-id')[0]) !== id)
    out.push(`${id}: span.qa-id in the h3 must say ${id}`)
  if (!text0(card.findAll('span', 'qa-title')[0]))
    out.push(`${id}: span.qa-title in the h3 is missing or empty`)
  const t = terms(card)
  if (!t.get('Do') || !t.get('Expect'))
    out.push(`${id} needs a Do and an Expect: a dt with each word and a dd with its text`)
  return [...out, ...stateErrors(card, id), ...coverErrors(card, id)]
}

/** The ids of the elements of each page. It reads each file one time. */
function idReader(): (file: string) => Set<string> {
  const ids = new Map<string, Set<string>>()
  return file => {
    const known = ids.get(file)
    if (known) return known
    const all = parse(readFileSync(file, 'utf8')).findAll()
    const found = new Set(all.map(n => n.attrs.id ?? ''))
    ids.set(file, found)
    return found
  }
}

/** Each requirement chip links a requirement of a PRD page of the repo. */
function chipErrors(main: Node, path: string, root: string): string[] {
  const prdDir = resolve(root, docsDir(loadConfig(root), 'prd'))
  const idsOf = idReader()
  const isPrd = (file: string) =>
    dirname(dirname(file)) === prdDir && file.endsWith(`${sep}index.html`)
  const errorOf = (chip: Node): string | undefined => {
    const href = chip.attrs.href ?? ''
    const req = flat(chip.text())
    const file = linkedFile(href, path, root)
    if (!file || !isPrd(file))
      return `the requirement link ${href} does not point to the index.html of a PRD`
    if ((href.split('#')[1] ?? '') !== req)
      return `the requirement link ${href} must end with #${req}`
    return idsOf(file).has(req)
      ? undefined
      : `the PRD ${href.split('#')[0]} has no requirement ${req}`
  }
  const errors = main.findAll('a', 'chip').map(errorOf)
  return [...new Set(errors.filter(e => e !== undefined))]
}

/** The Loom video link is optional: one `a.loom` with a Loom share link. */
function loomErrors(main: Node): string[] {
  const links = main.findAll('a', 'loom')
  if (links.length > 1) return ['the page has more than one a.loom: link one video']
  return links.some(a => !LOOM.test(a.attrs.href ?? ''))
    ? ['a.loom must link a Loom share URL, such as https://www.loom.com/share/<id>']
    : []
}

/** The interview record: a sentence, then the table in a closed fold. */
function interviewErrors(doc: Node, main: Node): string[] {
  const sec = main.byId('interview')
  if (!sec) return []
  const fold = sec.findAll('details', 'more')[0]
  const closed = fold && !('open' in fold.attrs) && fold.findAll('table').length
  return [
    ...checkInterview(doc),
    ...(closed
      ? []
      : ['the interview record must be in a closed details.more, after one sentence']),
  ]
}

/**
 * Validates a Q/A steps page at `path`. Returns one line for each problem. Relative links start
 * at `path`; `root` is the repo.
 */
export function checkQaSteps(text: string, root: string, path: string): string[] {
  const errors = runtimeErrors(text, root)
  const authored = withoutTests(text.replace(STYLE_BLOCK, '').replace(SCRIPT_BLOCK, ''))
  errors.push(...placeholderErrors(authored))
  const doc = parse(authored)
  errors.push(...duplicateIdErrors(doc), ...headerErrors(doc, path, root))
  const main = doc.findAll('main').find(m => m.classes().has('sheet'))
  if (!main)
    return [
      ...errors,
      'the page has no main.sheet; start from the template of `skillsaw qa-steps new`',
    ]
  const cards = main.findAll('article', 'check')
  if (!cards.length) errors.push('the page needs one article.check or more')
  errors.push(
    ...sectionErrors(main.findAll('section')),
    ...cards.flatMap(cardErrors),
    ...chipErrors(main, path, root),
    ...loomErrors(main),
    ...interviewErrors(doc, main),
    ...changelogErrors(main.byId('changelog')),
    ...proseErrors(doc),
    ...qaTestErrors(authored, root),
  )
  return errors
}

export function checkQaStepsFile(path: string, root: string): string[] {
  return checkQaSteps(readFileSync(path, 'utf8'), root, path)
}
