import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { escapeHtml, parse, type Node } from '../core/html'
import { updateIndex } from '../core/index-page'
import { assetDir } from '../core/paths'
import { DATE, SLUG } from '../core/repo'
import { buildText } from '../core/runtime'
import { loadProfile } from './profile'
import { narrationProblems } from './video/narration'
import { playButton, POSTER_ATTR, videoPanel } from './video/page'
import { loadVideo } from './video/settings'
import {
  AUDIENCES,
  loadSteps,
  shotPath,
  type Action,
  type Audience,
  type Step,
  type StepsFile,
  type Target,
} from './steps'
import { proseErrors } from '../prose/prose'
import { parseRef } from '../tests/ref'
import {
  renderFold,
  readRun,
  renderPill,
  renderSummary,
  resolveTest,
  type TestCache,
  type TestView,
} from '../tests/render'
import { onlyUsage, withoutTests, wrap } from '../tests/markup'
import type { RunItem } from '../tests/run'

export const STATUSES = ['draft', 'in-review', 'approved', 'superseded']
const BLOCK = /<!-- walkthrough:steps -->[\s\S]*?<!-- \/walkthrough:steps -->/
const MASK = '••••••••'
const CLI = 'npx @skillsaw/cli walkthrough'

// Straight marks, as in the text of steps.json: the build does not change the marks of the step
// text, so the two kinds of text in one step agree.
const quote = (text: string) => escapeHtml(`"${text}"`)
const code = (text: string) => `<code>${escapeHtml(text)}</code>`

/** How the text names each kind of target. */
const TARGET_NAMES: [
  key: 'role' | 'label' | 'text' | 'placeholder',
  name: (t: Target) => string,
][] = [
  [
    'role',
    t => (t.name ? `the ${quote(t.name)} ${escapeHtml(t.role!)}` : `the ${escapeHtml(t.role!)}`),
  ],
  ['label', t => `the ${quote(t.label!)} field`],
  ['text', t => `the text ${quote(t.text!)}`],
  ['placeholder', t => `the field with the placeholder ${quote(t.placeholder!)}`],
]

function describeTarget(t: Target): string {
  const named = TARGET_NAMES.find(([key]) => t[key] !== undefined)
  return named ? named[1](t) : `the element ${code(t.testId ?? t.css ?? '')}`
}

const optionOf = (el: string) => el.replace(/ field$/, ' option')

/** A `waitFor` as a check for the tester, for each state. */
const WAIT_TEXT = {
  visible: (el: string) => `Make sure that ${el} shows.`,
  hidden: (el: string) => `Make sure that ${el} does not show.`,
  enabled: (el: string) => `Make sure that ${el} is available.`,
  disabled: (el: string) => `Make sure that ${el} is not available.`,
}

/** The address that the tester opens: the path below the base URL of the profile, when there is one. */
function address(url: string, baseUrl: string): string {
  if (!baseUrl || /^[a-z][a-z0-9+.-]*:/i.test(url)) return url
  return `${baseUrl.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`
}

/** The instruction for each action kind. A kind that is not here is not for the tester. */
const DESCRIBERS: Partial<
  Record<Action['kind'], (a: Action, el: string, baseUrl: string) => string>
> = {
  goto: (a, _, baseUrl) => `Go to ${code(address(a.url!, baseUrl))}.`,
  click: (_, el) => `Click ${el}.`,
  fill: (a, el) =>
    typeof a.value === 'object'
      ? `Enter the secret value of ${code(a.value.env)} (<span class="wt-mask">${MASK}</span>) in ${el}.`
      : `Enter ${code(a.value ?? '')} in ${el}.`,
  press: (a, el) => `Press <kbd>${escapeHtml(a.key!)}</kbd>${el ? ` in ${el}` : ''}.`,
  select: (a, el) => `Select ${quote(String(a.value))} in ${el}.`,
  hover: (_, el) => `Move the pointer to ${el}.`,
  check: (_, el) => `Select ${optionOf(el)}.`,
  uncheck: (_, el) => `Clear ${optionOf(el)}.`,
  waitFor: (a, el) => WAIT_TEXT[a.state ?? 'visible'](el),
}

