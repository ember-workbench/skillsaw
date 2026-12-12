// Notes: `<docs folder>/<date>-<slug>/index.html`. A person writes a note by hand, for example in a
// knowledge base app, so a note has no fixed list of sections: it has the header of each page, its
// own sections in any order, and a changelog. The CLI makes it, builds its runtime and checks it.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { escapeHtml, parse, type Node } from '../core/html'
import { leadSummary, updateIndex } from '../core/index-page'
import { KINDS, type Kind } from '../core/kinds'
import { assetDir } from '../core/paths'
import { DATE } from '../core/repo'
import { buildText } from '../core/runtime'
import { proseErrors } from '../prose/prose'
import { SCRIPT_BLOCK, STYLE_BLOCK } from '../prd/build'
import { duplicateIdErrors, placeholderErrors } from '../prd/check'
import { sectionBody } from '../prd/check-base'
import { inside } from '../prd/diagrams'
import { linkedFile } from '../prd/links'
import { checkNames, pageLink } from '../prd/new'

/** The life of a note. A superseded note links the page that replaced it in its status cell. */
export const STATUSES = ['draft', 'in-review', 'current', 'superseded']

/** The longest slug that `noteSlug` makes from a title. */
const MAX_SLUG = 60

const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')
const asset = (name: string) => readFileSync(assetDir('note', name), 'utf8')

/**
 * The slug of a title: its letters and digits in lower case, with a hyphen between the words, at
 * most 60 characters, cut at a word. An accent goes ("Café" gives `cafe`). A title with no Latin
 * letter or digit gives '', so the caller asks for a slug.
 */
export function noteSlug(title: string): string {
  const words =
    title
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? []
  let slug = ''
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word
    if (next.length > MAX_SLUG) break
    slug = next
  }
  return slug || (words[0]?.slice(0, MAX_SLUG) ?? '')
}

