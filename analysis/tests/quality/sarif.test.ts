// The reader of SARIF 2.1.0, the report format that the scanners share.
import { describe, expect, it } from 'vitest'
import { parseSarif } from '../../src/quality/sarif'

type Part = Record<string, unknown>
const at = (uri: string, startLine?: number) => ({
  physicalLocation: {
    artifactLocation: { uri },
    ...(startLine === undefined ? {} : { region: { startLine } }),
  },
})
const result = (more: Part = {}) => ({
  ruleId: 'r1',
  level: 'error',
  message: { text: 'A problem.' },
  locations: [at('src/a.ts', 7)],
  ...more,
})
const log = (results: unknown, driver: Part = {}, run: Part = {}) =>
  JSON.stringify({
    version: '2.1.0',
    runs: [{ tool: { driver: { name: 'scanner', ...driver } }, results, ...run }],
  })
const read = (text: string) => parseSarif(text, '/repo')

const ended = (executionSuccessful: boolean) =>
  log([result()], {}, { invocations: [{ executionSuccessful }] })
/** A report with two runs. The value of each: true when the tool ended the run. */
const twoRuns = (...values: boolean[]) =>
  JSON.stringify({ version: '2.1.0', runs: values.map(v => JSON.parse(ended(v)).runs[0]) })

describe('a SARIF report', () => {
  it('gives the rule, the severity, the place and the message of each finding', () => {
    expect(read(log([result()]))).toEqual([
      { rule: 'r1', severity: 'high', file: 'src/a.ts', line: 7, message: 'A problem.' },
    ])
    expect(read(log([]))).toEqual([])
  })

  it('takes the severity from the level: of the finding, of the rule, then warning', () => {
    const rules = [{ id: 'r1', defaultConfiguration: { level: 'note' } }]
    const severity = (more: Part, driver?: Part) => read(log([result(more)], driver))![0]!.severity
    expect(severity({ level: 'warning' })).toBe('medium')
    expect(severity({ level: 'note' })).toBe('low')
    expect(severity({ level: 'none' })).toBe('low')
    expect(severity({ level: undefined }, { rules })).toBe('low')
    expect(severity({ level: undefined })).toBe('medium')
  })

  it('takes the security score of the rule before the level', () => {
    const severity = (score: string) => {
      const rules = [{ id: 'r1', properties: { 'security-severity': score } }]
      return read(log([result({ level: 'warning' })], { rules }))![0]!.severity
    }
    expect(['9.0', '8.9', '7.0', '6.9', '4.0', '3.9'].map(severity)).toEqual([
      'critical',
      'high',
      'high',
      'medium',
      'medium',
      'low',
    ])
    expect(severity('unknown')).toBe('medium')
  })

  it('finds the rule by its index, and in an extension of the tool', () => {
    const scored = { id: 'r9', properties: { 'security-severity': '9.8' } }
    const byIndex = result({ ruleId: undefined, ruleIndex: 1 })
    expect(read(log([byIndex], { rules: [{ id: 'r0' }, scored] }))![0]).toMatchObject({
      rule: 'r9',
      severity: 'critical',
    })
    const text = JSON.parse(log([result({ ruleId: 'r9' })]))
    text.runs[0].tool.extensions = [{ name: 'pack', rules: [scored] }]
    expect(read(JSON.stringify(text))![0]!.severity).toBe('critical')
  })

  it('gives a path from the root of the repo', () => {
    const file = (uri: string) => read(log([result({ locations: [at(uri, 1)] })]))![0]!.file
    expect(file('./src/a.ts')).toBe('src/a.ts')
    expect(file('src/v./a.ts')).toBe('src/v./a.ts')
    expect(file('file:///repo/src/a%20b.ts')).toBe('src/a b.ts')
    expect(file('/repo/src/a.ts')).toBe('src/a.ts')
  })

  it('keeps a finding with no line, with no file or with a file of a different folder', () => {
    const places = [[at('pnpm-lock.yaml')], [], undefined, [at('file:///etc/x', 2)]]
    const found = read(log(places.map(locations => result({ locations }))))!
    expect(found.map(f => [f.file, f.line])).toEqual([
      ['pnpm-lock.yaml', null],
      [null, null],
      [null, null],
      ['/etc/x', 2],
    ])
  })

  it('leaves out a finding that the tool suppressed, and a result that is not a failure', () => {
    const results = [
      result({ suppressions: [{ kind: 'inSource' }] }),
      result({ suppressions: [{ kind: 'external', status: 'rejected' }], ruleId: 'kept' }),
      result({ suppressions: [], ruleId: 'kept too' }),
      result({ kind: 'pass' }),
      result({ kind: 'fail', ruleId: 'failed' }),
    ]
    expect(read(log(results))!.map(f => f.rule)).toEqual(['kept', 'kept too', 'failed'])
  })

  it('keeps a finding with no message', () => {
    expect(read(log([result({ message: undefined })]))![0]!.message).toBe('')
  })

  it('reads each run of the report', () => {
    const one = JSON.parse(log([result()]))
    one.runs.push(JSON.parse(log([result({ ruleId: 'r2' })])).runs[0])
    expect(read(JSON.stringify(one))!.map(f => f.rule)).toEqual(['r1', 'r2'])
    expect(read(twoRuns(true, true))).toHaveLength(2)
  })
})

describe('a report that is not readable', () => {
  it.each([
    ['no text', ''],
    ['text that is not JSON', 'error: no audit was performed'],
    ['JSON of a different kind', '[]'],
    ['a different version', log([]).replace('2.1.0', '1.0.0')],
    ['no run', JSON.stringify({ version: '2.1.0', runs: [] })],
    ['a run with no list of results', log(undefined)],
    ['a run that the tool did not end', ended(false)],
    ['a run that ended, then one that did not', twoRuns(true, false)],
  ])('gives undefined, and never zero findings: %s', (_, text) => {
    expect(read(text)).toBeUndefined()
  })
})