/** One action as an instruction for the tester, or '' for an action that the tester does not do. */
function describeAction(a: Action, baseUrl: string): string {
  const el = a.target ? describeTarget(a.target) : ''
  return DESCRIBERS[a.kind]?.(a, el, baseUrl) ?? ''
}

/** A list of instructions. A list of checks only (`waitFor`) is no work for the tester: it gives ''. */
function instructions(actions: Action[], baseUrl: string): string {
  if (actions.every(a => a.kind === 'waitFor')) return ''
  const items = actions.map(a => describeAction(a, baseUrl)).filter(Boolean)
  return items.length ? `<ol>${items.map(t => `<li>${t}</li>`).join('')}</ol>` : ''
}

const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map(p => p.trim())
    .filter(Boolean)
    .map(p => `<p>${escapeHtml(p)}</p>`)
    .join('')

export interface RenderOptions {
  /** The folder of the walkthrough: `steps.json` and `shots/` are in it. */
  dir: string
  /** True: put each screenshot into the page as a data URI. */
  inline?: boolean
  /** The base URL of the profile. The test script shows it with the path of each `goto`. */
  baseUrl?: string
  /** The repo root. The test of each step is read from it. */
  root?: string
}

/** What the markup of the steps reads: the steps file, the folder and the screenshot mode. */
interface StepCtx {
  file: StepsFile
  dir: string
  inline: boolean
  baseUrl: string
  /** The test of each step that has one, by the step id. */
  tests: Map<string, TestView>
}

/** The test of each step that names one. A bad ref is left for `check`. */
function testViews(file: StepsFile, dir: string, root: string | undefined): Map<string, TestView> {
  const out = new Map<string, TestView>()
  if (!root) return out
  const run = readRun(dir)
  const cache: TestCache = {}
  for (const step of file.steps) {
    if (!step.test) continue
    try {
      out.set(step.id, resolveTest(root, step.id, step.test, step.suggestedTest, run, cache))
    } catch (e) {
      onlyUsage(e) // `check` reports the bad ref.
    }
  }
  return out
}

/** The tests that `build --run` runs: each step with a test. */
export function walkRunItems(file: StepsFile): RunItem[] {
  return file.steps.filter(s => s.test).map(s => ({ id: s.id, ref: s.test }))
}

function figure(c: StepCtx, step: Step, i: number): string {
  const src = (path: string) =>
    c.inline ? `data:image/png;base64,${readFileSync(join(c.dir, path)).toString('base64')}` : path
  const shot = shotPath(i, step.id)
  if (!existsSync(join(c.dir, shot))) {
    return `<p class="wt-missing">No screenshot. Run ${code(`${CLI} capture`)}, then the build.</p>`
  }
  const phone = shotPath(i, step.id, 'phone')
  const small =
    c.file.phone && existsSync(join(c.dir, phone))
      ? `<source media="(max-width:640px)" srcset="${src(phone)}">`
      : ''
  const label = `step ${i + 1}: ${escapeHtml(step.title)}`
  return (
    `<figure class="wt-figure"><button type="button" class="wt-shot" aria-label="Make the screenshot of ${label} larger">` +
    `<picture>${small}<img src="${src(shot)}" alt="Screenshot of ${label}" loading="lazy"></picture></button></figure>`
  )
}

const head = (step: Step, i: number) =>
  `<h3><span class="id">${i + 1}</span><span class="wt-title">${escapeHtml(step.title)}</span></h3>`

