import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { hookReason } from '../prose/hook'
import { formatProblem, lintText } from '../prose/prose'

const USAGE = `skillsaw prose <action>

  check <file>…  Print the text that is not ASD-STE100 in each file: Markdown, plain text or HTML.
                 Use - for the standard input. Exit code 1: a file has a problem.
  hook           Read a Claude Code PreToolUse event from the standard input. When the tool writes
                 to an issue tracker or a document tool and its text has a problem, print the
                 problems and exit with code 2, so that the agent writes the text again. A Bash
                 call writes when it runs gh pr or gh issue with a title, a body or a body file.

The rules: STE-CONTRAST, STE-DASH, STE-WORD, STE-FILLER, STE-PHRASAL, STE-QUESTION and STE-LENGTH.
rules/simplified-technical-english.md gives each one. Code, quotes and front matter are not in scope.
A repo turns the hook off with "prose": { "hook": false } in .skillsaw/config.json.`

function check(files: string[], io: IO): number {
  if (!files.length) throw new UsageError('prose check needs a file, or - for the standard input')
  const failed = files.map(file => {
    if (file === '-')
      return printCheck(io, 'stdin', lintText(io.stdin?.() ?? '').map(formatProblem))
    const path = resolve(io.cwd, file)
    if (!existsSync(path)) throw new UsageError(`${file} does not exist`)
    return printCheck(io, file, lintText(readFileSync(path, 'utf8'), path).map(formatProblem))
  })
  return failed.some(Boolean) ? 1 : 0
}

/** A hook must not stop the agent because of its own error: a bad event lets the call go on. */
function hook(io: IO): number {
  let reason: string | null
  try {
    reason = hookReason(io.stdin?.() ?? '', io.cwd)
  } catch {
    return 0
  }
  if (!reason) return 0
  io.err(reason)
  return 2
}

export const command: Command = {
  name: 'prose',
  usage: USAGE,
  summary:
    'Find text that is not ASD-STE100: prose check <file>… | prose check - | prose hook (a PreToolUse hook that stops the write)',
  run(argv, io) {
    const [action, ...rest] = parseArgs(argv).positionals
    if (action === 'check') return check(rest, io)
    if (action === 'hook') return hook(io)
    throw new UsageError('use prose check <file>… or prose hook')
  },
}
