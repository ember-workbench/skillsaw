// The `live` section of the config: how to build and start the real product.
//
//   "live": {
//     "build": "pnpm build",
//     "programs": { "shelf": "node {root}/dist/bin.js" },
//     "block": false
//   }
import { isAbsolute, normalize } from 'node:path'
import { UsageError } from '../core/command'
import { CONFIG_PATH } from '../core/config'

export interface LiveSettings {
  /** The folder of the feature files, from the repo root. */
  features: string
  /** The command that builds the product, in a shell, in the repo root. */
  build: string | undefined
  /** The name of each program in a scenario, and the command that starts it. `{root}` is the repo. */
  programs: Record<string, string>
  /** The names of the variables of this process that the product also gets. Never a value. */
  env: string[]
  /** The time limit of one command, in seconds. */
  timeout: number
  /** True: a gap gives the exit code 1. False: the check only warns. */
  block: boolean
}

const MAX_TIMEOUT = 600
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/
const PROGRAM = /^[\w.@/-]+$/

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

const isInside = (v: unknown): boolean =>
  isText(v) && !isAbsolute(v) && !normalize(v).startsWith('..')
const isLimit = (v: unknown): boolean =>
  Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_TIMEOUT

/** The rule of each key that can be absent, and what its value must be. */
const RULES: Record<string, [ok: (v: unknown) => boolean, form: string]> = {
  features: [isInside, 'a folder inside the repo'],
  build: [isText, 'a command'],
  env: [
    v => Array.isArray(v) && v.every(n => typeof n === 'string' && VARIABLE.test(n)),
    'a list of names of environment variables, with no value',
  ],
  timeout: [isLimit, `a number of seconds from 1 to ${MAX_TIMEOUT}`],
  block: [v => typeof v === 'boolean', 'true or false'],
}

function fail(key: string, why: string): never {
  throw new UsageError(`${CONFIG_PATH}: ${key} ${why}`)
}

function programsOf(value: unknown): Record<string, string> {
  if (!isObject(value) || !Object.keys(value).length)
    fail(
      'live.programs',
      'must name each program of a scenario, and the command that starts it: "live": { "build": "<command>", "programs": { "<name>": "node {root}/<path>" } }',
    )
  for (const [name, command] of Object.entries(value)) {
    if (name === 'git' || !PROGRAM.test(name))
      fail('live.programs', `has the name "${name}", which a product cannot have`)
    if (!isText(command)) fail(`live.programs.${name}`, 'must be a command')
  }
  return value as Record<string, string>
}

/**
 * The settings of `.skillsaw/config.json`, checked.
 *
 * @throws UsageError when the section is absent, or when a key has a problem.
 */
export function liveSettings(raw: Record<string, unknown>): LiveSettings {
  const live = raw.live ?? {}
  if (!isObject(live)) fail('live', 'must be an object')
  const { programs, ...rest } = live
  for (const [key, value] of Object.entries(rest)) {
    const rule = RULES[key]
    if (!rule) fail(`live.${key}`, `is not a key: use programs, ${Object.keys(RULES).join(', ')}`)
    if (!rule[0](value)) fail(`live.${key}`, `must be ${rule[1]}`)
  }
  return {
    features: 'live',
    build: undefined,
    env: [],
    timeout: 60,
    block: false,
    ...(rest as Partial<LiveSettings>),
    programs: programsOf(programs),
  }
}
