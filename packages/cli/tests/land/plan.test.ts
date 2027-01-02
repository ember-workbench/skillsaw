import { describe, expect, it } from 'vitest'
import { checksOf } from '../../src/land/land'
import { landState, type LandRun, type PrFacts, type Verdict } from '../../src/land/plan'

const verdict = (over: Partial<Verdict> = {}): Verdict => ({
  result: 'pass',
  by: 'a read-only subagent',
  independent: true,
  checks: [{ command: 'pnpm e2e', result: '14 passed' }],
  head: 'a'.repeat(40),
  change: 'same',
  ...over,
})
const facts = (over: Partial<PrFacts> = {}): PrFacts => ({
  title: 'A change',
  state: 'OPEN',
  draft: false,
  base: 'main',
  head: 'b'.repeat(40),
  review: '',
  mergeable: 'MERGEABLE',
  mergeState: 'CLEAN',
  checks: [{ name: 'test', state: 'pass' }],
  change: 'same',
  move: [],
  ...over,
})
const run = (over: Partial<LandRun> = {}): LandRun => ({
  version: 1,
  trunk: 'main',
  method: 'squash',
  needsChecks: true,
  prs: [
    { pr: 11, branch: 'model', below: 'x' },
    { pr: 12, branch: 'api', below: 'y' },
  ],
  verdicts: { 11: verdict(), 12: verdict() },
  ...over,
})
const first = (f: Partial<PrFacts>, v: Partial<Verdict> | null = {}) => {
  const verdicts = { ...(v ? { 11: verdict(v) } : {}), 12: verdict() }
  const s = landState(run({ verdicts }), [facts(f), facts()])
  return { action: s.action, state: s.rows[0]!.state, why: s.rows[0]!.reasons.join('; ') }
}

describe('landState', () => {
  it('merges the lowest pull request, and only the head that it read', () => {
    const s = landState(run(), [facts(), facts()])
    expect(s).toMatchObject({ action: 'merge', pr: 11 })
    expect(s.commands).toEqual([`gh pr merge 11 --squash --match-head-commit ${'b'.repeat(40)}`])
  })

  it('goes up the stack after a merge, and is done after the last one', () => {
    const merged = facts({ state: 'MERGED', change: '' })
    expect(landState(run(), [merged, facts()])).toMatchObject({ action: 'merge', pr: 12 })
    expect(landState(run(), [merged, merged])).toMatchObject({ action: 'done', commands: [] })
  })

  it('never merges an upper pull request while a lower one is blocked', () => {
    const s = landState(run(), [facts({ draft: true }), facts()])
    expect(s).toMatchObject({ action: 'stop', pr: 11, commands: [] })
    expect(s.rows[1]!.state).toBe('ready')
  })

  it('stops for what a person or a fix must change', () => {
    const cases: [Partial<PrFacts>, RegExp][] = [
      [{ state: 'CLOSED' }, /closed/],
      [{ draft: true }, /draft/],
      [{ review: 'CHANGES_REQUESTED' }, /asks for changes/],
      [{ review: 'REVIEW_REQUIRED' }, /review of a person/],
      [{ checks: [{ name: 'lint', state: 'fail' }] }, /failed checks: lint/],
      [{ mergeState: 'BLOCKED' }, /a rule of the branch/],
      [{ mergeable: 'CONFLICTING' }, /conflict/],
    ]
    for (const [f, why] of cases) {
      const s = first(f)
      expect([s.action, s.state], s.why).toEqual(['stop', 'blocked'])
      expect(s.why).toMatch(why)
    }
  })

  it('asks for a verifier with no verdict, and when the change is different', () => {
    expect(first({}, null)).toMatchObject({ action: 'verify', state: 'waiting' })
    expect(first({ change: 'new' })).toMatchObject({ action: 'verify' })
    // A fail verdict of an old change does not stop the new one.
    expect(first({ change: 'new' }, { result: 'fail' })).toMatchObject({ action: 'verify' })
  })

  it('stops for a fail verdict, and for a verdict of the author that no person accepted', () => {
    expect(first({}, { result: 'fail' })).toMatchObject({ action: 'stop' })
    expect(first({}, { independent: false }).why).toMatch(/also wrote the code/)
    expect(first({}, { independent: false, acceptedBy: 'Dana' })).toMatchObject({ action: 'merge' })
  })

  it('waits for a check, for the first check and for GitHub', () => {
    expect(first({ checks: [{ name: 'e2e', state: 'wait' }] })).toMatchObject({
      action: 'wait',
      why: 'checks that run: e2e',
    })
    expect(first({ checks: [] })).toMatchObject({
      action: 'wait',
      why: 'no check ran on this head',
    })
    expect(first({ mergeable: 'UNKNOWN' })).toMatchObject({ action: 'wait', state: 'waiting' })
    const noCi = landState(run({ needsChecks: false }), [facts({ checks: [] }), facts()])
    expect(noCi.action).toBe('merge')
  })

  it('moves a branch before it asks for a verifier or waits', () => {
    const move = ['gh pr edit 11 --base main']
    const s = landState(run({ verdicts: {} }), [facts({ move, checks: [] }), facts()])
    expect(s).toMatchObject({ action: 'move', commands: move })
  })
})

describe('checksOf', () => {
  it('reads check runs and commit statuses', () => {
    expect(
      checksOf([
        { name: 'a', status: 'COMPLETED', conclusion: 'SUCCESS' },
        { name: 'b', status: 'COMPLETED', conclusion: 'SKIPPED' },
        { name: 'c', status: 'COMPLETED', conclusion: 'TIMED_OUT' },
        { name: 'd', status: 'IN_PROGRESS' },
        { context: 'ci/x', state: 'SUCCESS' },
        { context: 'ci/y', state: 'PENDING' },
        { context: 'ci/z', state: 'ERROR' },
      ]).map(c => c.state),
    ).toEqual(['pass', 'pass', 'fail', 'wait', 'pass', 'wait', 'fail'])
  })

  it('counts only the last run of a check that ran again', () => {
    const at = (startedAt: string, conclusion: string) => ({
      workflowName: 'CI',
      name: 'test',
      status: 'COMPLETED',
      conclusion,
      startedAt,
    })
    expect(checksOf([at('2', 'SUCCESS'), at('1', 'FAILURE')])).toEqual([
      { name: 'test', state: 'pass' },
    ])
  })
})
