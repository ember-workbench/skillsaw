// The test of a Q/A check or a walkthrough step on the page: a status pill, a fold with the test
// code (highlighted with Shiki when the page builds), the harnesses that it drives, and the result
// and the GIF of the last run (run.json, which `--run` writes beside the page).
import { createRequire } from 'node:module'
import type * as Core from 'shiki/core'
import type { HighlighterCore } from 'shiki/core'
import type * as Engine from 'shiki/engine/javascript'
import type * as Lang from 'shiki/langs/typescript.mjs'
import { UsageError } from '../core/command'
import { escapeHtml } from '../core/html'
import { findScenario, stepDefinitions, type StepDefinition } from './gherkin'
import { isTarget, type Target } from './targets'
import {
  findClass,
  findTest,
  harnessesOf,
  parseRef,
  repoFile,
  type Harness,
  type TestRef,
} from './ref'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export type ViewStatus =
  'pass' | 'fail' | 'skip' | 'planned' | 'notrun' | 'suggested' | 'manual' | 'missing'

export interface RunResult {
  status: 'pass' | 'fail' | 'skip'
  ms: number
  message?: string
  /** The GIF of the test, relative to the page. */
  gif?: string
}

/** run.json beside the page: the last run of the tests of the page. */
export interface RunFile {
  ranAt: string
  commit: string
  /** The target of the run. Absent in a run.json of an older CLI. */
  target?: Target
  /** The result of each test, by its ref (`path#name`). */
  tests: Record<string, RunResult>
}

/** What the tests of one page share: the step definitions of the repo, read one time. */
export interface TestCache {
  defs?: StepDefinition[]
}

export interface TestView {
  /** The id of the check or the step. */
  id: string
  status: ViewStatus
  path?: string
  line?: number
  code?: string
  harnesses: Harness[]
  /** A Gherkin test: the step definitions of its steps, and the steps with no definition. */
  implementation?: StepDefinition[]
  unmatched?: string[]
  ms?: number
  message?: string
  gif?: string
}

const LABELS: Record<ViewStatus, string> = {
  pass: 'Passed',
  fail: 'Failed',
  skip: 'Skipped',
  planned: 'Planned',
  notrun: 'Not run',
  suggested: 'Suggested',
  manual: 'Manual',
  missing: 'Not found',
}

// One theme of CSS variables (`--shiki-token-*`): base.css gives their colors in the light and the
// dark theme. Two themes in one pass can share a cache in Shiki and give the colors of the wrong
// theme to a block.
let shiki: HighlighterCore | undefined

/** Loads Shiki at its first use: most commands show no code, and it is half of the start time. */
function makeHighlighter(): HighlighterCore {
  const load = createRequire(import.meta.url)
  const core = load('shiki/core') as typeof Core
  const engine = load('shiki/engine/javascript') as typeof Engine
  const lang = (name: string) => (load(`shiki/langs/${name}.mjs`) as typeof Lang).default
  return core.createHighlighterCoreSync({
    themes: [core.createCssVariablesTheme({ name: 'skillsaw', variablePrefix: '--shiki-' })],
    langs: ['typescript', 'javascript', 'glimmer-ts', 'glimmer-js', 'gherkin'].map(lang),
    engine: engine.createJavaScriptRegexEngine(),
  })
}

/** The language of a file, by its extension. */
function langOf(path: string): string {
  if (path.endsWith('.gts')) return 'glimmer-ts'
  if (path.endsWith('.gjs')) return 'glimmer-js'
  if (path.endsWith('.feature')) return 'gherkin'
  return /\.[cm]?jsx?$/.test(path) ? 'javascript' : 'typescript'
}

/** The code as a Shiki block with CSS variables for its colors. Each `.should` line gets `sk-should`. */
export function highlight(code: string, path: string): string {
  shiki ??= makeHighlighter()
  const lines = code.split('\n')
  return shiki.codeToHtml(code, {
    lang: langOf(path),
    theme: 'skillsaw',
    // A long limit: the first call also compiles the grammars, and on a busy machine the default
    // (500 ms) stops it in the middle of a line, so the same code gets other colors. A limit
    // still stops a line that never ends.
    tokenizeTimeLimit: 10_000,
    transformers: [
      {
        line(node, n) {
          if (/\.should\b/.test(lines[n - 1] ?? '')) this.addClassToHast(node, 'sk-should')
        },
      },
    ],
  })
}

