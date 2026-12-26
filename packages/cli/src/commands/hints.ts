import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from '../core/args'
import type { Command } from '../core/command'
import { hints, hookOutput, type HintPlaces } from '../quality/hints'
import { realRun, type Run } from '../quality/run'

const USAGE = `skillsaw hints <file>…
skillsaw hints --hook

  <file>…   Print the structure hints for the lines of each file that changed since HEAD. Then
            print the review guides that match each file: the name, the level and the path of
            each guide, and its section headings with their severity.
  --hook    Read a Claude Code PostToolUse event from the standard input and print the hook answer.
            The answer names a review guide one time for each session.

The command gives advice only. The exit code is always 0, and an error prints nothing.`

/** The guides of the user and of the plugin, and the session files of the hook. */
const realPlaces = (): HintPlaces => ({
  home: homedir(),
  ...(process.env.CLAUDE_PLUGIN_ROOT ? { plugin: process.env.CLAUDE_PLUGIN_ROOT } : {}),
  state: join(tmpdir(), 'skillsaw-hints'),
})

/** The `hints` command with a given tool runner. Tests give recorded tool output and their own folders. */
export function hintsCommand(run: Run, places: () => HintPlaces = realPlaces): Command {
  return {
    name: 'hints',
    summary:
      'Advisory structure hints on the lines that you just changed, and the review guides of each file: hints <file>… | hints --hook (never blocks)',
    usage: USAGE,
    run(argv, io) {
      // Advice only: each failure gives no output, and the exit code is always 0.
      try {
        const args = parseArgs(argv, { booleans: ['hook'] })
        const out = args.flags.hook
          ? hookOutput(io.stdin?.() ?? '', io.cwd, run, places())
          : hints(io.cwd, args.positionals, run, places())
        if (out) io.out(out)
      } catch {
        return 0
      }
      return 0
    },
  }
}

export const command: Command = hintsCommand(realRun)
