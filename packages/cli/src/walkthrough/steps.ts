import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { UsageError } from '../core/command'
import { SLUG } from '../core/repo'
import { isSettle, MAX_WAIT } from './profile'

/** How to find one element. Use the first key that works: `role` (with `name`), `label`, `text`, `placeholder`, `testId`, `css`. */
export interface Target {
  role?: string
  /** The accessible name, with `role` only. */
  name?: string
  label?: string
  text?: string
  placeholder?: string
  testId?: string
  css?: string
  exact?: boolean
  /** Which match to use when there are many, from 0. */
  nth?: number
}

/** The value of a `fill`: text, or the name of an environment variable that holds a secret. */
export type Value = string | { env: string }

export const ACTIONS = [
  'goto',
  'click',
  'fill',
  'press',
  'select',
  'hover',
  'check',
  'uncheck',
  'scroll',
  'waitFor',
  'wait',
] as const
export type ActionKind = (typeof ACTIONS)[number]

/** Where a `scroll` puts the element in the viewport. */
export const BLOCKS = ['start', 'center', 'end'] as const
/** What a `waitFor` waits for. */
export const WAIT_STATES = ['visible', 'hidden', 'enabled', 'disabled'] as const

/** One action of a step, as the code uses it. In the file it is `{ "<kind>": <target, URL, key or ms>, … }`. */
export interface Action {
  /**
   * `animations` and `ready` are not in a file. The capture makes `animations` from the `settle`
   * of a step, and `ready` after each `goto` and before each screenshot.
   */
  kind: ActionKind | 'animations' | 'ready'
  target?: Target
  /** `goto` */
  url?: string
  /** `press` */
  key?: string
  /** `fill` and `select` */
  value?: Value
  /** `wait` */
  ms?: number
  /** `scroll`: where the element goes in the viewport. Default: `center`. */
  block?: (typeof BLOCKS)[number]
  /** `waitFor`: the state to wait for. Default: `visible`. */
  state?: (typeof WAIT_STATES)[number]
  /** The action as JSON, for messages. It has the name of an env variable, not its value. */
  raw: string
}

export interface Step {
  id: string
  title: string
  /** The id of the flow of the step, in a tour. Absent: the walkthrough has no flows. */
  flow?: string
  /** These run before the screenshot. */
  actions: Action[]
  /** These run after the screenshot: usually the click on the element that the screenshot marks. */
  after: Action[]
  highlight?: Target
  /**
   * The wait after `actions` and before the screenshot: `animations` (until no CSS animation or
   * transition runs), milliseconds, or 0 for no wait. Absent: the `settle` of the profile, which
   * is `animations` by default.
   */
  settle?: number | 'animations'
  /** Test script: what the tester sees after `actions`. The screenshot shows this. */
  expected: string
  /** Test script: what the tester sees after the `after` actions. The next screenshot shows this. */
  expectedAfter: string
  /** Help guide: the instruction for the user. */
  help: string
  tip: string
  warning: string
  /** Video: the text that the voice speaks, written for the ear. Empty: the voice speaks `help`. */
  narration: string
  /** The test of the step: `<path>#<test name>`, or `manual`. Empty: no test. */
  test: string
  /** The code of a suggested test, for a test that is not in the repo yet. */
  suggestedTest: string
}

export const AUDIENCES = ['qa', 'users', 'both'] as const
export type Audience = (typeof AUDIENCES)[number]

/** How much the narration says. `brief`: the action. `standard`: also what the user sees. `detailed`: also the reason, the tips and the warnings. */
export const DETAILS = ['brief', 'standard', 'detailed'] as const

/** The video section. A walkthrough that has it has a video. */
export interface VideoSection {
  detail: (typeof DETAILS)[number]
  /** The language of the narration, as a locale such as `en-US`. Empty: the locale of the profile. */
  language: string
  /** The published URL of the help guide, for the end card. Empty: the card tells it in words. */
  helpUrl: string
}

/** One flow of a tour: a tab with its steps, one step at a time. */
export interface Flow {
  id: string
  title: string
  /** One or two sentences under the tab: what the flow does. */
  text: string
}

