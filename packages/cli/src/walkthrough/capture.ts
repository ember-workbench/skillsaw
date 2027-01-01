import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { UsageError } from '../core/command'
import { shotPath, type Action, type Step, type StepsFile, type Target } from './steps'

/** An action that is ready to run: the URL is absolute and the value is text. */
export interface Resolved extends Omit<Action, 'value'> {
  value?: string
  /** True when the value came from an environment variable. The driver hides that field in each screenshot. */
  secret?: boolean
}

/** The highlight on a screenshot: an outline round the element and a marker with the step number. */
export interface Mark {
  target: Target
  n: number
  color: string
}

/** The browser, as the capture sees it. The real one is in `playwright.ts`; the tests have a fake one. */
export interface Driver {
  act(action: Resolved): Promise<void>
  shot(path: string, mark?: Mark): Promise<unknown>
  close(): Promise<unknown>
}

/** The pace of a recorded capture: `start` at the start of each step, `hold` after its screenshot. */
export interface Pace {
  start(index: number): void
  /** Waits until the narration of the step ends, then for the pause. */
  hold(index: number): Promise<void>
}

export interface CaptureOptions {
  /** The folder of the walkthrough. The screenshots go into `shots/` below it. */
  dir: string
  baseUrl: string
  /** The colour of the highlight: the accent of the livery. */
  accent: string
  env: Record<string, string | undefined>
  /** Run to this step and write its screenshot only. */
  only?: string
  /** A subfolder of `shots/` for a second set, for example `phone`. */
  sub?: string
  /** The wait before the screenshot of a step that has no `settle`. Default: `animations`. */
  settle?: number | 'animations'
  /** Only for a video: the capture holds each step until its narration ends. */
  pace?: Pace
  log(line: string): void
}

/** A step did not work. The message has the step, the action and the error, and no secret. */
export class StepError extends Error {}

const withSlash = (url: string) => (url.endsWith('/') ? url : url + '/')

/** The absolute URL of a `goto`. A path such as `/login` or `login` is below the base URL. */
function resolveUrl(url: string, baseUrl: string): URL {
  return new URL(
    /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : url.replace(/^\/+/, ''),
    withSlash(baseUrl),
  )
}

/** The absolute URL of the first `goto` of the steps, or `undefined` when they have none. */
export function firstUrl(file: StepsFile, baseUrl: string): string | undefined {
  const url = file.steps.flatMap(s => s.actions).find(a => a.kind === 'goto')?.url
  return url === undefined ? undefined : resolveUrl(url, baseUrl).href
}

const all = (file: StepsFile) =>
  file.steps.flatMap(s => [...s.actions, ...s.after].map(a => ({ step: s, action: a })))

/** The settings that the checks of a goto and of a value read. */
interface PreflightEnv {
  file: StepsFile
  baseUrl: string
  base: URL
  env: Record<string, string | undefined>
}

/** The problem of a `goto` that leaves the base URL, for an origin that the file does not allow. */
function gotoProblem(e: PreflightEnv, step: Step, given: string): string[] {
  const url = resolveUrl(given, e.baseUrl)
  const below = url.origin === e.base.origin && url.pathname.startsWith(e.base.pathname)
  const allowed = below || e.file.allowOrigins.includes(url.origin)
  if (/^https?:$/.test(url.protocol) && allowed) return []
  return [
    `step "${step.id}": the goto ${given} is not below the base URL ${e.baseUrl}; if it is correct, add its origin to "allowOrigins" in steps.json`,
  ]
}

function actionProblems(e: PreflightEnv, step: Step, { url, value }: Action): string[] {
  const out = url === undefined ? [] : gotoProblem(e, step, url)
  if (typeof value === 'object' && !e.env[value.env])
    out.push(
      `the environment variable ${value.env} has no value; set it, then run the capture again`,
    )
  return out
}

/**
 * Finds the problems that need no browser: no steps, a step id that is not there, a `goto` that
 * leaves the base URL, and an environment variable with no value.
 *
 * @throws UsageError with one line for each problem.
 */
export function preflight(
  file: StepsFile,
  baseUrl: string,
  env: Record<string, string | undefined>,
  only?: string,
): void {
  if (!file.steps.length) throw new UsageError('steps.json has no steps')
  if (only !== undefined && !file.steps.some(s => s.id === only)) {
    throw new UsageError(
      `steps.json has no step "${only}"; the steps are ${file.steps.map(s => s.id).join(', ')}`,
    )
  }
  const e = { file, baseUrl, base: new URL(withSlash(baseUrl)), env }
  const problems = new Set(all(file).flatMap(({ step, action }) => actionProblems(e, step, action)))
  if (problems.size) throw new UsageError([...problems].join('\n'))
}

/** The state of one capture: the driver, the options and the values to hide in messages. */
interface Session {
  driver: Driver
  opts: CaptureOptions
  secrets: Set<string>
  /** True after the first page load of the run. */
  loaded: boolean
}

const MORE_TIME =
  'give a page load more time with `skillsaw walkthrough profile set --navigation-timeout MS`'

const NOT_SERVED =
  'the server does not serve this URL. Look at the path in the `link` of the page, and at the base path and the static files of the dev server'

/**
 * The hint for an action that failed. A stylesheet with an HTTP error is a path that the server
 * does not serve. Else, for a page load: the first load of a dev server is the slow one.
 */
function gotoHint(s: Session, action: Action, error: string): string {
  if (/^the stylesheet \S+ answered HTTP 4/.test(error)) return `\n  hint: ${NOT_SERVED}`
  if (action.kind !== 'goto') return ''
  return s.loaded
    ? `\n  hint: ${MORE_TIME}`
    : `\n  hint: this is the first page load, and the server may still be starting: a dev server answers before it compiled the page. Run the capture again, or ${MORE_TIME}`
}

