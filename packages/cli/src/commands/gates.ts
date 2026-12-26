import { parseArgs } from '../core/args'
import { UsageError, type Command } from '../core/command'
import { loadConfig } from '../core/config'
import { runGates, type GateResult } from '../gates/gates'

const USAGE = `skillsaw gates run [--cmd "<command>"]… [--force] [--json]

Runs the gate commands of the repo (the tests, the types, the build), and prints the end of the
output of each one. A gate that passed on the same code does not run again: the command prints the
result of that run. The same code is the same git tree, with the changes that are not committed and
the new files. So a commit alone does not change it.

  --cmd     A gate command. Give it again for each gate. Default: "polish.gates" of
            .skillsaw/config.json. The command runs in a shell, in the repo root.
  --force   Run each gate. Use it when something that git does not track changed: an ignored file,
            an installed package, a service or a variable of the environment.
  --json    Print the results as JSON.

A gate always runs when it failed before, when its pass is more than one day old, when the test
report that it wrote ("tests.report") changed, or when git cannot give the tree. The results and the
full logs are in the git folder.

Exit code 1 when a gate failed.`

interface Options {
  force: boolean
  json: boolean
  report?: string
}

type Config = Record<string, Record<string, unknown> | undefined>

/** The value of each `--cmd`, and the other arguments. */
function splitCommands(argv: string[]): { given: string[]; rest: string[] } {
  const isValue = (i: number) => argv[i - 1] === '--cmd'
  return {
    given: argv.filter((_, i) => isValue(i)),
    rest: argv.filter((a, i) => a !== '--cmd' && !isValue(i)),
  }
}

const isCommand = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

function configGates(value: unknown): string[] {
  if (value === undefined) return []
  if (Array.isArray(value) && value.every(isCommand)) return value
  throw new UsageError('.skillsaw/config.json: "polish.gates" must be a list of commands')
}

/** The commands of `--cmd`, else of the config. */
function gateCommands(argv: string[], given: string[], config: Config): string[] {
  const asked = argv.filter(a => a === '--cmd').length
  if (given.length < asked || !given.every(isCommand))
    throw new UsageError('--cmd needs a command: --cmd "pnpm test"')
  const commands = asked ? given : configGates(config.polish?.gates)
  if (commands.length) return commands
  throw new UsageError(
    'no gate: give --cmd "<command>", or "polish": { "gates": ["<command>"] } in .skillsaw/config.json',
  )
}

function readOptions(rest: string[], config: Config): Options {
  const { flags } = parseArgs(rest, { booleans: ['force', 'json'] })
  const report = config.tests?.report
  return {
    force: flags.force === true,
    json: flags.json === true,
    ...(typeof report === 'string' ? { report } : {}),
  }
}

function headline(r: GateResult): string {
  if (r.reused) return `${r.command}: passed before on the same code, not run again`
  return r.status === 'passed'
    ? `${r.command}: passed in ${r.seconds} s`
    : `${r.command}: failed with exit code ${r.code} after ${r.seconds} s`
}

const lines = (r: GateResult): string[] => [
  headline(r),
  ...r.tail
    .split('\n')
    .filter(l => l.trim())
    .map(l => `  ${l}`),
  ...(r.status === 'failed' ? [`  Full output: ${r.log}`] : []),
]

export const command: Command = {
  name: 'gates',
  usage: USAGE,
  summary:
    'Run the gate commands of the repo, each one time for the same code: gates run [--cmd "<command>"] [--force]',
  run(argv, io) {
    const [action, ...rest] = argv
    if (action !== 'run') throw new UsageError('use gates run')
    const config = loadConfig(io.cwd).raw as Config
    const { given, rest: others } = splitCommands(rest)
    const { json, ...o } = readOptions(others, config)
    const results = runGates(io.cwd, gateCommands(rest, given, config), o)
    if (json) io.out(JSON.stringify(results, null, 2))
    else results.flatMap(lines).forEach(l => io.out(l))
    return results.some(r => r.status === 'failed') ? 1 : 0
  },
}
