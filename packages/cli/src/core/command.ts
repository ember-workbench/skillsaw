/** Where a command reads and writes. Tests give their own. */
export interface IO {
  cwd: string
  out(line: string): void
  err(line: string): void
  /** Reads the standard input to its end. Absent: the command has no input. */
  stdin?(): string
}

export interface Command {
  name: string
  /** One line for `skillsaw help`. */
  summary: string
  /** The text for `skillsaw <name> --help`: each action with its arguments and flags, one line each. */
  usage?: string
  /** Runs the command. Returns the exit code. A thrown `UsageError` prints as `error: …` with code 2. */
  run(argv: string[], io: IO): Promise<number> | number
}

// One class for the two packages: the CLI finds an error of the user with `instanceof`.
export { UsageError } from '@skillsaw/analysis'
