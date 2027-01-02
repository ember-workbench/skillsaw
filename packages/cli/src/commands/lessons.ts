import { isAbsolute, join } from 'node:path'
import { flag, parseArgs, required, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { findMistakes, type Found, type Mistake } from '../lessons/find'
import { addLesson, lessonProblems, LESSONS_PATH, readLessons } from '../lessons/store'
import { realExec, type Exec } from '../polish/exec'
import { checkRepo, resolveRepo } from '../polish/post'

const USAGE = `skillsaw lessons <action>

  find [--min N] [--comments N] [--json] [--repo OWNER/NAME]
                       Print the mistakes that the reviews found: the findings of the polish rounds
                       (.skillsaw/polish/ and the ladders of tree.json) and, with --comments, the
                       last N review comments of people on GitHub. First the groups with the same
                       metric or review guide in --min changes or more (default 2), then the rest.
                       One change counts one time. It changes nothing.
  add --record FILE    Add a lesson to ${LESSONS_PATH}: the rule, where the mistake was, the
                       level, and the file and the name of what enforces it
                       (lessons/reference/lesson.md). With the "id" of a lesson that is there, the
                       mistake came back: the lesson then needs a stronger level.
  list [--json]        Print each lesson with what enforces it.
  check                Make sure that each lesson is complete and that its file still has the name.
                       Exit code 1 with a problem, for CI.`

const placeOf = (m: Mistake) => `${m.file}${m.line === undefined ? '' : `:${m.line}`}`
const line = (m: Mistake) => `  ${m.change}  ${placeOf(m)}  ${m.severity ?? 'comment'}: ${m.text}`

/** A number of a flag, `min` or more. */
function numberOf(args: Args, name: string, fallback: number, min: number): number {
  const value = flag(args, name)
  if (value === undefined) return fallback
  if (!/^\d+$/.test(value) || Number(value) < min)
    throw new UsageError(`--${name} must be a number, ${min} or more`)
  return Number(value)
}

/** The number of comments to read, and the repo that has them. */
function commentsOf(exec: Exec, args: Args, cwd: string) {
  const comments = numberOf(args, 'comments', 0, 0)
  if (!comments) return { comments, repo: undefined }
  const repo = flag(args, 'repo') ?? resolveRepo(exec, cwd)
  if (!repo) throw new UsageError('cannot find the GitHub repo: give --repo OWNER/NAME')
  return { comments, repo }
}

/** The groups, then the rest, as text. */
function foundLines({ groups, rest }: Found): string[] {
  const lines = [
    ...groups.flatMap(g => [`${g.rule}: in ${g.changes.length} changes`, ...g.mistakes.map(line)]),
    ...(rest.length ? [`Other mistakes (${rest.length})`, ...rest.map(line)] : []),
  ]
  return lines.length ? lines : ['no mistake is in the records']
}

function find(exec: Exec, args: Args, io: IO): number {
  checkRepo(args)
  const min = numberOf(args, 'min', 2, 1)
  const found = findMistakes(exec, io.cwd, { min, ...commentsOf(exec, args, io.cwd) })
  if (args.flags.json) io.out(JSON.stringify({ ...found, lessons: readLessons(io.cwd) }, null, 2))
  else for (const l of foundLines(found)) io.out(l)
  return 0
}

function list(args: Args, io: IO): number {
  const lessons = readLessons(io.cwd)
  if (args.flags.json) io.out(JSON.stringify(lessons, null, 2))
  else
    for (const l of lessons)
      io.out(`${l.id}  ${l.level}  ${l.file} "${l.name}"  ${l.rule} (seen ${l.seen.length})`)
  return 0
}

function add(args: Args, io: IO): number {
  const file = required(args, 'record')
  const l = addLesson(io.cwd, isAbsolute(file) ? file : join(io.cwd, file), file)
  io.out(`${l.id}: ${l.level}, ${l.file} "${l.name}"`)
  return 0
}

/** The `lessons` command with a given runner of git and gh. Tests give a fake. */
export function lessonsCommand(exec: Exec): Command {
  return {
    name: 'lessons',
    usage: USAGE,
    summary:
      'The mistakes that come back, and what enforces the rule of each one: lessons find | add --record FILE | list | check',
    run(argv, io) {
      const args = parseArgs(argv, { booleans: ['json'] })
      const action = args.positionals[0]
      if (action === 'find') return find(exec, args, io)
      if (action === 'add') return add(args, io)
      if (action === 'list') return list(args, io)
      if (action === 'check') return printCheck(io, LESSONS_PATH, lessonProblems(io.cwd)) ? 1 : 0
      throw new UsageError('use `lessons find`, `add`, `list` or `check`')
    },
  }
}

export const command: Command = lessonsCommand(realExec)
