// The result of `quality doctor`: the measuring tools of each language in the repo, the standard
// linters that the repo needs, and the metrics with their limits.
import { qualityConfig } from '../core/config'
import { OWN } from './imports'
import { legendOf } from './legend'
import { cached } from './measure-lint'
import { LIZARD_METRICS } from './measure-stats'
import type { Measurement } from './measure-types'
import { findTool, installHint, type Run } from './run'
import { languageOf, thresholdsFor, type Spec } from './spec'
import { standardLinters, type StandardLinter } from './standard'
import { skipsOf } from './standard-skip'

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

/** `legend` and `thresholds` are as in a measurement, for all languages. */
export interface Doctor extends Pick<Measurement, 'legend' | 'thresholds'> {
  schema: 1
  languages: DoctorLanguage[]
  standard: StandardLinter[]
  /** The linters and the rules that the team skips, each with the reason. */
  skips: Record<string, string>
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
  // Each language, not only those with a file: an agent reads the limits before it writes the first file.
  const ids = Object.keys(spec.languages)
  const quality = qualityConfig(root)
  const skips = skipsOf(spec, root, quality)
  return {
    schema: 1,
    languages,
    standard: standardLinters({ spec, root, run, skips }, files),
    skips: Object.fromEntries(skips),
    legend: legendOf(spec, ids),
    thresholds: Object.fromEntries(ids.map(id => [id, thresholdsFor(spec, id, quality)])),
  }
}

/** The metrics and the limits of each language, as two Markdown tables. */
export function limitLines({ legend, thresholds }: Doctor): string[] {
  return [
    '',
    'Metrics',
    '| ID | Metric | Default limit | Measured by |',
    '|----|--------|---------------|-------------|',
    ...legend.metrics.map(m => `| ${m.id} | ${m.name} | ${m.threshold} | ${m.measuredBy} |`),
    '',
    'Limits of each language, with the values of the team. They win over a default limit.',
    '| Language | CQ-CC | CQ-FLOC | CQ-FLOC of a template | CQ-PARAM | CQ-NEST | CQ-LOC | CQ-COUP |',
    '|----------|-------|---------|-----------------------|----------|---------|--------|---------|',
    ...Object.entries(thresholds).map(([id, t]) => {
      const values = [t.cc, t.floc, t.tfloc, t.param, t.nest, t.loc]
      const coupling = `${t.coupDelta}, ${t.coupImporters} importers`
      return `| ${legend.languages[id]!.name} (\`${id}\`) | ${[...values, coupling].join(' | ')} |`
    }),
  ]
}
