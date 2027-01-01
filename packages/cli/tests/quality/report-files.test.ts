// The files of a report: the findings, the accepted list, the page and the history.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { measure, type Run } from '@skillsaw/analysis'
import { exemptSection } from '../../src/quality/report-page'
import {
  checkReport,
  readAccepted,
  readFindings,
  readHistory,
  runFolder,
  writeReport,
} from '../../src/quality/report'
import { fakeRun, pyRepo, repoOf, treeOf, write } from './helpers'

describe('the files of a report', () => {
  const file = (value: unknown) => {
    const path = join(treeOf({}), 'f.json')
    writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value))
    return path
  }
  const accepted = { id: 'x', file: 'a.ts', reason: 'r', by: 'b' }
  const finding = { id: 'x', level: 'Nit', file: 'a.ts', evidence: 'e', fix: 'f' }

  it.each([
    [[null], 'accepted 1 (no id): must be an object'],
    [[accepted, { ...accepted, id: '' }], 'accepted 2 (): "id" is necessary'],
    [[{ ...accepted, file: '/a' }], 'accepted 1 (x): "file" must be a path inside the repo'],
    [[{ ...accepted, reason: 1 }], 'accepted 1 (x): "reason" is necessary'],
    [[{ ...accepted, by: '' }], 'accepted 1 (x): "by" is necessary'],
    [[{ ...accepted, line: 0 }], 'accepted 1 (x): "line" must be a line number'],
  ])('refuses the accepted list %j', (list, message) => {
    expect(() => readAccepted(file({ accepted: list }))).toThrow(message)
  })

  it('reads an accepted list with only the keys that it knows', () => {
    const full = { ...accepted, name: 'n', line: 3 }
    expect(readAccepted(file({ accepted: [{ ...full, more: 1 }, accepted] }))).toEqual([
      full,
      accepted,
    ])
    expect(readAccepted(file({}))).toEqual([])
    expect(() => readAccepted(file('null'))).toThrow('cannot read the accepted file')
  })

  it.each([
    [{}, 'must be an object with a "findings" list'],
    [{ findings: [null] }, 'finding 1 (no id): must be an object'],
    [{ findings: ['x'] }, 'finding 1 (no id): must be an object'],
    [{ findings: [{ ...finding, id: '' }] }, 'finding 1 (): "id" is necessary'],
    [{ findings: [{ ...finding, line: 1.5 }] }, 'finding 1 (x): "line" must be a line number'],
    [{ findings: [], commands: [{ command: 'c' }] }, 'commands 1 needs "command" and "result"'],
    [{ findings: [], interview: [null] }, 'interview 1 needs "question" and "answer"'],
  ])('refuses the findings file %j', (value, message) => {
    expect(() => readFindings(file(value))).toThrow(message)
  })

  it('gives each problem of a page', () => {
    const root = pyRepo()
    const { path } = writeReport(root, measure(root, { run: fakeRun(root) }), undefined, {
      run: fakeRun(root),
    })
    const page = readFileSync(path, 'utf8')
    const check = (from: string | RegExp, to: string) => {
      writeFileSync(path, page.replace(from, to))
      return checkReport(path)
    }
    const data = (json: string) =>
      check(/(<script[^>]*id="quality-data"[^>]*>)[\s\S]*?(<\/script>)/, `$1${json}$2`)
    expect(check('', '')).toEqual([])
    expect(check('<p class="lead">', '<p>')).toContain('the header has no p.lead')
    expect(check('id="quality-data"', 'id="x"')).toEqual(['script#quality-data is missing'])
    expect(check('id="q-trend"', 'id="x"')).toEqual(['#q-trend is missing'])
    expect(check('<!-- /skillsaw:style -->', '')).toContain(
      'the <!-- skillsaw:style --> block is missing',
    )
    expect(check(/(data-meta="status" data-status=)"\w+"/, '$1"odd"')).toContain(
      'data-status must be up, down or warn',
    )
    expect(check(/<h1[\s\S]*?<\/h1>/, '').join()).toContain('the page ')
    expect(data('{')[0]).toMatch(/^quality-data is not valid JSON: /)
    expect(data('{}')).toEqual([
      'quality-data: "schema" must be 1',
      'quality-data: the measurement has no score or no files',
      'quality-data: "history" must be a list',
      'quality-data: "findings" must be a list',
    ])
    expect(
      data(
        '{"schema":1,"m":{"score":{},"files":[]},"history":[],"findings":[{"id":"x","level":"Bad"}]}',
      ),
    ).toEqual([
      'quality-data: finding 1 has no file, evidence',
      'quality-data: finding 1 has a level that is not Important, Nit, Good',
    ])
    const noFiles = data('{"schema":1,"m":{"score":{}},"history":[],"findings":[]}')
    expect(noFiles).toEqual(['quality-data: the measurement has no score or no files'])
  })

  it('says that the health is not measured when no tool gives it', () => {
    const root = pyRepo()
    const run = fakeRun(root, [])
    const { path } = writeReport(root, measure(root, { run }), undefined, { run })
    const page = readFileSync(path, 'utf8')
    expect(page).toContain('<span class="tag">Not measured</span>')
    expect(page).toContain('0 runs of this branch.')
    expect(page).not.toContain('The health now is')
    expect(checkReport(path)).toEqual([])
  })

  it('gives the next number of a folder, and refuses a history that is not a list', () => {
    const root = treeOf({ 'd/a/x': '', 'd/a-02/x': '', 'd/a-b/x': '', 'd/b/x': '', 'd/c-09/x': '' })
    expect(runFolder(join(root, 'd'), 'a')).toBe('a-03')
    expect(runFolder(join(root, 'd'), 'b')).toBe('b-02')
    expect(runFolder(join(root, 'd'), 'c')).toBe('c-10')
    expect(runFolder(join(root, 'd'), 'e')).toBe('e')
    expect(runFolder(join(root, 'none'), 'a')).toBe('a')
    write(root, '.skillsaw/quality-history.json', '{"runs":1}')
    expect(() => readHistory(root)).toThrow('quality-history.json is not valid: no "runs" list')
  })

  it('writes a page outside the repo with no index, and the owner and the branch that git does not give', () => {
    const root = repoOf({ 'a.py': 'x = 1\n' }, { 'a.py': 'x = 2\n' })
    const inner = fakeRun(root)
    const run: Run = (cmd, args, opts) =>
      args.includes('user.name') || args.includes('--format=%cI') ? null : inner(cmd, args, opts)
    const m = { ...measure(root, { run }), branch: '---' }
    const out = join(root, 'out')
    const r = writeReport(root, m, undefined, { run, out, now: new Date('2026-12-02T10:00:00Z') })
    expect(r.path).toBe(join(out, 'index.html'))
    expect(r.summary.at(-1)).toBe(`Report: ${join(out, 'index.html')}`)
    const [point] = readHistory(root).runs
    expect(point).toMatchObject({ id: '2026-12-02-head', author: 'unknown' })
    expect(point).not.toHaveProperty('commitTime')
  })
})

