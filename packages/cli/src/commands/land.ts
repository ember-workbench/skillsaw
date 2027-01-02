import { parseArgs } from '../core/args'
import { UsageError, type Command } from '../core/command'
import { loadConfig } from '../core/config'
import { landStart, landStatus, landVerdict } from '../land/land'
import { realExec, type Exec } from '../polish/exec'

const USAGE = `skillsaw land <action>

  start [--pr NUMBER | --branch NAME] [--top NAME] [--method squash|merge|rebase]
        [--no-checks] [--restart] [--repo OWNER/NAME]
                       Open the landing of a stack, or of one pull request. Run it before the first
                       merge: it keeps where the own commits of each branch start. The branches
                       must be on the remote, each one on the head of the one below it. The run is
                       one file in the git folder, so it is never in a commit.
  status [--json] [--repo OWNER/NAME]
                       Print the state of each pull request, bottom up, and the next action with its
                       "Run:" commands: merge, move (put the lowest branch on the trunk), verify,
                       wait, stop or done. Run \`git fetch origin\` first. It changes nothing.
  verdict --record FILE
                       Keep the verdict of a verifier. FILE is JSON: pr, head (the full SHA), result
                       (pass or fail), by, independent, checks ([{command, result}]), and
                       optionally acceptedBy and notes (land/reference/verify.md).

  --method             How a pull request merges. Default: land.method of the config, else squash.
  --no-checks          The repo has no CI: a head with no check can merge.
  --restart            Replace a landing that is open. Its verdicts go. A landing that is done needs no flag.

  A pull request is ready with no failed check and no open check, no request for changes, and a pass
  verdict for its change. The verdict stays after a rebase that does not change the diff. A verdict of
  the author of the code needs "acceptedBy". The merge command names the head, so GitHub refuses a
  later one. This command never merges and never pushes.`

/** The `land` command with a given runner of git and gh. Tests give a fake. */
export function landCommand(exec: Exec): Command {
  return {
    name: 'land',
    usage: USAGE,
    summary:
      'Land a stack of pull requests from the bottom up: land start | land status | land verdict --record FILE',
    run(argv, io) {
      const args = parseArgs(argv, { booleans: ['json', 'no-checks', 'restart'] })
      const action = args.positionals[0]
      if (action === 'start') return landStart(exec, args, io, loadConfig(io.cwd).raw)
      if (action === 'status') return landStatus(exec, args, io)
      if (action === 'verdict') return landVerdict(exec, args, io)
      throw new UsageError('use `land start`, `land status` or `land verdict`')
    },
  }
}

export const command: Command = landCommand(realExec)