/**
 * The view of the test of one check or step. `ref` is the `data-test` value (undefined: no test);
 * `suggested` is the code of a suggested test, for a test that is not in the repo yet.
 */
export function resolveTest(
  root: string,
  id: string,
  ref: string | undefined,
  suggested: string | undefined,
  run: RunFile | undefined,
  cache: TestCache = {},
): TestView {
  const parsed = ref === undefined ? 'manual' : parseRef(ref)
  if (parsed === 'manual') return { id, status: 'manual', harnesses: [] }
  const found = findWritten(root, parsed, cache)
  if (!found) {
    const code = suggested?.trim()
    if (!code) return { id, status: 'missing', path: parsed.path, harnesses: [] }
    // A file that is not in the repo (or a link out of it) is not read.
    const file = repoFile(root, parsed.path) ?? ''
    return {
      id,
      status: 'suggested',
      path: parsed.path,
      code,
      harnesses: harnessesOf(root, file, code),
    }
  }
  const result = run?.tests[`${parsed.path}#${parsed.name}`]
  // Planned only when the source says so: a skip for another reason stays Skipped.
  const planned = found.planned && (!result || result.status === 'skip')
  return {
    id,
    status: planned ? 'planned' : (result?.status ?? 'notrun'),
    path: parsed.path,
    line: found.line,
    code: found.source,
    harnesses: found.harnesses,
    ...(found.implementation
      ? { implementation: found.implementation, unmatched: found.unmatched }
      : {}),
    ...(result ? { ms: result.ms } : {}),
    ...(result?.message ? { message: result.message } : {}),
    ...(result?.gif ? { gif: result.gif } : {}),
  }
}

interface Written {
  line: number
  source: string
  planned: boolean
  harnesses: Harness[]
  implementation?: StepDefinition[]
  unmatched?: string[]
}

