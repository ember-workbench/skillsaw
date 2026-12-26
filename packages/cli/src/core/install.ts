import { cpSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { payloadDir } from './paths'

export { payloadDir }

function files(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  )
}

/** The files of one payload folder. In `skills`, only a folder with a `SKILL.md` is a skill. */
function payloadFiles(source: string, from: string): string[] {
  if (from !== 'skills' || !existsSync(source)) return files(source)
  return readdirSync(source)
    .filter(name => existsSync(join(source, name, 'SKILL.md')))
    .flatMap(name => files(join(source, name)))
}

const START = '<!-- skillsaw:start -->'
const END = '<!-- skillsaw:end -->'
const BLOCK = `${START}
## skillsaw skills

This repo uses the skillsaw skills. Each skill is a folder with a \`SKILL.md\` file.

- Skills: \`.agents/skills/<name>/SKILL.md\`. Read the file of a skill before you do its task.
- Rules: \`.agents/rules/*.md\`. Obey each rule in all work.
- Procedures: \`.agents/procedures/*.md\`. Read one only when a skill names it.
- Each skill starts with an interview. Ask only the questions that the repo does not answer.
- After an install, do the \`.agents/skills/configure/SKILL.md\` skill one time: it sets the
  livery, the folders and the issue tracker of the repo.
${END}`

/** Each copy that an install makes: payload folder, then target folder in the host repo. */
const TARGETS: [string, string][] = [
  ['skills', '.claude/skills'],
  ['rules', '.claude/rules'],
  ['procedures', '.claude/procedures'],
  ['agents', '.claude/agents'],
  ['skills', '.agents/skills'],
  ['rules', '.agents/rules'],
  ['procedures', '.agents/procedures'],
]

/** The procedures that an install before 0.26 put in the rules folders, which load in each session. */
const MOVED = [
  'skillsaw-interviews.md',
  'skillsaw-tests.md',
  'cross-lab-review.md',
  'changed-behaviour.md',
]

/** The old copies of the moved procedures in a repo. The `install` command removes them. */
export function movedRules(repo: string): string[] {
  return ['.claude/rules', '.agents/rules']
    .flatMap(dir => MOVED.map(name => join(repo, dir, name)))
    .filter(path => existsSync(path))
}

/** The text of `AGENTS.md` with the skillsaw block, which replaces an older block. */
function withBlock(old: string): string {
  const at = old.indexOf(START)
  const end = old.indexOf(END)
  return at !== -1 && end > at
    ? old.slice(0, at) + BLOCK + old.slice(end + END.length)
    : (old ? old.replace(/\n*$/, '\n\n') : '') + BLOCK + '\n'
}

/** The folders of the host repo that hold the copies. */
export const TARGET_DIRS: string[] = TARGETS.map(([, to]) => to)

export interface Copy {
  file: string
  target: string
}

/** The files of the payload folders, each folder one time. */
export function allPayloadFiles(): string[] {
  return [...new Set(TARGETS.map(([from]) => from))].flatMap(from =>
    payloadFiles(join(payloadDir(), from), from),
  )
}

/** Each file of the payload, or each one in `only`, with the path of its copy in the host repo. */
export function copies(repo: string, only?: ReadonlySet<string>): Copy[] {
  const payload = payloadDir()
  return TARGETS.flatMap(([from, to]) => {
    const source = join(payload, from)
    return payloadFiles(source, from)
      .filter(file => !only || only.has(file))
      .map(file => ({ file, target: join(repo, to, relative(source, file)) }))
  })
}

/** Writes each copy, and replaces an older one. */
export function writeCopies(files: Copy[]): void {
  for (const { file, target } of files) cpSync(file, target)
}

/** Writes the skillsaw block into AGENTS.md. */
function writeAgents(path: string): void {
  writeFileSync(path, withBlock(existsSync(path) ? readFileSync(path, 'utf8') : ''))
}

/**
 * Copies the skills, rules and procedures into a repo, and replaces older copies.
 * Claude Code reads `.claude/`. Other agents read `.agents/` through a block in `AGENTS.md`.
 * Returns the paths that it writes.
 */
export function install(
  repo: string,
  { dryRun = false, keepAgents = false }: { dryRun?: boolean; keepAgents?: boolean } = {},
): string[] {
  const files = copies(repo)
  if (!dryRun) writeCopies(files)
  const written = files.map(f => f.target)
  // A local install keeps the AGENTS.md of the team as it is.
  if (keepAgents) return written
  const agents = join(repo, 'AGENTS.md')
  if (!dryRun) writeAgents(agents)
  return [...written, agents]
}
