import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { UsageError } from '../../src/core/command'
import { parse } from '../../src/core/html'
import { proseErrors } from '../../src/prose/prose'
import { measure, type Measurement } from '../../src/quality/measure'
import { checkReport, readFindings, writeReport } from '../../src/quality/report'
import { pageFill } from '../../src/quality/report-page'
import { loadSpec } from '../../src/quality/spec'
import type { RoundRecord } from '../../src/polish/record'
import { record } from '../polish/helpers'
import { fakeRun, pyRepo, write } from './helpers'

const FINDINGS = {
  owner: 'Review Bot',
  findings: [
    {
      id: 'CQ-ENUM',
      level: 'Important',
      file: 'sample.py',
      line: 22,
      evidence: '`if out == "":` </script><b>',
      fix: 'Use an enum.',
    },
    {
      id: 'CQ-CC',
      level: 'Nit',
      file: 'sample.py',
      line: 8,
      measured: 'CC 12 > 10',
      evidence: 'Five arms.',
      fix: 'Extract.',
    },
    { id: 'Long Method', level: 'Good', file: 'helper.py', evidence: 'Small.' },
  ],
  commands: [{ command: 'skillsaw quality measure', result: '3 limits broken' }],
  interview: [
    { question: 'Which role?', answer: 'Review' },
    { question: 'Which base?', answer: 'main', assumed: true },
    { question: 'Which limit?', answer: '10', source: 'Code: `.skillsaw/config.json:4`' },
    { question: 'Which rules?', answer: 'The team rules', source: 'CONTRIBUTING.md' },
  ],
}

function report(
  findings: object | null = FINDINGS,
  root = pyRepo(),
  now = new Date('2026-12-02T10:00:00Z'),
) {
  const m = measure(root, { base: 'main', run: fakeRun(root) })
  let file: string | undefined
  if (findings) {
    file = join(root, 'review.json')
    writeFileSync(file, JSON.stringify(findings))
  }
  return {
    root,
    m,
    ...writeReport(root, m, file ? readFindings(file) : undefined, { now, owner: 'Dev' }),
  }
}

const data = (path: string) =>
  JSON.parse(parse(readFileSync(path, 'utf8')).byId('quality-data')!.text()) as Record<string, any>

describe('readFindings', () => {
  const read = (value: unknown) => {
    const root = pyRepo()
    write(root, 'f.json', typeof value === 'string' ? value : JSON.stringify(value))
    return readFindings(join(root, 'f.json'))
  }
  it('reads a correct file', () => {
    expect(read(FINDINGS).findings).toHaveLength(3)
    expect(read({ findings: [] })).toMatchObject({ findings: [], commands: [], interview: [] })
  })
  it('accepts the example of the skill', () => {
    const example = join(
      import.meta.dirname,
      '../../../../skills/code-quality/reference/findings.example.json',
    )
    expect(readFindings(example)).toMatchObject({
      owner: 'Quality reviewer',
      findings: { length: 4 },
      interview: { length: 3 },
    })
  })
  it('refuses a level that it does not know', () => {
    expect(() =>
      read({ findings: [{ id: 'X', level: 'Blocker', file: 'a.py', evidence: 'e', fix: 'f' }] }),
    ).toThrow(/level/)
  })
  it('refuses a finding with no evidence, and a step down with no fix', () => {
    expect(() => read({ findings: [{ id: 'X', level: 'Nit', file: 'a.py', fix: 'f' }] })).toThrow(
      /evidence/,
    )
    expect(() =>
      read({ findings: [{ id: 'X', level: 'Nit', file: 'a.py', evidence: 'e' }] }),
    ).toThrow(/fix/)
  })
  it('refuses a file path outside the repo', () => {
    expect(() =>
      read({ findings: [{ id: 'X', level: 'Good', file: '../../etc/passwd', evidence: 'e' }] }),
    ).toThrow(UsageError)
  })
  it('refuses text that is not JSON, and a missing file', () => {
    expect(() => read('{')).toThrow(UsageError)
    expect(() => readFindings('/no/such/file.json')).toThrow(UsageError)
  })
})

