// The steps of a live scenario. They are all in the CLI, and a repo cannot add one: a step that the
// author of the change wrote could pass with a product that does not work.
import { StepError } from './command-line'
import type { LiveStep } from './feature'
import type { Run, Space } from './space'

/**
 * What a step does. `setup` makes the state. `run` starts the product. `result` checks what the last
 * command gave back. `effect` checks the files.
 */
type Kind = 'setup' | 'run' | 'result' | 'effect'

export interface Definition {
  kind: Kind
  /** The step as a person reads it in the help. `:` at the end: the text or the table comes below. */
  form: string
  pattern: RegExp
  /** True for an effect that reads a file as it is now, so it can be true before the run. */
  state?: boolean
  /** Does the step. Throws a StepError with the reason when it is not true. */
  act(space: Space, values: string[], step: LiveStep): void
}

const fail = (why: string): never => {
  throw new StepError(why)
}

const list = (paths: string[]) => paths.join(', ')

/** The last command. Each check of a result, or of a change, needs one. */
const last = (space: Space): Run => space.last ?? fail('no command ran before this step')

/** The files that the last command changed. */
function changed(space: Space): string[] {
  last(space)
  return space.changed()
}

/** The files that the last command changed, as the end of a message. */
function changes(space: Space): string {
  if (!space.last) return ''
  const paths = space.changed()
  return paths.length ? `; these files changed: ${list(paths)}` : '; no file changed'
}

function setup(space: Space, command: string): void {
  exitCode(space.run(command).code, 0)
}

function exitCode(code: number, want: number): void {
  if (code !== want) fail(`the exit code is ${code}, and not ${want}`)
}

function output(name: string, text: string, want: string, not: boolean): void {
  if (text.includes(want) === not)
    fail(`${name} ${not ? 'contains' : 'does not contain'} ${JSON.stringify(want)}`)
}

function exists(space: Space, path: string): string[] {
  const files = space.find(path)
  return files.length ? files : fail(`no file is at "${path}"${changes(space)}`)
}

function absent(space: Space, path: string): void {
  const files = space.find(path)
  if (files.length) fail(`a file is at "${path}": ${list(files)}`)
}

function content(space: Space, path: string, want: string, not: boolean): void {
  const has = exists(space, path).some(f => space.read(f).includes(want))
  if (has === not)
    fail(`the file "${path}" ${not ? 'contains' : 'does not contain'} ${JSON.stringify(want)}`)
}

function unchanged(space: Space): void {
  const paths = changed(space)
  if (paths.length) fail(`these files changed: ${list(paths)}`)
}

function onlyChanged(space: Space, step: LiveStep): void {
  const { other, missing } = space.compare(
    changed(space),
    (step.table ?? []).map(r => r[0]!),
  )
  if (other.length) fail(`these files also changed: ${list(other)}`)
  if (missing.length) fail(`these files did not change: ${list(missing)}`)
}

const COMMAND = '`(.+)`'
const PATH = '"([^"]+)"'
const TEXT = '(?: "(.*)"|:)'
const exact = (source: string) => new RegExp(`^${source}$`)

/** The text of the step, or the text below it. */
const wanted = (value: string | undefined, step: LiveStep) => value ?? step.doc!

/** The two steps of a text: it is there, and it is not there. */
function textSteps(
  kind: Kind,
  subject: string,
  source: string,
  check: (space: Space, values: string[], want: string, not: boolean) => void,
): Definition[] {
  return [false, true].map(not => {
    const verb = not ? 'does not contain' : 'contains'
    return {
      kind,
      form: `${subject} ${verb} "<text>"`,
      pattern: exact(`${source} ${verb}${TEXT}`),
      state: kind === 'effect',
      act: (space, values, step) => check(space, values, wanted(values.at(-1), step), not),
    }
  })
}

export const STEPS: Definition[] = [
  {
    kind: 'setup',
    form: 'a git repository',
    pattern: /^a git repository$/,
    act: space => space.makeRepo(),
  },
  {
    kind: 'setup',
    form: 'a copy of "<folder of the repo>"',
    pattern: exact(`a copy of ${PATH}`),
    act: (space, [path]) => space.copy(path!),
  },
  {
    kind: 'setup',
    form: 'a file "<path>" with:',
    pattern: exact(`a file ${PATH} with:`),
    act: (space, [path], step) => space.write(path!, step.doc!),
  },
  {
    kind: 'setup',
    form: 'the variable "<NAME>" is "<value>"',
    pattern: /^the variable "([A-Za-z_]\w*)" is "(.*)"$/,
    act: (space, [name, value]) => space.setVariable(name!, value!),
  },
  {
    kind: 'setup',
    form: 'I ran `<command>`',
    pattern: exact(`I ran ${COMMAND}`),
    act: (space, [command]) => setup(space, command!),
  },
  {
    kind: 'run',
    form: 'I run `<command>`',
    pattern: exact(`I run ${COMMAND}`),
    act: (space, [command]) => void space.run(command!),
  },
  {
    kind: 'run',
    form: 'I run `<command>` with the input:',
    pattern: exact(`I run ${COMMAND} with the input:`),
    act: (space, [command], step) => void space.run(command!, step.doc),
  },
  {
    kind: 'result',
    form: 'the exit code is <number>',
    pattern: /^the exit code is (\d+)$/,
    act: (space, [code]) => exitCode(last(space).code, Number(code)),
  },
  ...textSteps('result', 'the output', 'the output', (space, _, want, not) =>
    output('the output', last(space).stdout, want, not),
  ),
  ...textSteps('result', 'the error output', 'the error output', (space, _, want, not) =>
    output('the error output', last(space).stderr, want, not),
  ),
  {
    kind: 'effect',
    form: 'the file "<path>" exists',
    pattern: exact(`the file ${PATH} exists`),
    state: true,
    act: (space, [path]) => void exists(space, path!),
  },
  {
    kind: 'effect',
    form: 'the file "<path>" does not exist',
    pattern: exact(`the file ${PATH} does not exist`),
    state: true,
    act: (space, [path]) => absent(space, path!),
  },
  ...textSteps('effect', 'the file "<path>"', `the file ${PATH}`, (space, [path], want, not) =>
    content(space, path!, want, not),
  ),
  {
    kind: 'effect',
    form: 'no file changed',
    pattern: /^no file changed$/,
    act: space => unchanged(space),
  },
  {
    kind: 'effect',
    form: 'only these files changed:',
    pattern: /^only these files changed:$/,
    act: (space, _, step) => onlyChanged(space, step),
  },
]

/** The definition of a step, with the values of its text. Undefined: the CLI has no such step. */
export function definitionOf(
  step: LiveStep,
): { definition: Definition; values: string[] } | undefined {
  for (const definition of STEPS) {
    const m = definition.pattern.exec(step.text)
    if (m) return { definition, values: m.slice(1) }
  }
  return undefined
}

/** What must be below a step and is not there, or undefined. */
export function missingBelow(step: LiveStep): string | undefined {
  if (!step.text.endsWith(':')) return undefined
  if (step.text === 'only these files changed:')
    return step.table ? undefined : 'the step needs a table below it'
  return step.doc === undefined ? 'the step needs a text below it' : undefined
}