/** "Then": the actions after the screenshot, and their result. '' for a step with no such action. */
function thenPart(c: StepCtx, step: Step): string {
  const then = instructions(step.after, c.baseUrl)
  if (!then) return ''
  const result = step.expectedAfter
    ? `<div class="wt-expected-after">${paragraphs(step.expectedAfter)}</div>`
    : ''
  return `<h4>Then</h4>\n${then}\n${result}`
}

/**
 * One step of the test script, in the sequence of the capture: "Do this" (`actions`), "You see"
 * (`expected`) with the screenshot that shows it, then "Then" (`after`, with `expectedAfter`).
 */
function testStep(c: StepCtx, step: Step, i: number): string {
  const id = escapeHtml(step.id)
  const radio = (value: string, label: string) =>
    `<label><input type="radio" name="r-${id}" value="${value}"> ${label}</label>`
  return [
    `<article class="wt-step" id="test-${id}" data-step="${id}">`,
    head(step, i),
    `<h4>Do this</h4>`,
    instructions(step.actions, c.baseUrl) || `<p>No action. Look at the page.</p>`,
    `<h4>You see</h4>`,
    `<div class="wt-expected">${paragraphs(step.expected)}</div>`,
    figure(c, step, i),
    c.tests.get(step.id)
      ? wrap(
          `<p class="wt-test">${renderPill(c.tests.get(step.id)!)}</p>${renderFold(c.tests.get(step.id)!)}`,
        )
      : '',
    thenPart(c, step),
    `<div class="wt-result" role="group" aria-label="Result of step ${i + 1}">`,
    radio('pass', 'Pass') + radio('fail', 'Fail') + radio('blocked', 'Blocked'),
    `<input type="text" class="filter" name="n-${id}" placeholder="Note" aria-label="Note for step ${i + 1}">`,
    `</div>`,
    `</article>`,
  ]
    .filter(Boolean)
    .join('\n')
}

const warningCallout = (step: Step) =>
  step.warning
    ? `<div class="callout warn"><p><strong>Warning:</strong> ${escapeHtml(step.warning)}</p></div>`
    : ''
const tipCallout = (step: Step) =>
  step.tip ? `<div class="callout"><p><strong>Tip:</strong> ${escapeHtml(step.tip)}</p></div>` : ''

function helpStep(c: StepCtx, step: Step, i: number): string {
  const id = escapeHtml(step.id)
  return [
    `<article class="wt-step" id="help-${id}" data-step="${id}">`,
    head(step, i),
    // STE: the warning comes before the instruction that it applies to.
    warningCallout(step),
    paragraphs(step.help),
    tipCallout(step),
    figure(c, step, i),
    c.file.video ? playButton(step.id) : '',
    `</article>`,
  ]
    .filter(Boolean)
    .join('\n')
}

const BAR = [
  `<div class="wt-bar">`,
  `<label>Tester <input type="text" class="filter" data-wt="tester" autocomplete="name"></label>`,
  `<span class="wt-count" data-wt="count" aria-live="polite"></span>`,
  `<span class="wt-buttons">`,
  ...[
    ['json', 'Export JSON'],
    ['text', 'Export text'],
    ['print', 'Print'],
    ['clear', 'Clear results'],
  ].map(([key, label]) => `<button type="button" data-wt="${key}">${label}</button>`),
  `</span></div>`,
].join('\n')

/** The source of a screenshot: the file path, or a data URI with `inline`. */
const shotSrc = (c: StepCtx, path: string) =>
  c.inline ? `data:image/png;base64,${readFileSync(join(c.dir, path)).toString('base64')}` : path

/** The place of a step: its index in the file, and its number in the flow with the count of the flow. */
interface Place {
  i: number
  n: number
  of: number
}

/** The text of a step for each audience of the file. The two audiences get a label. */
function tourTexts(c: StepCtx, step: Step): string[] {
  const { audience } = c.file
  const say = (aud: string, label: string, text: string) =>
    `<div class="wt-say" data-aud="${aud}">${audience === 'both' ? `<p class="wt-aud">${label}</p>` : ''}${paragraphs(text)}</div>`
  return [
    audience === 'users' ? '' : say('review', 'Reviewers', step.expected),
    audience === 'qa' ? '' : say('users', 'End users', step.help),
  ]
}

