// The place where a scenario runs: a new empty work folder and a new empty home folder. The product
// gets no variable of the person and no sign-in, and the repo does not change.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, normalize, sep } from 'node:path'
import { startOf, StepError } from './command-line'
import type { LiveSettings } from './settings'

export interface Run {
  command: string
  code: number
  stdout: string
  stderr: string
}

/** Each file by its path: a path in the home folder starts with `~/`. The value changes with the file. */
type Snapshot = Map<string, string>

/** The variables that a program needs to start. All the others stay out. */
const BASE_ENV = ['PATH', 'LANG', 'LC_ALL', 'TZ', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'PATHEXT']
/** Folders that are not the work of the product, or that are too large to compare. */
const SKIP = new Set(['.git', 'node_modules'])

function baseEnv(names: string[]): Record<string, string> {
  return Object.fromEntries(
    [...BASE_ENV, ...names].flatMap(n => {
      const value = process.env[n]
      return value === undefined ? [] : [[n, value]]
    }),
  )
}

/** A text that changes when the content, the mode or the target of the file changes. */
function stampOf(path: string): string {
  const st = lstatSync(path)
  if (st.isSymbolicLink()) return `link ${readlinkSync(path)}`
  return `${st.mode} ${createHash('sha256').update(readFileSync(path)).digest('hex')}`
}

function addFiles(dir: string, prefix: string, out: Snapshot): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) addFiles(path, `${prefix}${entry.name}/`, out)
    else if (entry.isFile() || entry.isSymbolicLink()) out.set(prefix + entry.name, stampOf(path))
  }
}

/** A path as a pattern: `*` is each text with no slash, because the name of a file can have a date. */
const patternOf = (path: string) =>
  new RegExp(`^${path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*')}$`)

/** The path as it is in a snapshot. A path cannot leave the folder. */
function inside(path: string): string {
  const clean = normalize(path).split(sep).join('/')
  if (isAbsolute(path) || clean === '..' || clean.startsWith('../') || clean.startsWith('~/..'))
    throw new StepError(`"${path}" is not a path in the folder`)
  return clean
}

export class Space {
  readonly #dir: string
  readonly #work: string
  readonly #home: string
  readonly #env: Record<string, string>
  /** The files before the last command. */
  #before: Snapshot = new Map()
  #last: Run | undefined

  constructor(
    readonly root: string,
    readonly settings: LiveSettings,
  ) {
    // The real path: on macOS, the temporary folder is a link, and a program prints the real one.
    this.#dir = realpathSync(mkdtempSync(join(tmpdir(), 'skillsaw-live-')))
    this.#work = join(this.#dir, 'work')
    this.#home = join(this.#dir, 'home')
    mkdirSync(this.#work)
    mkdirSync(this.#home)
    this.#env = { ...baseEnv(settings.env), HOME: this.#home, USERPROFILE: this.#home }
  }

  remove(): void {
    rmSync(this.#dir, { recursive: true, force: true })
  }

  /** The last command. */
  get last(): Run | undefined {
    return this.#last
  }

  setVariable(name: string, value: string): void {
    this.#env[name] = value
  }

  #real(path: string): string {
    return path.startsWith('~/') ? join(this.#home, path.slice(2)) : join(this.#work, path)
  }

  write(path: string, text: string): void {
    const file = this.#real(inside(path))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }

  /** Puts a copy of the files of a repo folder into the work folder. */
  copy(path: string): void {
    const from = join(this.root, inside(path))
    if (!statSync(from, { throwIfNoEntry: false })?.isDirectory())
      throw new StepError(`the repo has no folder "${path}"`)
    const filter = (source: string) => source === from || !SKIP.has(basename(source))
    cpSync(from, this.#work, { recursive: true, filter })
  }

  /** Makes the work folder a git repo with an identity of its own. */
  makeRepo(): void {
    this.write('~/.gitconfig', '[user]\n\tname = Live\n\temail = live@example.com\n')
    this.run('git init --quiet --initial-branch=main')
  }

  /** Runs one command in the work folder, and keeps the files as they were before it. */
  run(command: string, input = ''): Run {
    const [file, ...args] = startOf(command, this.root, this.settings)
    this.#before = this.#files()
    this.#last = undefined
    const r = spawnSync(file, args, {
      cwd: this.#work,
      env: this.#env,
      input,
      encoding: 'utf8',
      timeout: this.settings.timeout * 1000,
      maxBuffer: 64 * 1024 * 1024,
    })
    if (r.error) throw new StepError(this.#startError(command, r.error))
    if (r.status === null) throw new StepError(`\`${command}\` stopped with the signal ${r.signal}`)
    return (this.#last = { command, code: r.status, stdout: r.stdout, stderr: r.stderr })
  }

  #startError(command: string, error: NodeJS.ErrnoException): string {
    return error.code === 'ETIMEDOUT'
      ? `\`${command}\` did not end in ${this.settings.timeout} s (live.timeout)`
      : `\`${command}\` did not run: ${error.message}`
  }

  #files(): Snapshot {
    const out: Snapshot = new Map()
    addFiles(this.#work, '', out)
    addFiles(this.#home, '~/', out)
    return out
  }

  /** The paths of the files that a path or a pattern names now. */
  find(path: string): string[] {
    const pattern = patternOf(inside(path))
    return [...this.#files().keys()].filter(f => pattern.test(f)).sort()
  }

  read(path: string): string {
    return readFileSync(this.#real(path), 'utf8')
  }

  /** The paths of the files that the last command made, changed or removed. */
  changed(): string[] {
    const now = this.#files()
    const paths = new Set([...this.#before.keys(), ...now.keys()])
    return [...paths].filter(p => this.#before.get(p) !== now.get(p)).sort()
  }

  /** The paths that no pattern names, and the patterns that name no path. */
  compare(paths: string[], patterns: string[]): { other: string[]; missing: string[] } {
    const tests = patterns.map(p => ({ p, re: patternOf(inside(p)) }))
    return {
      other: paths.filter(f => !tests.some(t => t.re.test(f))),
      missing: tests.filter(t => !paths.some(f => t.re.test(f))).map(t => t.p),
    }
  }
}
