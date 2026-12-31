// The result of `quality doctor`: the measuring tools of each language in the repo, and the standard
// linters that the repo needs.
import { OWN } from './imports'
import { cached } from './measure-lint'
import { LIZARD_METRICS } from './measure-stats'
import { findTool, installHint, type Run } from './run'
import { languageOf, type Spec } from './spec'
import { standardLinters, type StandardLinter } from './standard'

/** One tool of a language, with the metrics that it measures. */
export interface DoctorTool {
  tool: string
  present: boolean
  metrics: string[]
  /** The install command. Only when the tool is absent. */
  install?: string
}

/** The tools of one language, and the metrics that no tool measures. */
export interface DoctorLanguage {
  id: string
  name: string
  tools: DoctorTool[]
  notMeasured: { metrics: string[]; why: string }[]
}

export interface Doctor {
  schema: 1
  languages: DoctorLanguage[]
  standard: StandardLinter[]
}

/** Finds the tools of the languages of the repo. `files`: the files that git tracks. */
export function doctorOf(spec: Spec, root: string, files: string[], run: Run): Doctor {
  const present = cached(id => id === OWN || findTool(spec, id, root, run) !== undefined)
  const install = cached(id => installHint(spec.tools[id]!, run, root))
  const row = (tool: string, metrics: string[]): DoctorTool => ({
    tool,
    present: present(tool),
    metrics,
    ...(present(tool) ? {} : { install: install(tool) }),
  })
  const languages = Object.entries(spec.languages)
    .filter(([id]) => files.some(f => languageOf(spec, f) === id))
    .map(([id, { name, linters, linterNote, coupling, couplingNote }]) => ({
      id,
      name,
      tools: [
        row('lizard', LIZARD_METRICS),
        ...linters.map(l => row(l.tool, Object.keys(l.rules))),
        ...(coupling ? [row(coupling.tool, ['CQ-COUP'])] : []),
      ],
      notMeasured: [
        ...(linterNote ? [{ metrics: ['CQ-BRANCH', 'CQ-SIMP'], why: `${linterNote}.` }] : []),
        ...(coupling ? [] : [{ metrics: ['CQ-COUP'], why: couplingNote ?? '' }]),
      ],
    }))
  return { schema: 1, languages, standard: standardLinters(spec, root, files, run) }
}