describe('a report from the JSON of a measurement', () => {
  const root = pyRepo()
  const m = measure(root, { base: 'main', run: fakeRun(root) })
  const at = { file: 'sample.py', line: 1 }

  it('has each warning in the summary and in the page', () => {
    const line = 'The output of ruff was not readable.'
    const { path, summary } = writeReport(root, { ...m, warnings: [line] }, undefined, {
      owner: 'Dev',
    })
    expect(summary).toContain(`Warning: ${line}`)
    expect(readFileSync(path, 'utf8')).toContain(`<li>${line}</li>`)
  })

  it('has a rule of skillsaw as a Nit, and a rule of the repo config as Important', () => {
    const lint = { ...at, id: 'CQ-SIMP', name: '', limit: 0, value: 1, fix: 'f' }
    const violations = [
      { ...lint, measured: 'no-else-return' },
      { ...lint, measured: 'no-nested-ternary', skillsawRule: true },
    ] as unknown as typeof m.violations
    const { path } = writeReport(root, { ...m, violations }, undefined, { owner: 'Dev' })
    const page = readFileSync(path, 'utf8')
    const data = JSON.parse(/id="quality-data">([\s\S]*?)<\/script>/.exec(page)![1]!) as {
      findings: { level: string; measured: string; evidence: string }[]
    }
    expect(data.findings.map(f => `${f.level} ${f.measured}`)).toEqual([
      'Important no-else-return',
      'Nit no-nested-ternary',
    ])
    expect(data.findings[1]!.evidence).toContain(
      'A skillsaw rule that the repo config does not set.',
    )
  })

  it('has the exempt metrics, and no section with none', () => {
    const exempt = {
      ...at,
      name: 'task',
      id: 'CQ-PARAM',
      by: 'comment',
      reason: 'The queue calls it',
    }
    const exemptions = [exempt] as typeof m.exemptions
    const page = exemptSection({ ...m, exemptions })
    expect(page).toContain('Exempt metrics')
    expect(page).toContain('The queue calls it')
    expect(exemptSection({ ...m, exemptions: [] })).toBe('')
  })
})
