#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { UsageError, type Command, type IO } from './core/command'
import { repoRoot } from './core/repo'
import { command as adr } from './commands/adr'
import { command as agents } from './commands/agents'
import { command as bug } from './commands/bug'
import { command as build } from './commands/build'
import { command as deploy } from './commands/deploy'
import { command as design } from './commands/design'
import { command as docs } from './commands/docs'
import { command as e2e } from './commands/e2e'
import { command as gates } from './commands/gates'
import { command as hints } from './commands/hints'
import { command as idea } from './commands/idea'
import { command as index } from './commands/index-cmd'
import { command as install } from './commands/install'
import { command as ladder } from './commands/ladder'
import { command as land } from './commands/land'
import { command as lessons } from './commands/lessons'
import { command as local } from './commands/local'
import { command as markdown } from './commands/markdown'
import { command as next } from './commands/next'
import { command as live } from './commands/live'
import { command as livery } from './commands/livery'
import { command as note } from './commands/note'
import { command as onePager } from './commands/one-pager'
import { command as polish } from './commands/polish'
import { command as prd } from './commands/prd'
import { command as prose } from './commands/prose'
import { command as publish } from './commands/publish'
import { command as template } from './commands/template'
import { command as qaSteps } from './commands/qa-steps'
import { command as remediate } from './commands/remediate'
import { command as quality } from './commands/quality'
import { command as review } from './commands/review'
import { command as tests } from './commands/tests'
import { command as tracker } from './commands/tracker'
import { command as tree } from './commands/tree'
import { command as triage } from './commands/triage'
import { command as vendor } from './commands/vendor'
import { command as walkthrough } from './commands/walkthrough'

export const COMMANDS: Command[] = [
  install,
  vendor,
  local,
  livery,
  docs,
  design,
  tracker,
  agents,
  index,
  idea,
  adr,
  prd,
  onePager,
  quality,
  polish,
  remediate,
  land,
  lessons,
  gates,
  hints,
  prose,
  walkthrough,
  e2e,
  live,
  review,
  triage,
  note,
  qaSteps,
  tests,
  bug,
  ladder,
  deploy,
  tree,
  next,
  build,
  markdown,
  publish,
  template,
]

function help(io: IO): number {
  io.out('skillsaw <command> [arguments]\n')
  const width = Math.max(...COMMANDS.map(c => c.name.length))
  for (const c of COMMANDS) io.out(`  ${c.name.padEnd(width)}  ${c.summary}`)
  io.out('\nRun `skillsaw <command> --help` for the arguments of one command.')
  return 0
}

const wantsHelp = (argv: string[]) => argv.includes('--help') || argv.includes('-h')
const isHelp = (name: string | undefined) => !name || ['help', '--help', '-h'].includes(name)

/** Runs one command. A usage error prints as one line, with the exit code 2. */
async function runCommand(command: Command, argv: string[], io: IO): Promise<number> {
  try {
    return await command.run(argv, io)
  } catch (e) {
    if (!(e instanceof UsageError)) throw e
    io.err(`error: ${e.message}`)
    return 2
  }
}

/** Runs the CLI. Returns the exit code: 0 for success, 1 for a failed check, 2 for a usage error. */
export async function main(argv: string[], io: IO): Promise<number> {
  const [name, ...rest] = argv
  if (isHelp(name)) return help(io)
  const found = COMMANDS.find(c => c.name === name)
  if (!found) {
    io.err(`error: skillsaw has no command "${name}". Run \`skillsaw help\`.`)
    return 2
  }
  if (wantsHelp(rest)) {
    io.out(found.usage ?? found.summary)
    return 0
  }
  return runCommand(found, rest, io)
}

/** Waits until the reader of `stream` has all its text, or until it stops, as `| head -1` does. */
function written(stream: NodeJS.WriteStream): Promise<void> {
  stream.on('error', () => {})
  return new Promise(done => stream.write('', () => done()))
}

/**
 * Stops the process. A pipe holds 64 KB, and `process.exit` drops the text that waits behind it. A
 * command can leave a browser or a timer open, so the end of the text does not stop the process.
 */
async function exit(code: number): Promise<void> {
  await Promise.all([written(process.stdout), written(process.stderr)])
  process.exit(code)
}

/** Runs the arguments of the process, then ends it with the exit code. */
export function start(): void {
  // Commands work on the repo that contains the current folder.
  const io: IO = {
    cwd: repoRoot(process.cwd()),
    out: l => console.log(l),
    err: l => console.error(l),
    stdin: () => readFileSync(0, 'utf8'),
  }
  main(process.argv.slice(2), io).then(exit, e => {
    console.error(e)
    return exit(70)
  })
}

const invoked = process.argv[1]
  ? realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
  : false
if (invoked) start()
