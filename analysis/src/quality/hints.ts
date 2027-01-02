// Advisory hints on the lines that an agent just changed, and the review guides of each file.
// This never blocks: each error gives no hint, and the command always exits 0.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { qualityConfig } from '../core/config'
import { guideSections, guidesFor, type Guide, type GuideHomes } from '../review-guide/match'
import { exemptConfig, tune } from './exempt'
import { changedRanges, type Range } from './git'
import { FN_KEYS, limitsOf } from './health'
import { mergeHits, metricOf } from './measure-lint'
import { lizard as measureFns, type Tune } from './measure-stats'
import { parseLint, type Hit } from './parse'
import { testCheck } from './product'
import { findTool, toolHome, type Run, type Start } from './run'
import { withSlot } from './slots'
import { foldersAbove } from './sources'
import {
  hasFile,
  languageOf,
  loadSpec,
  standardFor,
  thresholdsFor,
  type Linter,
  type RepoFile,
  type Thresholds,
} from './spec'

const ID = { cc: 'CQ-CC', floc: 'CQ-FLOC', param: 'CQ-PARAM', nest: 'CQ-NEST' } as const
const LABEL = { cc: 'CC', floc: 'code lines', param: 'parameters', nest: 'nesting' } as const
// A hook has about 30 seconds. The wait for a slot, two git calls, lizard and the
// linters stay under that.
const TIMEOUT = 10_000
/** The most lint errors of one file in a hint. */
const MOST = 10

/** The changed lines of a file since HEAD. `null`: git does not track the file, so each line is new. */
function changedSinceHead(root: string, run: Run, file: string): Range[] | null {
  const tracked = run(
    'git',
    ['-C', root, 'ls-files', '--error-unmatch', '--', `:(literal)${file}`],
    { timeout: TIMEOUT },
  )
  return tracked?.code === 0 ? changedRanges(root, run, 'HEAD', file).head : null
}

type Touched = (first: number, last: number) => boolean

function ignoredByGit(root: string, file: string, run: Run): boolean {
  return (
    run('git', ['-C', root, 'check-ignore', '-q', '--', file], { timeout: TIMEOUT })?.code === 0
  )
}

/** The file to hint on, with the repo and the runner. */
interface Target {
  root: string
  file: string
  run: Run
  /** Starts a linter. The other commands are short, and `run` waits for them. */
  start: Start
  /** The folder of the slots that limit the lint runs of the machine. Absent: no limit. */
  slots?: string
}

function lizardHints({ root, file, run }: Target, t: Thresholds, touched: Touched): string[] {
  const lizard = findTool(loadSpec(), 'lizard', root, run)
  const quick: Run = (cmd, args, opts) => run(cmd, args, { ...opts, timeout: TIMEOUT })
  const cfg = exemptConfig(qualityConfig(root))
  const language = languageOf(loadSpec(), file)!
  const corrected: Tune = (path, source, fns) =>
    tune({ file: path, language, source, fns }, cfg).fns
  const fns =
    (lizard ? measureFns(quick, lizard, root, [file], corrected)?.fns[file] : undefined) ?? []
  return fns
    .filter(fn => touched(fn.line, fn.end))
    .flatMap(fn => {
      const limits = limitsOf(fn, t)
      return FN_KEYS.filter(key => fn[key] > limits[key] && !fn.exempt?.includes(key)).map(
        key =>
          `${file}:${fn.line} ${ID[key]} ${fn.name}: ${LABEL[key]} ${fn[key]} > ${limits[key]}`,
      )
    })
}

/** The command of a linter for a hint. */
type Lint = Pick<Linter, 'tool' | 'format' | 'args'>

/** The findings of a linter in one file, with paths from the repo root. */
async function linterHits({ root, file, run, start }: Target, l: Lint): Promise<Hit[]> {
  const spec = loadSpec()
  // The linter of the folder of an app, else the linter of the repo root.
  const home = toolHome(spec, l.tool, root, file) ?? {
    dir: '.',
    bin: findTool(spec, l.tool, root, run),
  }
  if (!home.bin) return []
  const cwd = join(root, home.dir)
  const args = [...l.args, relative(cwd, join(root, file))]
  const linted = await start(home.bin, args, { cwd, timeout: TIMEOUT })
  const hits = (linted ? parseLint(l.format, linted.stdout, cwd) : undefined) ?? []
  return mergeHits(hits.map(x => ({ ...x, file: join(home.dir, x.file) })))
}

/** The hints of one file: on its structure, and the lint errors of the repo. */
interface FileHints {
  structure: string[]
  errors: string[]
}

