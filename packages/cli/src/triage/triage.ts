// The files of one triage run: `triage.json` (the source and the state of the run) and
// `index.html` (output only, built from triage.json). The CLI never calls the tracker: the agent
// reads the tracker, writes the items with `triage add` and records each write in `applied`.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { stripCrumbs } from '../core/crumbs'
import { escapeHtml } from '../core/html'
import { pageRow, updateIndex } from '../core/index-page'
import { assetDir } from '../core/paths'
import { DATE, SLUG, today } from '../core/repo'
import { buildText } from '../core/runtime'
import {
  byScore,
  HTTP_RE,
  itemSlug,
  openItems,
  RUN_STATUSES,
  runErrors,
  score,
  summary,
  type Applied,
  type Item,
  type Run,
  type Signals,
  type Verdict,
} from './core'
import { fieldErrors } from '../prose/prose'

export const STATUS_TEXT: Record<string, string> = { open: 'Open', done: 'Done' }

/** The folder of a run from the folder, its `index.html` or its `triage.json`. */
export function triageFolder(root: string, path: string): string {
  const full = resolve(root, path)
  const dir = existsSync(full) && statSync(full).isDirectory() ? full : dirname(full)
  if (!existsSync(join(dir, 'triage.json')))
    throw new UsageError(`${path} is not a triage run: no triage.json in ${dir}`)
  return dir
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new UsageError(`${file} is not valid JSON: ${(e as Error).message}`)
  }
}

const isObject = (v: unknown): boolean => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Reads `triage.json`. The lists that are absent become empty lists. */
export function readRun(dir: string): Run {
  const file = join(dir, 'triage.json')
  const value = readJson(file)
  if (!isObject(value)) throw new UsageError(`${file} must be a JSON object`)
  const r = value as Run
  return { ...r, items: r.items ?? [], changelog: r.changelog ?? [] }
}

/**
 * Reads `triage.json` for a command that ranks or renders the items. Throws a usage error for an
 * item with no `signals` object, because the score and the page need it. `check` reports all
 * other problems.
 */
export function readRankable(dir: string): Run {
  const run = readRun(dir)
  for (const [i, item] of run.items.entries()) {
    if (!isObject((item as Partial<Item> | null)?.signals))
      throw new UsageError(
        `${item?.id || `item ${i + 1}`}: signals must be an object; run \`triage check\``,
      )
  }
  return run
}

export function writeRun(dir: string, run: Run): void {
  writeFileSync(join(dir, 'triage.json'), JSON.stringify(run, null, 2) + '\n')
}

// ---- the page ----

const asset = (name: string) => readFileSync(assetDir('triage', name), 'utf8')
const esc = (v: unknown) => escapeHtml(String(v ?? ''))

/** A link only for an absolute http(s) URL. Any other URL shows as text, so it cannot run. */
function link(url: string | undefined, label: string): string {
  if (url && HTTP_RE.test(url)) return `<a href="${esc(url)}">${esc(label)}</a>`
  return url ? `${esc(label)} <code>${esc(url)}</code>` : esc(label)
}

const cell = (label: string, dd: string) => `  <div><dt>${label}</dt>${dd}</div>`

function metaHtml(run: Run): string {
  const t = run.tracker ?? { kind: '', space: '' }
  const tracker = [t.kind, t.space].filter(Boolean).join(' ') || 'None'
  return [
    cell(
      'Status',
      `<dd data-meta="status" data-status="${esc(run.status)}"><span class="tag">${esc(STATUS_TEXT[run.status] ?? run.status)}</span></dd>`,
    ),
    cell('Owner', `<dd data-meta="owner">${esc(run.owner)}</dd>`),
    cell('Date', `<dd data-meta="date">${esc(run.date)}</dd>`),
    cell('Tracker', `<dd data-meta="tracker-space">${esc(tracker)}</dd>`),
    cell('Scope', `<dd data-meta="scope">${esc(run.scope || 'None')}</dd>`),
    ...(run.published?.url
      ? [
          cell(
            'Published',
            `<dd data-meta="published">${link(run.published.url, run.published.url)} (${esc(run.published.date)})</dd>`,
          ),
        ]
      : []),
  ].join('\n')
}

function leadText(run: Run): string {
  const s = summary(run).states
  const n = run.items.length
  return `A triage of ${n} ${n === 1 ? 'project or epic' : 'projects and epics'}, worst first: ${s.pending} pending, ${s.decided} decided, ${s.applied} applied, ${s.skipped} skipped.`
}

const rows = (cells: string[][]) =>
  cells.map(c => `<tr>${c.map(t => `<td>${esc(t)}</td>`).join('')}</tr>`).join('\n')

