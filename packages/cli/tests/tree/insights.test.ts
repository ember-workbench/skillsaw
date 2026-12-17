import { describe, expect, it } from 'vitest'
import type { Insight, Ladder, Rung, TreeFile } from '../../src/tree/core'
import {
  insightRecord,
  measure,
  putInsight,
  recurrence,
  recurrenceText,
} from '../../src/tree/insights'

const finding = { pass: 'Code review', severity: 'Nit', file: 'src/a.ts', state: 'fixed' }

const rung = (date: string, author = 'Dana Okafor (agent)', findings = [finding]): Rung => ({
  round: 1,
  date,
  author,
  url: 'https://claude.ai/artifact/x',
  head: 'abc1234',
  health: [70, 80],
  open: {},
  findings: findings.map(f => ({ ...f, finding: 'A console.log stays in src.' })),
})

const ladder = (pr: number, date: string, branch = `b-${pr}`): Ladder => ({
  title: `PR ${pr}`,
  branch,
  pr,
  state: 'merged',
  rungs: [rung(date)],
})

/** 21 polished PRs, #300 to #320, first polished on 2026-11-01 to 2026-11-21. */
const LADDERS: Record<string, Ladder> = Object.fromEntries(
  Array.from({ length: 21 }, (_, i) => [
    `polish/b-${300 + i}`,
    ladder(300 + i, `2026-11-${String(i + 1).padStart(2, '0')}`),
  ]),
)

const tree = (artifacts: Record<string, Ladder> = LADDERS, insights = {}): TreeFile => ({
  title: 'Knowledge base',
  owner: 'Dana Okafor',
  groups: [],
  place: {},
  published: {},
  artifacts,
  insights,
})

const ev = (pr: number, after = false) => ({
  ladder: `polish/b-${pr}`,
  round: 1,
  index: 0,
  ...(after ? { after } : {}),
})

const record = (over: Record<string, unknown> = {}) =>
  insightRecord({
    id: 'console-log-in-src',
    title: 'A console.log stays in src',
    kind: 'check',
    state: 'open',
    pr: 241,
    prUrl: 'https://github.com/o/r/pull/241',
    evidence: [ev(301), ev(302), ev(303), ev(304)],
    ...over,
  })

describe('insightRecord', () => {
  it('keeps only the known fields of the record, so no author goes into tree.json (NFR-3)', () => {
    const r = record({ author: 'Dana Okafor', login: 'dokafor' })
    expect(JSON.stringify(r)).not.toMatch(/author|Okafor|dokafor/)
    expect(r.evidence).toHaveLength(4)
  })

  it('refuses an id that is not a branch slug, a bad kind, a bad pr and a URL that is not https', () => {
    expect(() => record({ id: '../main' })).toThrow(/id/)
    expect(() => record({ kind: 'lint' })).toThrow(/kind/)
    expect(() => record({ state: 'merged' })).toThrow(/state/)
    expect(() => record({ pr: -1 })).toThrow(/pr/)
    expect(() => record({ prUrl: 'javascript:alert(1)' })).toThrow(/prUrl/)
    expect(() => record({ evidence: [{ ladder: 'polish/b-301', round: 1 }] })).toThrow(/evidence/)
  })
})

