// One saved report for each run, findings that the team accepted, and the summary lines.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { qualityCommand } from '../../src/commands/quality'
import { UsageError } from '../../src/core/command'
import { parse } from '../../src/core/html'
import { measure } from '@skillsaw/analysis'
import { checkReport, readFindings, writeReport } from '../../src/quality/report'
import { fakeRun, pyRepo, write } from './helpers'

const at = (hour: number) => new Date(`2026-12-02T${hour}:00:00Z`)
const data = (path: string) =>
  JSON.parse(parse(readFileSync(path, 'utf8')).byId('quality-data')!.text()) as Record<string, any>

function report(root: string, now: Date, findings?: object) {
  const m = measure(root, { base: 'main', run: fakeRun(root) })
  if (findings) write(root, 'review.json', JSON.stringify(findings))
  const review = findings ? readFindings(join(root, 'review.json')) : undefined
  return writeReport(root, m, review, { now, owner: 'Dev' })
}

describe('two reports of one branch on one day', () => {
  const root = pyRepo()
  const first = report(root, at(10))
  const second = report(root, at(11))
  const third = report(root, at(12))

  it('have one folder each, with a number from the second report', () => {
    const dir = join(root, 'docs/quality')
    expect(first.path).toBe(join(dir, '2026-12-02-feature-tangle/index.html'))
    expect(second.path).toBe(join(dir, '2026-12-02-feature-tangle-02/index.html'))
    expect(third.path).toBe(join(dir, '2026-12-02-feature-tangle-03/index.html'))
    for (const r of [first, second, third]) expect(checkReport(r.path)).toEqual([])
  })

  it('keep the page of the first report as it was', () => {
    expect(data(first.path).history).toHaveLength(1)
    expect(data(third.path).history).toHaveLength(3)
  })

  it('have one history point each, with the id of the folder', () => {
    const history = JSON.parse(readFileSync(join(root, '.skillsaw/quality-history.json'), 'utf8'))
    expect(history.runs.map((r: { id: string }) => r.id)).toEqual([
      '2026-12-02-feature-tangle',
      '2026-12-02-feature-tangle-02',
      '2026-12-02-feature-tangle-03',
    ])
  })

  it('have one row each in the index', () => {
    const index = readFileSync(join(root, 'docs/quality/index.html'), 'utf8')
    for (const id of ['feature-tangle"', 'feature-tangle-02"', 'feature-tangle-03"'])
      expect(index).toContain(`"id":"2026-12-02-${id}`)
  })

  it('have a short changelog row, so that the index does not cut it', () => {
    expect(readFileSync(third.path, 'utf8')).toMatch(
      /<td>2026-12-02<\/td><td>Dev<\/td><td>Measured <code>[0-9a-f]+<\/code>: health 46\.<\/td>/,
    )
  })

  it('uses no folder and no number with --no-save', () => {
    const m = measure(root, { base: 'main', run: fakeRun(root) })
    writeReport(root, m, undefined, { now: at(13), owner: 'Dev', save: false })
    expect(existsSync(join(root, 'docs/quality/2026-12-02-feature-tangle-04'))).toBe(false)
  })
})

describe('a report with an out folder', () => {
  const root = pyRepo()
  const out = join(root, '..', `out-${Date.now()}`)
  const m = measure(root, { base: 'main', run: fakeRun(root) })
  const r = writeReport(root, m, undefined, { now: at(10), owner: 'Dev', out })

  it('writes the page into the out folder only, so that the repo gets no report page', () => {
    expect(r.path).toBe(join(out, 'index.html'))
    expect(checkReport(r.path)).toEqual([])
    expect(existsSync(join(root, 'docs/quality'))).toBe(false)
  })

  it('still adds one history point, so that the next page shows the trend', () => {
    const history = JSON.parse(readFileSync(join(root, '.skillsaw/quality-history.json'), 'utf8'))
    expect(history.runs).toHaveLength(1)
  })

  it('gives the out path in the summary, and no page key: the page is not in the repo', () => {
    expect(r.summary.join('\n')).toContain(join(out, 'index.html'))
    expect(r.summary.some(l => l.startsWith('Page key:'))).toBe(false)
  })
})

