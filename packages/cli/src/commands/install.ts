import { rmSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { flag, parseArgs } from '../core/args'
import type { Command, IO } from '../core/command'
import { install, movedRules } from '../core/install'
import { assertGitRepo, isLocal, isTracked, makeLocal, refreshLocal } from '../core/local'

const USAGE = `skillsaw install [--repo DIR] [--local] [--dry-run]

  Copy the skills, the rules and the procedures into .claude/ and .agents/, and the agents into
  .claude/agents. Write the skillsaw block into AGENTS.md. Remove the procedures that an older
  version put in the rules folders.

  --repo DIR   The repo to install into. Default: the repo of the current folder.
  --local      Install for you only. Mark the repo local in .skillsaw/config.json, and write
               each skillsaw path into .git/info/exclude, so git does not show them to
               your team. An AGENTS.md that git tracks stays as it is. Later, each
               \`docs set\` and \`livery set\` keeps the list current. \`skillsaw local --off\` undoes it.
  --dry-run    Print the paths and write nothing.`

interface Options {
  repo: string
  dryRun: boolean
  /** Install for one person: git must not show the files. */
  local: boolean
  /** The AGENTS.md of the repo stays as it is. */
  keepAgents: boolean
}

function options(argv: string[], cwd: string): Options {
  const args = parseArgs(argv, { booleans: ['dry-run', 'local'] })
  const repo = resolve(cwd, flag(args, 'repo') ?? '.')
  const local = args.flags.local === true
  // Fail before the copy when a local install cannot hide its files.
  if (local) assertGitRepo(repo)
  const keepAgents = local && isTracked(repo, 'AGENTS.md')
  return { repo, dryRun: args.flags['dry-run'] === true, local, keepAgents }
}

/** The old copies of the procedures in the rules folders: the ones to keep, and the ones to remove. */
function oldRules({ repo, local }: Options): { kept: string[]; old: string[] } {
  // In a local repo, git must show no change: a copy that the team tracks stays.
  const hidden = local || isLocal(repo)
  const moved = movedRules(repo)
  const kept = moved.filter(path => hidden && isTracked(repo, relative(repo, path)))
  return { kept, old: moved.filter(path => !kept.includes(path)) }
}

function removeRule(io: IO, path: string, dryRun: boolean): void {
  // `force`: the two rules folders can be one folder, through a symlink.
  if (!dryRun) rmSync(path, { force: true })
  io.out(`${dryRun ? 'Would remove' : 'Removed'} ${path}`)
}

/** Marks the repo local, and tells where git keeps the list of the hidden files. */
function hide(io: IO, o: Options): void {
  io.out(`Local install: git does not show these files. The list is in ${makeLocal(o.repo)}.`)
  if (o.keepAgents)
    io.out(
      'AGENTS.md: git tracks it, so it stays as it is. Claude Code reads .claude/skills; tell another agent to read .agents/skills.',
    )
}

export const command: Command = {
  name: 'install',
  usage: USAGE,
  summary:
    'Copy the skills, rules and procedures into this repo (.claude/ and .agents/). Options: --repo DIR, --local, --dry-run',
  run(argv, io) {
    const o = options(argv, io.cwd)
    const { repo, dryRun, keepAgents } = o
    const { kept, old } = oldRules(o)
    const written = install(repo, { dryRun, keepAgents })
    for (const path of written) io.out(path)
    for (const path of old) removeRule(io, path, dryRun)
    for (const path of kept)
      io.out(`Kept ${path}: git tracks it. It is not in use now, and it loads in each session.`)
    io.out(`${dryRun ? 'Would write' : 'Wrote'} ${written.length} files.`)
    if (dryRun) return 0
    refreshLocal(repo)
    if (o.local) hide(io, o)
    // An install runs with no prompt, because an agent can run it. The skill asks the questions.
    io.out(
      'Next: tell your agent to do the configure skill. It sets the livery, the folders and the issue tracker.',
    )
    return 0
  },
}