function summaryHtml(run: Run): string {
  const { states, verdicts } = summary(run)
  const counts = [
    ...Object.entries(states).map(([k, n]) => [`State: ${k}`, String(n)]),
    ...Object.entries(verdicts).map(([k, n]) => [`Verdict: ${k}`, String(n)]),
  ]
  return rows(counts)
}

/** The parts of a verdict that its kind has: one line for each part. */
function verdictDetail(v: Verdict): string {
  const lines: [has: unknown, html: () => string][] = [
    [v.kind === 'prd' && v.prd, () => `<p>PRD: ${esc(v.prd)}</p>`],
    [v.prdPage, () => `<p>Page: <code>${esc(v.prdPage)}</code></p>`],
    [v.description, () => `<pre class="tr-desc">${esc(v.description)}</pre>`],
    [v.into, () => `<p>Merge into ${link(v.into!.url, v.into!.id)}</p>`],
    [
      v.parts?.length,
      () =>
        `<p class="tr-label">Parts</p><ul class="tr-parts">${v.parts!.map(p => `<li>${esc(p)}</li>`).join('')}</ul>`,
    ],
    [v.until, () => `<p>Look again on ${esc(v.until)}</p>`],
  ]
  return lines
    .filter(([has]) => has)
    .map(([, html]) => html())
    .join('\n')
}

const verdictHtml = (v: Verdict): string =>
  `<div class="tr-verdict"><p><span class="tag">${esc(v.kind)}</span> ${esc(v.reason)}</p>\n${verdictDetail(v)}</div>`

function appliedHtml(list: Applied[]): string {
  if (!list.length) return ''
  const row = (a: Applied) =>
    `<li>${esc(a.date)} <strong>${esc(a.action)}</strong>: ${a.url ? link(a.url, a.detail) : esc(a.detail)}</li>`
  return `<p class="tr-label">Writes to the tracker</p><ul class="tr-applied">${list.map(row).join('')}</ul>`
}

const signalsText = (s: Signals): string =>
  [
    `Updated ${s.updated}`,
    `Description: ${s.description}`,
    `Owner: ${s.owner || 'none'}`,
    ...(s.targetDate ? [`Target ${s.targetDate}`] : []),
    `Issues: ${s.openIssues} open, ${s.doneIssues} done`,
  ]
    .map(esc)
    .join(' · ')

