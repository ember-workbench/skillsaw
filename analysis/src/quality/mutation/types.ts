import type { Range } from '../git'
import type { Run } from '../run'

/** A changed file. `lines`: the changed lines, or `null` for a new file. */
export interface Changed {
  file: string
  lines: Range[] | null
}

/** One change that a tool made in the code, and what the tests did. */
export interface Mutant {
  /** From the root of the repo. */
  file: string
  /** `null`: the tool does not give the line of a change that a test saw. */
  lines: Range | null
  /** `seen`: a test failed, or the tests did not end. `other`: the change tells nothing. */
  status: 'seen' | 'survived' | 'noCoverage' | 'other'
  /** The name that the tool gives to this kind of change. */
  mutator: string
  /** The code, and what the tool put in its place. */
  from: string
  to: string
}

/** One run of a tool: the changed files that it reads, in the folder where it runs. */
export interface Job {
  root: string
  run: Run
  /** The folder of the config or the manifest, from the root. */
  dir: string
  changed: Changed[]
  /** The commit of the base. */
  sha: string
  /** An empty folder for the report. So a report of an earlier run is never the result. */
  tmp: string
}

/** What a run gives. `no tests`: no test reads the files, and the tool names no change. */
export type Result = { mutants: Mutant[]; notRead?: string[]; note?: string } | 'no tests'

/** Why a run failed, when the command that a person can run does not show it. */
export interface Failure {
  cause: string
}

/** A mutation tool. Each one has the same work: start it, then read its report. */
export interface Runner {
  /** The key in `tools` of `assets/metrics.json`. */
  tool: string
  /** The name for a person. */
  name: string
  /** The files that the tool reads. */
  reads: RegExp
  /** True for a folder where the tool can run, from the names of its files. */
  isHome(names: string[]): boolean
  /** What to make when no folder above a file is a home. */
  setup: string
  /** The folder that the tool writes in its home. Product code can have the same name in a different place. */
  work?: string
  /** What to change when a run fails for a known reason. `stdout`: what the run printed. */
  advice?(stdout: string): string | undefined
  /** The arguments. `cause`: a command that shows why a run failed, when the arguments need `tmp`. */
  start(job: Job): { args: string[]; cause?: string }
  /** `undefined`: the run gave no result. That is never the same as no changes. */
  read(
    job: Job,
    printed: { code: number; stdout: string },
    bin: string,
  ): Result | Failure | undefined
}