describe('writeReport', () => {
  const r = report()

  it('writes the page into the quality folder, with the date and the branch', () => {
    expect(r.path).toBe(join(r.root, 'docs/quality/2026-12-02-feature-tangle/index.html'))
    expect(existsSync(r.path)).toBe(true)
  })

  it('obeys the header contract, so the index lists it', () => {
    const index = readFileSync(join(r.root, 'docs/quality/index.html'), 'utf8')
    expect(index).toContain('"id":"2026-12-02-feature-tangle"')
    expect(index).toContain('"state":"down"')
    expect(index).toContain('"author":"Review Bot"')
  })

  it('passes its own check', () => {
    expect(checkReport(r.path)).toEqual([])
  })

  it('writes the text of its own sections in STE', () => {
    const doc = parse(readFileSync(r.path, 'utf8'))
    for (const id of ['summary', 'glossary', 'trend', 'coupling'])
      expect(proseErrors(doc.byId(id)!), id).toEqual([])
  })

  it('finds text that is not STE in the fix of a finding, and skips the evidence', () => {
    const own = report()
    const page = readFileSync(own.path, 'utf8').replace(
      /("fix":")[^"]*(")/,
      '$1Use a lookup table, not a switch.$2',
    )
    writeFileSync(own.path, page)
    const problems = checkReport(own.path)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(/^quality-data finding \d+ fix: STE-CONTRAST/)
  })

  it('joins the findings of the review with the limits that the tools found', () => {
    const findings = data(r.path).findings as {
      id: string
      level: string
      line?: number
      source: string
    }[]
    expect(findings.map(f => `${f.level} ${f.id} ${f.source}`)).toEqual([
      'Important CQ-ENUM review',
      'Important CQ-PARAM tool',
      'Important CQ-SIMP tool',
      'Nit CQ-CC review',
      'Good Long Method review',
    ])
  })

  it('adds a code excerpt to a finding that has a line', () => {
    const f = data(r.path).findings[0]
    expect(f.excerpt.lines.join('\n')).toContain('if out == "":')
    expect(f.excerpt.start).toBe(20)
  })

  it('does not let the text of a finding close the data script', () => {
    expect(readFileSync(r.path, 'utf8')).not.toContain('</script><b>')
  })

  it('records the interview, with the assumptions marked', () => {
    const html = readFileSync(r.path, 'utf8')
    expect(html).toContain('Which role?')
    expect(html).toMatch(/Which role\?<\/td><td>[^<]*<\/td><td>User</)
    expect(html).toMatch(/Which base\?<\/td><td>[^<]*<\/td><td>Assumption</)
    expect(html).not.toMatch(/Asked|Assumed, not asked/)
  })

  it('shows the source of each interview row, as the other page kinds do', () => {
    const html = readFileSync(r.path, 'utf8')
    expect(html).toContain('<td>Code: <code>.skillsaw/config.json:4</code></td>')
    expect(html).toMatch(/Which rules\?<\/td><td>[^<]*<\/td><td>CONTRIBUTING\.md</)
    expect(html).toContain('<table class="interview">')
    const read = readFindings(join(r.root, 'review.json')).interview
    // The old `assumed: true` form reads as the source Assumption. No source: the user said it.
    expect(read.map(q => q.source)).toEqual([
      'User',
      'Assumption',
      'Code: `.skillsaw/config.json:4`',
      'CONTRIBUTING.md',
    ])
  })

  it('prints a short summary, with the page key of the report last (FR-3 of the Kiln links PRD)', () => {
    expect(r.summary).toEqual([
      'Health: 100 → 46 (DOWN)',
      'Findings: 3 Important, 1 Nit, 1 Good',
      'Sources: 2 from the measurement, 3 from the review (the review replaced 1 of the 3 broken limits)',
      'Not measured: nothing',
      'Report: docs/quality/2026-12-02-feature-tangle/index.html',
      'Page key: quality/2026-12-02-feature-tangle',
    ])
  })

  it('appends each run to the history file, and shows the runs of the branch as the trend', () => {
    const again = report(FINDINGS, r.root, new Date('2026-12-02T11:00:00Z'))
    const history = JSON.parse(readFileSync(join(r.root, '.skillsaw/quality-history.json'), 'utf8'))
    expect(history.runs).toHaveLength(2)
    expect(history.runs[0]).toMatchObject({
      branch: 'feature/tangle',
      score: 46,
      direction: 'DOWN',
      important: 3,
      nit: 1,
    })
    expect(data(again.path).history).toHaveLength(2)
    expect(readFileSync(again.path, 'utf8').match(/<tr><td>2026-12-02<\/td>/g)).toHaveLength(2)
  })

  it('does not let a Good finding hide a broken limit with the same id, file and line', () => {
    const good = { id: 'CQ-CC', level: 'Good', file: 'sample.py', line: 8, evidence: 'Clear arms.' }
    const page = report({ findings: [good] })
    const shown = (data(page.path).findings as Record<string, any>[]).map(
      f => `${f.level} ${f.id} ${f.source}`,
    )
    expect(shown).toContain('Important CQ-CC tool')
    expect(shown).toContain('Good CQ-CC review')
    expect(page.summary[2]).toBe('Sources: 3 from the measurement, 1 from the review')
    // The team can keep the limit: the measured finding then shows as accepted, and it stays in the report.
    const kept = {
      id: 'CQ-CC',
      file: 'sample.py',
      line: 8,
      reason: 'One arm for each token.',
      by: 'Ana',
    }
    const accepted = report({ findings: [good], accepted: [kept] })
    const cc = (data(accepted.path).findings as Record<string, any>[]).filter(f => f.id === 'CQ-CC')
    expect(cc.map(f => `${f.level} ${f.source} ${f.status ?? 'open'}`).sort()).toEqual([
      'Good review open',
      'Important tool accepted',
    ])
  })

  it('works with no findings file', () => {
    const plain = report(null)
    expect(checkReport(plain.path)).toEqual([])
    expect(plain.summary[1]).toBe('Findings: 3 Important, 0 Nit, 0 Good')
  })
})

describe('checkReport', () => {
  it('gives one line for each problem', () => {
    const r = report()
    const text = readFileSync(r.path, 'utf8')
    writeFileSync(r.path, text.replace('id="trend"', 'id="x"').replace(/<h1>[\s\S]*?<\/h1>/, ''))
    const problems = checkReport(r.path)
    expect(problems.some(p => p.includes('trend'))).toBe(true)
    expect(problems.some(p => p.includes('h1'))).toBe(true)
  })
  it('refuses a file that is absent', () => {
    expect(() => checkReport('/no/such.html')).toThrow(UsageError)
  })
})

describe('writeReport with a round record', () => {
  const root = pyRepo()
  const round = {
    ...(record() as RoundRecord),
    notes: ['The branch is now on the new head of its parent.'],
    guides: ['REVIEW.md'],
    passes: [{ pass: 'Simplify', checked: 'The new helpers.' }],
    verify: { by: 'a read-only subagent', result: 'corrected', notes: ['One count was false.'] },
  } as RoundRecord
  const m = measure(root, { base: 'main', run: fakeRun(root) })
  const { path } = writeReport(root, m, undefined, {
    now: new Date('2026-12-02T10:00:00Z'),
    owner: 'Dev',
    round,
  })
  const page = readFileSync(path, 'utf8')
  const section = parse(page).byId('round')!

  it('has a section for the round, and still passes its own check', () => {
    expect(section.tag).toBe('section')
    expect(checkReport(path)).toEqual([])
  })

  it('has each finding of the round with its state, also the fixed and the inline ones', () => {
    const text = section.text()
    expect(text).toContain('Polish round 2 of 5 · level medium')
    expect(text).toContain('The retry count does not go back to zero after a success.')
    expect(text).toContain('Fixed in 3f9c2ab')
    expect(text).toContain('Accepted: each branch is one job state.')
    expect(text).toContain('Not fixed: below the level')
  })

  it('has the checks, the notes, the guides, the gates and the verify result', () => {
    const text = section.text()
    for (const part of [
      'Simplify: no finding. Checked: The new helpers.',
      'The branch is now on the new head of its parent.',
      'REVIEW.md',
      'pnpm test: 212 passed, 0 failed',
      'a read-only subagent found errors, and the round corrected them. One count was false.',
    ])
      expect(text, part).toContain(part)
  })

  it('writes its own text in STE', () => {
    expect(proseErrors(section)).toEqual([])
  })

  it('has no round section with no record', () => {
    expect(report().path && parse(readFileSync(report().path, 'utf8')).byId('round')).toBeFalsy()
  })
})

describe('the folds and the hover cards of the report page', () => {
  const r = report()
  const doc = parse(readFileSync(r.path, 'utf8'))
  const folds = (id: string) => doc.byId(id)!.findAll('details', 'more')

  it('has no fold that is open, and Compact does not open the folds', () => {
    expect(doc.findAll('details').filter(d => 'open' in d.attrs)).toEqual([])
    expect(doc.findAll('main', 'sheet')[0]!.attrs['data-folds']).toBe('keep')
  })

  it('has each optional part in a fold with a Show label', () => {
    const labels = (id: string) => folds(id).map(d => d.findAll('summary')[0]!.text())
    expect(labels('summary')).toEqual(['Show where the points go'])
    expect(labels('findings')).toEqual(['Show the commands of the review'])
    expect(labels('trend')).toEqual(['Show the history'])
    expect(labels('coupling')).toEqual(['Show the graph'])
    expect(labels('glossary')).toEqual(['Show the glossary'])
    expect(labels('interview')).toEqual(['Show the questions'])
    expect(labels('changelog')).toEqual(['Show the changelog'])
    expect(folds('summary')[0]!.byId('q-deductions')).toBeDefined()
    expect(folds('trend')[0]!.byId('q-trend')).toBeDefined()
    expect(folds('coupling')[0]!.byId('q-graph')).toBeDefined()
  })

  it('has one line before the fold of the history, the coupling and the glossary', () => {
    const line = (id: string) => doc.byId(id)!.findAll('p')[0]!.text()
    expect(line('trend')).toBe('1 run of this branch. The health now is ' + r.m.score.after + '.')
    expect(line('coupling')).toMatch(/^\d+ modules? and \d+ imports? in the graph\.$/)
    expect(line('glossary')).toContain('on hover')
  })

  it('folds the list of what was not measured, and keeps a warning open: a warning is not optional', () => {
    const m = { ...r.m, warnings: ['The base has no commit.'], noTool: ['notes.xyz'] }
    const html = pageFill({
      m,
      review: undefined,
      findings: [],
      runs: [],
      owner: 'A',
      date: 'd',
      counts: '',
      health: '',
    }).NOT_MEASURED!
    const part = parse(html)
    const list = part.findAll('details', 'more')[0]!
    expect(list.findAll('summary')[0]!.text()).toBe('Show what was not measured')
    expect(list.text()).toContain('notes.xyz')
    expect(list.text()).not.toContain('The base has no commit.')
    expect(part.text()).toContain('The base has no commit.')
  })

  it('takes the text of a metric from the measurement: a newer analysis can have a new metric', () => {
    const root = pyRepo()
    const m = measure(root, { base: 'main', run: fakeRun(root) })
    const metric = {
      id: 'CQ-NEW',
      name: 'A new metric',
      threshold: '≤ 3',
      measuredBy: 'newtool',
      description: 'The text of the new metric.',
    }
    const legend = { ...m.legend, metrics: [...m.legend.metrics, metric] }
    const violation = {
      id: 'CQ-NEW',
      file: 'sample.py',
      line: 8,
      measured: '4 > 3',
      detail: 'It has 4.',
      fix: 'The fix of the new metric.',
    }
    const { path } = writeReport(root, { ...m, legend, violations: [violation] }, undefined)
    const page = readFileSync(path, 'utf8')
    const card = parse(page).byId('tip-CQ-NEW')!.text()
    for (const text of ['A new metric', '≤ 3', 'newtool', 'The text of the new metric.'])
      expect(card).toContain(text)
    expect(page).toContain('The fix of the new metric.')
    // The legend is in the cards and in the glossary: the data of the page does not repeat it.
    expect(page).not.toContain('"legend"')
  })

  it('has a hidden card for each metric, with its meaning, limit, tool and fix', () => {
    const tips = doc.byId('sk-tips')!
    expect('hidden' in tips.attrs).toBe(true)
    for (const metric of loadSpec().metrics) {
      const card = doc.byId(`tip-${metric.id}`)!
      expect(card, metric.id).toBeDefined()
      const text = card.text()
      expect(text).toContain(metric.name)
      expect(text).toContain(metric.measuredBy)
      if (metric.fix) expect(text).toContain(metric.fix)
    }
    expect(doc.byId('tip-CQ-CC')!.text()).toContain('≤ 10')
    expect(doc.byId('tip-direction')!.text()).toContain('UP')
    expect(doc.byId('tip-functions')!.text()).toContain('functions')
    expect(proseErrors(doc.byId('tip-direction')!)).toEqual([])
    expect(proseErrors(doc.byId('tip-functions')!)).toEqual([])
  })
})

describe('a measurement of an older CLI', () => {
  it('gives a clear error, and writes no page and no history point', () => {
    const root = pyRepo()
    const { legend: _, ...old } = measure(root, { base: 'main', run: fakeRun(root) })
    expect(() => writeReport(root, old as Measurement, undefined, { owner: 'Dev' })).toThrow(
      new UsageError(
        'The measurement has no "legend". Measure again with this version of skillsaw.',
      ),
    )
    expect(existsSync(join(root, 'docs/quality'))).toBe(false)
    expect(existsSync(join(root, '.skillsaw/quality-history.json'))).toBe(false)
  })
})
