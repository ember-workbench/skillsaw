import { execFile, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Spec, Tool } from './spec'

/**
 * Runs one outside tool. Each argument goes to the tool as it is: there is no shell.
 * Returns `null` when the tool is absent or does not end. Tests give a function with recorded output.
 */
export type Run = (
  cmd: string,
  args: string[],
  opts?: { cwd?: string; timeout?: number },
) => { code: number; stdout: string } | null

const options = (opts: { cwd?: string; timeout?: number }) => ({
  cwd: opts.cwd,
  // Inherited GIT_DIR or GIT_INDEX_FILE (under a git hook) would point git at another repo.
  env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))),
  encoding: 'utf8' as const,
  timeout: opts.timeout ?? 300_000,
  maxBuffer: 512 * 1024 * 1024,
})

export const realRun: Run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { ...options(opts), stdio: ['ignore', 'pipe', 'ignore'] })
  return r.error || r.status === null ? null : { code: r.status, stdout: r.stdout }
}

/** As `Run`, but it does not wait: two tools can run at the same time. */
export type Start = (...call: Parameters<Run>) => Promise<ReturnType<Run>>

export const realStart: Start = (cmd, args, opts = {}) =>
  new Promise(done => {
    const child = execFile(cmd, args, options(opts), (error, stdout) => {
      const code = error ? error.code : 0
      done(typeof code === 'number' ? { code, stdout } : null)
    })
    child.stdin?.end()
  })

/** The command of a tool in the repo at `root`, or `undefined` when the tool is absent. */
export function findTool(spec: Spec, id: string, root: string, run: Run): string | undefined {
  const tool = spec.tools[id]
  for (const bin of tool?.bin ?? []) {
    if (bin.includes('/')) {
      if (existsSync(join(root, bin))) return join(root, bin)
    } else if (
      run(bin, tool!.check, { cwd: root, timeout: 20_000 })?.code === (tool!.checkCode ?? 0)
    )
      return bin
  }
  return undefined
}

/** The version that a tool prints, or `null` when it prints none. */
export function toolVersion(
  spec: Spec,
  id: string,
  bin: string,
  { cwd, run }: { cwd: string; run: Run },
): string | null {
  const { check, checkCode = 0 } = spec.tools[id]!
  const printed = run(bin, check, { cwd, timeout: 20_000 })
  const text = printed?.code === checkCode ? printed.stdout : ''
  return /\d+\.\d+[\w.+-]*/.exec(text)?.[0] ?? null
}

/**
 * The nearest folder, at or above `file`, that has its own copy of a tool, with the command.
 * An app in a subfolder of the repo has its own `node_modules`, with its linter and the plugins.
 */
export function toolHome(
  spec: Spec,
  id: string,
  root: string,
  file: string,
): { dir: string; bin: string } | undefined {
  const paths = (spec.tools[id]?.bin ?? []).filter(b => b.includes('/'))
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    const bin = paths.map(b => join(root, dir, b)).find(b => existsSync(b))
    if (bin) return { dir, bin }
    if (dir === '.') return undefined
  }
}

const PIP: [cmd: string, install: (pkg: string) => string][] = [
  ['pipx', pkg => `pipx install ${pkg}`],
  ['uv', pkg => `uv tool install ${pkg}`],
  // A virtual environment in the repo: `findTool` looks in `.venv/bin`. Never a global `pip install`.
  ['python3', pkg => `python3 -m venv .venv && .venv/bin/pip install ${pkg}`],
]

/**
 * The install command of a tool that fits this machine. For a Python tool: the first installer
 * that is present of pipx, uv and a virtual environment of python3, or a sentence when none is.
 */
export function installHint(tool: Tool, run: Run, root: string): string {
  if (!tool.pip) return tool.install
  const found = PIP.find(
    ([cmd]) => run(cmd, ['--version'], { cwd: root, timeout: 20_000 })?.code === 0,
  )
  return found
    ? found[1](tool.pip)
    : `no Python installer is present (pipx, uv or python3). Install pipx first, then: pipx install ${tool.pip}`
}
