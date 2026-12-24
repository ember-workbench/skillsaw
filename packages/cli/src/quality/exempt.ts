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

/**
 * Reads `quality.exempt` of the config. `quality` is the `quality` section.
 *
 * @throws UsageError for a metric that is not a function metric, or a switch that is not a boolean.
 */
export function exemptConfig(quality: unknown): ExemptConfig {
  const raw = ((quality ?? {}) as { exempt?: { [key in keyof ExemptConfig]?: unknown } }).exempt
  if (!raw) return DEFAULT_EXEMPT
  const where = '.skillsaw/config.json: quality.exempt.'
  if (raw.frameworks !== undefined && typeof raw.frameworks !== 'boolean')
    throw new UsageError(`${where}frameworks must be true or false`)
  if (raw.metrics !== undefined && !Array.isArray(raw.metrics))
    throw new UsageError(`${where}metrics must be a list of metric IDs`)
  const metrics = (raw.metrics as unknown[] | undefined)?.map(id => {
    const key = keyOf(String(id))
    if (!key) throw new UsageError(`${where}metrics: ${String(id)} is not a metric of a function`)
    return key
  })
  return {
    metrics: metrics ?? DEFAULT_EXEMPT.metrics,
    frameworks: raw.frameworks ?? DEFAULT_EXEMPT.frameworks,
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
    if (!isComment(text, language) && !isDecorator(text, language)) return undefined
    if (isComment(text, language) && COMMENT.test(text)) return at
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

/** What a comment gives for one function: the keys, the exemptions and the warnings. */
function fromComment(input: Input, lines: string[], fn: Fn, cfg: ExemptConfig) {
  const keys: FnKey[] = []
  const warnings: string[] = []
  const at = commentLine(lines, fn.line, input.language)
  const m = at === undefined ? null : COMMENT.exec(lines[at - 1]!)
  if (!m) return { keys, warnings, reason: '' }
  const here = `${input.file}:${at}: `
  if (!m[2]?.trim())
    return {
      keys,
      warnings: [`${here}the skillsaw-exempt comment has no reason, so it has no effect.`],
      reason: '',
    }
  for (const id of m[1]!.split(',').map(s => s.trim())) {
    const key = keyOf(id)
    if (!key)
      warnings.push(
        `${here}${id} is not a metric of a function, so the comment has no effect for it.`,
      )
    else if (!cfg.metrics.includes(key))
      warnings.push(
        `${here}quality.exempt.metrics does not allow ${id}, so the comment has no effect for it.`,
      )
    else keys.push(key)
  }
  return { keys, warnings, reason: m[2].trim() }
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

/**
 * Corrects the functions of one file. Gives the new functions, each exempt metric and the
 * warnings about the comments.
 */
export function tune(
  input: Input,
  cfg: ExemptConfig,
): { fns: Fn[]; exemptions: Exemption[]; warnings: string[] } {
  const lines = input.source.split('\n')
  const exemptions: Exemption[] = []
  const warnings: string[] = []
  const fns = input.fns.map(fn => {
    if (fn.template) return fn
    const params = paramsOf(lines, fn)
    const param = params && input.language === 'python' ? pythonCount(fn, params) : fn.param
    const note = fromComment(input, lines, fn, cfg)
    warnings.push(...note.warnings)
    const of = (id: string, by: Exemption['by'], reason: string) =>
      exemptions.push({ file: input.file, name: fn.name, line: fn.line, id, by, reason })
    for (const key of note.keys) of(KEY_ID[key], 'comment', note.reason)
    const set = note.keys.includes('param')
      ? undefined
      : signatureRule(
          {
            language: input.language,
            name: fn.name,
            params: params ?? [],
            decorators: decoratorsOf(lines, fn.line, input.language),
          },
          cfg,
        )
    if (set) of(KEY_ID.param, set.by, set.reason)
    const exempt = FN_KEYS.filter(k => note.keys.includes(k) || (set && k === 'param'))
    return { ...fn, param, ...(exempt.length ? { exempt } : {}) }
  })
  return { fns, exemptions, warnings }
}
