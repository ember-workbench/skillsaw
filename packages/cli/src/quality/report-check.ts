import { existsSync, readFileSync } from 'node:fs'
import { UsageError } from '../core/command'
import { parse } from '../core/html'
import { pageRow } from '../core/index-page'
import { fieldErrors } from '../prose/prose'
import type { Measurement } from '@skillsaw/analysis'
import { LEVELS, SECTIONS, text, type Level } from './report-types'

/**
 * Validates a report page: the common header contract, the sections and the data of the report.
 *
 * @returns one line for each problem. An empty list: the page is correct.
 * @throws UsageError when the file is absent.
 */
export function checkReport(path: string): string[] {
  if (!existsSync(path)) throw new UsageError(`no file at ${path}`)
  const source = readFileSync(path, 'utf8')
  const doc = parse(source)
  const problems = [...markerProblems(source), ...rowProblems(path)]
  if (!doc.findAll('p', 'lead')[0]?.text().trim()) problems.push('the header has no p.lead')
  problems.push(...partProblems(doc))
  const data = doc.byId('quality-data')
  if (!data) return [...problems, 'script#quality-data is missing']
  return [...problems, ...dataProblems(data.text())]
}

const PARTS = ['q-score', 'q-matrix', 'q-findings', 'q-trend', 'q-graph']

/** The sections and the parts that the page does not have. */
const partProblems = (doc: ReturnType<typeof parse>): string[] => [
  ...SECTIONS.filter(id => doc.byId(id)?.tag !== 'section').map(id => `section#${id} is missing`),
  ...PARTS.filter(id => !doc.byId(id)).map(id => `#${id} is missing`),
]

function markerProblems(source: string): string[] {
  return ['skillsaw:style', 'skillsaw:script']
    .filter(
      marker => !source.includes(`<!-- ${marker} -->`) || !source.includes(`<!-- /${marker} -->`),
    )
    .map(marker => `the <!-- ${marker} --> block is missing`)
}

/** The problems of the header row of the page, as the index reads it. */
function rowProblems(path: string): string[] {
  const problems: string[] = []
  try {
    const row = pageRow(path, 'page')
    if (!row.status) problems.push('the status has no span.tag with text')
    if (!['up', 'down', 'warn'].includes(row.state))
      problems.push('data-status must be up, down or warn')
    if (!row.updated) problems.push('section#changelog has no row of date, author and change')
  } catch (err) {
    if (!(err instanceof UsageError)) throw err
    problems.push(err.message.replace(`${path} `, 'the page '))
  }
  return problems
}

/** The STE problems of the fix and the reason of each finding. The evidence is tool output: not in scope. */
function findingProse(findings: Record<string, unknown>[]): string[] {
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined)
  return fieldErrors(
    findings.flatMap((f, i): [string, string | undefined][] => [
      [`quality-data finding ${i + 1} fix`, str(f.fix)],
      [`quality-data finding ${i + 1} reason`, str(f.reason)],
    ]),
  )
}

function findingProblems(f: Record<string, unknown>, i: number): string[] {
  const problems: string[] = []
  const missing = ['id', 'file', 'evidence'].filter(k => !text(f[k]))
  if (missing.length) problems.push(`quality-data: finding ${i + 1} has no ${missing.join(', ')}`)
  if (!LEVELS.includes(f.level as Level))
    problems.push(`quality-data: finding ${i + 1} has a level that is not ${LEVELS.join(', ')}`)
  return problems
}

/** The problems of the JSON in `script#quality-data`. */
function dataProblems(json: string): string[] {
  try {
    return valueProblems(JSON.parse(json) as DataValue)
  } catch (err) {
    return [`quality-data is not valid JSON: ${(err as Error).message}`]
  }
}

interface DataValue {
  schema?: unknown
  m?: Partial<Measurement>
  findings?: Record<string, unknown>[]
  history?: unknown
}

function valueProblems(value: DataValue): string[] {
  const rules: [boolean, string][] = [
    [value.schema === 1, 'quality-data: "schema" must be 1'],
    [
      Boolean(value.m?.score) && Array.isArray(value.m?.files),
      'quality-data: the measurement has no score or no files',
    ],
    [Array.isArray(value.history), 'quality-data: "history" must be a list'],
    [Array.isArray(value.findings), 'quality-data: "findings" must be a list'],
  ]
  const problems = rules.filter(([ok]) => !ok).map(([, message]) => message)
  const { findings } = value
  if (!Array.isArray(findings)) return problems
  return [...problems, ...findings.flatMap(findingProblems), ...findingProse(findings)]
}
