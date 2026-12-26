import { resolve } from 'node:path'
import { flag, parseArgs } from '../core/args'
import type { Command, IO } from '../core/command'
import { refreshLocal } from '../core/local'
import { VENDOR_PATH } from '../vendor/record'
import { applyVendor, planVendor, type VendorPlan } from '../vendor/vendor'

const USAGE = `skillsaw vendor [<skill>...] [--repo DIR] [--dry-run]

  Copy only the named skills into .claude/skills and .agents/skills, with the rules, the
  procedures and the agents that they need. \`skillsaw install\` copies all of them.

  <skill>...   The skills to add to the set of the repo. ${VENDOR_PATH} records the set, the
               version of the CLI and the hash of each file. Each run updates the full set, so all
               the files are of one version. With no name, the run only updates.
  --repo DIR   The repo to copy into. Default: the repo of the current folder.
  --dry-run    Print the paths and write nothing.

  A run replaces a vendored file that you changed, as an install does, and prints its path. Use
  --dry-run to see these paths first. To remove a skill, remove its name from "skills" in
  ${VENDOR_PATH} and run the command with no name. A file that you changed then stays.
  AGENTS.md does not change.`

/** Prints what the run does with each file that is not a plain copy. */
function report(io: IO, plan: VendorPlan, dryRun: boolean): void {
  const [replaced, removed] = dryRun ? ['Would replace', 'Would remove'] : ['Replaced', 'Removed']
  for (const path of plan.changed)
    io.out(`${replaced} ${path}: you changed it after the last vendor run.`)
  for (const path of plan.unknown)
    io.out(`${replaced} ${path}: it was different, and ${VENDOR_PATH} did not have it.`)
  for (const path of plan.remove) io.out(`${removed} ${path}`)
  for (const path of plan.keep)
    io.out(`Kept ${path}: you changed it. The set does not need it now, so you can remove it.`)
  for (const [reader, skill] of plan.missing)
    io.out(
      `${reader} reads a file of the skill ${skill}, which is not in the set. To add it: skillsaw vendor ${skill}`,
    )
}

/** The last line: the number of files, the skills and the version. */
function summary({ record, from, copies }: VendorPlan, dryRun: boolean): string {
  const version =
    from && from !== record.version ? `${from} to ${record.version}` : `version ${record.version}`
  return `${dryRun ? 'Would write' : 'Wrote'} ${copies.length} files for ${record.skills.join(', ')} (${version}).`
}

export const command: Command = {
  name: 'vendor',
  usage: USAGE,
  summary:
    'Copy only the named skills, with the rules, procedures and agents that they need. No name: update the set. Options: --repo DIR, --dry-run',
  run(argv, io) {
    const args = parseArgs(argv, { booleans: ['dry-run'] })
    const repo = resolve(io.cwd, flag(args, 'repo') ?? '.')
    const dryRun = args.flags['dry-run'] === true
    const plan = planVendor(repo, args.positionals)
    if (!dryRun) {
      applyVendor(repo, plan)
      refreshLocal(repo)
    }
    for (const { target } of plan.copies) io.out(target)
    report(io, plan, dryRun)
    io.out(summary(plan, dryRun))
    return 0
  },
}
