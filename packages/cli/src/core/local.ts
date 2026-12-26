import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { UsageError } from './command'
import { CONFIG_PATH, loadConfig, saveConfig } from './config'
import { payloadDir } from './paths'

// A local install: the files of skillsaw stay on this machine. The paths go into
// `.git/info/exclude`, which git reads but never shares, so the team sees no change.

const START = '# skillsaw:local start'
const END = '# skillsaw:local end'

function gitPath(repo: string, args: string[]): string | undefined {
  try {
    return execFileSync('git', ['-C', repo, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return undefined
  }
}

/** The exclude file of the repo. A worktree shares it with its main checkout. */
function excludeFile(repo: string): string {
  const path = gitPath(repo, ['rev-parse', '--git-path', 'info/exclude'])
  if (!path)
    throw new UsageError(`${repo} is not a git repo: a local install needs git to hide its files`)
  return isAbsolute(path) ? path : join(repo, path)
}

/** Throws a usage error when the folder is not in a git repo. */
export function assertGitRepo(repo: string): void {
  excludeFile(repo)
}

/** True when git tracks the file. A tracked file is never hidden, and never changed. */
export function isTracked(repo: string, path: string): boolean {
  return gitPath(repo, ['ls-files', '--error-unmatch', '--', path]) !== undefined
}

/** True when `.skillsaw/config.json` has `"local": true`. */
export function isLocal(repo: string): boolean {
  return loadConfig(repo).raw.local === true
}

const namesIn = (dir: string) => (existsSync(dir) ? readdirSync(dir) : [])

/** The paths of the copied skills, rules, procedures and agents that are in the repo now. */
function copiedPaths(repo: string): string[] {
  const payload = payloadDir()
  /** The names of a payload folder that have a copy in `to`: the file `<name><file>`. */
  const copied = (from: string, to: string, file = '') =>
    namesIn(join(payload, from)).filter(name => existsSync(join(repo, to, name, file)))
  return [
    ...['.claude', '.agents'].flatMap(to => [
      ...copied('skills', `${to}/skills`, 'SKILL.md').map(name => `${to}/skills/${name}/`),
      ...['rules', 'procedures'].flatMap(dir =>
        copied(dir, `${to}/${dir}`).map(name => `${to}/${dir}/${name}`),
      ),
    ]),
    ...copied('agents', '.claude/agents').map(name => `.claude/agents/${name}`),
  ]
}

/** Each path that skillsaw writes in a repo, relative to the root. A folder ends with `/`. */
export function localPaths(repo: string): string[] {
  const config = loadConfig(repo)
  const paths = [
    `${dirname(CONFIG_PATH)}/`,
    ...copiedPaths(repo),
    ...Object.values(config.docs).map(dir => `${dir}/`),
    `${config.tree}/index.html`,
    `${config.tree}/tree.json`,
  ]
  if (config.livery.logo) paths.push(config.livery.logo)
  if (config.design.chrome) paths.push(config.design.chrome)
  if (existsSync(join(repo, 'AGENTS.md')) && !isTracked(repo, 'AGENTS.md')) paths.push('AGENTS.md')
  return [...new Set(paths)]
}

/** The exclude text with the skillsaw block, which replaces an older block. `lines` empty: none. */
function withBlock(old: string, lines: string[]): string {
  const at = old.indexOf(START)
  const end = old.indexOf(END)
  const rest =
    at !== -1 && end > at ? old.slice(0, at) + old.slice(end + END.length).replace(/^\n/, '') : old
  if (!lines.length) return rest
  const block = [START, '# Written by skillsaw (`skillsaw local --off` removes it).', ...lines, END]
  return (rest ? rest.replace(/\n*$/, '\n') : '') + block.join('\n') + '\n'
}

function writeBlock(repo: string, lines: string[]): string {
  const file = excludeFile(repo)
  const old = existsSync(file) ? readFileSync(file, 'utf8') : ''
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, withBlock(old, lines))
  return file
}

/** Writes the exclude block again from the config. Does nothing in a repo that is not local. */
export function refreshLocal(repo: string): void {
  if (isLocal(repo))
    writeBlock(
      repo,
      localPaths(repo).map(p => `/${p}`),
    )
}

/** Marks the repo local and hides each skillsaw path from git. Returns the exclude file. */
export function makeLocal(repo: string): string {
  excludeFile(repo)
  saveConfig(repo, { local: true })
  return writeBlock(
    repo,
    localPaths(repo).map(p => `/${p}`),
  )
}

/** Removes the mark and the exclude block. The files stay. */
export function unmakeLocal(repo: string): string {
  const file = writeBlock(repo, [])
  if (existsSync(join(repo, CONFIG_PATH))) saveConfig(repo, { local: false })
  return file
}
