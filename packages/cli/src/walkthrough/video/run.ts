// The programs and the network calls of the video, behind small interfaces. The tests give fakes.
// A program always runs with an argument list and no shell, so no text of a step is a command.
import { spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { UsageError } from '../../core/command'

export interface RunResult {
  /** The exit code. -1: the program did not start (it is not there). */
  code: number
  stdout: Buffer
  stderr: string
}

/** Runs a program with its arguments and no shell. `input` goes to its standard input. */
export type Runner = (
  cmd: string,
  args: string[],
  o?: { input?: string; timeout?: number },
) => Promise<RunResult>

/** One HTTP call, as `fetch` does it. */
export type Http = (url: string, init: RequestInit) => Promise<Response>

/** All that the video reads from the machine. */
export interface Deps {
  run: Runner
  http: Http
  env: Record<string, string | undefined>
  platform: NodeJS.Platform
  home: string
  /** A folder for files that only one call uses. */
  tmp: string
}

/** The longest time of one program that makes audio, and of one network call, in milliseconds. */
export const CALL_TIMEOUT = 60_000

export const spawnRunner: Runner = (cmd, args, o = {}) =>
  new Promise(done => {
    const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], timeout: o.timeout })
    const out: Buffer[] = []
    let err = ''
    child.stdout.on('data', (b: Buffer) => out.push(b))
    child.stderr.on('data', (b: Buffer) => (err += b.toString()))
    child.on('error', e => done({ code: -1, stdout: Buffer.alloc(0), stderr: e.message }))
    child.on('close', code => done({ code: code ?? -1, stdout: Buffer.concat(out), stderr: err }))
    child.stdin.on('error', () => {}) // A program that does not read its input closes the pipe.
    child.stdin.end(o.input ?? '')
  })

export function realDeps(env: Record<string, string | undefined> = process.env): Deps {
  return {
    run: spawnRunner,
    http: fetch,
    env,
    platform: process.platform,
    home: homedir(),
    tmp: tmpdir(),
  }
}

/** The path of a program on PATH, or `undefined`. */
export function findProgram(
  name: string,
  env: Record<string, string | undefined>,
  platform: NodeJS.Platform,
): string | undefined {
  const names = platform === 'win32' ? [`${name}.exe`, `${name}.cmd`, name] : [name]
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    for (const file of names.map(n => join(dir, n))) {
      try {
        accessSync(file, constants.X_OK)
        return file
      } catch {
        // Not in this folder.
      }
    }
  }
  return undefined
}

/**
 * Runs a program and throws its error text when it fails. The default time limit is for one text of
 * a voice; ffmpeg gives its own.
 */
export async function runOrThrow(
  d: Deps,
  cmd: string,
  args: string[],
  o: { input?: string; timeout?: number } = {},
): Promise<Buffer> {
  const timeout = o.timeout ?? CALL_TIMEOUT
  const started = Date.now()
  const r = await d.run(cmd, args, { input: o.input, timeout })
  const name = cmd.split(/[\\/]/).at(-1)
  if (r.code === 0) return r.stdout
  if (Date.now() - started >= timeout)
    throw new UsageError(`${name} did not end in ${timeout / 1000} seconds, so the CLI stopped it`)
  throw new UsageError(`${name} failed (exit code ${r.code}): ${r.stderr.trim().slice(0, 400)}`)
}

/** The host of a URL, for messages. */
const host = (url: string) => new URL(url).host
const hide = (text: string, secret: string) => (secret ? text.replaceAll(secret, '***') : text)

/** Why a call got no answer. */
function noAnswer(err: Error, url: string, { secret, timeout }: Limits): string {
  if (['TimeoutError', 'AbortError'].includes(err.name))
    return `no answer from ${host(url)} in ${timeout / 1000} seconds`
  return `the call to ${host(url)} failed: ${hide(err.message, secret)}`
}
interface Limits {
  secret: string
  timeout: number
}

/**
 * One HTTP call with a time limit. A failure gives a clear error with the host and the status, and
 * never the key: the caller gives the key in a header, and the error text has no header.
 */
export async function call(
  d: Deps,
  url: string,
  {
    secret = '',
    timeout = CALL_TIMEOUT,
    ...init
  }: RequestInit & { secret?: string; timeout?: number },
): Promise<Response> {
  let res: Response
  try {
    res = await d.http(url, { ...init, signal: AbortSignal.timeout(timeout) })
  } catch (e) {
    throw new UsageError(noAnswer(e as Error, url, { secret, timeout }))
  }
  if (res.ok) return res
  // Hide the key, then cut: a cut in the key would leave a part of it.
  const body = hide(await res.text().catch(() => ''), secret).slice(0, 300)
  throw new UsageError(`${host(url)} answered ${res.status}: ${body}`)
}