export interface StepsFile {
  audience: Audience
  /** The flows of a tour. Empty: the page is a test script and a help guide. */
  flows: Flow[]
  /** True: the capture also makes a set of screenshots at phone width. */
  phone: boolean
  /** Origins other than the base URL that a `goto` can open. */
  allowOrigins: string[]
  steps: Step[]
  /** Video: the sentence that the voice speaks on the title card, and the summary on the end card. */
  intro: string
  outro: string
  video?: VideoSection
}

const TARGET_KEYS = ['role', 'label', 'text', 'placeholder', 'testId', 'css'] as const
const SECRET_NAME =
  /passw(or)?d|passcode|passphrase|secret|token|api[-_ ]?key|\botp\b|\bpin\b|\bcvv\b|\bcvc\b|\bssn\b/i
const SECRET_VALUE = /^(sk-|ghp_|gho_|github_pat_|xox[abp]-|AKIA|eyJ)|^[A-Za-z0-9+/_=-]{32,}$/
const USE_ENV =
  'looks like a secret; use { "env": "NAME" } and put the value in that environment variable'

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

/** Records one problem of the steps file, with the place and the reason. */
type Bad = (at: string, why: string) => void
type Rec = Record<string, unknown>
/** Where the reader is in the file, and how it reports a problem. */
interface Site {
  bad: Bad
  at: string
}
/** Reads the fields of one action kind into `out`. Returns false when it reported a problem. */
type KindReader = (site: Site, v: Rec, out: Action) => boolean

/** Reports a problem and returns false, for a `KindReader`. */
const fail = (bad: Bad, at: string, why: string): false => (bad(at, why), false)

const optional = (bad: Bad, v: unknown, at: string): string => {
  if (v !== undefined && typeof v !== 'string') bad(at, 'must be text')
  return typeof v === 'string' ? v : ''
}

