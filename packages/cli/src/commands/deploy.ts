import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { loadConfig, saveConfig } from '../core/config'
import { UsageError, type Command, type IO } from '../core/command'
import { starterDeploy } from '../deploy/init'
import { readDeploy } from '../deploy/plan'
import {
  runDeploy,
  type Action,
  type Answer,
  type DeployDeps,
  type DeployOptions,
} from '../deploy/run'
import { RUNGS, isRung } from '../ladder/ladder'
import { eachArg } from './shared'

const USAGE = `skillsaw deploy <action>

The rollout of one deploy target, from the "deploy" key of .skillsaw/config.json: the deploy
checklist, the deploy steps, the release checklist, then the record of the deploy.

  show [<target>]       With no target: list the targets, and the files changed since the last
                        deploy of each. With a target: print the plan, and why an item does not
                        apply. It runs only the commands of "since" and "when.run".
  check <target>        Run the deploy checklist only. CI runs this with --ci before a deploy.
  run <target>          Run the deploy checklist, then the steps after a prompt or --yes, then the
                        release checklist and the record.
  release <target>      Run the release checklist, then the record, for example 1 hour after the
                        deploy.
  init                  Write a starter "deploy" key into .skillsaw/config.json. It keeps the other
                        keys, and it does not write over a "deploy" key.

  --rung <rung>         ${RUNGS.join(', ')} or auto. Default: feature, so each item applies. auto
                        takes the highest rung label of the pull requests since the last deploy.
  --answer <id>=done|no|na
                        The answer to an ask item, with no prompt. Give one for each item.
  --accept <id> --reason <text>
                        Accept a blocking item that is not done. Only the owner of "deploy.owner"
                        (a GitHub login) can accept: in CI $GITHUB_ACTOR, else the gh login.
  --ci                  Skip the local items. An ask item with no answer is not done.
  --yes                 Run the steps with no prompt.
  --dry-run             Run the deploy checklist, then print the steps and run none.
  --json                Print the report as JSON.

Exit codes: 0 done (or no change for the target), 1 a checklist is not ready or not done,
2 a step or the record failed, 3 a usage error.`

const ACTIONS: readonly string[] = ['show', 'check', 'run', 'release']
const BOOLEANS = new Map<string, 'ci' | 'yes' | 'json' | 'dryRun'>([
  ['--ci', 'ci'],
  ['--yes', 'yes'],
  ['--json', 'json'],
  ['--dry-run', 'dryRun'],
])

/** The options that the arguments gave until now, and the item of the last `--accept`. */
interface Draft {
  opts: DeployOptions
  accepted?: string
}

function readRung({ opts }: Draft, rung: string): void {
  if (rung !== 'auto' && !isRung(rung))
    throw new UsageError(`--rung must be auto or one of ${RUNGS.join(', ')}`)
  opts.rung = rung
}

function readAnswer({ opts }: Draft, value: string): void {
  const m = /^([\w.-]+)=(done|no|na)$/.exec(value)
  if (!m) throw new UsageError(`--answer must be <id>=done, <id>=no or <id>=na, not ${value}`)
  opts.answers[m[1]!] = m[2] as Answer
}

function readAccept(d: Draft, id: string): void {
  d.accepted = id
  d.opts.accept[id] = ''
}

function readReason({ opts, accepted }: Draft, next: () => string): void {
  if (!accepted) throw new UsageError('--reason comes after --accept <id>')
  opts.accept[accepted] = next()
}

/** How each flag with a value goes into the options. */
const VALUES = new Map<string, (d: Draft, next: () => string) => void>([
  ['--rung', (d, next) => readRung(d, next())],
  ['--answer', (d, next) => readAnswer(d, next())],
  ['--accept', (d, next) => readAccept(d, next())],
  ['--reason', readReason],
])

function readTarget(opts: DeployOptions, arg: string): void {
  if (arg.startsWith('--')) throw new UsageError(`deploy has no argument ${arg}`)
  if (opts.target) throw new UsageError('give one target')
  opts.target = arg
}

/** Reads the arguments after the action. */
export function parseDeployArgs(action: Action, argv: string[]): DeployOptions {
  const opts: DeployOptions = {
    action,
    ci: false,
    yes: false,
    json: false,
    dryRun: false,
    rung: 'feature',
    answers: {},
    accept: {},
  }
  const draft: Draft = { opts }
  eachArg(argv, (arg, next) => {
    const bool = BOOLEANS.get(arg)
    const read = VALUES.get(arg)
    if (bool) opts[bool] = true
    else if (read) read(draft, next)
    else readTarget(opts, arg)
  })
  for (const [id, reason] of Object.entries(opts.accept))
    if (!reason.trim()) throw new UsageError(`--accept ${id} needs --reason <text>`)
  return opts
}

function init(argv: string[], io: IO, deps: DeployDeps): number {
  if (argv.length) throw new UsageError('deploy init takes no argument')
  if (loadConfig(io.cwd).raw.deploy !== undefined)
    throw new UsageError(
      '.skillsaw/config.json has a deploy key. Change it in the file, or remove the key first.',
    )
  const deploy = starterDeploy(io.cwd, deps)
  saveConfig(io.cwd, { deploy })
  io.out('Wrote a starter deploy key to .skillsaw/config.json.')
  if (!deploy.owner)
    io.err(
      'warning: gh has no login, so deploy.owner is empty. Write the GitHub login of the owner.',
    )
  return 0
}

/** Runs one action. */
async function start(argv: string[], io: IO, deps: DeployDeps): Promise<number> {
  const [action, ...rest] = argv
  if (action === 'init') return init(rest, io, deps)
  if (!action || !ACTIONS.includes(action))
    throw new UsageError(
      'use `deploy show`, `deploy check`, `deploy run`, `deploy release` or `deploy init`; run `skillsaw deploy --help`',
    )
  const opts = parseDeployArgs(action as Action, rest)
  const raw = loadConfig(io.cwd).raw
  const config = readDeploy(raw.deploy)
  const ladder = raw.ladder as { label?: unknown } | undefined
  const label = typeof ladder?.label === 'string' ? ladder.label : undefined
  return runDeploy(io.cwd, config, label, opts, deps, io)
}

/** The deploy command. `depsFor` gives the shell, the person and the clock for a repo root. */
export function deployCommand(depsFor: (cwd: string) => DeployDeps): Command {
  return {
    name: 'deploy',
    usage: USAGE,
    summary:
      'Run the rollout of a deploy target: deploy show [<target>] | deploy check <target> | deploy run <target> [--yes] | deploy release <target> | deploy init',
    async run(argv, io) {
      const deps = depsFor(io.cwd)
      try {
        return await start(argv, io, deps)
      } catch (e) {
        if (!(e instanceof UsageError)) throw e
        io.err(`error: ${e.message}`)
        return 3
      }
    },
  }
}

/** The shell, the terminal and the clock of a real run. Each command runs in the repo root. */
export function realDeployDeps(cwd: string): DeployDeps {
  return {
    sh(command) {
      const r = spawnSync(command, {
        shell: true,
        cwd,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      })
      return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}` }
    },
    ...(process.stdin.isTTY
      ? {
          async ask(question: string) {
            const rl = createInterface({ input: process.stdin, output: process.stdout })
            try {
              return await rl.question(`   ? ${question} `)
            } finally {
              rl.close()
            }
          },
        }
      : {}),
    sleep: ms => sleep(ms).then(() => undefined),
    env: process.env,
  }
}

export const command: Command = deployCommand(realDeployDeps)
