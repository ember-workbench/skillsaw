// Runs the gate commands of a repo, and keeps each pass with the tree of the code. A skill runs the
// same gates before a push, in each polish round and on each branch of a stack. The same code gives
// the same result, so a gate that passed on a tree does not run on it again.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gitPath, treeOf } from './tree'

/** The result of one gate. */
export interface GateResult {
  command: string
  status: 'passed' | 'failed'
  /** The gate passed before on the same code, so it did not run. */
  reused: boolean
  code: number
  seconds: number
  /** The last lines of the output. They have the counts of most test runners. */
  tail: string
  /** The file with the full output. */
  log: string
}

/** A pass of a gate. A failure is never saved. */
interface Saved {
  key: string
  time: number
  result: GateResult
  /** The hash of the test report that the gate wrote. */
  report?: string
}

export interface GateOptions {
  /** Run each gate, also when it passed on this code. */
  force?: boolean
  /** The path of the test report (`tests.report`). `e2e verify` reads it after the gate. */
  report?: string
}

/** A service or a file that git ignores can change with no change of the tree, so a pass gets old. */
const MAX_AGE = 24 * 3600_000
const MAX_SAVED = 50
const TAIL = { passed: 15, failed: 50 } as const

const sha = (text: string | Buffer) => createHash('sha256').update(text).digest('hex')

const reportHash = (path: string | undefined) =>
  path && existsSync(path) ? sha(readFileSync(path)) : undefined

/** The folder of the results and the logs. In a git repo it is in the git folder, so no file is new. */
function storeFolder(root: string): string {
  try {
    const dir = gitPath(root, 'skillsaw')
    mkdirSync(dir, { recursive: true })
    return dir
  } catch {
    return mkdtempSync(join(tmpdir(), 'skillsaw-gates-'))
  }
}

function readSaved(file: string): Saved[] {
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Saved[]
    return Array.isArray(saved) ? saved.filter(s => Date.now() - s.time < MAX_AGE) : []
  } catch {
    return []
  }
}

/** Runs a command of the config in a shell. The output goes to the log, in the order that it came. */
function runGate(root: string, command: string, log: string): GateResult {
  const start = Date.now()
  const fd = openSync(log, 'w')
  let code: number
  try {
    code = spawnSync(command, { cwd: root, shell: true, stdio: ['ignore', fd, fd] }).status ?? 1
  } finally {
    closeSync(fd)
  }
  const status = code === 0 ? 'passed' : 'failed'
  const tail = readFileSync(log, 'utf8').trimEnd().split('\n').slice(-TAIL[status]).join('\n')
  const seconds = Math.round((Date.now() - start) / 100) / 10
  return { command, status, reused: false, code, seconds, tail, log }
}

/** The gates of one repo, with their saved passes. */
class Gates {
  readonly #dir: string
  readonly #file: string
  readonly #report: string | undefined

  constructor(
    readonly root: string,
    readonly options: GateOptions,
  ) {
    this.#dir = storeFolder(root)
    this.#file = join(this.#dir, 'gates.json')
    this.#report = options.report === undefined ? undefined : resolve(root, options.report)
  }

  run(command: string): GateResult {
    const tree = treeOf(this.root)
    const key = sha(JSON.stringify([tree, command, process.version, process.platform]))
    const hit = tree && !this.options.force ? this.#find(key) : undefined
    return hit ? { ...hit.result, reused: true } : this.#start(command, tree, key)
  }

  /** Runs the gate, and saves a pass. */
  #start(command: string, tree: string | undefined, key: string): GateResult {
    const before = reportHash(this.#report)
    const log = join(this.#dir, `gate-${sha(command).slice(0, 8)}.log`)
    const result = runGate(this.root, command, log)
    const after = reportHash(this.#report)
    const report = after === before ? {} : { report: after }
    // A gate that changed the code did not test the code that it leaves.
    const keep = result.status === 'passed' && tree && treeOf(this.root) === tree
    if (keep) this.#save({ key, time: Date.now(), result, ...report })
    return result
  }

  /** A saved pass counts only while the report that it wrote is still there. */
  #find(key: string): Saved | undefined {
    const hit = readSaved(this.#file).find(s => s.key === key)
    return hit?.report && hit.report !== reportHash(this.#report) ? undefined : hit
  }

  #save(saved: Saved): void {
    const others = readSaved(this.#file).filter(s => s.key !== saved.key)
    writeFileSync(this.#file, JSON.stringify([saved, ...others].slice(0, MAX_SAVED)))
  }
}

/** Runs each gate in the order of the list. A failure does not stop the next gate. */
export function runGates(
  root: string,
  commands: string[],
  options: GateOptions = {},
): GateResult[] {
  const gates = new Gates(root, options)
  return commands.map(command => gates.run(command))
}