const NO_HINT: FileHints = { structure: [], errors: [] }

/** The hints of one linter run. `l`: its rules of the metrics. */
function sortHits({ file }: Target, hits: Hit[], touched: Touched, l?: Linter): FileHints {
  const out: FileHints = { structure: [], errors: [] }
  for (const h of hits) {
    if (h.fatal || h.file !== file || !touched(h.line, h.end)) continue
    const id = l && metricOf(l, h.rule)
    const text = `${h.rule} ${h.message.replace(/\s+/g, ' ')}`
    if (id) out.structure.push(`${file}:${h.line} ${id} ${text}`)
    else if (h.error) out.errors.push(`${file}:${h.line} ${text}`)
  }
  return out
}

/** Runs each linter of the file at the same time: the linters of the metrics, and those of the repo. */
async function lintHints(target: Target, lang: string | undefined, touched: Touched) {
  const { root, file } = target
  const spec = loadSpec()
  const uses = (files: RepoFile[]) => foldersAbove(file).some(dir => hasFile(root, dir, files))
  // A linter that reads the full project is too slow for a hint after each edit.
  const measuring = (lang ? spec.languages[lang]!.linters : [])
    .filter(l => l.scope === 'files')
    .map(async l => {
      const args = l.repo && uses(l.repo.files) ? l.repo.args : l.args
      return sortHits(target, await linterHits(target, { ...l, args }), touched, l)
    })
  const own = standardFor(spec, file).flatMap(({ tool, hint }) =>
    hint && uses(hint.files)
      ? [linterHits(target, { tool, ...hint }).then(hits => sortHits(target, hits, touched))]
      : [],
  )
  return Promise.all([...measuring, ...own])
}

async function fileHints(target: Target): Promise<FileHints> {
  const { root, file, run } = target
  const spec = loadSpec()
  const lang = languageOf(spec, file)
  if (!lang && !standardFor(spec, file).length) return NO_HINT
  if (
    testCheck(root, qualityConfig(root))(file) ||
    !existsSync(join(root, file)) ||
    ignoredByGit(root, file, run)
  )
    return NO_HINT
  const work = async (): Promise<FileHints> => {
    const ranges = changedSinceHead(root, run, file)
    const touched: Touched = (first, last) =>
      ranges === null || ranges.some(([a, b]) => first <= b && a <= last)
    const functions = lang
      ? lizardHints(target, thresholdsFor(spec, lang, qualityConfig(root)), touched)
      : []
    const linted = await lintHints(target, lang, touched)
    const errors = linted.flatMap(l => l.errors)
    return {
      structure: [...functions, ...linted.flatMap(l => l.structure)],
      errors:
        errors.length > MOST
          ? [...errors.slice(0, MOST), `${file}: ${errors.length - MOST} more`]
          : errors,
    }
  }
  return (target.slots ? await withSlot(target.slots, work) : await work()) ?? NO_HINT
}

/** Where `hints` finds the guides outside the repo, and where the hook keeps its state. */
export interface HintPlaces extends GuideHomes {
  /** The folder of the session files of the hook. Absent: the hook keeps no state. */
  state?: string
  /** Starts a linter and does not wait. Absent: `run` runs one linter after the other. */
  start?: Start
}

const starter = (run: Run, { start }: HintPlaces): Start =>
  start ?? (async (...call) => run(...call))

/** A file from the repo root with `/`, or null for a file outside the repo. */
function repoFile(root: string, given: string): string | null {
  const file = relative(root, isAbsolute(given) ? given : resolve(root, given))
    .split(sep)
    .join('/')
  return file === '' || file.startsWith('..') || isAbsolute(file) ? null : file
}

/** The structure hints and the lint errors of the files, as two blocks. */
async function codeBlocks(files: string[], target: Omit<Target, 'file'>): Promise<string[]> {
  const all: FileHints[] = []
  for (const file of files) {
    try {
      all.push(await fileHints({ ...target, file }))
    } catch {
      // advice only: a failure gives no hint
    }
  }
  return [structureBlock(all.flatMap(h => h.structure)), errorBlock(all.flatMap(h => h.errors))]
}

function structureBlock(lines: string[]): string {
  if (!lines.length) return ''
  return [
    'Structure hints (advisory) for the code that you just changed:',
    ...lines,
    'Make the code simpler if it then reads better: extract a function, return early, flatten a branch.',
    'If the complexity is part of the problem, keep the code and say why in the hand-off.',
  ].join('\n')
}

function errorBlock(lines: string[]): string {
  if (!lines.length) return ''
  return [
    'Lint errors of this repo on the lines that you just changed:',
    ...lines,
    'Fix each one, or the lint gate fails.',
  ].join('\n')
}

