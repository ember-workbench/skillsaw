import type { Range } from '../git'
import type { Mutation, Survivor } from './mutate'

/** The code in one short line. */
function short(code: string): string {
  const line = code.replace(/\s+/g, ' ').trim()
  return line.length > 60 ? `${line.slice(0, 60)}…` : line
}

/** A title with its lines, after an empty line. No lines: nothing. */
const section = (title: string, lines: string[]) => (lines.length ? ['', title, ...lines] : [])

/** The lines of the survivors of one file as text, such as `2-5, 9`. They are in order. */
function rangesText(survivors: Survivor[]): string {
  const ranges: Range[] = []
  for (const { line, endLine } of survivors) {
    const last = ranges.at(-1)
    if (last && line <= last[1] + 1) last[1] = Math.max(last[1], endLine)
    else ranges.push([line, endLine])
  }
  return ranges.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ')
}

/** One line for each file. Each change of a line that no test runs has the same cause. */
const noTestLines = (survivors: Survivor[]) =>
  [...new Set(survivors.map(s => s.file))].map(
    file => `  ${file}: ${rangesText(survivors.filter(s => s.file === file))}`,
  )

const survivorLine = (s: Survivor) => `  ${s.file}:${s.line}  ${short(s.from)} → ${short(s.to)}`

/** The first line: how many changes had a test that failed. */
function firstLine({ base, files, counts, untested }: Mutation): string {
  const open = counts.survived + counts.noCoverage
  const all = open + counts.seen
  const title = `Mutation of the lines that changed against ${base}:`
  if (!files.length) return 'No changed line is code that a mutation tool can read.'
  if (open) return `${title} ${open} of ${all} change${all > 1 ? 's' : ''} had no test that failed.`
  if (all) return `${title} a test failed for each of the ${all} changes.`
  return untested.length
    ? `${title} no test ran.`
    : `The lines that changed against ${base} have nothing that a mutation tool can change.`
}

/** The result as text. */
export function mutationLines(m: Mutation): string[] {
  const of = (tested: boolean) => m.survivors.filter(s => s.tested === tested)
  return [
    firstLine(m),
    ...section('The tests run these lines, and no test failed:', of(true).map(survivorLine)),
    ...section('No test in the same package runs these lines:', noTestLines(of(false))),
    ...section(
      'No test in the same package reads these files:',
      m.untested.map(f => `  ${f}`),
    ),
    ...section(
      'Not checked:',
      m.notChecked.map(n => `  ${n.files.join(', ')}: ${n.why}`),
    ),
    ...section(
      'Notes:',
      m.notes.map(n => `  ${n}`),
    ),
    ...(m.survivors.length
      ? ['', 'This is advice. Some changes do not matter: read each line before you write a test.']
      : []),
  ]
}
