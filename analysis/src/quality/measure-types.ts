import { type Exemption } from './exempt'
import { type Direction } from './health'
import { type Language, type Metric, type Thresholds } from './spec'

/** A value at the base and at the head. `null`: not measured, or not there on that side. */
export interface Pair {
  before: number | null
  after: number | null
}

/** The metrics of one file on one side. For a function metric, the value is the highest of the file. */
export interface FileSide {
  loc: number | null
  functions: number | null
  cc: number | null
  floc: number | null
  param: number | null
  nest: number | null
  ce: number | null
  ca: number | null
  instability: number | null
}

export interface FileResult {
  path: string
  language: string
  /** A test file is measured, but it is not in the score and breaks no limit. */
  test: boolean
  added: boolean
  direction: Direction
  health: Pair
  base: FileSide | null
  head: FileSide
  /** The linter findings on changed lines for each metric ID, or `null` when the linter did not run. */
  lint: Record<string, number> | null
}

/** A limit that the change broke or made worse. */
export interface Violation {
  id: string
  file: string
  line: number | null
  name?: string
  /** True for a `<template>` of a `.gts` or `.gjs` file. */
  template?: true
  measured: string
  detail: string
  /** True for a linter rule that skillsaw adds and that the config of the repo does not enable. */
  skillsawRule?: true
  /** How to fix it. */
  fix: string
}

/** A violation as a step finds it. The last step adds the fix. */
export type Broken = Omit<Violation, 'fix'>

/** The meaning of the IDs in a measurement. A reader then needs no copy of `metrics.json`. */
export interface Legend {
  /** The health that a file must have. */
  healthy: number
  /** Each metric, with its default limit as text. `thresholds` has the limits of this measurement. */
  metrics: Pick<Metric, 'id' | 'name' | 'threshold' | 'measuredBy' | 'description' | 'fix'>[]
  /** The languages of the measured files. A note tells why a language has no value for a metric. */
  languages: Record<string, Pick<Language, 'name' | 'linterNote' | 'couplingNote'>>
}

/** A measuring tool that ran. */
export interface UsedTool {
  tool: string
  /** The folder where it ran, from the repo root. */
  dir: string
  /** `null`: the version is not readable. */
  version: string | null
}

export interface CouplingNode {
  id: string
  changed: boolean
  ce: Pair
  ca: Pair
  instability: Pair
}

export interface Measurement {
  schema: 1
  branch: string
  base: string
  baseSha: string
  head: string
  /**
   * The health of the change. `before`: each function, at the base, of the changed product
   * files. `after`: each function, now, of the same files and of the new files. One base and one
   * set of changed files thus give one `before`. `direction` is `NEW` with no `before`.
   */
  score: Pair & { delta: number | null; direction: Direction }
  files: FileResult[]
  overall: { base: FileSide | null; head: FileSide }
  violations: Violation[]
  /** The functions of the changed product files that lose the most points. */
  deductions: {
    file: string
    name: string
    line: number
    id: string
    value: number
    limit: number
    health: number
  }[]
  /** Each metric of a function that is not in the health: a comment or a framework signature. */
  exemptions: Exemption[]
  notMeasured: {
    language: string
    tool: string
    metrics: string[]
    /** The install command. Only when the tool is absent. */
    install?: string
    /** The cause, when the tool is present. */
    why?: string
  }[]
  /** Signs that the numbers are possibly not correct, for example output that was not readable. */
  warnings: string[]
  /** Changed files of a language that skillsaw does not measure. */
  skipped: string[]
  /** The source files in `skipped`: no tool reads their file type. */
  noTool: string[]
  coupling: {
    nodes: CouplingNode[]
    edges: { from: string; to: string; state: 'kept' | 'added' | 'removed' }[]
  } | null
  thresholds: Record<string, Thresholds>
  legend: Legend
  tools: UsedTool[]
}
