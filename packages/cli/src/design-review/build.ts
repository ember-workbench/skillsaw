// Builds the page of a design review from `review.json` and `responses.json`. The page is output:
// the header, the interview record and the changelog are static HTML for the index and the
// checks, and the steps are data for the page script.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, extname, join, relative, resolve, sep } from 'node:path'
import { UsageError } from '../core/command'
import { escapeHtml } from '../core/html'
import { updateIndex } from '../core/index-page'
import { assetDir } from '../core/paths'
import { SLUG } from '../core/repo'
import { buildText, inlineJson } from '../core/runtime'
import { linkErrors } from './check-steps'
import {
  activeIds,
  currentRound,
  stepSince,
  type Evidence,
  type ResponseRecord,
  type Review,
  type Variant,
} from './core'
import {
  isFileStage,
  readResponses,
  readReview,
  reviewId,
  stageFile,
  stageTypeProblem,
  STATUS_TEXT,
} from './review'

const asset = (name: string) => readFileSync(assetDir('design-review', name), 'utf8')
const DATA = /<script type="application\/json" id="review-data">([\s\S]*?)<\/script>/

/** A stage file that the build copies into `stages/`, so that the page and its copies on claude.ai find it. */
export interface StageCopy {
  /** The source file, absolute. */
  from: string
  /** The copy, relative to the review folder. */
  to: string
  /** The `#…` part of the source link, kept on the copy. */
  hash: string
}

/** The step id and the variant key are the name of the copy: it must stay in `stages/`. */
function copyNameOk(id: string, key: string): void {
  if (!SLUG.test(id))
    throw new UsageError(`the step id "${id}" must be lower case words with hyphens`)
  if (/[\\/]/.test(key)) throw new UsageError(`${id}: the variant key "${key}" must have no slash`)
}

/**
 * The stage files of the review, by `<step id>/<variant key>`. Throws for a file outside the repo,
 * a mock-up that is not `.html` and an image that is not an image.
 */
export function stageCopies(root: string, dir: string, review: Review): Map<string, StageCopy> {
  const out = new Map<string, StageCopy>()
  for (const step of review.steps)
    for (const v of step.variants ?? [])
      if (isFileStage(v.stage)) out.set(`${step.id}/${v.key}`, copyOf(root, dir, step.id, v))
  return out
}

/** The copy of the stage file of one variant. */
function copyOf(root: string, dir: string, id: string, v: Variant): StageCopy {
  copyNameOk(id, v.key)
  const stage = v.stage!
  const [path = '', hash] = stage.src!.split('#')
  const from = stageFile(root, dir, stage.src!)
  const problem = stageTypeProblem(stage, path)
  if (problem) throw new UsageError(`${id}/${v.key}: ${problem}`)
  const to = `stages/${id}-${v.key.toLowerCase()}${extname(path).toLowerCase()}`
  return { from, to, hash: hash ? `#${hash}` : '' }
}

const ABSOLUTE = /^[a-z][a-z0-9+.-]*:/i

/** The path of a relative link of the review folder from the repo root, or undefined when it leaves the repo. */
function repoPath(root: string, dir: string, href: string): string | undefined {
  const path = relative(root, resolve(dir, href)).split(sep).join('/')
  return path.startsWith('..') ? undefined : path
}

/**
 * A relative link into the repo does not open on a published page. With `repoUrl` it becomes a
 * link into the repo host; without it, the page shows the path as text.
 */
function repoLink(root: string, dir: string, repoUrl: string | undefined, e: Evidence): Evidence {
  const { ref, href } = e
  if (!href || ABSOLUTE.test(href) || href.startsWith('#')) return e
  const [path = '', hash] = href.split('#')
  const inRepo = repoPath(root, dir, path)
  if (inRepo === undefined) return { ref, path: href }
  const full = inRepo + (hash ? `#${hash}` : '')
  return repoUrl ? { ref, href: withSlash(repoUrl) + full } : { ref, path: full }
}

/** The URL with one slash at its end. */
const withSlash = (url: string): string => url.replace(/\/?$/, '/')

/**
 * The review as the page reads it: each file stage points to its copy in `stages/`, and each
 * evidence link into the repo goes through `repoLink`.
 */
function pageReview(
  root: string,
  dir: string,
  review: Review,
  copies: Map<string, StageCopy>,
): Review {
  const steps = review.steps.map(step => ({
    ...step,
    ...(step.evidence
      ? { evidence: step.evidence.map(e => repoLink(root, dir, review.repoUrl, e)) }
      : {}),
    variants: (step.variants ?? []).map(v => {
      const c = copies.get(`${step.id}/${v.key}`)
      return c && v.stage ? { ...v, stage: { ...v.stage, src: c.to + c.hash } } : v
    }),
  }))
  return { ...review, steps }
}

