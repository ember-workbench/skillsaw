// The targets of a run of the tests: where the app under test runs. The config section:
//
//   "tests": { "targets": {
//     "local":   { "baseUrl": "http://localhost:4200" },
//     "staging": { "baseUrl": "https://staging.shelfmark.example", "signIn": "E2E_STAGING_SIGN_IN" }
//   } }
//
// `signIn` is the name of an environment variable. The config never holds a secret value.
import { UsageError } from '../core/command'
import { CONFIG_PATH, loadConfig } from '../core/config'

export const TARGETS = ['local', 'test', 'staging', 'production'] as const
export type Target = (typeof TARGETS)[number]

export interface TargetConfig {
  baseUrl: string
  /** The name of the environment variable that holds the sign-in of the target. */
  signIn?: string
}

export const isTarget = (value: unknown): value is Target => TARGETS.includes(value as Target)

/**
 * The target of a name. `sandbox` is a second name of `staging`. No name is `local`.
 *
 * @throws UsageError when the name is not a target.
 */
export function targetName(name: string | undefined): Target {
  if (name === undefined) return 'local'
  const t = name.trim().toLowerCase()
  if (t === 'sandbox') return 'staging'
  if (isTarget(t)) return t
  throw new UsageError(
    `"${name}" is not a target: use local, test, staging (or sandbox) or production`,
  )
}

const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/

function urlProblem(key: string, value: unknown): string | undefined {
  let url: URL | undefined
  try {
    url = typeof value === 'string' ? new URL(value) : undefined
  } catch {
    url = undefined
  }
  if (!url || !/^https?:$/.test(url.protocol)) return `${key} must be an http or https URL`
  // The message never repeats the value: it can hold a password or a token.
  if (url.username || url.password) return `${key} must not have a sign-in in it`
  if (url.search || url.hash) return `${key} must not have a query or a fragment`
  return undefined
}

/** The problems of the `tests.targets` section of the config. No message repeats a value. */
export function targetProblems(value: unknown): string[] {
  if (value === undefined) return []
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return ['tests.targets must be an object']
  const problems: string[] = []
  for (const [name, entry] of Object.entries(value)) {
    const at = `tests.targets.${name}`
    if (name === 'sandbox') problems.push(`${at}: write this target as staging`)
    else if (!isTarget(name))
      problems.push(`${at} is not a target: use local, test, staging or production`)
    else if (typeof entry !== 'object' || entry === null || Array.isArray(entry))
      problems.push(`${at} must be an object`)
    else problems.push(...entryProblems(at, entry as Record<string, unknown>))
  }
  return problems
}

function entryProblems(at: string, entry: Record<string, unknown>): string[] {
  const problems: string[] = []
  const url = urlProblem(`${at}.baseUrl`, entry.baseUrl)
  if (url) problems.push(url)
  if (
    entry.signIn !== undefined &&
    !(typeof entry.signIn === 'string' && VARIABLE.test(entry.signIn))
  )
    problems.push(
      `${at}.signIn must be the name of an environment variable, such as E2E_TEST_SIGN_IN; never a secret value`,
    )
  for (const key of Object.keys(entry))
    if (key !== 'baseUrl' && key !== 'signIn')
      problems.push(`${at}.${key} is not a key: use baseUrl and signIn`)
  return problems
}

/** The `tests.targets` section of the config as it is, or undefined. */
export function rawTargets(root: string): unknown {
  return (loadConfig(root).raw.tests as Record<string, unknown> | undefined)?.targets
}

/**
 * The environment that a run on `target` adds to the test command: `E2E_TARGET`. The step
 * definitions of the repo read the base URL and the sign-in of the target from the config.
 *
 * @throws UsageError when the targets of the config have a problem, when the config does not have
 *   a remote target, or when the sign-in variable of the target is not set in `env`.
 */
export function runEnv(
  root: string,
  target: Target,
  env: Record<string, string | undefined>,
): { E2E_TARGET: Target } {
  const raw = rawTargets(root)
  const problems = targetProblems(raw)
  if (problems.length) throw new UsageError(`${CONFIG_PATH}: ${problems.join('; ')}`)
  const entry = (raw as Partial<Record<Target, TargetConfig>> | undefined)?.[target]
  if (!entry && target !== 'local')
    throw new UsageError(
      `${CONFIG_PATH} has no tests.targets.${target}: put "tests": { "targets": { "${target}": { "baseUrl": "<URL>", "signIn": "<name of an environment variable>" } } } in it`,
    )
  if (entry?.signIn && !env[entry.signIn])
    throw new UsageError(
      `the environment variable ${entry.signIn} is not set: it holds the sign-in of the target ${target}`,
    )
  return { E2E_TARGET: target }
}
