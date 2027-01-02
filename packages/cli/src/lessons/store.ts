// The lessons of a repo, `.skillsaw/lessons.json`: each one pairs a rule with the thing that
// enforces it. The file is for a commit, so `lessons check` can run in CI.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, normalize } from 'node:path'
import { UsageError } from '../core/command'
import { fieldErrors } from '../prose/prose'
import { text } from '../quality/report-types'

export const LESSONS_PATH = '.skillsaw/lessons.json'

/**
 * What enforces a rule, the strongest first. A design makes the mistake impossible, and a type, a
 * lint and a test fail. An agent can skip a guide or a rule.
 */
export const LEVELS = ['design', 'type', 'lint', 'test', 'guide', 'rule'] as const
export type Level = (typeof LEVELS)[number]
/** The levels that fail for the mistake: each one needs a proof. */
const FAILS: readonly Level[] = ['type', 'lint', 'test']

export interface Lesson {
  id: string
  /** The rule, as one or two sentences. */
  rule: string
  /** Where the mistake was: a change and a place for each. */
  seen: { change: string; place: string }[]
  level: Level
  /** The file that enforces it, and a text of that file: the name of the lint rule, the test or the section. */
  file: string
  name: string
  /** Why no stronger level works. Absent for a design. */
  why?: string
  /** The check, run on a past mistake: it fails. */
  proof?: { command: string; output: string }
}

interface Store {
  version: 1
  lessons: Lesson[]
}

type Raw = Record<string, unknown>
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const inRepo = (v: unknown) => text(v) && !isAbsolute(v) && !normalize(v).startsWith('..')
const fails = (r: Raw) => FAILS.includes(r.level as Level)

const isSeen = (v: unknown) => isObject(v) && text(v.change) && text(v.place)
const isProof = (v: unknown) => isObject(v) && text(v.command) && text(v.output)

const CHECKS: [(r: Raw) => boolean, string][] = [
  [r => !text(r.rule), '"rule" is necessary: what to do, in one or two sentences'],
  [
    r => !Array.isArray(r.seen) || !r.seen.length || !r.seen.every(isSeen),
    '"seen" must be a list of {"change", "place"} with one entry or more',
  ],
  [r => !LEVELS.includes(r.level as Level), `"level" must be one of ${LEVELS.join(', ')}`],
  [r => !inRepo(r.file), '"file" must be the path of the file that enforces the rule'],
  [
    r => !text(r.name),
    '"name" must be a text of that file: the lint rule, the test or the section',
  ],
  [
    r => r.level !== 'design' && !text(r.why),
    '"why" is necessary: why a stronger level does not work',
  ],
  [
    r => fails(r) && !isProof(r.proof),
    '"proof" is necessary for a type, a lint or a test: {"command", "output"} of a run that fails on a past mistake',
  ],
]

/** The first problem of a lesson, or undefined. */
const problemOf = (r: unknown): string | undefined =>
  isObject(r) ? CHECKS.find(([bad]) => bad(r))?.[1] : 'it must be an object'

function readJson(path: string, name: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (e) {
    throw new UsageError(`cannot read ${name}: ${(e as Error).message}`)
  }
}

/** The lessons of the repo, or an empty list. */
export function readLessons(root: string): Lesson[] {
  const path = join(root, LESSONS_PATH)
  if (!existsSync(path)) return []
  const raw = readJson(path, LESSONS_PATH)
  if (!isObject(raw) || raw.version !== 1 || !Array.isArray(raw.lessons))
    throw new UsageError(`${LESSONS_PATH}: must be {"version": 1, "lessons": […]}`)
  return raw.lessons as Lesson[]
}

/** True when the file is there and has the text. */
function enforces(root: string, { file, name }: Pick<Lesson, 'file' | 'name'>): boolean {
  const path = join(root, file)
  return existsSync(path) && statSync(path).isFile() && readFileSync(path, 'utf8').includes(name)
}

/** One problem for each lesson that is not complete, or that nothing enforces now. */
export function lessonProblems(root: string): string[] {
  return readLessons(root).flatMap((l, i) => {
    const at = text(l?.id) ? l.id : `lesson ${i + 1}`
    const bad = problemOf(l)
    if (bad) return [`${at}: ${bad}`]
    return enforces(root, l) ? [] : [`${at}: ${l.file} does not have "${l.name}"`]
  })
}

const nextId = (lessons: Lesson[]) =>
  `L-${Math.max(0, ...lessons.map(l => Number(/^L-(\d+)$/.exec(l.id)?.[1] ?? 0))) + 1}`

const placeKey = (s: Lesson['seen'][number]) => `${s.change} ${s.place}`

/** The lesson of a mistake that came back: the old places stay, and it needs a stronger level. */
function again(old: Lesson, next: Lesson): Lesson {
  if (LEVELS.indexOf(next.level) >= LEVELS.indexOf(old.level))
    throw new UsageError(
      `${old.id}: the mistake came back, so ${old.level} did not stop it. Use a stronger level: ${LEVELS.slice(0, LEVELS.indexOf(old.level)).join(', ') || 'none is left, so correct the design'}`,
    )
  const keys = new Set(old.seen.map(placeKey))
  return { ...next, seen: [...old.seen, ...next.seen.filter(s => !keys.has(placeKey(s)))] }
}

type Given = Omit<Lesson, 'id'> & { id?: string }

/** The lesson of a file, checked: its fields, its text, and that its file enforces it. */
function readGiven(root: string, path: string, name: string): Given {
  const raw = readJson(path, name)
  const bad = problemOf(raw)
  if (bad) throw new UsageError(`${name}: ${bad}`)
  const given = raw as Given
  const prose = fieldErrors([
    ['rule', given.rule],
    ['why', given.why],
  ])
  if (prose.length) throw new UsageError(`${name}: ${prose.join('; ')}`)
  if (!enforces(root, given))
    throw new UsageError(`${name}: ${given.file} does not have "${given.name}"`)
  return given
}

/** The fields of a lesson, in their order. JSON leaves out a field with no value. */
const lessonOf = (id: string, g: Given): Lesson => ({
  id,
  rule: g.rule,
  seen: g.seen,
  level: g.level,
  file: g.file,
  name: g.name,
  ...(g.why === undefined ? {} : { why: g.why }),
  ...(g.proof === undefined ? {} : { proof: g.proof }),
})

function writeLessons(root: string, lessons: Lesson[]): void {
  const target = join(root, LESSONS_PATH)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, `${JSON.stringify({ version: 1, lessons } satisfies Store, null, 2)}\n`)
}

/**
 * Adds the lesson of a file, or with the `id` of a lesson that is there, moves that lesson to a
 * stronger level. Writes nothing for a bad lesson.
 */
export function addLesson(root: string, path: string, name: string): Lesson {
  const given = readGiven(root, path, name)
  const lessons = readLessons(root)
  if (given.id === undefined) {
    const lesson = lessonOf(nextId(lessons), given)
    writeLessons(root, [...lessons, lesson])
    return lesson
  }
  const at = lessons.findIndex(l => l.id === given.id)
  if (at < 0) throw new UsageError(`${given.id} is not a lesson`)
  const lesson = again(lessons[at]!, lessonOf(given.id, given))
  writeLessons(root, lessons.with(at, lesson))
  return lesson
}