function tourShot(c: StepCtx, step: Step, { i, n }: Place): string {
  const shot = shotPath(i, step.id)
  return existsSync(join(c.dir, shot))
    ? `<img class="shot" src="${shotSrc(c, shot)}" alt="Screenshot of step ${n}: ${escapeHtml(step.title)}" loading="lazy">`
    : `<p class="wt-missing">No screenshot. Run ${code(`${CLI} capture`)}, then the build.</p>`
}

/** One step of a tour: its place in the flow, the text of each audience, and a large screenshot. */
function tourStep(c: StepCtx, step: Step, place: Place): string {
  const id = escapeHtml(step.id)
  const test = c.tests.get(step.id)
  return [
    `<li class="wt-tstep" id="${id}" data-step="${id}">`,
    `<p class="wt-pos">Step ${place.n} of ${place.of}${test ? wrap(` ${renderPill(test)}`) : ''}</p>`,
    `<h4 class="wt-title">${escapeHtml(step.title)}</h4>`,
    // STE: the warning comes before the instruction that it applies to.
    warningCallout(step),
    ...tourTexts(c, step),
    tipCallout(step),
    test ? wrap(renderFold(test)) : '',
    tourShot(c, step, place),
    `</li>`,
  ]
    .filter(Boolean)
    .join('\n')
}

const AUDIENCE_SWITCH = [
  `<div class="wt-audience" role="group" aria-label="Audience"><span>For</span>`,
  `<button type="button" data-aud="review" aria-pressed="true">Reviewers</button>`,
  `<button type="button" data-aud="users" aria-pressed="false">End users</button>`,
  `</div>`,
].join('')

/** A tour: a tab for each flow, and one step at a time in a flow, with Back and Next. */
function renderTour(c: StepCtx): string {
  const { file } = c
  const index = new Map(file.steps.map((s, i) => [s, i]))
  const panel = (f: StepsFile['flows'][number]) => {
    const steps = file.steps.filter(s => s.flow === f.id)
    return [
      `<div class="tab-panel wt-flow" data-group="flow" data-tab="${escapeHtml(f.id)}">`,
      `<h3 class="wt-flow-title">${escapeHtml(f.title)}</h3>`,
      f.text ? `<p class="wt-flow-say">${escapeHtml(f.text)}</p>` : '',
      `<div class="wt-stage" tabindex="0" aria-label="${escapeHtml(f.title)}: use the arrow keys to move between the steps">`,
      `<ol class="wt-tsteps">`,
      steps.length
        ? ''
        : `<li class="wt-missing">No steps. Write the steps of this flow in steps.json, run ${code(`${CLI} capture`)}, then the build.</li>`,
      ...steps.map((s, n) => tourStep(c, s, { i: index.get(s)!, n: n + 1, of: steps.length })),
      `</ol>`,
      `<div class="wt-nav" data-md="skip"><button type="button" data-wt="back">Back</button><button type="button" data-wt="next">Next</button></div>`,
      `</div>`,
      `</div>`,
    ]
      .filter(Boolean)
      .join('\n')
  }
  return [
    `<!-- walkthrough:steps -->`,
    `<div class="wt wt-tour wide" data-walkthrough="${escapeHtml(basename(c.dir))}" data-aud="${file.audience === 'users' ? 'users' : 'review'}">`,
    `<div class="wt-switches">`,
    `<div class="tabs" data-group="flow">${file.flows.map(f => `\n<button data-tab="${escapeHtml(f.id)}" type="button">${escapeHtml(f.title)}</button>`).join('')}\n</div>`,
    file.audience === 'both' ? AUDIENCE_SWITCH : '',
    `</div>`,
    ...file.flows.map(panel),
    file.video ? `<div class="wt-video">\n<h3>Video</h3>\n${videoPanel(c.dir)}\n</div>` : '',
    `</div>`,
    `<!-- /walkthrough:steps -->`,
  ]
    .filter(Boolean)
    .join('\n')
}