/** Hides each secret. The longest goes first: a secret can start with a different secret. */
const scrub = (s: Session, text: string) =>
  [...s.secrets]
    .sort((a, b) => b.length - a.length)
    .reduce((t, secret) => t.replaceAll(secret, '***'), text)

/** The action with an absolute URL and a text value. A value from the environment is a secret. */
function resolveAction(s: Session, action: Action): Resolved {
  const resolved: Resolved = { ...action, value: undefined }
  if (action.url !== undefined) resolved.url = resolveUrl(action.url, s.opts.baseUrl).href
  if (typeof action.value === 'string') resolved.value = action.value
  else if (action.value) {
    resolved.value = s.opts.env[action.value.env] ?? ''
    resolved.secret = true
    if (resolved.value) s.secrets.add(resolved.value)
  }
  return resolved
}

async function runAction(s: Session, step: Step, i: number, action: Action): Promise<void> {
  const resolved = resolveAction(s, action)
  try {
    await s.driver.act(resolved)
    if (action.kind === 'goto') {
      await s.driver.act(READY)
      s.loaded = true
    }
  } catch (e) {
    const error = (e as Error).message.trim()
    const path = shotPath(i, step.id, s.opts.sub)
    const failed = join(s.opts.dir, dirname(path), `failed-${basename(path)}`)
    mkdirSync(dirname(failed), { recursive: true })
    const shot = await s.driver.shot(failed).then(
      () => `screenshot of the failure: ${failed}`,
      () => 'no screenshot of the failure: the browser did not make one',
    )
    throw new StepError(
      scrub(
        s,
        `step "${step.id}" failed\n  action: ${action.raw}\n  error: ${error}\n  ${shot}${gotoHint(s, action, error)}`,
      ),
    )
  }
}

/** Makes the screenshot of a step, with its highlight. Returns the path. */
async function shootStep(s: Session, step: Step, i: number): Promise<string> {
  const path = join(s.opts.dir, shotPath(i, step.id, s.opts.sub))
  mkdirSync(dirname(path), { recursive: true })
  const mark = step.highlight && { target: step.highlight, n: i + 1, color: s.opts.accent }
  try {
    await s.driver.shot(path, mark)
  } catch (e) {
    throw new StepError(
      scrub(
        s,
        `step "${step.id}" failed\n  action: the screenshot${mark ? ` with the highlight ${JSON.stringify(mark.target)}` : ''}\n  error: ${(e as Error).message.trim()}`,
      ),
    )
  }
  s.opts.log(`ok ${shotPath(i, step.id, s.opts.sub)}`)
  return path
}

/**
 * The wait until the page is ready, as an action: the `load` event, the fonts and each stylesheet.
 * The driver fails it with the URL of a stylesheet that did not load, so that no screenshot shows
 * a page with no styles.
 */
const READY = {
  kind: 'ready',
  raw: 'wait until the page and each stylesheet are loaded',
} as const satisfies Resolved

/**
 * The wait of a step before its screenshot, as an action. The `settle` of the step comes first,
 * then the default of the profile, then `animations`. 0 gives no wait.
 */
function settleAction(step: Step, byDefault: CaptureOptions['settle']): Action | undefined {
  const settle = step.settle ?? byDefault ?? 'animations'
  if (settle === 0) return undefined
  const raw = JSON.stringify({ settle })
  return settle === 'animations' ? { kind: 'animations', raw } : { kind: 'wait', ms: settle, raw }
}

/** Deletes the screenshots of earlier failed runs. A run that passed leaves a folder that is ready to commit. */
function removeFailed(opts: CaptureOptions): void {
  const dir = join(opts.dir, 'shots', opts.sub ?? '')
  if (!existsSync(dir)) return
  for (const name of readdirSync(dir)) {
    if (/^failed-.*\.png$/.test(name)) rmSync(join(dir, name))
  }
}

/** Makes the page ready, waits for the settle, then takes the screenshot and holds the step. */
async function finishStep(s: Session, step: Step, i: number): Promise<string> {
  // A click can load a new page too, so the page must be ready here also.
  await runAction(s, step, i, READY)
  const settle = settleAction(step, s.opts.settle)
  if (settle) await runAction(s, step, i, settle)
  return shootStep(s, step, i)
}

/** Runs one step: the actions, the wait for the page, the settle, the screenshot, then the `after` actions. */
async function runStep(s: Session, step: Step, i: number, written: string[]): Promise<void> {
  const { only, pace } = s.opts
  pace?.start(i)
  for (const action of step.actions) await runAction(s, step, i, action)
  if (only === undefined || only === step.id) {
    written.push(await finishStep(s, step, i))
    await pace?.hold(i)
  }
  if (only !== step.id) for (const action of step.after) await runAction(s, step, i, action)
}

/**
 * Runs the steps in the driver and writes `shots/NN-<id>.png` for each step: the actions, then
 * the screenshot with the highlight, then the `after` actions. A run that passes deletes the
 * `failed-*.png` files of earlier runs. Returns the paths of the screenshots.
 *
 * @throws StepError at the first step that fails, after it writes `shots/failed-NN-<id>.png`.
 */
export async function capture(
  file: StepsFile,
  driver: Driver,
  opts: CaptureOptions,
): Promise<string[]> {
  const s: Session = { driver, opts, secrets: new Set<string>(), loaded: false }
  const written: string[] = []
  const last =
    opts.only === undefined
      ? file.steps.length - 1
      : file.steps.findIndex(step => step.id === opts.only)

  for (const [i, step] of file.steps.slice(0, last + 1).entries()) {
    await runStep(s, step, i, written)
  }
  removeFailed(opts)
  return written
}