describe('putInsight', () => {
  it('records the group with its kind, the state open, the pull request and its 4 evidence keys (FR-8)', () => {
    const g = putInsight(tree(), record(), '2026-12-06')
    expect(g).toEqual({
      title: 'A console.log stays in src',
      kind: 'check',
      state: 'open',
      pr: 241,
      prUrl: 'https://github.com/o/r/pull/241',
      dates: { open: '2026-12-06' },
      evidence: [ev(301), ev(302), ev(303), ev(304)],
    })
  })

  it('gives a group that exists the new evidence and state, and keeps its title and kind (FR-8)', () => {
    const old = putInsight(
      tree(),
      record({ state: 'listed', pr: undefined, prUrl: undefined }),
      '2026-12-01',
    )
    const t = tree(LADDERS, { 'console-log-in-src': old })
    const r = record({ title: 'Other title', kind: 'rule', evidence: [ev(304), ev(305)] })
    const g = putInsight(t, r, '2026-12-06')
    expect(g.title).toBe('A console.log stays in src')
    expect(g.kind).toBe('check')
    expect(g.state).toBe('open')
    expect(g.pr).toBe(241)
    expect(g.dates).toEqual({ listed: '2026-12-01', open: '2026-12-06' })
    expect(g.evidence.map(e => e.ladder)).toEqual([
      'polish/b-301',
      'polish/b-302',
      'polish/b-303',
      'polish/b-304',
      'polish/b-305',
    ])
  })

  it('keeps the state of a group that exists when the record gives none (new evidence after a merge)', () => {
    const merged: Insight = { ...putInsight(tree(), record(), '2026-12-06'), state: 'merged' }
    const t = tree(LADDERS, { 'console-log-in-src': merged })
    const g = putInsight(
      t,
      insightRecord({ id: 'console-log-in-src', evidence: [ev(310, true)] }),
      '2026-12-09',
    )
    expect(g.state).toBe('merged')
    expect(g.evidence.at(-1)).toEqual(ev(310, true))
  })

  it('keeps an open group open when a later run records it as listed, so sync still reads #241 (FR-8)', () => {
    const open = putInsight(tree(), record(), '2026-12-06')
    const t = tree(LADDERS, { 'console-log-in-src': open })
    const r = record({ state: 'listed', pr: undefined, prUrl: undefined, evidence: [ev(305)] })
    const g = putInsight(t, r, '2026-12-07')
    expect(g.state).toBe('open')
    expect(g.pr).toBe(241)
    expect(g.dates).toEqual({ open: '2026-12-06' })
    expect(g.evidence.at(-1)).toEqual(ev(305))
  })

  it('keeps a merged group merged when a later run records it as open (FR-8)', () => {
    const merged: Insight = {
      ...putInsight(tree(), record(), '2026-12-06'),
      state: 'merged',
      dates: { open: '2026-12-06', merged: '2026-12-08' },
    }
    const t = tree(LADDERS, { 'console-log-in-src': merged })
    const g = putInsight(t, record(), '2026-12-09')
    expect(g.state).toBe('merged')
    expect(g.dates).toEqual({ open: '2026-12-06', merged: '2026-12-08' })
  })

  it('keeps a measured group measured, with its recurrence after, when a later run records it as listed (FR-9)', () => {
    const measured: Insight = {
      ...putInsight(tree(), record(), '2026-11-05'),
      state: 'measured',
      dates: { open: '2026-11-05', merged: '2026-11-11', measured: '2026-12-01' },
      recurrence: { before: [3, 10], after: [1, 10] },
    }
    const t = tree(LADDERS, { 'console-log-in-src': measured })
    const g = putInsight(t, record({ state: 'listed' }), '2026-12-09')
    expect(g.state).toBe('measured')
    expect(measure(g, LADDERS, '2026-12-09').recurrence!.after).toBeDefined()
  })

  it('refuses a dismissed group (FR-8)', () => {
    const t = tree(LADDERS, {
      'console-log-in-src': {
        title: 'x',
        state: 'dismissed',
        reason: 'No.',
        dates: {},
        evidence: [],
      },
    })
    expect(() => putInsight(t, record(), '2026-12-06')).toThrow(/dismissed/)
  })

  it('refuses an evidence key that is not a finding of a rung, and names it', () => {
    expect(() =>
      putInsight(tree(), record({ evidence: [{ ...ev(301), index: 3 }] }), '2026-12-06'),
    ).toThrow('polish/b-301 round 1 finding 3')
    expect(() => putInsight(tree(), record({ evidence: [ev(999)] }), '2026-12-06')).toThrow(
      'polish/b-999',
    )
  })

  it('needs a title, a kind and a state for a new group', () => {
    expect(() =>
      putInsight(tree(), insightRecord({ id: 'new-group', evidence: [ev(301)] }), '2026-12-06'),
    ).toThrow(/title, kind and state/)
  })
})

describe('recurrence (FR-9)', () => {
  /** Merged on 2026-11-11: #301 to #310 are the 10 before, #311 to #320 the 10 after. */
  const merged = (evidence: ReturnType<typeof ev>[]): Insight => ({
    title: 'The focus does not go back after a dialog closes',
    kind: 'rule',
    state: 'merged',
    pr: 210,
    dates: { open: '2026-11-05', merged: '2026-11-11' },
    evidence,
  })
  // #300 is outside the 10 before; #315 is in the group after the merge.
  const evidence = [ev(300), ev(303), ev(306), ev(310), ev(315, true)]

  it('counts 3 of the 10 before the merge and 1 of the 10 after, and the group is measured (FR-9)', () => {
    expect(recurrence(merged(evidence), LADDERS, '2026-11-11')).toEqual({
      before: [3, 10],
      after: [1, 10],
    })
    const g = measure(merged(evidence), LADDERS, '2026-12-06')
    expect(g.state).toBe('measured')
    expect(g.dates.measured).toBe('2026-12-06')
    expect(recurrenceText(g)).toBe('3 → 1 of 10 (−67%)')
  })

  it('gives "1 of 6 so far" with 6 polished PRs after the merge, and the state stays merged (FR-9)', () => {
    const six = Object.fromEntries(Object.entries(LADDERS).slice(0, 17))
    const g = measure(merged(evidence), six, '2026-12-06')
    expect(g.recurrence).toEqual({ before: [3, 10], after: [1, 6] })
    expect(g.state).toBe('merged')
    expect(recurrenceText(g)).toBe('3 of 10 → 1 of 6 so far')
  })

  it('skips the insights branches and the ladders with no pull request or no rung', () => {
    const extra: Record<string, Ladder> = {
      ...LADDERS,
      'polish/insights-x': ladder(400, '2026-11-12', 'insights/x'),
      'polish/no-pr': { ...ladder(401, '2026-11-12'), pr: undefined },
      'polish/no-rung': { ...ladder(402, '2026-11-12'), rungs: [] },
    }
    expect(recurrence(merged(evidence), extra, '2026-11-11')).toEqual({
      before: [3, 10],
      after: [1, 10],
    })
  })

  it('counts the before only, up to the day it gets, for a group that is not merged', () => {
    const open: Insight = { ...merged(evidence), state: 'open', dates: { open: '2026-11-05' } }
    const g = measure(open, LADDERS, '2026-11-15')
    expect(g.recurrence).toEqual({ before: [2, 10] })
    expect(recurrenceText(g)).toBe('2 of 10')
  })
})