const rows = (cells: string[][]) =>
  cells.map(c => `<tr>${c.map(t => `<td>${escapeHtml(t)}</td>`).join('')}</tr>`).join('\n')

/** A header cell with a link to a page of the repo (through `repoUrl`), its path as text, or None. */
function linkCell(review: Review, name: string, target: string | undefined): string {
  if (!target) return `<dd data-meta="${name}">None</dd>`
  if (!review.repoUrl) return `<dd data-meta="${name}"><code>${escapeHtml(target)}</code></dd>`
  const href = `${withSlash(review.repoUrl)}${target}/index.html`
  return `<dd data-meta="${name}"><a href="${escapeHtml(href)}">${escapeHtml(basename(target))}</a></dd>`
}

/** The header cell of the claude.ai link, when `review publish-record` wrote one. */
function publishedCell(review: Review): string[] {
  const p = review.published
  if (!p?.url) return []
  const url = escapeHtml(p.url)
  const date = p.date ? ` (${escapeHtml(p.date)})` : ''
  return [
    `  <div><dt>Published</dt><dd data-meta="published"><a href="${url}">${url}</a>${date}</dd></div>`,
  ]
}

function metaHtml(review: Review): string {
  const status = review.status
  const cell = (label: string, dd: string) => `  <div><dt>${label}</dt>${dd}</div>`
  return [
    cell(
      'Status',
      `<dd data-meta="status" data-status="${escapeHtml(status)}"><span class="tag">${escapeHtml(STATUS_TEXT[status] ?? status)}</span></dd>`,
    ),
    cell('Owner', `<dd data-meta="owner">${escapeHtml(review.owner)}</dd>`),
    cell('Deadline', `<dd data-meta="deadline">${escapeHtml(review.deadline || 'None')}</dd>`),
    cell('Round', `<dd data-meta="round">${currentRound(review)}</dd>`),
    cell('PRD', linkCell(review, 'prd', review.links?.prd)),
    cell('One-pager', linkCell(review, 'one-pager', review.links?.onePager)),
    ...publishedCell(review),
  ].join('\n')
}

/** The data of the page script. */
function dataOf(root: string, dir: string, review: Review, copies: Map<string, StageCopy>) {
  return {
    id: reviewId(dir),
    review: pageReview(root, dir, review, copies),
    round: currentRound(review),
    active: activeIds(review),
    since: Object.fromEntries(review.steps.map(s => [s.id, stepSince(review, s.id)])),
    responses: closedRounds(review, readResponses(dir)),
  }
}

/** The records that the page can show: while a round is open, the records of that round stay out. */
function closedRounds(
  review: Review,
  records: ResponseRecord[] | undefined,
): ResponseRecord[] | null {
  if (!records) return null
  const open = review.status === 'open' ? currentRound(review) : Infinity
  return records.filter(r => r.round < open)
}

/** The text of the page. It reads the files of the folder and writes nothing. */
export function renderPage(root: string, dir: string, review: Review = readReview(dir)): string {
  const copies = stageCopies(root, dir, review)
  const values: Record<string, string> = {
    TITLE: escapeHtml(review.title),
    LEAD: escapeHtml(review.purpose),
    META: metaHtml(review),
    INTERVIEW: rows(review.interview.map(r => [r.question, r.answer, r.source])),
    CHANGELOG: rows(review.changelog.map(r => [r.date, r.author, r.change])),
    DATA: inlineJson(dataOf(root, dir, review, copies)),
  }
  const text = asset('template.html').replace(/__([A-Z]+)__/g, (all, k: string) => values[k] ?? all)
  return buildText(text, {
    root,
    css: [asset('review.css')],
    js: [asset('core.js'), asset('review.js')],
  })
}

/** The data that a built page has in it. */
export function pageData(text: string): ReturnType<typeof dataOf> {
  const m = DATA.exec(text)
  if (!m) throw new UsageError('the page has no review data')
  return JSON.parse(m[1]!) as ReturnType<typeof dataOf>
}

/** Writes the stage copies, then the page, then the index. Returns the path of the page. */
export function buildReview(root: string, dir: string): string {
  const review = readReview(dir)
  const links = linkErrors(review)
  if (links.length) throw new UsageError(links.join('; '))
  const copies = [...stageCopies(root, dir, review).values()]
  const missing = copies.find(c => !existsSync(c.from))
  if (missing) throw new UsageError(`the stage file ${relative(root, missing.from)} is missing`)
  const text = renderPage(root, dir, review)
  rmSync(join(dir, 'stages'), { recursive: true, force: true })
  if (copies.length) mkdirSync(join(dir, 'stages'))
  for (const c of copies) copyFileSync(c.from, join(dir, c.to))
  const page = join(dir, 'index.html')
  writeFileSync(page, text)
  updateIndex(root, 'design-review')
  return page
}
