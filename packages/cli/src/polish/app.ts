// The GitHub App that posts the polish review: its config, its private key, its JWT and its
// installation token. The key, the JWT and the token never go into a message or a log.
import { createPrivateKey, createSign } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { UsageError, type IO } from '../core/command'
import { loadConfig } from '../core/config'

export interface App {
  id: number
  slug: string
}

/** The HTTP call, the environment, the home folder and the clock. Tests give fakes. */
export interface AppDeps {
  fetch: typeof fetch
  env: Record<string, string | undefined>
  home: string
  now(): number
}

export const realAppDeps = (): AppDeps => ({
  fetch: globalThis.fetch,
  env: process.env,
  home: homedir(),
  now: Date.now,
})

const DEFAULT_SLUG = 'skillsaw-review'
const SLUG = /^[a-z0-9][a-z0-9-]*$/i
const API = 'https://api.github.com'

/**
 * The app of `polish.app` in the config, with `SKILLSAW_APP_ID` over its id. Undefined when
 * neither gives an id: the review then posts as the user.
 *
 * @throws UsageError for a bad id or slug, or for a key in the config.
 */
export function readApp(
  raw: Record<string, unknown>,
  env: Record<string, string | undefined>,
): App | undefined {
  const app = appConfig(raw)
  const id = appId(app.id, env.SKILLSAW_APP_ID)
  if (id === undefined) return undefined
  const slug = app.slug ?? DEFAULT_SLUG
  if (typeof slug !== 'string' || !SLUG.test(slug))
    throw new UsageError(
      `${CONFIG}: polish.app.slug must be the app name in the URL, such as skillsaw-review`,
    )
  return { id, slug }
}

const CONFIG = '.skillsaw/config.json'

/** The object of `polish.app`: only `id` and `slug`, or `{}` when the config has none. */
function appConfig(raw: Record<string, unknown>): Record<string, unknown> {
  const { app = {} } = (raw.polish ?? {}) as Record<string, unknown>
  if (typeof app !== 'object' || app === null || Array.isArray(app))
    throw new UsageError(`${CONFIG}: polish.app must be an object: {"id", "slug"}`)
  const extra = Object.keys(app).find(k => k !== 'id' && k !== 'slug')
  if (extra)
    throw new UsageError(
      `${CONFIG}: polish.app.${extra}: keys stay out of the config. Give the key in SKILLSAW_APP_KEY, or save it in ~/.config/skillsaw/.`,
    )
  return app as Record<string, unknown>
}

/** The app ID of the environment, else of the config. */
function appId(config: unknown, fromEnv: string | undefined): number | undefined {
  if (fromEnv !== undefined) {
    if (/^[1-9]\d*$/.test(fromEnv)) return Number(fromEnv)
    throw new UsageError('SKILLSAW_APP_ID must be the app ID, a positive integer')
  }
  if (config === undefined) return undefined
  if (Number.isInteger(config) && (config as number) >= 1) return config as number
  throw new UsageError(`${CONFIG}: polish.app.id must be a positive integer`)
}

/**
 * The PEM text of the private key: `SKILLSAW_APP_KEY` (the text, or the path of a .pem file),
 * else `~/.config/skillsaw/<slug>.pem`.
 *
 * @throws UsageError when there is no key, or when it is not a PEM private key.
 */
export function readKey(app: App, deps: AppDeps, cwd: string): string {
  const given = deps.env.SKILLSAW_APP_KEY
  const pem = given ? givenKey(given, deps, cwd) : homeKey(app, deps)
  try {
    createPrivateKey(pem)
  } catch {
    // The error of node can contain a part of the key: give a message of our own.
    throw new UsageError(
      `${given ? 'SKILLSAW_APP_KEY' : homePath(app)} is not a PEM private key. Generate a new key in the settings of the app.`,
    )
  }
  return pem
}

const homePath = (app: App) => `~/.config/skillsaw/${app.slug}.pem`