/** One document of the page: a tab when there is more than one. */
interface Tab {
  name: 'test' | 'help' | 'video'
  label: string
  body: () => string
}

/** The documents for the audience of the file, and the video. */
function tabsOf(c: StepCtx): Tab[] {
  const { steps, audience, video } = c.file
  const test: Tab = {
    name: 'test',
    label: 'Test script',
    body: () => [BAR, ...steps.map((st, i) => testStep(c, st, i))].join('\n'),
  }
  const help: Tab = {
    name: 'help',
    label: 'Help guide',
    body: () => steps.map((st, i) => helpStep(c, st, i)).join('\n'),
  }
  return [
    ...(audience === 'users' ? [] : [test]),
    ...(audience === 'qa' ? [] : [help]),
    ...(video ? [{ name: 'video', label: 'Video', body: () => videoPanel(c.dir) } as const] : []),
  ]
}

/** The block between the step markers: a tour, or the test script, the help guide, or the two as tabs. */
export function renderSteps(
  file: StepsFile,
  { dir, inline = false, baseUrl = '', root }: RenderOptions,
): string {
  const c: StepCtx = { file, dir, inline, baseUrl, tests: testViews(file, dir, root) }
  if (file.flows.length) return renderTour(c)
  const tabs = tabsOf(c)
  const many = tabs.length > 1
  const panel = (t: Tab) =>
    `<div class="wt-${t.name}${many ? ` tab-panel" data-group="doc" data-tab="${t.name}` : ''}">\n${t.body()}\n</div>`
  const button = (t: Tab) => `<button data-tab="${t.name}" type="button">${t.label}</button>`
  return [
    `<!-- walkthrough:steps -->`,
    `<div class="wt wide" data-walkthrough="${escapeHtml(basename(dir))}">`,
    many ? `<div class="tabs" data-group="doc">${tabs.map(button).join('\n')}</div>` : '',
    ...tabs.map(panel),
    `</div>`,
    `<!-- /walkthrough:steps -->`,
  ]
    .filter(Boolean)
    .join('\n')
}

const SUMMARY = /<!-- sk-tests -->[\s\S]*?<!-- \/sk-tests -->/

/** The body of the Tests section, or '' when no step has a test. */
function testSummary(file: StepsFile, dir: string, root: string): string {
  const views = [...testViews(file, dir, root).values()]
  if (!views.length) return ''
  return renderSummary(views, readRun(dir), 'steps', file.steps.length, root)
}

/** The problems of the tests of the steps: a bad ref, or a test that is not found. */
function testProblems(file: StepsFile, root: string | undefined): string[] {
  if (!root) return []
  const problems: string[] = []
  const cache: TestCache = {}
  for (const step of file.steps.filter(s => s.test)) {
    const at = `step "${step.id}"`
    try {
      const v = resolveTest(root, step.id, step.test, step.suggestedTest, undefined, cache)
      if (v.status !== 'missing') continue
      const ref = parseRef(step.test) as { path: string; name: string }
      problems.push(
        `${at}: ${ref.path} has no test "${ref.name}"; write the test, or put the suggested code in "suggestedTest"`,
      )
    } catch (e) {
      onlyUsage(e)
      problems.push(`${at}: ${(e as Error).message}`)
    }
  }
  return problems
}

/** The warnings of the tests: each step with no test, when a step of the walkthrough has one. */
export function testWarnings(dir: string): string[] {
  let file: StepsFile
  try {
    file = loadSteps(dir)
  } catch {
    return []
  }
  if (!file.steps.some(s => s.test)) return []
  return file.steps
    .filter(s => !s.test)
    .map(s => `step "${s.id}" has no test: add "test": "<path>#<test name>", or "test": "manual"`)
}