/** True when one word of the text looks like a key or a token. */
export const secretLike = (text: string): boolean =>
  text.split(/\s+/).some(word => SECRET_VALUE.test(word.replace(/^[("']+|[)"'.,;:!?]+$/g, '')))

/** A text that the voice speaks. It goes to the speech engine, so it must not have a secret. */
const spokenText = (bad: Bad, v: unknown, at: string): string => {
  const text = optional(bad, v, at)
  if (secretLike(text))
    bad(at, 'looks like it has a secret; a narration must not have a password, a token or a key')
  return text
}

function readVideo(bad: Bad, v: unknown): VideoSection | undefined {
  if (v === undefined) return undefined
  if (!isObject(v))
    return void bad('video', 'must be an object, for example { "detail": "standard" }')
  const unknown = Object.keys(v).filter(k => !['detail', 'language', 'helpUrl'].includes(k))
  if (unknown.length) bad('video', `has a key that is not known: ${unknown.join(', ')}`)
  const detail = DETAILS.find(d => d === (v.detail ?? 'standard'))
  if (!detail) bad('video.detail', `must be one of ${DETAILS.join(', ')}`)
  const language = v.language ?? ''
  if (typeof language !== 'string' || !/^([A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*)?$/.test(language))
    bad('video.language', 'must be a locale such as en-US')
  return { detail: detail ?? 'standard', language: String(language), helpUrl: readHelpUrl(bad, v) }
}

/** `video.helpUrl`: the published URL of the help guide, or ''. */
function readHelpUrl(bad: Bad, v: Record<string, unknown>): string {
  const url = v.helpUrl ?? ''
  if (typeof url !== 'string' || !/^(https?:\/\/\S+)?$/.test(url))
    bad(
      'video.helpUrl',
      'must be an http or https URL, for example https://docs.example.com/sign-in/',
    )
  return String(url)
}

const TARGET_HELP = `must have one of role, label, text, placeholder, testId, css, for example { "role": "button", "name": "Save" }`

/** The problem of the `name`, `exact` or `nth` of a target, or `undefined` when they are good. */
function targetOptionProblem(v: Rec): string | undefined {
  if (v.name !== undefined && (!isText(v.name) || v.role === undefined))
    return '`name` must be text, with `role`'
  if (v.exact !== undefined && typeof v.exact !== 'boolean') return '`exact` must be true or false'
  if (v.nth !== undefined && !(Number.isInteger(v.nth) && (v.nth as number) >= 0))
    return '`nth` must be 0 or more'
  return undefined
}

function readTarget(bad: Bad, v: unknown, at: string): Target | undefined {
  const keys = isObject(v) ? TARGET_KEYS.filter(k => v[k] !== undefined) : []
  if (!isObject(v) || keys.length !== 1 || !isText(v[keys[0]!])) return void bad(at, TARGET_HELP)
  const unknown = Object.keys(v).filter(k => ![...TARGET_KEYS, 'name', 'exact', 'nth'].includes(k))
  if (unknown.length) return void bad(at, `has a key that is not known: ${unknown.join(', ')}`)
  const why = targetOptionProblem(v)
  return why ? void bad(at, why) : (v as Target)
}

const hasUrlSecret = (url: string) =>
  /\/\/[^/@]*:[^/@]*@/.test(url) ||
  /[?&#][^=&]*(passw(or)?d|secret|token|api[-_]?key)[^=&]*=/i.test(url)

const readGoto: KindReader = ({ bad, at }, v, out) => {
  const here = `${at}.goto`
  if (!isText(v.goto)) return fail(bad, here, 'must be a URL or a path')
  if (hasUrlSecret(v.goto))
    return fail(bad, here, 'has a secret in the URL; a secret must not be in the steps file')
  out.url = v.goto
  return true
}

const readPress: KindReader = ({ bad, at }, v, out) => {
  if (!isText(v.press)) return fail(bad, `${at}.press`, 'must be a key, for example "Enter"')
  out.key = v.press
  if (v.on !== undefined) out.target = readTarget(bad, v.on, `${at}.on`)
  return true
}

const readWait: KindReader = ({ bad, at }, v, out) => {
  if (!(typeof v.wait === 'number' && v.wait > 0 && v.wait <= MAX_WAIT)) {
    return fail(bad, `${at}.wait`, `must be 1 to ${MAX_WAIT} milliseconds`)
  }
  out.ms = v.wait
  return true
}

/** An action on an element: its value is a target. */
const readTargeted: KindReader = ({ bad, at }, v, out) => {
  out.target = readTarget(bad, v[out.kind], `${at}.${out.kind}`)
  return out.target !== undefined
}

const readSelectValue: KindReader = ({ bad, at }, v, out) => {
  if (!isText(v.value))
    return fail(bad, `${at}.value`, 'must be the label or the value of the option')
  out.value = v.value
  return true
}

const readFillValue: KindReader = ({ bad, at }, v, out) => {
  const value = v.value
  if (
    isObject(value) &&
    typeof value.env === 'string' &&
    /^[A-Za-z_][A-Za-z0-9_]*$/.test(value.env) &&
    Object.keys(value).length === 1
  ) {
    out.value = { env: value.env }
    return true
  }
  if (typeof value !== 'string')
    return fail(bad, `${at}.value`, 'must be text or { "env": "NAME" }')
  const t = out.target!
  const field = [t.name, t.label, t.placeholder, t.testId, t.css].filter(Boolean).join(' ')
  if (SECRET_NAME.test(field) || SECRET_VALUE.test(value)) return fail(bad, `${at}.value`, USE_ENV)
  out.value = value
  return true
}

/** Reads an optional key that has a fixed list of values, for example the `block` of a scroll. */
const readChoice =
  (key: 'block' | 'state', values: readonly string[]): KindReader =>
  ({ bad, at }, v, out) => {
    if (v[key] === undefined) return true
    if (!values.includes(v[key] as string))
      return fail(bad, `${at}.${key}`, `must be one of ${values.join(', ')}`)
    out[key] = v[key] as never
    return true
  }

const KIND_READERS: Partial<Record<ActionKind, KindReader>> = {
  goto: readGoto,
  press: readPress,
  wait: readWait,
}
const VALUE_READERS: Partial<Record<ActionKind, KindReader>> = {
  select: readSelectValue,
  fill: readFillValue,
  scroll: readChoice('block', BLOCKS),
  waitFor: readChoice('state', WAIT_STATES),
}

/** The keys that an action of this kind may have, besides its own key. */
const allowedExtra = (kind: ActionKind, k: string) =>
  k === kind ||
  (k === 'value' && (kind === 'fill' || kind === 'select')) ||
  (k === 'on' && kind === 'press') ||
  (k === 'block' && kind === 'scroll') ||
  (k === 'state' && kind === 'waitFor')

function readAction(bad: Bad, v: unknown, at: string): Action | undefined {
  const kinds = isObject(v) ? ACTIONS.filter(k => v[k] !== undefined) : []
  if (!isObject(v) || kinds.length === 0)
    return void bad(at, `must be one of ${ACTIONS.join(', ')}`)
  if (kinds.length > 1) return void bad(at, `must have one action, not ${kinds.join(' and ')}`)
  const kind = kinds[0]!
  const out: Action = { kind, raw: JSON.stringify(v) }
  const extra = Object.keys(v).filter(k => !allowedExtra(kind, k))
  if (extra.length) return void bad(at, `has a key that is not known: ${extra.join(', ')}`)
  const site = { bad, at }
  if (!(KIND_READERS[kind] ?? readTargeted)(site, v, out)) return undefined
  const readValue = VALUE_READERS[kind]
  return readValue && !readValue(site, v, out) ? undefined : out
}

const readActions = (bad: Bad, v: unknown, at: string): Action[] => {
  if (v === undefined) return []
  if (!Array.isArray(v)) return (bad(at, 'must be a list of actions'), [])
  return v.map((a, i) => readAction(bad, a, `${at}[${i}]`)).filter(a => a !== undefined)
}

function readOrigins(bad: Bad, root: Rec): string[] {
  const origins = Array.isArray(root.allowOrigins) ? root.allowOrigins : []
  if (root.allowOrigins !== undefined && !Array.isArray(root.allowOrigins))
    bad('allowOrigins', 'must be a list of origins')
  return origins.flatMap((o: unknown, i) => {
    const url = typeof o === 'string' && URL.canParse(o) ? new URL(o) : undefined
    if (url && /^https?:$/.test(url.protocol) && !url.username) return [url.origin]
    return (bad(`allowOrigins[${i}]`, 'must be an origin such as https://id.example.com'), [])
  })
}

function readSettle(bad: Bad, v: unknown, at: string): Step['settle'] {
  if (v === undefined || isSettle(v)) return v
  return void bad(at, `must be "animations", or 0 to ${MAX_WAIT} milliseconds (0: no wait)`)
}

function readStep(bad: Bad, seen: Set<string>, s: unknown, i: number): Step {
  const at = `steps[${i}]`
  const v = isObject(s) ? s : {}
  if (!isObject(s)) bad(at, 'must be an object')
  if (typeof v.id !== 'string' || !SLUG.test(v.id))
    bad(`${at}.id`, 'must be lower-case words with hyphens, for example "sign-in"')
  else if (seen.has(v.id)) bad(`${at}.id`, `"${v.id}" is used two times`)
  else seen.add(v.id)
  if (!isText(v.title)) bad(`${at}.title`, 'must be text')
  const after = readActions(bad, v.after, `${at}.after`)
  if (isText(v.expectedAfter) && !after.length)
    bad(`${at}.expectedAfter`, 'is the result of the `after` actions, and the step has none')
  return {
    id: String(v.id),
    title: String(v.title),
    ...(v.flow === undefined ? {} : { flow: String(v.flow) }),
    actions: readActions(bad, v.actions, `${at}.actions`),
    after,
    highlight:
      v.highlight === undefined ? undefined : readTarget(bad, v.highlight, `${at}.highlight`),
    settle: readSettle(bad, v.settle, `${at}.settle`),
    expected: optional(bad, v.expected, `${at}.expected`),
    expectedAfter: optional(bad, v.expectedAfter, `${at}.expectedAfter`),
    help: optional(bad, v.help, `${at}.help`),
    tip: optional(bad, v.tip, `${at}.tip`),
    warning: optional(bad, v.warning, `${at}.warning`),
    narration: spokenText(bad, v.narration, `${at}.narration`),
    test: optional(bad, v.test, `${at}.test`),
    suggestedTest: optional(bad, v.suggestedTest, `${at}.suggestedTest`),
  }
}

/** Reads `flows`, and checks the `flow` of each step against it. */
function readFlows(bad: Bad, v: unknown, steps: Step[], raw: unknown[]): Flow[] {
  if (v !== undefined && !Array.isArray(v)) bad('flows', 'must be a list of flows')
  const list = Array.isArray(v) ? v : []
  const seen = new Set<string>()
  const flows = list.map((f: unknown, i): Flow => {
    const at = `flows[${i}]`
    const o = isObject(f) ? f : {}
    if (!isObject(f)) bad(at, 'must be an object with `id` and `title`')
    const unknown = Object.keys(o).filter(k => !['id', 'title', 'text'].includes(k))
    if (unknown.length) bad(at, `has a key that is not known: ${unknown.join(', ')}`)
    if (typeof o.id !== 'string' || !SLUG.test(o.id))
      bad(`${at}.id`, 'must be lower-case words with hyphens, for example "check-in"')
    else if (seen.has(o.id)) bad(`${at}.id`, `"${o.id}" is used two times`)
    else seen.add(o.id)
    if (!isText(o.title)) bad(`${at}.title`, 'must be text')
    return {
      id: String(o.id),
      title: String(o.title ?? ''),
      text: optional(bad, o.text, `${at}.text`),
    }
  })
  steps.forEach((s, i) => {
    const at = `steps[${i}].flow`
    const given = isObject(raw[i]) && (raw[i] as Rec).flow !== undefined
    if (!list.length) {
      if (given) bad(at, 'names a flow, and the file has no `flows`')
    } else if (!given) bad(at, 'is not there; the file has `flows`, so each step needs one')
    else if (!seen.has(s.flow!)) bad(at, `"${s.flow}" is not in \`flows\``)
  })
  // A file with no steps (as after `new`) can have empty flows; `check` reports "no steps".
  flows.forEach((f, i) => {
    if (steps.length && seen.has(f.id) && !steps.some(s => s.flow === f.id))
      bad(`flows[${i}]`, `"${f.id}" has no steps`)
  })
  return flows
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text)
  } catch (e) {
    throw new UsageError(`${name} is not valid JSON: ${(e as Error).message}`)
  }
}

const problemsError = (name: string, problems: string[]) =>
  new UsageError(
    `${name} has ${problems.length === 1 ? '1 problem' : `${problems.length} problems`}:\n${problems.join('\n')}`,
  )

/**
 * Reads the text of a `steps.json`. It checks all of the file and then throws one `UsageError`
 * with one line for each problem. A secret as a literal value is a problem.
 */
export function parseSteps(text: string, name = 'steps.json'): StepsFile {
  const raw = parseJson(text, name)
  const problems: string[] = []
  const bad: Bad = (at, why) => void problems.push(`  ${at}: ${why}`)
  const root = isObject(raw) ? raw : {}
  if (!isObject(raw)) bad('file', 'must be an object with `audience` and `steps`')

  const audience = AUDIENCES.find(a => a === root.audience)
  if (!audience) bad('audience', 'must be qa, users or both')
  if (root.phone !== undefined && typeof root.phone !== 'boolean')
    bad('phone', 'must be true or false')
  const allowOrigins = readOrigins(bad, root)

  if (!Array.isArray(root.steps)) bad('steps', 'must be a list of steps')
  const seen = new Set<string>()
  const steps = (Array.isArray(root.steps) ? root.steps : []).map((s: unknown, i) =>
    readStep(bad, seen, s, i),
  )

  const flows = readFlows(bad, root.flows, steps, Array.isArray(root.steps) ? root.steps : [])

  const spoken = {
    intro: spokenText(bad, root.intro, 'intro'),
    outro: spokenText(bad, root.outro, 'outro'),
    video: readVideo(bad, root.video),
  }

  if (problems.length) throw problemsError(name, problems)
  return { audience: audience!, flows, phone: root.phone === true, allowOrigins, steps, ...spoken }
}

/** Reads `steps.json` in the folder of a walkthrough. */
export function loadSteps(dir: string): StepsFile {
  const file = join(dir, 'steps.json')
  if (!existsSync(file)) throw new UsageError(`${file} is not there`)
  return parseSteps(readFileSync(file, 'utf8'), file)
}

/** The file name of the screenshot of step `index` (from 0), relative to the folder of the walkthrough. */
export function shotPath(index: number, id: string, sub = ''): string {
  return `shots/${sub ? sub + '/' : ''}${String(index + 1).padStart(2, '0')}-${id}.png`
}