function itemHtml(item: Item, runDate: string): string {
  const { score: n, reasons } = score(item, runDate)
  const kind = item.verdict?.kind ?? ''
  return `<article class="item card" id="${esc(itemSlug(item.id))}" data-state="${esc(item.state)}" data-verdict="${esc(kind)}">
<h3><span class="id">${esc(item.id)}</span>${link(item.url, item.title)}</h3>
<p class="tr-sub">${esc(item.type)} · score ${n} · ${esc(item.state)}</p>
<p class="tr-signals">${signalsText(item.signals)}</p>
${reasons.length ? `<ul class="tr-reasons">${reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
${item.verdict ? verdictHtml(item.verdict) : ''}
${appliedHtml(item.applied ?? [])}
</article>`
}

/** The text of the page. It writes nothing. */
export function renderPage(root: string, run: Run): string {
  const values: Record<string, string> = {
    TITLE: esc(run.title),
    LEAD: esc(leadText(run)),
    META: metaHtml(run),
    SUMMARY: summaryHtml(run),
    ITEMS: byScore(run.items, run.date)
      .map(i => itemHtml(i, run.date))
      .join('\n'),
    INTERVIEW: rows(
      run.items.flatMap(i =>
        (i.interview ?? []).map(r => [`${i.id}: ${r.question}`, r.answer, r.source]),
      ),
    ),
    CHANGELOG: rows(run.changelog.map(r => [r.date, r.author, r.change])),
  }
  // One pass with a callback: a value that has `__X__` in it is not filled again.
  const text = asset('template.html').replace(/__([A-Z]+)__/g, (all, k: string) => values[k] ?? all)
  return buildText(text, { root, css: [asset('triage.css')] })
}

/** Writes the page from triage.json, then the index. Returns the path of the page. */
export function buildRun(root: string, dir: string): string {
  const page = join(dir, 'index.html')
  writeFileSync(page, renderPage(root, readRankable(dir)))
  updateIndex(root, 'triage')
  return page
}

function save(root: string, dir: string, run: Run, change: string): void {
  run.changelog.push({ date: today(), author: run.owner, change })
  writeRun(dir, run)
  buildRun(root, dir)
}

// ---- the actions ----

export interface NewRun {
  slug: string
  title: string
  owner: string
  date: string
  scope?: string
}

/** Makes `<docs folder>/<date>-<slug>/` with triage.json and the page. Returns the folder. */
export function newRun(root: string, o: NewRun): string {
  if (!SLUG.test(o.slug))
    throw new UsageError(`the slug "${o.slug}" must be lower case words with hyphens`)
  if (!DATE.test(o.date)) throw new UsageError(`--date "${o.date}" must be YYYY-MM-DD`)
  const config = loadConfig(root)
  const dir = join(root, docsDir(config, 'triage'), `${o.date}-${o.slug}`)
  if (existsSync(dir)) throw new UsageError(`${relative(root, dir)} is there already`)
  const t = (config.raw.tracker ?? {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const run: Run = {
    title: o.title,
    owner: o.owner,
    date: o.date,
    status: 'open',
    scope: o.scope ?? '',
    tracker: { kind: str(t.kind), space: str(t.space) },
    items: [],
    changelog: [{ date: o.date, author: o.owner, change: 'Started the run.' }],
  }
  mkdirSync(dir, { recursive: true })
  writeRun(dir, run)
  buildRun(root, dir)
  return dir
}

/** Reads a JSON list of items. Each one needs an id that is new in the list, and signals. */
function readItems(root: string, file: string): Item[] {
  const list = readJson(resolve(root, file))
  if (!Array.isArray(list)) throw new UsageError(`${file} must be a JSON list of items`)
  const seen = new Set<string>()
  for (const [n, value] of list.entries()) {
    const { id, signals } = (value ?? {}) as Partial<Item>
    if (typeof id !== 'string' || !id.trim())
      throw new UsageError(`${file}: item ${n + 1} needs an id`)
    if (seen.has(id)) throw new UsageError(`${file}: the id ${id} is in the list two times`)
    if (!isObject(signals)) throw new UsageError(`${file}: the item ${id} needs signals`)
    seen.add(id)
  }
  return list as Item[]
}

/**
 * Merges a JSON list of items by id. A new id comes in as pending. A known id gets its title, url
 * and signals again, and keeps its type, state, verdict, interview and applied list.
 */
export function addItems(
  root: string,
  dir: string,
  file: string,
): { added: number; updated: number } {
  const list = readItems(root, file)
  const run = readRun(dir)
  let added = 0
  for (const { id, type, title, url, signals } of list) {
    const known = run.items.find(k => k.id === id)
    if (known) Object.assign(known, { title, url, signals })
    else {
      run.items.push({ id, type, title, url, signals, state: 'pending' })
      added++
    }
  }
  const updated = list.length - added
  save(root, dir, run, `Added ${added} items and updated ${updated} items from the tracker.`)
  return { added, updated }
}

/** Sets the status of the run. `done` needs each item applied or skipped. */
export function setStatus(root: string, dir: string, status: string): void {
  if (!(RUN_STATUSES as readonly string[]).includes(status))
    throw new UsageError(`the status must be ${RUN_STATUSES.join(' or ')}`)
  const run = readRun(dir)
  const open = openItems(run)
  if (status === 'done' && open.length)
    throw new UsageError(
      `the run cannot be done: ${open.map(i => i.id).join(', ')} are pending or decided`,
    )
  run.status = status as Run['status']
  save(root, dir, run, status === 'done' ? 'Done.' : 'Opened again.')
}

/** Writes the claude.ai link of the published page into triage.json, with a changelog row. */
export function publishRecord(root: string, dir: string, url: string, date = today()): void {
  if (!/^https:\/\/[^\s"'<>]+$/.test(url))
    throw new UsageError(`--url "${url}" must be an https URL`)
  const run = readRun(dir)
  run.published = { url, date }
  save(root, dir, run, `Published on claude.ai: ${url}.`)
}

/**
 * The STE problems of the text that the agent writes: the verdicts, the descriptions for the
 * tracker and the changelog. The titles and the signals come from the tracker: not in scope.
 */
function proseOfRun(run: Run): string[] {
  const items = run.items.filter(isObject)
  return fieldErrors([
    ...items.flatMap((item): [string, string | undefined][] => [
      [`triage.json ${item.id} reason`, item.verdict?.reason],
      [`triage.json ${item.id} description`, item.verdict?.description],
    ]),
    ...run.changelog.map((c, i): [string, string] => [`triage.json changelog ${i + 1}`, c.change]),
  ])
}

/** The problems of one run folder: triage.json, and the page against a new build. */
export function checkRun(root: string, dir: string): string[] {
  const run = readRun(dir)
  const errors = [...runErrors(run), ...proseOfRun(run)]
  // The page needs the signals of each item. `runErrors` reports an item with none.
  if (!run.items.every(item => isObject((item as Item | null)?.signals))) return errors
  const page = join(dir, 'index.html')
  if (!existsSync(page) || stripCrumbs(readFileSync(page, 'utf8')) !== renderPage(root, run)) {
    errors.push(`${relative(root, page)} is not current; run \`triage build\``)
    return errors
  }
  try {
    pageRow(page, '')
  } catch (e) {
    if (!(e instanceof UsageError)) throw e
    errors.push(e.message)
  }
  return errors
}