function readPage(dir: string): string {
  const file = join(dir, 'index.html')
  if (!existsSync(file)) throw new UsageError(`${file} is not there`)
  return readFileSync(file, 'utf8')
}

/** The name of the portable copy that `build --inline` writes next to the page. */
export const INLINE_NAME = 'index.inline.html'

/**
 * Writes the steps and the runtime blocks into the page of the walkthrough in `dir`, and updates
 * the index. The page keeps the screenshots as files. With `inline`, also writes
 * `index.inline.html`: a copy with each screenshot in it as a data URI. Returns the path of the page.
 */
export function buildPage(root: string, dir: string, inline = false): string {
  const text = readPage(dir)
  if (!BLOCK.test(text))
    throw new UsageError(`${join(dir, 'index.html')}: missing <!-- walkthrough:steps --> markers`)
  const file = loadSteps(dir)
  const css = [readFileSync(assetDir('walkthrough', 'walkthrough.css'), 'utf8')]
  const js = [readFileSync(assetDir('walkthrough', 'walkthrough.js'), 'utf8')]
  const summary = testSummary(file, dir, root) || '<!-- sk-tests --><!-- /sk-tests -->'
  const page = text.replace(SUMMARY, () => summary)
  const write = (name: string, withShots: boolean) => {
    const { baseUrl } = loadProfile(root)
    const block = renderSteps(file, { dir, inline: withShots, baseUrl, root })
    const built = page.replace(BLOCK, () => block)
    writeFileSync(join(dir, name), buildText(built, { root, css, js }))
  }
  write('index.html', false)
  if (inline) write(INLINE_NAME, true)
  updateIndex(root, 'walkthrough')
  return join(dir, 'index.html')
}

export interface NewOptions {
  slug: string
  title: string
  owner: string
  date: string
  audience: Audience
}

/** The flow that `new` writes into `steps.json`. `check` refuses it until the agent writes the real flow. */
export const TODO_FLOW = {
  id: 'main',
  title: 'Write the name of the flow',
  text: 'Write one or two sentences: what the reader does in this flow, and the result.',
}

/** The sentence of the tour section about the Reviewers / End users switch, for `--audience both`. */
const SWITCH = ' The switch shows the text for reviewers or for end users.'

/** Refuses a slug, a date or an audience that is not correct. */
function checkNew(o: NewOptions): void {
  if (!SLUG.test(o.slug))
    throw new UsageError(
      `the slug "${o.slug}" must be lower-case words with hyphens, for example sign-in`,
    )
  if (!DATE.test(o.date)) throw new UsageError(`the date "${o.date}" must be YYYY-MM-DD`)
  if (!AUDIENCES.includes(o.audience))
    throw new UsageError(`--audience must be ${AUDIENCES.join(', ')}`)
}

/** The page of a new walkthrough, before its first build. */
const newHtml = (o: NewOptions): string =>
  readFileSync(assetDir('walkthrough', 'template.html'), 'utf8')
    .replaceAll('__TITLE__', () => escapeHtml(o.title))
    .replaceAll('__OWNER__', () => escapeHtml(o.owner))
    .replaceAll('__DATE__', o.date)
    .replace('__SWITCH__', o.audience === 'both' ? SWITCH : '')

/** Makes `<docs folder>/<date>-<slug>/` with the page and a steps file with one flow. Returns the folder. */
export function newPage(root: string, o: NewOptions): string {
  checkNew(o)
  const dir = join(root, docsDir(loadConfig(root), 'walkthrough'), `${o.date}-${o.slug}`)
  const page = join(dir, 'index.html')
  if (existsSync(page)) throw new UsageError(`${page} is there already`)
  mkdirSync(dir, { recursive: true })
  writeFileSync(page, newHtml(o))
  const stepsFile = join(dir, 'steps.json')
  if (!existsSync(stepsFile)) {
    const { audience } = o
    const steps = { audience, phone: false, allowOrigins: [], flows: [TODO_FLOW], steps: [] }
    writeFileSync(stepsFile, JSON.stringify(steps, null, 2) + '\n')
  }
  buildPage(root, dir)
  return dir
}

