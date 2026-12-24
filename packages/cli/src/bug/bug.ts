// Bug reports: `<docs folder>/<date>-<slug>/index.html`, with the screenshots, the videos and the
// logs in `media/` beside the page. The `bug-report` skill writes the free-text sections from the
// words of the reporter. `bug attach` adds the media, and `bug status` moves the report from
// Reported to Released.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { escapeHtml, parse, type Node } from '../core/html'
import { updateIndex } from '../core/index-page'
import { assetDir } from '../core/paths'
import { DATE } from '../core/repo'
import { buildText } from '../core/runtime'
import { changelogErrors, isPage, pageKind } from '../note/note'
import { proseErrors } from '../prose/prose'
import { SCRIPT_BLOCK, STYLE_BLOCK } from '../prd/build'
import { duplicateIdErrors, placeholderErrors } from '../prd/check'
import { sectionBody } from '../prd/check-base'
import { inside } from '../prd/diagrams'
import { linkedFile } from '../prd/links'
import { checkNames, pageLink } from '../prd/new'
import { mediaErrors, mediaWarnings } from './media'

/** The sections of each bug report, in order. The skill fills them, so keep the ids. */
export const BUG_SECTIONS = [
  'summary',
  'happened',
  'expected',
  'steps',
  'media',
  'environment',
  'frequency',
  'impact',
  'workaround',
  'notes',
  'repro',
  'fix',
  'changelog',
]

/** The life of a bug report, in order. */
export const BUG_STATUSES = ['reported', 'reproduced', 'fixed', 'released']

/** The values of `data-frequency` in section#frequency. */
export const FREQUENCIES = ['always', 'sometimes', 'once', 'unknown']

