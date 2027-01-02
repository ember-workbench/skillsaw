import { joinWave } from '../build/join'
import { parseArgs, required } from '../core/args'
import { UsageError, type Command } from '../core/command'
import { realExec, type Exec } from '../polish/exec'

const USAGE = `skillsaw build <action>

  join --top <branch> <branch>... [--json]
                       Print the git commands that put the branches of a wave on one stack, in the
                       order of the arguments. All the branches start from --top. The first one
                       stays there, and each later one goes on the one before it. It changes
                       nothing: run each "Join:" line, then run this command again. When no line
                       is left, it prints the top of the stack and one "Clean:" line for each
                       worktree of the wave. \`next --json\` gives the tickets of a wave.

  --top <branch>       The branch or the commit that the wave started from.
  --json               Print the data as JSON: joined, commands, clean and top.`

/** The `build` command with a given runner of git. Tests give a fake. */
export function buildCommand(exec: Exec): Command {
  return {
    name: 'build',
    usage: USAGE,
    summary: 'The git commands that join the branches of a wave: build join --top <branch> …',
    run(argv, io) {
      const args = parseArgs(argv, { booleans: ['json'] })
      const [action, ...branches] = args.positionals
      if (action !== 'join') throw new UsageError('use `build join --top <branch> <branch>…`')
      const top = required(args, 'top')
      if (!branches.length)
        throw new UsageError('give the branches of the wave, in the ticket order')
      const join = joinWave(exec, io.cwd, top, branches)
      if (args.flags.json) {
        io.out(JSON.stringify(join, null, 2))
        return 0
      }
      for (const c of join.commands) io.out(`Join: ${c}`)
      if (join.joined) io.out(`Joined. The top is ${join.top}.`)
      for (const c of join.clean) io.out(`Clean: ${c}`)
      return 0
    },
  }
}

export const command: Command = buildCommand(realExec)
