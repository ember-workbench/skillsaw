import { parseArgs } from '../core/args'
import { UsageError, type Command } from '../core/command'
import { realRun } from '../quality/run'
import { gateAnswer, ruleMatches, skillFile, skillRules } from '../skills/gate'

const USAGE = `skillsaw skills <action>

  show   Print each rule of skills.require, with the number of files of the repo that it matches
         now. Exit code 1: the repo has no rule.
  hook   Read a Claude Code event from the standard input. Record each skill that an agent opens,
         and stop the write of a new file until the agent opens the skill that the file needs.
         The exit code is always 0: the answer is JSON.

The rules are in .skillsaw/config.json:
  "skills": { "require": [
    { "skill": "build-component", "files": ["src/components/**/*.tsx"], "ignore": ["**/*.test.tsx"] }
  ] }
A glob has **, * and ?. It has no brace list: write one glob for each file type.
The Claude Code plugin runs the hook. A file that a shell command makes does not go through it.`

export const command: Command = {
  name: 'skills',
  usage: USAGE,
  summary:
    'The skills that a repo requires for its new files: skills show | skills hook (the Claude Code hooks of the skill gate)',
  run(argv, io) {
    const action = parseArgs(argv).positionals[0]
    if (action === 'hook') {
      const answer = gateAnswer(io.stdin?.() ?? '')
      if (answer) io.out(answer)
      return 0
    }
    if (action !== 'show') throw new UsageError('use skills show or skills hook')
    const rules = skillRules(io.cwd)
    const files =
      realRun('git', ['-C', io.cwd, 'ls-files', '-z'])?.stdout.split('\0').filter(Boolean) ?? []
    for (const rule of rules) {
      const n = files.filter(f => ruleMatches(rule, f)).length
      io.out(`${rule.skill}: ${rule.files.join(', ')} (${n} ${n === 1 ? 'file' : 'files'})`)
      if (!n) io.out('  No file of the repo matches. Make sure that the globs are correct.')
      if (!skillFile(io.cwd, rule.skill))
        io.out(
          '  This skill is not in the skills folder of the repo or of the user. Make sure that the name is correct, and that a plugin has it.',
        )
    }
    if (!rules.length) io.out('no rule: skills.require is empty')
    return rules.length ? 0 : 1
  },
}