const flat = (s: string) => s.split(/\s+/).filter(Boolean).join(' ')

/** The text of a node on one line, or '' for a node that is not there. */
const textOf = (node: Node | undefined) => flat(node?.text() ?? '')

/** The header contract of each skillsaw page. */
function headerProblems(doc: Node): string[] {
  const meta = (name: string) => doc.findAll('dd').find(n => n.attrs['data-meta'] === name)
  return [
    ...(textOf(doc.findAll('h1')[0]) ? [] : ['header: no h1']),
    ...(textOf(doc.findAll('p', 'lead')[0]) ? [] : ['header: no p.lead']),
    ...statusProblems(meta('status')),
    ...(textOf(meta('owner')) ? [] : ['header: no dd[data-meta="owner"] with a name']),
  ]
}

function statusProblems(status: Node | undefined): string[] {
  if (!status) return ['header: no dd[data-meta="status"]']
  const problems: string[] = []
  const state = status.attrs['data-status'] ?? ''
  if (!STATUSES.includes(state))
    problems.push(`status: "${state}" is not one of ${STATUSES.join(', ')}`)
  if (!textOf(status.findAll('span', 'tag')[0]))
    problems.push('status: no span.tag with the status as text')
  return problems
}

/** The runtime blocks that the page does not have. */
const markerProblems = (text: string): string[] =>
  ['skillsaw:style', 'skillsaw:script', 'walkthrough:steps']
    .filter(m => !text.includes(`<!-- ${m} -->`) || !text.includes(`<!-- /${m} -->`))
    .map(m => `missing <!-- ${m} --> markers`)

/** The parts of the page with the text of the template. */
const todoProblems = (doc: Node): string[] =>
  doc
    .findAll()
    .filter(n => 'data-todo' in n.attrs)
    .map(n => {
      const name = n.tag + (n.attrs.class ? `.${n.attrs.class}` : '')
      return `placeholder text is in <${name}>: write the real text and remove data-todo ("${flat(n.text()).slice(0, 50)}…")`
    })

/** The problems of the changelog, the interview, the runtime markers and the placeholders. */
function bodyProblems(doc: Node, text: string): string[] {
  const problems: string[] = []
  const hasRow = (id: string, cells: number) =>
    (doc.byId(id)?.findAll('tr') ?? []).some(
      tr => !('data-todo' in tr.attrs) && tr.findAll('td').length >= cells,
    )
  if (!hasRow('changelog', 3))
    problems.push('changelog: section#changelog needs one row or more of date, author, change')
  if (!hasRow('interview', 2)) {
    problems.push(
      'interview record: section#interview needs one row or more of question, answer, source',
    )
  }
  return [...problems, ...markerProblems(text), ...todoProblems(doc)]
}

/** The flows with the text that `new` wrote. */
const flowProblems = (file: StepsFile): string[] =>
  file.flows.flatMap((f, i) =>
    f.title === TODO_FLOW.title || f.text === TODO_FLOW.text
      ? [`steps.json flows[${i}] has the placeholder text of \`new\`: write the real flow`]
      : [],
  )

/** The problems of one step: the text that the audience needs, and the screenshots. */
function oneStepProblems(file: StepsFile, dir: string, step: Step, i: number): string[] {
  const { audience, phone } = file
  const problems: string[] = []
  if (audience !== 'users' && !step.expected.trim())
    problems.push('no expected result ("expected"), and the test script needs it')
  if (audience !== 'qa' && !step.help.trim())
    problems.push('no help text ("help"), and the help guide needs it')
  const shots = (phone ? ['', 'phone'] : ['']).map(sub => shotPath(i, step.id, sub))
  const missing = shots.filter(shot => !existsSync(join(dir, shot)))
  problems.push(
    ...missing.map(shot => `no screenshot ${shot}; run \`skillsaw walkthrough capture\``),
  )
  return problems.map(why => `step "${step.id}": ${why}`)
}

