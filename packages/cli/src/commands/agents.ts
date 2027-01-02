import { agentSettings, ROLES } from '../build/settings'
import { flag, parseArgs, type Args } from '../core/args'
import { UsageError, type Command } from '../core/command'
import { loadConfig, saveConfig } from '../core/config'
import { refreshLocal } from '../core/local'

const USAGE = `skillsaw agents <action>

  show                       Print the settings of the agents that the skills start, as JSON.
  set [--parallel N] [--build MODEL] [--review MODEL] [--verify MODEL]
                             Write the settings into .skillsaw/config.json. One flag or more is
                             necessary. "session" removes the model of a role.

  --parallel N               The largest number of tickets that build at one time, from 1 to 8.
                             Default: 3. With 1, the tickets build one at a time.
  --build, --review, --verify MODEL
                             The model of the agents that write code, that review it and that check
                             the claims of a review. MODEL is a name that your agent knows, for
                             example sonnet. Default: the model of the session. polish.reviewer
                             selects a reviewer of a different AI lab, and it wins over --review.`

const SESSION = 'session'

/** The number of `--parallel`. `agentSettings` checks its range. */
function parallel(args: Args): { parallel?: number } {
  const value = flag(args, 'parallel')
  if (value === undefined) return {}
  if (!/^\d+$/.test(value)) throw new UsageError('--parallel must be a number from 1 to 8')
  return { parallel: Number(value) }
}

/** Writes the flags of `agents set` into the config. A bad value writes nothing. */
function set(args: Args, root: string): void {
  const { raw } = loadConfig(root)
  const given = ROLES.filter(r => flag(args, r) !== undefined)
  const limit = parallel(args)
  if (!given.length && limit.parallel === undefined)
    throw new UsageError('agents set needs one flag or more, for example --parallel 3')
  agentSettings(raw)
  const named = given.filter(r => flag(args, r) !== SESSION)
  agentSettings({ build: limit, models: Object.fromEntries(named.map(r => [r, flag(args, r)])) })
  // JSON has no undefined, so the key of a role with no model goes.
  const models = given.map(r => [r, flag(args, r) === SESSION ? undefined : flag(args, r)])
  saveConfig(root, {
    ...(limit.parallel === undefined ? {} : { build: limit }),
    ...(given.length ? { models: Object.fromEntries(models) } : {}),
  })
  refreshLocal(root)
}

export const command: Command = {
  name: 'agents',
  usage: USAGE,
  summary:
    'Show or set the builds at one time and the model of each role: agents show | agents set --parallel N …',
  run(argv, io) {
    const args = parseArgs(argv)
    const action = args.positionals[0]
    if (action !== 'show' && action !== 'set')
      throw new UsageError('use `agents show` or `agents set`')
    if (action === 'set') set(args, io.cwd)
    io.out(JSON.stringify(agentSettings(loadConfig(io.cwd).raw), null, 2))
    return 0
  },
}
