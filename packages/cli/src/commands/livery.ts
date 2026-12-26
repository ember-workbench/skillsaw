import { refreshLocal } from '../core/local'
import { parseArgs, type Args } from '../core/args'
import { UsageError, type Command, type IO } from '../core/command'
import { loadConfig, saveConfig } from '../core/config'
import { givenFlags } from './shared'

/** The flags of `livery set`, and the config key that each one writes. */
const FLAGS = [
  ['name', 'name'],
  ['logo', 'logo'],
  ['accent', 'accent'],
  ['accent-dark', 'accentDark'],
  ['font-sans', 'fontSans'],
  ['font-serif', 'fontSerif'],
  ['font-mono', 'fontMono'],
  ['fonts-url', 'fontsUrl'],
] as const

const USAGE = `skillsaw livery <action>

  show   Print the livery as JSON. Exit code 1: the repo has no livery.
  set [--name NAME] [--logo PATH] [--accent #rrggbb] [--accent-dark #rrggbb]
      [--font-sans FONTS] [--font-serif FONTS] [--font-mono FONTS] [--fonts-url URL]
         Write the livery into .skillsaw/config.json. One flag or more is necessary.

  --name         The project name for the brand bar.
  --logo         An SVG or PNG file in the repo, relative to the repo root.
  --accent       The signal colour on a light page.
  --accent-dark  The signal colour on a dark page. Default: the build makes it from --accent.
  --font-sans, --font-serif, --font-mono
                 A list of font names.
  --fonts-url    An https URL of a stylesheet for web fonts.`

function show(io: IO): number {
  const config = loadConfig(io.cwd)
  io.out(JSON.stringify(config.livery, null, 2))
  // Exit code 1 tells a skill that the repo has no livery, so the skill asks the user for one.
  return config.exists && config.raw.livery ? 0 : 1
}

function set(args: Args, io: IO): number {
  const livery = givenFlags(args, FLAGS)
  if (!Object.keys(livery).length)
    throw new UsageError('livery set needs one flag or more, for example --accent')
  saveConfig(io.cwd, { livery })
  refreshLocal(io.cwd)
  io.out(JSON.stringify(loadConfig(io.cwd).livery, null, 2))
  return 0
}

export const command: Command = {
  name: 'livery',
  usage: USAGE,
  summary:
    'Show or set the look of the artifacts: livery show | livery set --name N --accent #rrggbb --logo PATH',
  run(argv, io) {
    const args = parseArgs(argv)
    const action = args.positionals[0]
    if (action === 'show') return show(io)
    if (action === 'set') return set(args, io)
    throw new UsageError('use `livery show` or `livery set`')
  },
}