/** The problems of the steps file and of its screenshots. */
const stepProblems = (file: StepsFile, dir: string): string[] => [
  ...(file.steps.length ? [] : ['steps.json has no steps']),
  ...flowProblems(file),
  ...file.steps.flatMap((step, i) => oneStepProblems(file, dir, step, i)),
  ...failedShots(file, dir),
]

/** The screenshots of a failed capture that are still in `shots/`. They must not go into a commit. */
function failedShots(file: StepsFile, dir: string): string[] {
  return (file.phone ? ['shots', 'shots/phone'] : ['shots'])
    .filter(sub => existsSync(join(dir, sub)))
    .flatMap(sub =>
      readdirSync(join(dir, sub))
        .filter(name => /^failed-.*\.png$/.test(name))
        .map(
          name =>
            `${sub}/${name} is the screenshot of a failed capture; run the capture again until it passes, or delete the file`,
        ),
    )
}

/** True when the steps block of the page is the block that the build writes now. */
function stepsAreFresh(file: StepsFile, dir: string, text: string, baseUrl: string): boolean {
  // The poster is a local file, as the MP4: a clone with no poster has a fresh page too. The
  // test blocks change only on `build`, as on a PRD and a Q/A steps page.
  // A test block is on a line of its own: its empty line goes too.
  const same = (html: string) =>
    withoutTests(html.replace(POSTER_ATTR, '')).replace(/\n(?:[ \t]*\n)+/g, '\n')
  const block = BLOCK.exec(text)?.[0]
  if (!block) return true
  const fresh = (inline: boolean) => {
    try {
      return same(renderSteps(file, { dir, inline, baseUrl })) === same(block)
    } catch {
      return false
    }
  }
  return fresh(false) || fresh(true)
}

/**
 * Returns one line for each problem of the walkthrough in `dir`. An empty list: the page is good.
 *
 * @param root - The repo root. Its profile gives the base URL that the steps of the page show.
 */
export function checkPage(dir: string, root?: string): string[] {
  const text = readPage(dir)
  const doc = parse(text)
  const problems = [...headerProblems(doc), ...bodyProblems(doc, text), ...proseErrors(doc)]

  // The steps. A bad steps file is one problem; the other step checks need a good file.
  let file: StepsFile
  try {
    file = loadSteps(dir)
  } catch (e) {
    if (!(e instanceof UsageError)) throw e
    return [...problems, e.message]
  }
  problems.push(...stepProblems(file, dir), ...testProblems(file, root))
  problems.push(...narrationProblems(file, root ? loadVideo(root).cards : true))
  if (!stepsAreFresh(file, dir, text, root ? loadProfile(root).baseUrl : '')) {
    problems.push(
      'the steps in the page are not the steps of steps.json, shots/ and the base URL of the profile; run `skillsaw walkthrough build`',
    )
  }
  return problems
}

/**
 * The warnings of a check: they do not fail it. A livery name that is the README title in a
 * different case is usually a mistake, and the video shows it on each card and in the bar.
 */
export function checkWarnings(root: string): string[] {
  const readme = join(root, 'README.md')
  const name = loadConfig(root).livery.name
  if (!name || !existsSync(readme)) return []
  const title = /^#\s+(.+?)\s*#*\s*$/m.exec(readFileSync(readme, 'utf8'))?.[1] ?? ''
  if (title === name || title.toLowerCase() !== name.toLowerCase()) return []
  return [
    `the livery name "${name}" and the README title "${title}" differ only in case. The video cards and the bar show "${name}". To change it: npx @skillsaw/cli livery set --name "${title}"`,
  ]
}