/** `user.name` of the git config of the repo, or '' when git has none. */
export function gitOwner(root: string): string {
  try {
    return execFileSync('git', ['-C', root, 'config', 'user.name'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return ''
  }
}

/** The kind of the page at `file`: an `index.html` in a page folder of a kind, else undefined. */
export function pageKind(root: string, file: string): Kind | undefined {
  if (basename(file) !== 'index.html') return undefined
  const config = loadConfig(root)
  const folder = dirname(dirname(resolve(file)))
  return (Object.keys(KINDS) as Kind[]).find(k => resolve(root, config.docs[k]) === folder)
}

/** The related cell of a new note: the link to the page at `target` (a folder or its `index.html`). */
function relatedLink(root: string, target: string, from: string): string {
  const dir = target.endsWith('.html') ? dirname(target) : target
  const file = resolve(root, dir, 'index.html')
  if (!inside(file, root) || !existsSync(file) || !pageKind(root, file)) {
    throw new UsageError(
      `--related ${target} is not a page of the repo: give the folder of a page, such as docs/prd/2026-12-01-billing-export`,
    )
  }
  return pageLink(root, dir, from, 'page')
}

export interface NewNote {
  title: string
  owner: string
  /** YYYY-MM-DD. It names the folder and goes into the page. */
  date: string
  /** The folder name after the date. Default: `noteSlug(title)`. */
  slug?: string
  /** The folder (or the `index.html`) of a page of the repo that the note is about. */
  related?: string
}

/** The index that a page at `path` goes in: `qa-steps` in the Q/A steps folder, else `note`. */
export const noteKind = (root: string, path?: string): 'note' | 'qa-steps' =>
  path && pageKind(root, path) === 'qa-steps' ? 'qa-steps' : 'note'

/**
 * Returns a note with its two runtime blocks filled: the livery, the base assets and note.css.
 * A page in the Q/A steps folder also gets qa-steps.css and qa-steps.js.
 */
export function buildNote(text: string, root: string, path?: string): string {
  if (noteKind(root, path) === 'note') return buildText(text, { root, css: [asset('note.css')] })
  return buildQaText(text, root)
}

/** Returns a Q/A steps page with its runtime blocks filled: note.css, qa-steps.css and qa-steps.js. */
export function buildQaText(text: string, root: string): string {
  const qa = (name: string) => readFileSync(assetDir('qa-steps', name), 'utf8')
  return buildText(text, {
    root,
    css: [asset('note.css'), qa('qa-steps.css')],
    js: [qa('qa-steps.js')],
  })
}

/**
 * Makes `<docs folder>/<date>-<slug>/index.html` from the template, with empty runtime blocks, and
 * writes the note index and the knowledge base again. Returns the path of the new page.
 *
 * @throws UsageError when the title, the owner, the slug or the date is bad, the page exists, or
 *   the related page is not a page of the repo.
 */
export function newNote(root: string, opts: NewNote): string {
  const title = flat(opts.title)
  const owner = flat(opts.owner)
  if (!title) throw new UsageError('a note needs a title')
  if (!owner) throw new UsageError('a note needs an owner: give --owner')
  const slug = opts.slug ?? noteSlug(title)
  if (!slug)
    throw new UsageError(
      `the title ${JSON.stringify(title)} gives no slug: give one with --slug, such as --slug hold-queue`,
    )
  checkNames({ slug, title, owner, date: opts.date })
  const path = join(root, docsDir(loadConfig(root), 'note'), `${opts.date}-${slug}`, 'index.html')
  if (existsSync(path)) throw new UsageError(`${relative(root, path)} exists`)
  const related = opts.related ? relatedLink(root, opts.related, path) : 'None'
  const text = asset('template.html')
    .replaceAll('{{TITLE}}', () => escapeHtml(title))
    .replaceAll('{{OWNER}}', () => escapeHtml(owner))
    .replaceAll('{{DATE}}', opts.date)
    .replace('{{RELATED}}', () => related)
  buildNote(text, root) // before mkdir: an error leaves no folder
  mkdirSync(dirname(path), { recursive: true })
  // The runtime blocks stay empty, so the first file that the author reads is small. `build` fills them.
  writeFileSync(path, text)
  updateIndex(root, 'note')
  return path
}

/** The problems and the warnings of a note. A warning does not fail the check. */
export interface NoteCheck {
  errors: string[]
  /** The prose problems: a person writes a note, so text that is not ASD-STE100 is a warning. */
  warnings: string[]
}

function runtimeErrors(text: string, root: string, path: string): string[] {
  if (!STYLE_BLOCK.test(text) || !SCRIPT_BLOCK.test(text))
    return ['missing runtime markers; start from the template of `skillsaw note new`']
  return buildNote(text, root, path) !== text
    ? ['runtime is missing or not current; run `skillsaw note build` on this file']
    : []
}

/** The files that the links of a header cell point to. A link to no file gives undefined. */
const cellLinks = (cell: Node, path: string, root: string) =>
  cell.findAll('a').map(a => {
    const href = a.attrs.href ?? ''
    return { href, file: linkedFile(href, path, root) }
  })

/** True when the file is the `index.html` of a page of the repo, other than the note itself. */
export const isPage = (file: string | undefined, path: string, root: string) =>
  !!file && resolve(file) !== resolve(path) && !!pageKind(root, file)

function statusErrors(status: Node | undefined, path: string, root: string): string[] {
  const state = status?.attrs['data-status'] ?? ''
  if (!status || !STATUSES.includes(state) || !flat(status.findAll('span', 'tag')[0]?.text() ?? ''))
    return [
      `dd[data-meta="status"] must have a span.tag and a data-status from: ${STATUSES.join(', ')}`,
    ]
  if (
    state === 'superseded' &&
    !cellLinks(status, path, root).some(l => isPage(l.file, path, root))
  )
    return ['a superseded note links the page that replaced it in the status cell']
  return []
}

function relatedErrors(related: Node | undefined, path: string, root: string): string[] {
  if (!related) return [] // the cell is optional
  const links = cellLinks(related, path, root)
  if (!links.length)
    return flat(related.text()) === 'None'
      ? []
      : ['dd[data-meta="related"] must link a page of the repo or say None']
  return links
    .filter(l => !isPage(l.file, path, root))
    .map(l => `the related link ${l.href} does not point to the index.html of a page of the repo`)
}

/** The header contract: the h1, the summary and the cells that the index and the tree read. */
export function headerErrors(doc: Node, path: string, root: string): string[] {
  const out: string[] = []
  const cells = doc.findAll('dd').filter(dd => dd.attrs['data-meta'])
  const meta = (name: string) => cells.find(dd => dd.attrs['data-meta'] === name)
  if (!flat(doc.findAll('h1')[0]?.text() ?? '')) out.push('the header has no h1')
  if (!flat(leadSummary(doc)))
    out.push(
      'the note has no summary: write a p.lead in the header, or a first paragraph in section#summary',
    )
  out.push(...statusErrors(meta('status'), path, root))
  if (!flat(meta('owner')?.text() ?? '')) out.push('dd[data-meta="owner"] is missing or empty')
  const date = flat(meta('date')?.text() ?? '')
  if (!date) out.push('dd[data-meta="date"] is missing or empty')
  else if (!DATE.test(date)) out.push(`dd[data-meta="date"] must be YYYY-MM-DD, not "${date}"`)
  out.push(...relatedErrors(meta('related'), path, root))
  const source = doc.findAll('meta').find(m => m.attrs.name === 'note:source')
  if (source && !flat(source.attrs.content ?? ''))
    out.push('meta note:source has no content: give the id of the source, or remove the meta')
  return out
}

/** Each section of the page has an id and an h2, and one section other than the changelog has text. */
function sectionErrors(sections: Node[]): string[] {
  const out: string[] = []
  if (sections.some(s => !s.attrs.id))
    out.push('a section has no id: give each section an id, such as <section id="details">')
  for (const s of sections.filter(s => s.attrs.id))
    if (!s.elements().some(c => c.tag === 'h2')) out.push(`section #${s.attrs.id} has no <h2>`)
  if (!sections.some(s => s.attrs.id && s.attrs.id !== 'changelog' && sectionBody(s)))
    out.push(
      'the note has no content section: add a section with an id, an h2 and text, such as section#summary',
    )
  return out
}

/** Each row of the changelog has a date, an author and a change. */
export function changelogErrors(changelog: Node | undefined): string[] {
  if (!changelog)
    return ['section#changelog is missing: it needs one row or more of date, author and change']
  const rows = changelog
    .findAll('tr')
    .map(tr => tr.findAll('td').map(td => flat(td.text())))
    .filter(cells => cells.length)
  if (!rows.length) return ['section#changelog needs one row or more of date, author and change']
  return rows.flatMap((cells, i) => {
    const row = `section#changelog row ${i + 1}`
    if (cells.length < 3) return [`${row} must have three cells: date, author and change`]
    const [date, author, change] = cells as [string, string, string]
    return [
      ...(DATE.test(date) ? [] : [`${row}: the date "${date}" must be YYYY-MM-DD`]),
      ...(author ? [] : [`${row} has no author`]),
      ...(change ? [] : [`${row} has no change`]),
    ]
  })
}

/**
 * Validates a note at `path`. Returns one line for each problem in `errors`, and the prose
 * problems in `warnings`: a person writes the text of a note, so the check does not fail on it.
 * Relative links start at `path`; `root` is the repo.
 */
export function checkNote(text: string, root: string, path: string): NoteCheck {
  const errors = runtimeErrors(text, root, path)
  const authored = text.replace(STYLE_BLOCK, '').replace(SCRIPT_BLOCK, '')
  errors.push(...placeholderErrors(authored))
  const doc = parse(authored)
  const main = doc.findAll('main').find(m => m.classes().has('sheet'))
  errors.push(...duplicateIdErrors(doc), ...headerErrors(doc, path, root))
  if (!main)
    errors.push('the page has no main.sheet; start from the template of `skillsaw note new`')
  else
    errors.push(
      ...sectionErrors(main.findAll('section')),
      ...changelogErrors(main.byId('changelog')),
    )
  return { errors, warnings: proseErrors(doc) }
}

export function checkNoteFile(path: string, root: string): NoteCheck {
  return checkNote(readFileSync(path, 'utf8'), root, path)
}