/** The review guides of one file. */
interface GuideNote {
  file: string
  guides: Guide[]
}

/** The review guides of each file that exists and that git does not ignore. */
function guideNotes(root: string, files: string[], run: Run, places: HintPlaces): GuideNote[] {
  try {
    const matches = guidesFor(root, [...new Set(files)], places)
    return [...new Set(matches.flatMap(m => m.files))]
      .filter(file => existsSync(join(root, file)) && !ignoredByGit(root, file, run))
      .sort()
      .map(file => ({
        file,
        guides: matches.filter(m => m.files.includes(file)).map(m => m.guide),
      }))
  } catch {
    return [] // advice only: a failure names no guide
  }
}

/** The block that names the guides. With `full`, each guide also has its section headings. */
function guideBlock(notes: GuideNote[], full: boolean): string {
  if (!notes.length) return ''
  return [
    'Review guides (advisory) of the files that you just changed:',
    ...notes.flatMap(note => [
      note.file,
      ...note.guides.flatMap(g => [
        `  ${g.name} (${g.level}): ${g.path}`,
        ...(full ? guideSections(g).map(heading => `    ${heading}`) : []),
      ]),
    ]),
    'Read each guide before you change more code of its area.',
  ].join('\n')
}

const blocks = (...parts: string[]) => parts.filter(Boolean).join('\n\n')

/**
 * The hints for the files that the agent just edited, as text: the structure hints, the lint
 * errors of the repo, then the review guides of each file with their section headings. An empty
 * string: no hint.
 * A file outside the repo gives no hint. A test file and a language that skillsaw does not know
 * give no structure hint.
 */
export async function hints(
  root: string,
  files: string[],
  run: Run,
  places: HintPlaces = {},
): Promise<string> {
  const inRepo = files.flatMap(given => repoFile(root, given) ?? [])
  return blocks(
    ...(await codeBlocks(inRepo, { root, run, start: starter(run, places) })),
    guideBlock(guideNotes(root, inRepo, run, places), true),
  )
}

/**
 * The guides that this session did not get, and a record that it now has them. The state is one
 * small file for each session and repo. null: there is no state, or it is not writable.
 */
function newToSession(
  root: string,
  session: unknown,
  notes: GuideNote[],
  dir: string | undefined,
): GuideNote[] | null {
  if (typeof session !== 'string' || !session || !dir) return null
  // A hash, so the id of a session is never a part of a path.
  const key = createHash('sha256').update(`${root}\0${session}`).digest('hex').slice(0, 32)
  const file = join(dir, `${key}.json`)
  let seen: string[] = []
  try {
    const saved: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (Array.isArray(saved)) seen = saved.filter(v => typeof v === 'string')
  } catch {
    // No file: this is the first guide of the session.
  }
  const fresh = notes
    .map(n => ({ ...n, guides: n.guides.filter(g => !seen.includes(g.file)) }))
    .filter(n => n.guides.length > 0)
  if (!fresh.length) return fresh
  try {
    mkdirSync(dir, { recursive: true })
    const all = new Set([...seen, ...fresh.flatMap(n => n.guides.map(g => g.file))])
    writeFileSync(file, JSON.stringify([...all]))
  } catch {
    return null
  }
  return fresh
}

/**
 * The answer to a Claude Code PostToolUse event: the JSON with `additionalContext`, or an empty
 * string when there is no hint or the event is not readable. With a session id and a state
 * folder, the hook names a guide one time for each session. If not, it names each guide in one
 * line, with no section headings.
 */
export async function hookOutput(
  event: string,
  root: string,
  run: Run,
  places: HintPlaces = {},
): Promise<string> {
  try {
    const input = JSON.parse(event) as {
      session_id?: unknown
      tool_input?: { file_path?: unknown }
    }
    const path = input.tool_input?.file_path
    const file = typeof path === 'string' ? repoFile(root, path) : null
    if (!file) return ''
    const code = await codeBlocks([file], {
      root,
      run,
      start: starter(run, places),
      ...(places.state ? { slots: join(places.state, 'slots') } : {}),
    })
    // After the lint: a hook that stops at its time limit must not record a guide that it did not name.
    const notes = guideNotes(root, [file], run, places)
    const fresh = newToSession(root, input.session_id, notes, places.state)
    const context = blocks(...code, fresh ? guideBlock(fresh, true) : guideBlock(notes, false))
    return context
      ? JSON.stringify({
          hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: context },
        })
      : ''
  } catch {
    return ''
  }
}