const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')
const asset = (name: string) => readFileSync(assetDir('bug', name), 'utf8')
const label = (status: string) => status[0]!.toUpperCase() + status.slice(1)
const HTTPS = /^https:\/\/[^\s"'<>]+$/

/** Returns a bug report with its two runtime blocks filled: the livery, the base assets and bug.css. */
export function buildBug(text: string, root: string): string {
  return buildText(text, { root, css: [asset('bug.css')] })
}

export interface NewBug {
  slug: string
  /** One line: what goes wrong. */
  title: string
  /** The person who reports the bug. */
  owner: string
  /** YYYY-MM-DD. It names the folder and goes into the page. */
  date: string
  /** The folder (or the `index.html`) of a page of the repo that the bug is about. */
  related?: string
}

/** The related cell of a new report: the link to the page at `target`, else a UsageError. */
function relatedLink(root: string, target: string, from: string): string {
  const dir = target.endsWith('.html') ? dirname(target) : target
  const file = resolve(root, dir, 'index.html')
  if (!inside(file, root) || !existsSync(file) || !pageKind(root, file))
    throw new UsageError(
      `--related ${target} is not a page of the repo: give the folder of a page, such as docs/prd/2026-12-01-billing-export`,
    )
  return pageLink(root, dir, from, 'page')
}

/**
 * Makes `<docs folder>/<date>-<slug>/index.html` from the template, with empty runtime blocks, and
 * writes the bug index and the knowledge base again. Returns the path of the new page.
 *
 * @throws UsageError when a name is bad, the page exists, or the related page is not in the repo.
 */
export function newBug(root: string, opts: NewBug): string {
  const title = flat(opts.title)
  const owner = flat(opts.owner)
  if (!title) throw new UsageError('a bug report needs a title: give --title')
  if (!owner) throw new UsageError('a bug report needs a reporter: give --owner')
  checkNames({ slug: opts.slug, title, owner, date: opts.date })
  const path = join(
    root,
    docsDir(loadConfig(root), 'bug'),
    `${opts.date}-${opts.slug}`,
    'index.html',
  )
  if (existsSync(path)) throw new UsageError(`${relative(root, path)} exists`)
  const related = opts.related ? relatedLink(root, opts.related, path) : 'None'
  const text = asset('template.html')
    .replaceAll('{{TITLE}}', () => escapeHtml(title))
    .replaceAll('{{OWNER}}', () => escapeHtml(owner))
    .replaceAll('{{DATE}}', opts.date)
    .replace('{{RELATED}}', () => related)
  buildBug(text, root) // before mkdir: an error leaves no folder
  mkdirSync(dirname(path), { recursive: true })
  // The runtime blocks stay empty, so the first file that the skill reads is small. `build` fills them.
  writeFileSync(path, text)
  updateIndex(root, 'bug')
  return path
}

/** The section with the id, as text: from `<section id="…">` to its `</section>`. */
const SECTION = (id: string) =>
  new RegExp(`(<section id="${id}">\\s*<h2>[\\s\\S]*?</h2>)[\\s\\S]*?(</section>)`)

export interface StatusChange {
  status: string
  /** The failing test, for Reproduced: a path, or a path and a test name. */
  test?: string
  /** The link to the fix, for Fixed: the URL of the pull request. */
  pr?: string
  /** The author of the changelog row. */
  by: string
  date: string
}

/**
 * Sets the status of the report at `path`, writes the failing test or the fix link when given, adds
 * a changelog row, and writes the bug index again. Writes nothing when the new page is not
 * complete for its status.
 *
 * @throws UsageError when the status is unknown, a link is not https, or a section is missing.
 */
export function setBugStatus(root: string, path: string, change: StatusChange): string {
  const status = change.status.toLowerCase()
  if (!BUG_STATUSES.includes(status))
    throw new UsageError(`the status must be one of: ${BUG_STATUSES.join(', ')}`)
  if (!flat(change.by)) throw new UsageError('the change needs an author: give --by')
  if (!DATE.test(change.date)) throw new UsageError(`date must be YYYY-MM-DD: ${change.date}`)
  if (change.pr !== undefined && !HTTPS.test(change.pr))
    throw new UsageError(`--pr ${change.pr} is not an https link`)
  let text = readFileSync(path, 'utf8')
  const cell = /<dd data-meta="status"[^>]*>[\s\S]*?<\/dd>/
  if (!cell.test(text)) throw new UsageError('the page has no dd[data-meta="status"]')
  text = text.replace(
    cell,
    `<dd data-meta="status" data-status="${status}"><span class="tag">${label(status)}</span></dd>`,
  )
  const fill = (id: string, html: string) => {
    if (!SECTION(id).test(text)) throw new UsageError(`the page has no section#${id}`)
    text = text.replace(SECTION(id), (_, head: string, end: string) => `${head}\n  ${html}\n${end}`)
  }
  if (change.test !== undefined && flat(change.test))
    fill('repro', `<p>The failing test: <code>${escapeHtml(flat(change.test))}</code></p>`)
  if (change.pr !== undefined)
    fill('fix', `<p>The fix: <a href="${escapeHtml(change.pr)}">${escapeHtml(change.pr)}</a></p>`)
  const log = text.indexOf('<section id="changelog"')
  const end = log === -1 ? -1 : text.indexOf('</tbody>', log)
  if (end === -1) throw new UsageError('the page has no table in section#changelog')
  const row = `<tr><td>${change.date}</td><td>${escapeHtml(flat(change.by))}</td><td>Set the status to ${label(status)}.</td></tr>\n    `
  text = text.slice(0, end) + row + text.slice(end)
  const problems = statusErrors(parse(text))
  if (problems.length) throw new UsageError(problems.join('; '))
  writeFileSync(path, text)
  updateIndex(root, 'bug')
  return label(status)
}

/** A reproduced report names its test, and a fixed or released report links its fix. */
function statusErrors(doc: Node): string[] {
  const state = doc.findAll('dd').find(d => d.attrs['data-meta'] === 'status')?.attrs['data-status']
  const at = BUG_STATUSES.indexOf(state ?? '')
  const out: string[] = []
  const repro = doc.byId('repro')
  if (at >= 1 && repro && (repro.findAll('p', 'bug-none').length || !sectionBody(repro)))
    out.push(
      'a reproduced bug names its failing test in section#repro: run `skillsaw bug status <page> reproduced --test <path>`',
    )
  const fix = doc.byId('fix')
  if (at >= 2 && fix && !fix.findAll('a').some(a => HTTPS.test(a.attrs.href ?? '')))
    out.push(
      'a fixed bug links the fix in section#fix: run `skillsaw bug status <page> fixed --pr <url>`',
    )
  return out
}

/** The header: the h1, the status, the reporter, the date and the related cell. */
function headerErrors(doc: Node, path: string, root: string): string[] {
  const out: string[] = []
  const cells = doc.findAll('dd').filter(dd => dd.attrs['data-meta'])
  const meta = (name: string) => cells.find(dd => dd.attrs['data-meta'] === name)
  if (!flat(doc.findAll('h1')[0]?.text() ?? '')) out.push('the header has no h1')
  const status = meta('status')
  if (
    !status ||
    !BUG_STATUSES.includes(status.attrs['data-status'] ?? '') ||
    !flat(status.findAll('span', 'tag')[0]?.text() ?? '')
  )
    out.push(
      `dd[data-meta="status"] must have a span.tag and a data-status from: ${BUG_STATUSES.join(', ')}`,
    )
  if (!flat(meta('owner')?.text() ?? '')) out.push('dd[data-meta="owner"] is missing or empty')
  const date = flat(meta('date')?.text() ?? '')
  if (!DATE.test(date)) out.push(`dd[data-meta="date"] must be YYYY-MM-DD, not "${date}"`)
  const related = meta('related')
  if (related) {
    const links = related.findAll('a')
    if (!links.length && flat(related.text()) !== 'None')
      out.push('dd[data-meta="related"] must link a page of the repo or say None')
    for (const a of links)
      if (!isPage(linkedFile(a.attrs.href ?? '', path, root), path, root))
        out.push(
          `the related link ${a.attrs.href} does not point to the index.html of a page of the repo`,
        )
  }
  return out
}

/** The fixed sections are there in order, each with an h2, and the four core sections have text. */
function sectionErrors(main: Node): string[] {
  const out: string[] = []
  const sections = main.findAll('section')
  for (const s of sections)
    if (!s.elements().some(c => c.tag === 'h2'))
      out.push(`section #${s.attrs.id ?? '(no id)'} has no <h2>`)
  const ids = new Set(sections.map(s => s.attrs.id))
  for (const id of BUG_SECTIONS) if (!ids.has(id)) out.push(`section#${id} is missing`)
  const empty: Record<string, string> = {
    summary: 'write one paragraph',
    happened: 'write what happened',
    expected: 'write what the reporter expected',
  }
  for (const [id, what] of Object.entries(empty)) {
    const s = main.byId(id)
    if (s && !flat(sectionBody(s))) out.push(`section#${id} is empty: ${what}`)
  }
  const steps = main.byId('steps')
  if (steps && !steps.findAll('ol').some(ol => ol.findAll('li').some(li => flat(li.text()))))
    out.push('section#steps needs an ol with one step or more')
  const frequency = main
    .byId('frequency')
    ?.findAll('p')
    .find(p => 'data-frequency' in p.attrs)
  if (frequency && !FREQUENCIES.includes(frequency.attrs['data-frequency']!))
    out.push(`data-frequency must be one of: ${FREQUENCIES.join(', ')}`)
  return out
}

function runtimeErrors(text: string, root: string): string[] {
  if (!STYLE_BLOCK.test(text) || !SCRIPT_BLOCK.test(text))
    return ['missing runtime markers; start from the template of `skillsaw bug new`']
  return buildBug(text, root) !== text
    ? ['runtime is missing or not current; run `skillsaw bug build` on this file']
    : []
}

/** The problems and the warnings of a bug report. A warning does not fail the check. */
export interface BugCheck {
  errors: string[]
  /** The prose problems (the reporter writes the text), a big media file and an empty media section. */
  warnings: string[]
}

/**
 * Validates a bug report at `path`. Relative links start at `path`; `root` is the repo. The media
 * files are read from the `media/` folder beside the page.
 */
export function checkBug(text: string, root: string, path: string): BugCheck {
  const errors = runtimeErrors(text, root)
  const authored = text.replace(STYLE_BLOCK, '').replace(SCRIPT_BLOCK, '')
  errors.push(...placeholderErrors(authored))
  const doc = parse(authored)
  errors.push(...duplicateIdErrors(doc), ...headerErrors(doc, path, root))
  const main = doc.findAll('main').find(m => m.classes().has('sheet'))
  if (!main)
    return {
      errors: [
        ...errors,
        'the page has no main.sheet; start from the template of `skillsaw bug new`',
      ],
      warnings: [],
    }
  const media = main.byId('media')
  errors.push(
    ...sectionErrors(main),
    ...statusErrors(doc),
    ...(media ? mediaErrors(media, dirname(path)) : []),
    ...changelogErrors(main.byId('changelog')),
  )
  return {
    errors,
    warnings: [...(media ? mediaWarnings(media, dirname(path)) : []), ...proseErrors(doc)],
  }
}

export function checkBugFile(path: string, root: string): BugCheck {
  return checkBug(readFileSync(path, 'utf8'), root, path)
}
