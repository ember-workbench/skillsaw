import type { IO } from './command'

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * Prints the result of the check of one page, in the form of each `check` command:
 * `<file>: ok`, or `<file>: N problems` and one indented line for each problem. A warning does not
 * fail the check: `<file>: ok (1 warning)` and a `warning:` line.
 * Returns true when the page has a problem.
 */
export function printCheck(
  io: IO,
  file: string,
  errors: string[],
  warnings: string[] = [],
): boolean {
  const head = errors.length ? count(errors.length, 'problem') : 'ok'
  io.out(`${file}: ${head}${warnings.length ? ` (${count(warnings.length, 'warning')})` : ''}`)
  for (const e of errors) io.out(`  - ${e}`)
  for (const w of warnings) io.out(`  - warning: ${w}`)
  return errors.length > 0
}
