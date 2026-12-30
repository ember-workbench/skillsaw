import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from '../core/args'
import type { Command } from '../core/command'
import { hints, hookOutput, type HintPlaces } from '../quality/hints'
import { realRun, realStart, type Run } from '../quality/run'
import { pluginHome } from '../review-guide/match'

const USAGE = `skillsaw hints <file>…
skillsaw hints --hook

  <file>…   Print the structure hints and the lint errors of the repo, for the lines of each file
            that changed since HEAD. Then print the review guides that match each file: the name,
            the level and the path of each guide, and its section headings with their severity.
  --hook    Read a Claude Code PostToolUse event from the standard input and print the hook answer.
            The answer names a review guide one time for each session. When many agents edit at
            the same time, the hook waits for its turn to lint. After 6 seconds it does not lint.

The command gives advice only. The exit code is always 0, and an error prints nothing.`

/** The guides of the user and of the plugin, and the session files of the hook. */
const realPlaces = (): HintPlaces => ({
  home: homedir(),
  plugin: pluginHome(process.env),
  state: join(tmpdir(), 'skillsaw-hints'),
  start: realStart,
})

/** The `hints` command with a given tool runner. Tests give recorded tool output and their own folders. */
export function hintsCommand(run: Run, places: () => HintPlaces = realPlaces): Command {
  return {
    name: 'hints',
    summary:
      'Structure hints and lint errors on the lines that you just changed, and the review guides of each file: hints <file>… | hints --hook (never blocks)',
    usage: USAGE,
    async run(argv, io) {
      // Advice only: each failure gives no output, and the exit code is always 0.
      try {
        const args = parseArgs(argv, { booleans: ['hook'] })
        const out = args.flags.hook
          ? await hookOutput(io.stdin?.() ?? '', io.cwd, run, places())
          : await hints(io.cwd, args.positionals, run, places())
        if (out) io.out(out)
      } catch {
        return 0
      }
      return 0
    },
  }
}

export const command: Command = hintsCommand(realRun)