/** The key of `SKILLSAW_APP_KEY`: the text, or the file that it names. */
function givenKey(given: string, deps: AppDeps, cwd: string): string {
  if (given.includes('-----BEGIN')) return given
  const path = resolve(cwd, given.replace(/^~(?=\/)/, deps.home))
  if (!existsSync(path)) throw new UsageError(`SKILLSAW_APP_KEY names ${given}, which is not there`)
  return readFileSync(path, 'utf8')
}

/** The key in the home folder. */
function homeKey(app: App, deps: AppDeps): string {
  const path = join(deps.home, '.config/skillsaw', `${app.slug}.pem`)
  if (!existsSync(path))
    throw new UsageError(
      `cannot find the private key of the GitHub App ${app.slug}: set SKILLSAW_APP_KEY to the key or to its .pem file, or save the key at ${homePath(app)}`,
    )
  return readFileSync(path, 'utf8')
}

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')

/** The RS256 JWT of the app: from 60 s ago (for clock drift) to 9 min from now (GitHub permits 10). */
export function appJwt(id: number, key: string, now: number): string {
  const t = Math.floor(now / 1000)
  const data = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iat: t - 60, exp: t + 540, iss: String(id) })}`
  return `${data}.${createSign('RSA-SHA256').update(data).sign(key, 'base64url')}`
}

/** One call to the GitHub API as the app. A network error is not an error of the user. */
async function call(deps: AppDeps, jwt: string, path: string, body?: unknown) {
  const init: RequestInit = {
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    headers: {
      Authorization: `Bearer ${jwt}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'skillsaw',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  }
  try {
    return await deps.fetch(`${API}/${path}`, init)
  } catch (e) {
    throw new Error(`cannot reach GitHub: ${(e as Error).message}`, { cause: e })
  }
}

/**
 * The ID of the installation of the app on `repo`.
 *
 * @throws UsageError when the app is not installed there, or GitHub refuses the key.
 */
export async function installation(
  app: App,
  key: string,
  repo: string,
  deps: AppDeps,
): Promise<number> {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.includes('..'))
    throw new UsageError(`${repo} is not a GitHub repo: give OWNER/NAME`)
  const res = await call(deps, appJwt(app.id, key, deps.now()), `repos/${repo}/installation`)
  if (res.status === 404)
    throw new UsageError(
      `the GitHub App ${app.slug} is not installed on ${repo}: install it on the repo or the org (https://github.com/apps/${app.slug}/installations/new)`,
    )
  if (res.status === 401)
    throw new UsageError(
      `GitHub refused the key of the app (HTTP 401): check the app id ${app.id} and the key`,
    )
  if (!res.ok) throw new Error(`GitHub refused the app (HTTP ${res.status})`)
  return ((await res.json()) as { id: number }).id
}

/** An installation token of the app, for `repo` only. It expires after one hour. */
export async function appToken(
  app: App,
  key: string,
  repo: string,
  deps: AppDeps,
): Promise<string> {
  const id = await installation(app, key, repo, deps)
  const res = await call(
    deps,
    appJwt(app.id, key, deps.now()),
    `app/installations/${id}/access_tokens`,
    {
      repositories: [repo.split('/')[1]],
    },
  )
  const token = res.ok ? ((await res.json()) as { token?: unknown }).token : undefined
  // With no token, fail: a silent post as the user is not what the config asks for.
  if (typeof token !== 'string' || !token)
    throw new Error(`GitHub did not give a token to the app (HTTP ${res.status})`)
  return token
}

/** The line that tells the user that no app posts, for `what`: "the review" or "each reply". */
export const noApp = (command: string, what: string) =>
  `${command}: no GitHub App is set up, so ${what} posts as you. See "polish app".`

/** The installation token of the app of the config, or undefined when there is no app. */
export async function configToken(
  deps: AppDeps,
  io: IO,
  repo: string,
  notice: string,
): Promise<string | undefined> {
  const app = readApp(loadConfig(io.cwd).raw, deps.env)
  if (!app) {
    io.err(notice)
    return undefined
  }
  return appToken(app, readKey(app, deps, io.cwd), repo, deps)
}
