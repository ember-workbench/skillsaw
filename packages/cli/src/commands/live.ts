import { parseArgs } from '../core/args'
import { UsageError, type Command } from '../core/command'
import { CONFIG_PATH, loadConfig } from '../core/config'
import { liveSettings } from '../live/settings'
import { STEPS } from '../live/steps'
import { formatLive, isClean, verifyLive } from '../live/verify'

const USAGE = `skillsaw live verify [<feature file>…] [--json]

Runs the scenarios of a command line program against the real program, and checks the result (the
exit code, the output) and the effect (the files that changed). It builds the product first
("live.build"). Each scenario runs on this machine, in its own empty folder with its own empty home
folder. The program gets no variable of yours, except the names in "live.env".

  <feature file>   Run only these files. Default: each .feature file in the folder "live.features"
                   of .skillsaw/config.json (default: live).
  --json           Print the result as JSON.

The check warns, and the exit code is 0. With "live": { "block": true } in the config, the exit code
is 1 when a scenario fails, when no scenario is there or when the build fails.

The steps of a scenario. A repo cannot add one. A path can have "*", and "~/" is the home folder:

${STEPS.map(s => `  ${s.kind.padEnd(7)} ${s.form}`).join('\n')}

"contains" also takes its text from below the step, as \`contains:\`. The text goes between two lines
with """. The files of \`only these files changed:\` are the rows of a table. No shell runs a command.
A scenario needs a run, a result and an effect. A scenario with the tag @planned does not run.`

export const command: Command = {
  name: 'live',
  usage: USAGE,
  summary:
    'Run the scenarios of a command line program against the real program, and check its result and its files: live verify',
  run(argv, io) {
    const { positionals, flags } = parseArgs(argv, { booleans: ['json'] })
    const [action, ...files] = positionals
    if (action !== 'verify') throw new UsageError('use live verify')
    const settings = liveSettings(loadConfig(io.cwd).raw)
    const result = verifyLive(io.cwd, settings, files)
    if (flags.json) io.out(JSON.stringify({ ...result, block: settings.block }, null, 2))
    else formatLive(result).forEach(l => io.out(l))
    if (isClean(result)) return 0
    if (settings.block) return 1
    if (!flags.json)
      io.out(
        `warning: this check does not block. To make it block, put "live": { "block": true } in ${CONFIG_PATH}`,
      )
    return 0
  },
}
