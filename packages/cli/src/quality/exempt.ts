// Three corrections to the function values of lizard, before the health is calculated:
// the parameter count of Python, the `skillsaw-exempt` comment, and the signatures that a
// framework sets. An exempt metric of a function is not in its health and breaks no limit.
import { UsageError } from '../core/command'
import { decoratorsOf, isDecorator } from './decorators'
import { shapeOf } from './frameworks'
import { FN_KEYS, type Fn, type FnKey } from './health'
import { KEY_ID } from './measure-stats'
import { paramsOf, type Param } from './signature'

const keyOf = (id: string) => FN_KEYS.find(k => KEY_ID[k] === id)

/** One exempt metric of one function. */
export interface Exemption {
  file: string
  name: string
  line: number
  id: string
  /**
   * `comment`: a `skillsaw-exempt` comment. `framework`: a signature that a framework sets.
   * `config`: a decorator in `quality.exempt.decorators`.
   */
  by: 'comment' | 'framework' | 'config'
  reason: string
}

/** The `quality.exempt` section of `.skillsaw/config.json`. */
export interface ExemptConfig {
  /** The metrics that a comment can exempt. */
  metrics: FnKey[]
  /** True: a signature that a framework sets is exempt from CQ-PARAM with no comment. */
  frameworks: boolean
  /** The decorators of the team: a function with one of them is exempt from CQ-PARAM. */
  decorators: string[]
}
export const DEFAULT_EXEMPT: ExemptConfig = {
  metrics: ['param'],
  frameworks: true,
  decorators: [],
}

