import { describe, expect, it } from 'vitest'
import {
  answerProblem,
  choicesFor,
  cleanRecord,
  effectiveAnswers,
  linkOk,
  reviewMarkdown,
  setName,
  stepSince,
  summarize,
  timeOk,
  TEXT_LIMIT,
  valueProblem,
  type Answer,
  type ResponseRecord,
  type Review,
  type Step,
} from '../../src/design-review/core'

const step = (over: Partial<Step>): Step => ({
  id: 's',
  section: '',
  type: 'text',
  title: 'T',
  prompt: 'P',
  variants: [],
  ...over,
})
const review = (steps: Step[], over: Partial<Review> = {}): Review => ({
  title: 'A review',
  purpose: 'P',
  owner: 'Sam',
  status: 'open',
  rounds: [],
  steps,
  interview: [],
  changelog: [],
  ...over,
})
const answer = (value: unknown, note?: unknown): Answer =>
  ({ value, note, time: '2026-12-03T10:00:00Z' }) as Answer
const record = (reviewer: string, value: unknown, over: Partial<ResponseRecord> = {}) => ({
  reviewer,
  role: 'design',
  round: 1,
  answers: { s: answer(value) },
  updated: '2026-12-03T10:00:00Z',
  ...over,
})

const pick = step({ type: 'pick', choices: ['Red', 'Blue'] })
const rank = step({ type: 'rank', choices: ['Speed', 'Cost'] })
const scale = step({ type: 'scale', scale: { low: 'bad', high: 'good' } })
const now = step({ type: 'compare', variants: [{ key: 'now', label: 'Now' }] })

describe('the choices of a step', () => {
  it('gives the choices of each step type', () => {
    const ids = (s: Step, over?: Partial<Review>) => choicesFor(review([s], over), s).map(c => c.id)
    expect(ids(pick)).toEqual(['Red', 'Blue'])
    expect(ids(step({ type: 'pick' }))).toEqual([])
    expect(ids(scale)).toEqual(['1', '2', '3', '4', '5'])
    expect(ids(rank)).toEqual([])
    expect(ids(step({ type: 'text' }))).toEqual([])
    expect(ids(now)).toEqual(['proposed', 'current', 'change'])
    expect(ids(step({ type: 'compare', verdicts: 'proposal' }))).toEqual([
      'accept',
      'change',
      'reject',
    ])
    const own = { mine: [{ id: 'x', label: 'X' }] }
    expect(ids(step({ type: 'compare', verdicts: 'mine' }), { verdicts: own })).toEqual(['x'])
    expect(ids(step({ type: 'compare', verdicts: 'toString' }), { verdicts: own })).toEqual([])
    expect(ids(step({ type: 'compare', variants: [{ key: 'A', label: 'a' }] }))).toEqual([
      'A',
      'none',
    ])
  })

  it('names the verdict set from the keys', () => {
    const name = (...keys: string[]) =>
      setName(step({ variants: keys.map(key => ({ key, label: key })) }))
    expect([
      name('now'),
      name('proposed'),
      name('proposal'),
      name('proposal', 'B'),
      name(),
    ]).toEqual(['now-proposed', 'now-proposed', 'proposal', 'options', 'options'])
  })
})