/** The test in the repo: a Gherkin scenario with its step definitions, or a test call. */
function findWritten(root: string, ref: TestRef, cache: TestCache): Written | undefined {
  if (ref.path.endsWith('.feature')) {
    const s = findScenario(root, ref, () => (cache.defs ??= stepDefinitions(root)))
    if (!s) return undefined
    const harnesses = new Map<string, Harness>()
    for (const d of s.definitions)
      for (const h of harnessesOf(root, d.file, d.source))
        if (!harnesses.has(h.name)) harnesses.set(h.name, h)
    return {
      line: s.line,
      source: s.source,
      planned: s.planned,
      harnesses: [...harnesses.values()].sort((a, b) => a.name.localeCompare(b.name)),
      implementation: s.definitions,
      unmatched: s.unmatched,
    }
  }
  const t = findTest(root, ref)
  if (!t) return undefined
  return {
    line: t.line,
    source: t.source,
    planned: /^\s*(?:test|it)\.todo\(/.test(t.source),
    harnesses: harnessesOf(root, t.file, t.source),
  }
}

/** The run of the tests of a page, from run.json beside it. A result that is not valid is left out. */
export function readRun(dir: string): RunFile | undefined {
  const file = join(dir, 'run.json')
  if (!existsSync(file)) return undefined
  // run.json is a file of the repo that anyone can edit: read only the values that the page needs.
  let raw: Partial<Record<string, unknown>>
  try {
    raw = (JSON.parse(readFileSync(file, 'utf8')) ?? {}) as typeof raw
  } catch {
    throw new UsageError(`${file} is not JSON: run the tests again with --run`)
  }
  const tests: Record<string, RunResult> = {}
  for (const [ref, r] of Object.entries((raw.tests ?? {}) as Record<string, Partial<RunResult>>)) {
    if (!r || !['pass', 'fail', 'skip'].includes(r.status as string)) continue
    if (typeof r.ms !== 'number' || !Number.isFinite(r.ms)) continue
    tests[ref] = {
      status: r.status!,
      ms: r.ms,
      ...(typeof r.message === 'string' ? { message: r.message } : {}),
      ...(typeof r.gif === 'string' && /^shots\/[\w-]+\.gif$/.test(r.gif) ? { gif: r.gif } : {}),
    }
  }
  return {
    ranAt: typeof raw.ranAt === 'string' ? raw.ranAt : '',
    commit: typeof raw.commit === 'string' ? raw.commit : '',
    ...(isTarget(raw.target) ? { target: raw.target } : {}),
    tests,
  }
}

/** ` on the target <target>`, then ` at <commit>`: each one only when the run has it. */
export const atCommit = (run: RunFile) =>
  (run.target ? ` on the target ${run.target}` : '') +
  (run.commit ? ` at <code>${escapeHtml(run.commit)}</code>` : '')

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

/** The status pill of a test. */
export function renderPill(v: TestView): string {
  return `<span class="sk-run" data-status="${escapeHtml(v.status)}"><span class="tag">${LABELS[v.status]}</span></span>`
}

function chips(harnesses: Harness[]): string {
  if (!harnesses.length) return ''
  const chip = (h: Harness) =>
    `<span class="hchip ${h.kind}" title="${escapeHtml(h.from)}">${escapeHtml(h.name)} <small>${h.kind}</small></span>`
  return `<p class="sk-harness">Drives ${harnesses.map(chip).join('')}</p>`
}

/** The head of a test block: the pill, the file and the time. */
function head(v: TestView): string {
  const where = v.line ? `${v.path}:${v.line}` : `${v.path} (new)`
  return (
    `<p class="sk-test-head">${renderPill(v)} <code>${escapeHtml(where)}</code>` +
    (v.ms !== undefined && (v.status === 'pass' || v.status === 'fail')
      ? `<span class="ms">${seconds(v.ms)}</span>`
      : '') +
    '</p>'
  )
}

/** The step definitions of a Gherkin test, and each step that has none. */
function implementation(v: TestView): string {
  const defs = (v.implementation ?? []).map(
    d =>
      `<div class="sk-test-def"><p class="sk-test-head"><code>${escapeHtml(d.path)}:${d.line}</code></p>${highlight(d.source, d.path)}</div>`,
  )
  const missing = v.unmatched?.length
    ? `<p>These steps have no step definition:</p><ul class="sk-unmatched">${v.unmatched.map(t => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`
    : ''
  const none = v.status === 'suggested' ? '<p>The steps are not written yet.</p>' : ''
  return defs.join('') + missing + (defs.length || missing ? '' : none)
}

/** The test block: the head, the harnesses, the code (or the two tabs of a scenario) and the failure. */
function block(v: TestView): string {
  const fail = v.message ? `<p class="sk-fail">${escapeHtml(v.message)}</p>` : ''
  const code = highlight(v.code ?? '', v.path ?? '')
  const body = v.path?.endsWith('.feature')
    ? tabs(v.id, [
        ['scenario', 'Scenario', code],
        ['implementation', 'Implementation', implementation(v)],
      ])
    : code
  return `<div class="sk-test" data-status="${escapeHtml(v.status)}">${head(v)}${chips(v.harnesses)}${body}${fail}</div>`
}

/** Tabs with the tab runtime of base.js. The group is unique to the item. */
function tabs(id: string, panels: [string, string, string][]): string {
  const group = `t-${escapeHtml(id)}`
  const bar = panels.map(
    ([name, label]) => `<button data-tab="${name}" type="button">${label}</button>`,
  )
  const body = panels.map(
    ([name, , html]) =>
      `<div class="tab-panel" data-group="${group}" data-tab="${name}">${html}</div>`,
  )
  return `<div class="tabs sk-test-tabs" data-group="${group}">${bar.join('')}</div>${body.join('')}`
}

/** The fold with the test, or nothing for a manual check or a test that is not found. */
export function renderFold(v: TestView): string {
  if (!v.code) return ''
  const what = v.status === 'suggested' ? 'the suggested test' : 'the test'
  return `<details class="more sk-tested"><summary>Show ${what}</summary><div class="more-body">${block(v)}</div></details>`
}

/** The GIF of the last run of the test, or nothing. */
export function renderShot(v: TestView): string {
  if (!v.gif) return ''
  return `<figure class="qa-shot"><img class="shot" src="${escapeHtml(v.gif)}" alt="Recording of ${escapeHtml(v.id)} from the test run" loading="lazy"><figcaption>From the run</figcaption></figure>`
}

/** The rows of the harness table: each harness once, with the checks or steps that use it. */
export function harnessTable(views: TestView[], root: string): string {
  const users = new Map<string, { h: Harness; ids: string[] }>()
  for (const v of views)
    for (const h of v.harnesses) {
      const row = users.get(h.name) ?? { h, ids: [] }
      row.ids.push(v.id)
      users.set(h.name, row)
    }
  if (!users.size) return ''
  const kinds = { shipped: 'Shipped', custom: 'Custom', suggested: 'Suggested' }
  const rows = [...users.values()].map(
    ({ h, ids }) =>
      `<tr><td><code>${escapeHtml(h.name)}</code></td><td><span data-status="${h.kind}"><span class="tag">${kinds[h.kind]}</span></span></td><td><code>${escapeHtml(h.from || '–')}</code></td><td>${ids.map(escapeHtml).join(', ')}</td></tr>`,
  )
  const custom = [...users.values()]
    .filter(({ h }) => h.kind === 'custom')
    .map(({ h }) => ({ h, c: findClass(root, h.from, h.name) }))
    .filter(x => x.c)
    .map(
      ({ h, c }) =>
        `<div class="sk-test" data-status="custom"><p class="sk-test-head"><code>${escapeHtml(h.from)}:${c!.line}</code></p>${highlight(c!.source, h.from)}</div>`,
    )
  return (
    `<div class="table-wrap"><table><thead><tr><th>Harness</th><th>Kind</th><th>Package or file</th><th>Used by</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>` +
    (custom.length ? `<h3>The custom harnesses</h3>${custom.join('')}` : '')
  )
}

function runTable(views: TestView[]): string {
  const rows = views
    .filter(v => v.status !== 'manual')
    .map(
      v =>
        `<tr><td><a href="#${escapeHtml(v.id)}">${escapeHtml(v.id)}</a></td><td><code>${escapeHtml(v.line ? `${v.path}:${v.line}` : `${v.path ?? ''} (new)`)}</code></td><td>${renderPill(v)}</td><td>${v.ms !== undefined ? seconds(v.ms) : '–'}</td></tr>`,
    )
  if (!rows.length) return ''
  return `<h3>The run</h3><div class="table-wrap"><table><thead><tr><th>Item</th><th>Test</th><th>Result</th><th>Time</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`
}

/**
 * The body of the #tests section: one summary sentence, the pills of the run, and a fold with the
 * harness table and the run table. `noun` is `checks` or `steps`; `total` counts all of them.
 */
export function renderSummary(
  views: TestView[],
  run: RunFile | undefined,
  noun: 'checks' | 'steps',
  total: number,
  root = '',
): string {
  const n = (s: ViewStatus[]) => views.filter(v => s.includes(v.status)).length
  const written = n(['pass', 'fail', 'skip', 'planned', 'notrun'])
  const parts = [
    `${written} of the ${total} ${noun} ${written === 1 ? 'has' : 'have'} a test`,
    `${n(['suggested'])} ${n(['suggested']) === 1 ? 'has' : 'have'} a suggested test`,
    `and ${n(['manual'])} ${n(['manual']) === 1 ? 'stays' : 'stay'} manual`,
  ]
  const sentence =
    `<p>${parts.join(', ')}. ` +
    (run
      ? `The last run had ${n(['pass'])} passed and ${n(['fail'])} failed.</p>`
      : 'The tests did not run yet.</p>')
  const pills = (['pass', 'fail', 'skip', 'planned', 'notrun', 'suggested', 'manual'] as const)
    .filter(s => n([s]))
    .map(
      s =>
        `<span data-status="${s}"><span class="tag">${n([s])} ${LABELS[s].toLowerCase()}</span></span>`,
    )
  const when = run
    ? `<span>Run on ${escapeHtml(run.ranAt.slice(0, 10))}${atCommit(run)}</span>`
    : ''
  return [
    '<!-- sk-tests -->',
    sentence,
    `<p class="run-line">${pills.join(' ')} ${when}</p>`,
    `<details class="more"><summary>Show the harnesses and the run</summary><div class="more-body">`,
    harnessTable(views, root),
    runTable(views),
    '</div></details>',
    '<!-- /sk-tests -->',
  ].join('\n')
}