/** The names of `quality.exempt.decorators`, with no `@` and no brackets. */
function decoratorNames(raw: unknown, where: string): string[] {
  if (raw === undefined) return DEFAULT_EXEMPT.decorators
  const names = Array.isArray(raw)
    ? raw.map(d => /^[@#[\s]*([\w$.:]+)[\]\s]*$/.exec(String(d))?.[1])
    : []
  if (!Array.isArray(raw) || names.includes(undefined))
    throw new UsageError(`${where}decorators must be a list of decorator names`)
  return names as string[]
}

/** The function metrics of `quality.exempt.metrics`. */
function metricKeys(raw: unknown, where: string): FnKey[] {
  if (raw === undefined) return DEFAULT_EXEMPT.metrics
  if (!Array.isArray(raw)) throw new UsageError(`${where}metrics must be a list of metric IDs`)
  return raw.map(id => {
    const key = keyOf(String(id))
    if (!key) throw new UsageError(`${where}metrics: ${String(id)} is not a metric of a function`)
    return key
  })
}

/**
 * Reads `quality.exempt` of the config. `quality` is the `quality` section.
 *
 * @throws UsageError for a metric that is not a function metric, or a switch that is not a boolean.
 */
export function exemptConfig(quality: unknown): ExemptConfig {
  const raw = ((quality ?? {}) as { exempt?: { [key in keyof ExemptConfig]?: unknown } }).exempt
  if (!raw) return DEFAULT_EXEMPT
  const where = '.skillsaw/config.json: quality.exempt.'
  const { frameworks = DEFAULT_EXEMPT.frameworks } = raw
  if (typeof frameworks !== 'boolean')
    throw new UsageError(`${where}frameworks must be true or false`)
  return {
    metrics: metricKeys(raw.metrics, where),
    frameworks,
    decorators: decoratorNames(raw.decorators, where),
  }
}

/** The languages with `#` comments. The others have `//` and block comments. */
const HASH = new Set(['python', 'ruby'])
const COMMENT =
  /skillsaw-exempt\s+(CQ-[A-Z]+(?:\s*,\s*CQ-[A-Z]+)*)\s*(?::\s*(.*?))?\s*(?:\*\/\s*)?$/
const isComment = (line: string, language: string) =>
  (HASH.has(language) ? /^\s*#/ : /^\s*(?:\/\/|\/\*|\*)/).test(line)

/** The line of the `skillsaw-exempt` comment of the function at `line`, or `undefined`. */
function commentLine(lines: string[], line: number, language: string): number | undefined {
  if (COMMENT.test(lines[line - 1] ?? '')) return line
  for (let at = line - 1; at >= 1; at--) {
    const text = lines[at - 1]!
    if (isComment(text, language)) {
      if (COMMENT.test(text)) return at
    } else if (!isDecorator(text, language)) return undefined
  }
  return undefined
}

/** The Python count: no `self` or `cls` at the start, and no star parameter. */
function pythonCount(fn: Fn, params: Param[]): number {
  const receiver = params[0] && !params[0].star && /^(?:self|cls)$/.test(params[0].name) ? 1 : 0
  return Math.max(0, fn.param - receiver - params.filter(p => p.star).length)
}

interface Input {
  file: string
  language: string
  source: string
  fns: Fn[]
}

/** What a comment gives for one function: the keys, the reason and the warnings. */
interface Note {
  keys: FnKey[]
  reason: string
  warnings: string[]
}

/** Why the comment has no effect for a metric ID, or undefined when it has one. */
function idProblem(id: string, cfg: ExemptConfig): string | undefined {
  const key = keyOf(id)
  if (!key) return `${id} is not a metric of a function`
  return cfg.metrics.includes(key) ? undefined : `quality.exempt.metrics does not allow ${id}`
}

/** Reads the comment of one function. */
function fromComment(input: Input, lines: string[], fn: Fn, cfg: ExemptConfig): Note {
  const at = commentLine(lines, fn.line, input.language)
  const m = at === undefined ? null : COMMENT.exec(lines[at - 1]!)
  if (!m) return { keys: [], reason: '', warnings: [] }
  const here = `${input.file}:${at}: `
  const reason = m[2]?.trim()
  if (!reason) {
    const why = 'the skillsaw-exempt comment has no reason, so it has no effect.'
    return { keys: [], reason: '', warnings: [here + why] }
  }
  const ids = m[1]!.split(',').map(s => s.trim())
  return {
    keys: ids.filter(id => !idProblem(id, cfg)).map(id => keyOf(id)!),
    reason,
    warnings: ids
      .flatMap(id => idProblem(id, cfg) ?? [])
      .map(why => `${here}${why}, so the comment has no effect for it.`),
  }
}

/** One function, with what the reader of its source text found. */
interface Read {
  language: string
  name: string
  params: Param[]
  decorators: string[]
}

/** The framework or the decorator of the team that sets the parameters of a function. */
function signatureRule(fn: Read, cfg: ExemptConfig): Pick<Exemption, 'by' | 'reason'> | undefined {
  const own = cfg.decorators.find(d => fn.decorators.some(x => x === d || x.endsWith('.' + d)))
  if (own) return { by: 'config', reason: `The decorator ${own} is in quality.exempt.decorators.` }
  const shape = cfg.frameworks ? shapeOf(fn.language, fn.name, fn.params, fn.decorators) : undefined
  return shape && { by: 'framework', reason: shape.reason }
}

interface Tuned {
  fn: Fn
  exemptions: Exemption[]
  warnings: string[]
}

/** Corrects one function. */
function tuneFn(input: Input, lines: string[], fn: Fn, cfg: ExemptConfig): Tuned {
  if (fn.template) return { fn, exemptions: [], warnings: [] }
  const { file, language } = input
  const { name, line } = fn
  const params = paramsOf(lines, fn)
  const param = params && language === 'python' ? pythonCount(fn, params) : fn.param
  const { keys, reason, warnings } = fromComment(input, lines, fn, cfg)
  const decorators = decoratorsOf(lines, line, language)
  const set = keys.includes('param')
    ? undefined
    : signatureRule({ language, name, params: params ?? [], decorators }, cfg)
  const exemptions = keys.map((key): Exemption => {
    return { file, name, line, id: KEY_ID[key], by: 'comment', reason }
  })
  if (set) exemptions.push({ file, name, line, id: KEY_ID.param, ...set })
  const exempt = FN_KEYS.filter(k => keys.includes(k) || (set && k === 'param'))
  return { fn: { ...fn, param, ...(exempt.length ? { exempt } : {}) }, exemptions, warnings }
}

/**
 * Corrects the functions of one file. Gives the new functions, each exempt metric and the
 * warnings about the comments.
 */
export function tune(
  input: Input,
  cfg: ExemptConfig,
): { fns: Fn[]; exemptions: Exemption[]; warnings: string[] } {
  const lines = input.source.split('\n')
  const tuned = input.fns.map(fn => tuneFn(input, lines, fn, cfg))
  return {
    fns: tuned.map(t => t.fn),
    exemptions: tuned.flatMap(t => t.exemptions),
    warnings: tuned.flatMap(t => t.warnings),
  }
}