describe('the problems of an answer', () => {
  it.each([
    ['no answer', pick, undefined, 'no answer'],
    ['an answer that is a text', pick, 'Red', 'no answer'],
    ['no value', pick, answer(undefined), 'no answer'],
    ['a blank value', pick, answer('  '), 'no answer'],
    ['a list for a pick', pick, answer(['Red']), 'the answer has the wrong type'],
    [
      'a value that is not a choice',
      pick,
      answer('Green'),
      'the answer is not a choice of the step',
    ],
    ['a choice', pick, answer('Red'), ''],
    ['a number for a scale', scale, answer(3), ''],
    ['a number out of the scale', scale, answer(6), 'the answer is not a choice of the step'],
    ['a text for a rank', rank, answer('Speed'), 'the answer has the wrong type'],
    ['a list with a number', rank, answer(['Speed', 1]), 'the answer has the wrong type'],
    ['a part of the order', rank, answer(['Speed']), 'put each choice in the order'],
    ['a choice two times', rank, answer(['Speed', 'Speed']), 'put each choice in the order'],
    ['the order', rank, answer(['Cost', 'Speed']), ''],
    [
      'a rank with no choices',
      step({ type: 'rank' }),
      answer(['x']),
      'put each choice in the order',
    ],
    ['a number for a text', step({}), answer(5), 'the answer has the wrong type'],
    ['a text at the limit', step({}), answer('x'.repeat(TEXT_LIMIT)), ''],
    [
      'a long text',
      step({}),
      answer('x'.repeat(TEXT_LIMIT + 1)),
      'the text is over 4000 characters',
    ],
  ])('%s', (_, s, a, want) => {
    expect(valueProblem(review([s]), s, a as Answer)).toBe(want)
    expect(answerProblem(review([s]), s, a as Answer)).toBe(want)
  })

  it('needs a note only for a choice with a note', () => {
    const problem = (value: string, note?: string) =>
      answerProblem(review([now]), now, answer(value, note))
    expect(problem('proposed')).toBe('')
    expect(problem('change')).toBe('a note is necessary for "Needs change"')
    expect(problem('change', '  ')).toBe('a note is necessary for "Needs change"')
    expect(problem('change', 'why')).toBe('')
  })
})

describe('cleanRecord', () => {
  const clean = (r: unknown) => cleanRecord(review([pick]), r as ResponseRecord, Date.now())

  it('refuses what is not a record, and a role that it does not know', () => {
    expect(clean(null)).toEqual({ record: null, dropped: ['not a record'] })
    expect(clean('x')).toEqual({ record: null, dropped: ['not a record'] })
    expect(clean(record('a', 'Red', { role: 'boss' }))).toEqual({
      record: null,
      dropped: ['the role "boss" is not one of engineer, design, product, other'],
    })
  })

  it('keeps the valid answers, and tells why it drops each other one', () => {
    const drop = (a: unknown) => clean(record('a', 0, { answers: { s: a as Answer } })).dropped
    expect(drop(answer('Red', 5))).toEqual(['s: the note is not text'])
    expect(drop(answer('Red', 'x'.repeat(TEXT_LIMIT + 1)))).toEqual([
      's: the note is over 4000 characters',
    ])
    expect(drop(null)).toEqual(['s: no answer'])
    expect(clean(record('a', 0, { answers: { t: answer('Red') } })).dropped).toEqual([
      't: no such step in the review',
    ])
    expect(clean(record('a', 0, { answers: undefined, updated: '2999-01-01T00:00:00Z' }))).toEqual({
      record: record('a', 0, { answers: {}, updated: '' }),
      dropped: [],
    })
    const kept = clean(record('a', 0, { answers: { s: { value: 'Red', note: '' } as Answer } }))
    expect(kept.record!.answers).toEqual({ s: { value: 'Red', time: '' } })
    const noted = clean(
      record('a', 0, { answers: { s: { value: 'Red', note: 'n', time: 5 as never } } }),
    )
    expect(noted.record!.answers).toEqual({ s: { value: 'Red', note: 'n', time: '5' } })
  })

  it('reads only an ISO time that is not later than the limit', () => {
    const at = Date.parse('2026-12-03T10:00:00Z')
    expect(timeOk('2026-12-03T10:00:00Z', at)).toBe(true)
    expect(timeOk('2026-12-03T10:00:01Z', at)).toBe(false)
    expect(timeOk('2026-13-40T10:00:00Z', Infinity)).toBe(false)
    expect(timeOk('3 Dec 2026', Infinity)).toBe(false)
    expect(timeOk(5, Infinity)).toBe(false)
  })
})

describe('linkOk', () => {
  it.each([
    ['https://a.dev/x', true],
    ['http://localhost:3000', true],
    ['http://127.0.0.1/x', true],
    ['http://a.dev', false],
    ['http://relative.invalid/x', false],
    ['../a.html#x', true],
    ['//a.dev/x', false],
    ['mailto:a@b.c', false],
    ['http://[', false],
    ['a b', false],
    ['a\\b', false],
    [5, false],
  ])('%s is %s', (href, ok) => {
    expect(linkOk(href)).toBe(ok)
  })
})