describe('an accepted finding', () => {
  const ACCEPTED = [
    {
      id: 'CQ-CC',
      file: 'sample.py',
      name: 'tangled',
      reason: 'One arm for each token.',
      by: 'Ana',
    },
    { id: 'CQ-SIMP', file: 'sample.py', reason: 'The `else` shows the two cases.', by: 'Ana' },
  ]
  const root = pyRepo()
  const r = report(root, at(10), { findings: [], accepted: ACCEPTED })
  const findings = data(r.path).findings as Record<string, any>[]

  it('shows in the report as accepted, with its reason and who accepted it', () => {
    expect(findings.map(f => `${f.id} ${f.status ?? 'open'}`)).toEqual([
      'CQ-PARAM open',
      'CQ-CC accepted',
      'CQ-SIMP accepted',
    ])
    expect(findings[1]).toMatchObject({ reason: 'One arm for each token.', by: 'Ana' })
  })

  it('does not count as open, and still counts in the score', () => {
    expect(r.summary[0]).toBe('Health: 100 → 46 (DOWN)')
    expect(r.summary[1]).toBe('Findings: 1 Important, 0 Nit, 0 Good, 2 accepted')
    const history = JSON.parse(readFileSync(join(root, '.skillsaw/quality-history.json'), 'utf8'))
    expect(history.runs[0]).toMatchObject({ score: 46, important: 1, accepted: 2 })
  })

  it('can accept a finding of the review, by its line', () => {
    const other = pyRepo()
    const review = {
      findings: [
        { id: 'CQ-ENUM', level: 'Important', file: 'sample.py', line: 22, evidence: 'e', fix: 'f' },
      ],
      accepted: [
        { id: 'CQ-ENUM', file: 'sample.py', line: 22, reason: 'A wire value.', by: 'Ana' },
      ],
    }
    const page = report(other, at(10), review)
    expect(data(page.path).findings.find((f: any) => f.id === 'CQ-ENUM').status).toBe('accepted')
    expect(page.summary[1]).toBe('Findings: 3 Important, 0 Nit, 0 Good, 1 accepted')
  })

  it('needs a reason and a name', () => {
    const read = (entry: object) => {
      write(root, 'bad.json', JSON.stringify({ findings: [], accepted: [entry] }))
      return () => readFindings(join(root, 'bad.json'))
    }
    expect(read({ id: 'CQ-CC', file: 'sample.py', by: 'Ana' })).toThrow(/"reason"/)
    expect(read({ id: 'CQ-CC', file: 'sample.py', reason: 'r' })).toThrow(/"by"/)
    expect(read({ id: 'CQ-CC', file: 'sample.py', reason: 'r' })).toThrow(UsageError)
  })

  it('comes from the file of --accepted too, which the polish rounds keep', async () => {
    const repo = pyRepo()
    writeFileSync(join(repo, 'accepted.json'), JSON.stringify({ accepted: ACCEPTED }))
    const out: string[] = []
    const io = { cwd: repo, out: (l: string) => out.push(l), err: () => {} }
    const argv = ['report', '--base', 'main', '--no-save', '--accepted', 'accepted.json']
    expect(await qualityCommand(fakeRun(repo)).run(argv, io)).toBe(0)
    expect(out[1]).toBe('Findings: 1 Important, 0 Nit, 0 Good, 2 accepted')
  })
})

describe('the summary of a report', () => {
  it('says where the findings come from, so that the counts explain themselves', () => {
    const root = pyRepo()
    expect(report(root, at(10)).summary[2]).toBe(
      'Sources: 3 from the measurement, 0 from the review',
    )
  })
})

describe('the interview record', () => {
  it('shows text in backticks as code', () => {
    const root = pyRepo()
    const interview = [{ question: '`quality doctor` shows <b>', answer: 'Install `lizard`.' }]
    const html = readFileSync(report(root, at(10), { findings: [], interview }).path, 'utf8')
    expect(html).toContain('<td><code>quality doctor</code> shows &lt;b&gt;</td>')
    expect(html).toContain('<td>Install <code>lizard</code>.</td>')
  })
})

const gitOut = (root: string, ...args: string[]) =>
  execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()

describe('a report on a detached HEAD', () => {
  const root = pyRepo()
  gitOut(root, 'checkout', '-q', '--detach')
  const sha = gitOut(root, 'rev-parse', '--short=7', 'HEAD')
  const r = report(root, at(10))

  it('has the short commit SHA in its folder name, not `head`', () => {
    expect(r.path).toBe(join(root, `docs/quality/2026-12-02-${sha}/index.html`))
    expect(report(root, at(11)).path).toBe(
      join(root, `docs/quality/2026-12-02-${sha}-02/index.html`),
    )
  })

  it('says so in the summary, and gives the page key of the folder', () => {
    expect(r.summary.slice(-2)).toEqual([
      `Report: docs/quality/2026-12-02-${sha}/index.html (detached HEAD: the folder has the commit SHA, not a branch name)`,
      `Page key: quality/2026-12-02-${sha}`,
    ])
  })
})

describe('the time of a history point', () => {
  it('has the commit date of the measured head, and the build time as a second field', () => {
    const root = pyRepo()
    const r = report(root, at(10))
    const commitTime = gitOut(root, 'show', '-s', '--format=%cI', 'HEAD')
    const history = JSON.parse(readFileSync(join(root, '.skillsaw/quality-history.json'), 'utf8'))
    expect(history.runs[0]).toMatchObject({ time: '2026-12-02T10:00:00.000Z', commitTime })
    expect(data(r.path).history[0]).toMatchObject({ commitTime })
  })
})
