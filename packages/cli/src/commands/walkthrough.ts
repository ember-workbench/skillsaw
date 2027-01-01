import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { flag, parseArgs, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { loadConfig } from '../core/config'
import { today } from '../core/repo'
import { capture, preflight, StepError } from '../walkthrough/capture'
import {
  buildPage,
  checkPage,
  checkWarnings,
  INLINE_NAME,
  newPage,
  testWarnings,
  walkRunItems,
} from '../walkthrough/page'
import { runTests } from '../tests/run'
import { targetName } from '../tests/targets'
import { loadPlaywright, playwrightDriver, type DriverOptions } from '../walkthrough/playwright'
import type { SIGN_INS } from '../walkthrough/profile'
import { loadProfile, PHONE, saveProfile, type Profile } from '../walkthrough/profile'
import { startApp } from '../walkthrough/server'
import { AUDIENCES, loadSteps, type Audience } from '../walkthrough/steps'
import { VIDEO_ACTIONS } from '../walkthrough/video/commands'
import {
  prepareVideo,
  produceVideo,
  type Prepared,
  type VideoRun,
} from '../walkthrough/video/produce'
import { pageTitle } from '../walkthrough/video/page'
import { realDeps } from '../walkthrough/video/run'

const USAGE = `skillsaw walkthrough <action>

  profile show                          Print the capture profile. Exit code 1: the repo has no profile.
  profile set [--base-url URL] [--start-command "npm run dev"] [--start-timeout MS]
              [--sign-in none|steps|storage-state] [--storage-state PATH] [--seed TEXT]
              [--viewport 1280x800] [--scale 2] [--locale en-US] [--action-timeout MS]
              [--navigation-timeout MS] [--settle animations|MS]
  new <slug> --title T --owner O [--date YYYY-MM-DD] [--audience qa|users|both]
  capture <dir> [--step ID] [--headed] [--start] [--save-state] [--video]
                                        Run steps.json in a browser and write shots/NN-<id>.png.
                                        --video also records video/walkthrough.mp4 with narration.
  voice list [--engine E] [--language L]  The voices of an engine: system, piper, elevenlabs, openai.
  voice samples <dir> [--engine E]      Short samples of 3 or 4 voices, with a sentence of the walkthrough.
  voice set --engine E [--voice V] [--model M]   Save the engine and the voice of the video.
  voice install <voice>                 Download a Piper voice, for example en_US-ryan-medium (the default voice).
  voice consent <engine> [--who NAME]   Record consent to send the narration text to a cloud engine.
  voice say <word> <how>                Save how the voice says a word (walkthrough.pronunciations).
  voice phonemes <text> [--engine E] [--voice V]
                                        Print the phonemes that the voice says, after the pronunciations.
                                        Only Piper can print them.
  video set [--aids pointer,highlight,zoom,bar] [--cards|--no-cards] [--pause MS]
                                        Save the aids that are on, the title and end cards, and the pause
                                        after each narration (walkthrough.video).
  help                                  Print this text.
  doctor                                The state of ffmpeg, Playwright and each voice engine, and what to do.
  build <file> [--inline] [--run [--target NAME]]
                                        Write the steps and their tests into the page. --run first runs
                                        the tests with the "tests" command of the config. --target gives
                                        the target of the run: local (the default), test, staging or
                                        production (skillsaw tests --help). --inline also writes index.inline.html:
                                        one file with the screenshots in it.
  check <file>                          Exit code 1 and one line for each problem.`

/** The folder of a walkthrough, from the folder, its `index.html` or its `steps.json`. */
function pageDir(io: IO, arg: string | undefined, action: string): string {
  if (!arg)
    throw new UsageError(`walkthrough ${action} needs the folder or the page of the walkthrough`)
  const path = resolve(io.cwd, arg)
  if (!existsSync(path)) throw new UsageError(`${path} is not there`)
  return statSync(path).isDirectory() ? path : dirname(path)
}

const need = (args: Args, name: string): string => {
  const value = flag(args, name)
  if (!value) throw new UsageError(`--${name} is necessary`)
  return value
}

function profileShow(io: IO): number {
  const { exists, ...shown } = loadProfile(io.cwd)
  io.out(JSON.stringify(shown, null, 2))
  // Exit code 1 tells the skill that it must ask the profile questions.
  return exists ? 0 : 1
}

function startPatch(start: string): string[] {
  try {
    return start.trim().startsWith('[')
      ? (JSON.parse(start) as string[])
      : start.split(/\s+/).filter(Boolean)
  } catch {
    throw new UsageError(
      '--start-command must be words, or a JSON list such as ["node","my server.js"]',
    )
  }
}

function viewportPatch(viewport: string): Pick<Profile, 'viewportWidth' | 'viewportHeight'> {
  const size = /^(\d+)x(\d+)$/.exec(viewport)
  if (!size) throw new UsageError('--viewport must be WIDTHxHEIGHT, for example 1280x800')
  return { viewportWidth: Number(size[1]), viewportHeight: Number(size[2]) }
}

const wholeNumber = (value: string, name: string): number => {
  if (!/^\d+$/.test(value)) throw new UsageError(`--${name} must be a whole number`)
  return Number(value)
}

/** What each flag of `profile set` changes. saveProfile checks each value. */
const PATCHES: [flag: string, patch: (value: string, flag: string) => Partial<Profile>][] = [
  ['start-command', v => ({ start: startPatch(v) })],
  ['viewport', viewportPatch],
  ['sign-in', v => ({ signIn: v as (typeof SIGN_INS)[number] })],
  ['base-url', v => ({ baseUrl: v })],
  ['storage-state', v => ({ storageState: v })],
  ['seed', v => ({ seed: v })],
  ['locale', v => ({ locale: v })],
  // A text that is not a number becomes NaN, which saveProfile refuses.
  ['settle', v => ({ settle: v === 'animations' ? v : Number(v) })],
  ['start-timeout', (v, name) => ({ startTimeout: wholeNumber(v, name) })],
  ['action-timeout', (v, name) => ({ actionTimeout: wholeNumber(v, name) })],
  ['navigation-timeout', (v, name) => ({ navigationTimeout: wholeNumber(v, name) })],
  ['scale', (v, name) => ({ deviceScale: wholeNumber(v, name) })],
]

/** The profile keys that the flags of `profile set` change. */
function profilePatch(args: Args): Partial<Profile> {
  const patch: Partial<Profile> = {}
  for (const [name, patchOf] of PATCHES) {
    const value = flag(args, name)
    if (value !== undefined) Object.assign(patch, patchOf(value, name))
  }
  return patch
}

function profileSet(args: Args, io: IO): number {
  const patch = profilePatch(args)
  if (!Object.keys(patch).length)
    throw new UsageError('walkthrough profile set needs one flag or more, for example --base-url')
  const saved = saveProfile(io.cwd, patch)
  io.out(JSON.stringify(saved, null, 2))
  if (saved.storageState && !gitIgnores(io.cwd, saved.storageState)) {
    io.err(
      `warning: ${saved.storageState} has session cookies and git does not ignore it. Add it to .gitignore.`,
    )
  }
  return 0
}

function profile(args: Args, io: IO): number {
  const action = args.positionals[1]
  if (action === 'show') return profileShow(io)
  if (action === 'set') return profileSet(args, io)
  throw new UsageError('use `walkthrough profile show` or `walkthrough profile set`')
}

function gitIgnores(root: string, path: string): boolean {
  try {
    execFileSync('git', ['-C', root, 'check-ignore', '-q', path], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/** What one capture reads: the steps, the profile and the choices of the flags. */
interface CaptureSetup {
  dir: string
  file: ReturnType<typeof loadSteps>
  p: ReturnType<typeof loadProfile>
  only: string | undefined
  saveState: boolean
  statePath: string
  loadState: boolean
  headed: boolean
  start: boolean
  video: boolean
}

/** The path of the storage state file, and if the capture writes it or loads it. */
function storageState(
  args: Args,
  root: string,
  p: CaptureSetup['p'],
): Pick<CaptureSetup, 'saveState' | 'statePath' | 'loadState'> {
  const saveState = args.flags['save-state'] === true
  const statePath = p.storageState ? join(root, p.storageState) : ''
  if (saveState && !statePath)
    throw new UsageError(
      '--save-state needs a path; run `skillsaw walkthrough profile set --storage-state PATH`',
    )
  const loadState = p.signIn === 'storage-state' && !saveState
  if (loadState && !existsSync(statePath))
    throw new UsageError(
      `the storage state file ${p.storageState} is not there; run the capture of the sign-in steps with --save-state`,
    )
  return { saveState, statePath, loadState }
}

/** Checks everything that needs no browser: the steps, the profile and the storage state. */
function captureSetup(args: Args, io: IO): CaptureSetup {
  const dir = pageDir(io, args.positionals[1], 'capture')
  const file = loadSteps(dir)
  const p = loadProfile(io.cwd)
  if (!p.baseUrl)
    throw new UsageError(
      'the capture needs the address of the app; run `skillsaw walkthrough profile set --base-url http://localhost:3000`',
    )
  const only = flag(args, 'step')
  preflight(file, p.baseUrl, process.env, only)
  const video = args.flags.video === true
  if (video && only !== undefined)
    throw new UsageError('--video records all the steps; it does not work with --step')
  return {
    dir,
    file,
    p,
    only,
    ...storageState(args, io.cwd, p),
    headed: args.flags.headed === true,
    start: args.flags.start === true,
    video,
  }
}

/** One set of screenshots. With `video`, the capture is recorded. */
interface ShotSet {
  sub: string
  width: number
  height: number
  video?: { run: VideoRun; prepared: Prepared }
}

const driverOptionsOf = (s: CaptureSetup, set: ShotSet): DriverOptions => ({
  headed: s.headed,
  width: set.width,
  height: set.height,
  scale: s.p.deviceScale,
  locale: s.p.locale,
  timeout: s.p.actionTimeout,
  navigationTimeout: s.p.navigationTimeout,
  storageState: s.loadState ? s.statePath : '',
})

const captureOptionsOf = (s: CaptureSetup, set: ShotSet, io: IO) => ({
  dir: s.dir,
  baseUrl: s.p.baseUrl,
  accent: loadConfig(io.cwd).livery.accent,
  env: process.env,
  only: s.only,
  sub: set.sub,
  settle: s.p.settle,
  log: (line: string) => io.out(line),
})

/** Takes one set of screenshots: the desktop set, or the phone set. */
async function captureSet(
  s: CaptureSetup,
  pw: Awaited<ReturnType<typeof loadPlaywright>>,
  set: ShotSet,
  io: IO,
): Promise<void> {
  const driverOptions = driverOptionsOf(s, set)
  const captureOptions = captureOptionsOf(s, set, io)
  if (set.video) {
    const options = { pw, driver: driverOptions, capture: captureOptions }
    return void (await produceVideo(set.video.run, set.video.prepared, options))
  }
  const driver = await playwrightDriver(pw, driverOptions)
  try {
    await capture(s.file, driver, captureOptions)
    if (s.saveState && !set.sub) {
      mkdirSync(dirname(s.statePath), { recursive: true })
      await driver.saveState(s.statePath)
      io.out(`saved the session to ${s.p.storageState}`)
    }
  } finally {
    await driver.close()
  }
}

/** The desktop set, and the phone set when the steps file wants one. */
function setsOf(s: CaptureSetup, video: ShotSet['video']): ShotSet[] {
  const { viewportWidth: width, viewportHeight: height } = s.p
  const desktop = { sub: '', width, height, video }
  if (!s.file.phone) return [desktop]
  return [desktop, { sub: 'phone', width: PHONE.viewportWidth, height: PHONE.viewportHeight }]
}

async function runCapture(args: Args, io: IO): Promise<number> {
  const s = captureSetup(args, io)
  const { p } = s
  const pw = await loadPlaywright(io.cwd)
  const video = s.video ? await videoRun(s, io) : undefined
  const stop = s.start ? await startApp(p.start, io.cwd, p.baseUrl, p.startTimeout) : undefined
  try {
    for (const set of setsOf(s, video)) await captureSet(s, pw, set, io)
  } catch (e) {
    if (!(e instanceof StepError)) throw e
    io.err(e.message)
    return 1
  } finally {
    await stop?.()
  }
  return 0
}

/** The voice and the audio of a video, before the browser starts. */
async function videoRun(s: CaptureSetup, io: IO): Promise<{ run: VideoRun; prepared: Prepared }> {
  const run: VideoRun = {
    root: io.cwd,
    dir: s.dir,
    file: s.file,
    title: pageTitle(s.dir),
    locale: s.p.locale,
    d: realDeps(),
    log: line => io.out(line),
  }
  return { run, prepared: await prepareVideo(run) }
}

function runNew(args: Args, io: IO): number {
  const slug = args.positionals[1]
  if (!slug) throw new UsageError('walkthrough new needs a slug, for example sign-in')
  const dir = newPage(io.cwd, {
    slug,
    title: need(args, 'title'),
    owner: need(args, 'owner'),
    date: flag(args, 'date') ?? today(),
    audience: (flag(args, 'audience') ?? 'both') as Audience, // newPage checks the value
  })
  io.out(join(relative(io.cwd, dir), 'index.html'))
  io.out(join(relative(io.cwd, dir), 'steps.json'))
  return 0
}

function runBuild(args: Args, io: IO): number {
  const dir = pageDir(io, args.positionals[1], 'build')
  const inline = args.flags.inline === true
  if (args.flags.run === true)
    runTests(
      io.cwd,
      dir,
      walkRunItems(loadSteps(dir)),
      m => io.err(`warning: ${m}`),
      targetName(flag(args, 'target')),
    )
  io.out(relative(io.cwd, buildPage(io.cwd, dir, inline)))
  if (inline) io.out(relative(io.cwd, join(dir, INLINE_NAME)))
  return 0
}

function runCheck(args: Args, io: IO): number {
  const dir = pageDir(io, args.positionals[1], 'check')
  for (const w of checkWarnings(io.cwd)) io.err(`warning: ${w}`)
  return printCheck(io, args.positionals[1]!, checkPage(dir, io.cwd), testWarnings(dir)) ? 1 : 0
}

const ACTIONS = new Map<string, (args: Args, io: IO) => number | Promise<number>>([
  ['profile', profile],
  ['new', runNew],
  ['capture', runCapture],
  ['build', runBuild],
  ['check', runCheck],
  ...VIDEO_ACTIONS,
])

const BOOLEANS = [
  'headed',
  'start',
  'save-state',
  'inline',
  'help',
  'video',
  'yes',
  'cards',
  'no-cards',
  'run',
]

export const command: Command = {
  name: 'walkthrough',
  usage: USAGE,
  summary:
    'Test script, help guide and narrated video from real screenshots: walkthrough profile | new | capture | build | check | voice | video | doctor',
  async run(argv, io) {
    const args = parseArgs(argv, { booleans: BOOLEANS })
    const action = args.positionals[0]
    if (args.flags.help || !action || action === 'help') {
      io.out(USAGE)
      return action || args.flags.help ? 0 : 2
    }
    const handler = ACTIONS.get(action)
    if (handler) return handler(args, io)
    throw new UsageError(
      `walkthrough has no action "${action}". Use ${[...ACTIONS.keys()].join(', ')}; audiences are ${AUDIENCES.join(', ')}.`,
    )
  },
}