describe('the rounds and the results', () => {
  it('takes the answer of the newest round, in each order of the records', () => {
    const rounds = [1, 2].map(n => ({ n, opened: '', hashes: { s: 'same' } }))
    const r = review([pick], { rounds })
    const records = [
      record('a', 'Red', { round: 2 }),
      record('a', 'Blue', { round: 1 }),
      record('b', 'Red', { round: 1 }),
      record('b', 'Blue', { round: 2 }),
      record('c', 'Red', { answers: {} }),
    ]
    expect(effectiveAnswers(r, records, 's').map(f => f.answer.value)).toEqual(['Red', 'Blue'])
    rounds[1]!.hashes.s = 'new'
    expect(stepSince(r, 's')).toBe(2)
    expect(effectiveAnswers(r, [records[1]!], 's')).toEqual([])
    expect(stepSince(r, 'toString')).toBe(0)
  })

  it('writes the results of a rank, a scale and a text', () => {
    const md = (s: Step, ...values: unknown[]) =>
      reviewMarkdown(
        review([s]),
        values.map((v, i) => record(`name:R${i}`, v, { answers: { s: answer(v, 'n') } })),
      )
    expect(md(rank, ['Cost', 'Speed'])).toBe(
      '### T\n\n*Step `s`, rank.* P\n\n**Choices:**\n\n- Speed\n- Cost\n\n**Results:** 1 answer\n\n- Speed first: 0\n- Cost first: 1\n- Note (design, R0, Cost > Speed): n',
    )
    expect(md(scale, 1, '5')).toContain(
      '**Scale:** 1 is bad, 5 is good.\n\n**Results:** 2 answers, split\n\n- 1: 1\n- 2: 0',
    )
    expect(md(step({ type: 'scale' }), 1)).toContain('**Choices:**\n\n- 1\n- 2')
    expect(md(step({}), 'Hi')).toContain(
      '**Results:** 1 answer\n\n- Note (design, R0, Hi): n\n- design, R0: Hi',
    )
    expect(md(step({ type: 'rank' }))).not.toContain('Choices')
  })

  it('gives the most common choice, and "" with no answer', () => {
    const top = (...values: string[]) =>
      summarize(
        review([pick]),
        values.map((v, i) => record(`r${i}`, v)),
      )[0]!
    expect([top().top, top('Blue').top, top('Red', 'Blue').top]).toEqual(['', 'Blue', 'Red'])
    expect([top('Red').split, top('Red', 'Blue').split]).toEqual([false, true])
  })
})

describe('the Markdown of a step', () => {
  it('writes each kind of stage, and no stage for a kind that it does not know', () => {
    const stage = (s: object) =>
      reviewMarkdown(
        review([step({ variants: [{ key: 'A', label: 'L', stage: s as never }] })]),
      ).split('#### A: L')[1]
    expect(stage({ kind: 'code', text: 'a ```` b' })).toBe('\n\n`````\na ```` b\n`````')
    expect(stage({ kind: 'code' })).toBe('\n\n```\n\n```')
    expect(stage({ kind: 'mermaid' })).toBe('\n\n```mermaid\n\n```')
    expect(stage({ kind: 'text', text: ' words ' })).toBe('\n\nwords')
    expect(stage({ kind: 'text' })).toBe('')
    expect(stage({ kind: 'image', src: 'a b.png', alt: 'The [x]' })).toBe(
      '\n\n![The \\[x\\]](<a b.png>)',
    )
    expect(stage({ kind: 'image' })).toBe('\n\n![]()')
    expect(stage({ kind: 'url', src: 'https://a.dev' })).toBe(
      '\n\n[Page: https://a.dev](https://a.dev)',
    )
    expect(stage({ kind: 'constructor' })).toBe('')
  })

  it('writes the reason, the evidence and the source only when they are there', () => {
    const text = (over: Partial<Step>) => reviewMarkdown(review([step(over)])).split('*Step')[1]!
    expect(text({})).toBe(' `s`, text.* P')
    expect(text({ evidence: [], source: {}, reason: '' })).toBe(' `s`, text.* P')
    expect(text({ evidence: [{ ref: 'a`b', path: 'x.md' }] })).toContain("- `a'b` (x.md)")
    expect(text({ source: { prd: 'DEC-1', onePager: 'x' } })).toContain(
      '**Source:** prd DEC-1, onePager x',
    )
  })
})
