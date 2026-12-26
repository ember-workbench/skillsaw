import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { flag, parseArgs, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { checkDesign, loadConfig, saveConfig, type Design } from '../core/config'
import { refreshLocal } from '../core/local'
import {
  checkDesignFiles,
  checkMockup,
  loadDesign,
  newMockup,
  NOT_MADE,
  refreshMockup,
} from '../design/design'
import { givenFlags } from './shared'

/** The text flags of `design set`, and the config key that each one writes. */
const TEXT_FLAGS = [
  ['system', 'system'],
  ['components', 'components'],
  ['fonts-url', 'fontsUrl'],
  ['chrome', 'chrome'],
  ['claude', 'claude'],
] as const

/** The list flags of `design set`: paths with a comma between them. */
const LIST_FLAGS = [
  ['tokens', 'tokens'],
  ['rules', 'rules'],
] as const

const USAGE = `skillsaw design <action>

  show   Print the design section as JSON. Exit code 1: the repo has no design section.
  set [--system NAME] [--tokens a.css,b.css] [--components PATH|URL] [--rules a.md,b.md]
      [--fonts-url URL] [--chrome FILE] [--claude URL]
         Write the design section into .skillsaw/config.json. One flag or more is necessary.
  mockup <out.html> [--title T] [--force]
         Write a mock-up: the chrome with the design block in its head and one content slot.
         The agent writes the screen between the content markers. Prints the path.
  refresh <file>…
         Build each mock-up again from the current chrome and tokens. The content stays
         byte for byte. Exit code 1: a file has no content markers.
  check <file>…
         Print one line for each problem. Exit code 1: a mock-up has a problem.

  --system      The name of the design system.
  --tokens      CSS files with the tokens (variables), in order. The mock-ups get their text.
  --components  The component catalog: an https URL or a path in the repo.
  --rules       The design rule files.
  --fonts-url   An https URL of a stylesheet for web fonts.
  --chrome      An HTML file with the shell of the app. It has one <!-- skillsaw:content -->.
  --claude      The claude.ai link of the design system (https://claude.ai/…).
  --title       The title of the mock-up. Default: the title of the chrome.
  --force       Replace a file that is there.

  Paths are relative to the repo root.`

const HINT =
  'use `design show`, `set`, `mockup`, `refresh` or `check`; run `skillsaw design --help`'

const list = (value: string) =>
  value
    .split(',')
    .map(p => p.trim())
    .filter(Boolean)

/** What an action reads: the arguments after the action name, the flags and the I/O. */
interface Call {
  args: Args
  files: string[]
  io: IO
}

function runShow({ io }: Call): number {
  const config = loadConfig(io.cwd)
  io.out(JSON.stringify(config.design, null, 2))
  // Exit code 1 tells a skill that the repo has no design section, so the skill asks for one.
  return config.raw.design ? 0 : 1
}

function runSet({ args, io }: Call): number {
  const lists = Object.entries(givenFlags(args, LIST_FLAGS)).map(([key, v]) => [key, list(v)])
  const design: Partial<Design> = {
    ...givenFlags(args, TEXT_FLAGS),
    ...Object.fromEntries(lists),
  }
  if (!Object.keys(design).length)
    throw new UsageError('design set needs one flag or more, for example --tokens')
  // Check the form, then the files, before anything is written.
  const old = loadConfig(io.cwd).raw.design
  checkDesign({ ...(typeof old === 'object' ? old : {}), ...design })
  checkDesignFiles(io.cwd, design)
  saveConfig(io.cwd, { design })
  refreshLocal(io.cwd)
  io.out(JSON.stringify(loadConfig(io.cwd).design, null, 2))
  return 0
}

function runMockup({ args, files, io }: Call): number {
  const out = files[0]
  if (!out) throw new UsageError('design mockup needs the path of the new file')
  const design = loadDesign(io.cwd)
  const file = resolve(io.cwd, out)
  if (existsSync(file) && args.flags.force !== true)
    throw new UsageError(`${out} exists; use --force to replace it`)
  const html = newMockup(io.cwd, design, flag(args, 'title'))
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, html)
  io.out(out)
  return 0
}

/** One mock-up of `refresh` or `check`: the path as the user gave it, the file and its text. */
interface Mockup {
  path: string
  file: string
  html: string
}

/** Calls `use` for each mock-up. Returns the exit code: 1 when `use` gives true for one of them. */
function eachMockup(
  action: string,
  { files, io }: Call,
  use: (design: ReturnType<typeof loadDesign>, m: Mockup) => boolean,
): number {
  if (!files.length) throw new UsageError(`design ${action} needs one file or more`)
  const design = loadDesign(io.cwd)
  let failed = false
  for (const path of files) {
    const file = resolve(io.cwd, path)
    if (!existsSync(file)) throw new UsageError(`${path} does not exist`)
    failed = use(design, { path, file, html: readFileSync(file, 'utf8') }) || failed
  }
  return failed ? 1 : 0
}

const runCheck = (c: Call) =>
  eachMockup('check', c, (design, m) =>
    printCheck(c.io, m.path, checkMockup(c.io.cwd, design, m.html)),
  )

const runRefresh = (c: Call) =>
  eachMockup('refresh', c, (design, m) => {
    const next = refreshMockup(c.io.cwd, design, m.html)
    if (next === undefined) {
      c.io.out(`${m.path}: skipped, ${NOT_MADE}`)
      return true
    }
    if (next !== m.html) writeFileSync(m.file, next)
    c.io.out(`${m.path}: ${next === m.html ? 'current' : 'refreshed'}`)
    return false
  })

const ACTIONS = new Map<string | undefined, (c: Call) => number>([
  ['show', runShow],
  ['set', runSet],
  ['mockup', runMockup],
  ['refresh', runRefresh],
  ['check', runCheck],
])

export const command: Command = {
  name: 'design',
  usage: USAGE,
  summary:
    'Show or set the design system of the host app, and write mock-ups in it: design show | design set --tokens a.css --chrome F | design mockup <out.html>',
  run(argv, io) {
    const args = parseArgs(argv, { booleans: ['force'] })
    const [action, ...files] = args.positionals
    const handler = ACTIONS.get(action)
    if (!handler) throw new UsageError(HINT)
    return handler({ args, files, io })
  },
}
