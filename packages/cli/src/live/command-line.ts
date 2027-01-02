// Splits a command of a step into words. No shell runs the command: a step starts one program with
// its arguments, so a scenario gives the same result on each machine.

import type { LiveSettings } from './settings'

/** A problem that a person can correct in the scenario. */
export class StepError extends Error {}

/** A word, a quoted part of a word, or the space between two words. */
const PART = /"((?:\\.|[^"\\])*)"|'([^']*)'|(\s+)|([^\s"']+)/gy
/** A part of the shell syntax that a person can expect to work. */
const SHELL = /^(?:[|&;<>]+|\d?>.*|\$[\w({].*)$|[|;]$/

/** The text of a part with its quotes removed. Undefined: the part is the space between two words. */
function textOf([, double, single, space, plain]: RegExpExecArray): string | undefined {
  if (space !== undefined) return undefined
  if (plain !== undefined && SHELL.test(plain))
    throw new StepError(
      `no shell runs the command, so "${plain}" has no function: put it in quotes`,
    )
  return double?.replace(/\\(["\\])/g, '$1') ?? single ?? plain
}

/** The words of a command, with the quotes removed. */
export function splitWords(command: string): string[] {
  const parts = [...command.trim().matchAll(PART)]
  if (parts.reduce((n, p) => n + p[0].length, 0) < command.trim().length)
    throw new StepError('a quote of the command has no end')
  const words = ['']
  for (const text of parts.map(textOf)) {
    if (text === undefined) words.push('')
    else words[words.length - 1] += text
  }
  return words
}

/**
 * The program and the arguments of a command. Only git and the programs of the config can run.
 *
 * @throws StepError when the command has shell syntax, or a different program.
 */
export function startOf(
  command: string,
  root: string,
  { programs }: LiveSettings,
): [string, ...string[]] {
  const [name = '', ...args] = splitWords(command)
  if (name === 'git') return ['git', ...args]
  if (!Object.hasOwn(programs, name))
    throw new StepError(
      `"${name}" is not a program of live.programs: use git or ${Object.keys(programs).join(', ')}`,
    )
  const [file, ...first] = splitWords(programs[name]!).map(w => w.replaceAll('{root}', root))
  return [file!, ...first, ...args]
}
