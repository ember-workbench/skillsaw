import { describe, expect, it } from 'vitest'
import { parseSteps } from '../../src/walkthrough/steps'

const file = (steps: unknown[], more: object = {}) =>
  JSON.stringify({ audience: 'both', steps, ...more })
const step = (more: object = {}) => ({
  id: 'sign-in',
  title: 'Sign in',
  actions: [{ goto: '/login' }],
  ...more,
})
const problems = (text: string): string => {
  try {
    parseSteps(text)
  } catch (e) {
    return (e as Error).message
  }
  return ''
}

describe('parseSteps', () => {
  it('reads a steps file and gives each absent key its default', () => {
    const f = parseSteps(
      file([
        step({
          actions: [
            { goto: '/login' },
            { fill: { label: 'Email' }, value: 'qa@example.com' },
            { fill: { label: 'Password' }, value: { env: 'WT_PASSWORD' } },
            { press: 'Enter' },
            { waitFor: { text: 'Welcome' } },
          ],
          after: [{ click: { role: 'button', name: 'Sign in' } }],
          highlight: { role: 'button', name: 'Sign in' },
          expected: 'The dashboard shows.',
        }),
      ]),
    )
    expect(f.audience).toBe('both')
    expect(f.phone).toBe(false)
    expect(f.allowOrigins).toEqual([])
    const s = f.steps[0]!
    expect(s.actions.map(a => a.kind)).toEqual(['goto', 'fill', 'fill', 'press', 'waitFor'])
    expect(s.actions[0]).toMatchObject({ kind: 'goto', url: '/login' })
    expect(s.actions[2]).toMatchObject({
      target: { label: 'Password' },
      value: { env: 'WT_PASSWORD' },
    })
    expect(s.after[0]).toMatchObject({ kind: 'click', target: { role: 'button', name: 'Sign in' } })
    expect(s.highlight).toEqual({ role: 'button', name: 'Sign in' })
    expect(s.help).toBe('')
  })

  it('refuses text that is not JSON', () => {
    expect(problems('{')).toMatch(/steps\.json is not valid JSON/)
  })

  it('gives one line for each problem, with the place of the problem', () => {
    const msg = problems(
      file(
        [
          step({ id: 'Bad Id' }),
          step({
            actions: [{ evaluate: 'x' }, { click: { xpath: '//a' } }, { fill: { label: 'A' } }],
          }),
          step({
            actions: [{ click: { css: 'a' }, hover: { css: 'b' } }, { wait: 99999 }, { click: {} }],
          }),
        ],
        { audience: 'everyone', allowOrigins: ['not a url'] },
      ),
    )
    expect(msg).toMatch(/audience: must be qa, users or both/)
    expect(msg).toMatch(/allowOrigins\[0\]/)
    expect(msg).toMatch(/steps\[0\]\.id: /)
    expect(msg).toMatch(/steps\[2\]\.id: "sign-in" is used two times/)
    expect(msg).toMatch(/steps\[1\]\.actions\[0\]: .*goto, click, fill/)
    expect(msg).toMatch(
      /steps\[1\]\.actions\[1\]\.click: .*role, label, text, placeholder, testId, css/,
    )
    expect(msg).toMatch(/steps\[1\]\.actions\[2\]\.value: /)
    expect(msg).toMatch(/steps\[2\]\.actions\[0\]: .*one action/)
    expect(msg).toMatch(/steps\[2\]\.actions\[1\]\.wait: /)
    expect(msg).toMatch(/steps\[2\]\.actions\[2\]\.click: /)
  })

  it.each([
    [{ fill: { label: 'Password' }, value: 'hunter2' }, /actions\[0\]\.value: .*"env"/],
    [{ fill: { css: '#api-key' }, value: 'abc' }, /"env"/],
    [{ fill: { label: 'Note' }, value: 'ghp_abcdefghijklmnopqrstuvwxyz0123456789' }, /"env"/],
    [{ goto: 'https://joe:pw@example.com/' }, /actions\[0\]\.goto: .*secret/],
    [{ goto: '/reset?token=abc123' }, /secret/],
  ])('refuses a secret as a literal value: %j', (action, pattern) => {
    expect(problems(file([step({ actions: [action] })]))).toMatch(pattern)
  })

  it('refuses an env name that is not a variable name', () => {
    expect(
      problems(
        file([step({ actions: [{ fill: { label: 'Password' }, value: { env: 'my pw' } }] })]),
      ),
    ).toMatch(/value: /)
  })

  it('reads the position of a scroll, the state of a waitFor, the settle and the second result', () => {
    const s = parseSteps(
      file([
        step({
          actions: [
            { scroll: { text: 'Chart' }, block: 'start' },
            { scroll: { text: 'Chart' } },
            { waitFor: { text: 'Saving' }, state: 'hidden' },
            { waitFor: { role: 'button', name: 'Save' }, state: 'enabled' },
          ],
          after: [{ click: { text: 'Go' } }],
          settle: 'animations',
          expected: 'The form shows.',
          expectedAfter: 'The list shows.',
        }),
        step({ id: 'two', settle: 400 }),
        step({ id: 'three', settle: 0 }),
        step({ id: 'four' }),
      ]),
    ).steps
    expect(s[0]!.actions.map(a => a.block ?? a.state)).toEqual([
      'start',
      undefined,
      'hidden',
      'enabled',
    ])
    expect(s[0]).toMatchObject({ settle: 'animations', expectedAfter: 'The list shows.' })
    expect(s[1]).toMatchObject({ settle: 400, expectedAfter: '' })
    // 0 turns the wait off for the step. No value: the capture uses the default of the profile.
    expect(s[2]!.settle).toBe(0)
    expect(s[3]!.settle).toBeUndefined()
  })

  it('refuses a bad position, state or settle, and a second result with no `after`', () => {
    const msg = problems(
      file([
        step({
          actions: [
            { scroll: { text: 'A' }, block: 'top' },
            { waitFor: { text: 'A' }, state: 'gone' },
            { click: { text: 'A' }, state: 'hidden' },
          ],
          settle: 'forever',
          expectedAfter: 'The list shows.',
        }),
        step({ id: 'two', settle: 99999 }),
      ]),
    )
    expect(msg).toMatch(/actions\[0\]\.block: .*start, center, end/)
    expect(msg).toMatch(/actions\[1\]\.state: .*visible, hidden, enabled, disabled/)
    expect(msg).toMatch(/actions\[2\]: .*not known: state/)
    expect(msg).toMatch(/steps\[0\]\.settle: .*"animations"/)
    expect(msg).toMatch(/steps\[0\]\.expectedAfter: .*after/)
    expect(msg).toMatch(/steps\[1\]\.settle: /)
  })

  it('accepts an empty list of steps, for a new page', () => {
    expect(parseSteps(file([])).steps).toEqual([])
  })

  it('has no flows by default', () => {
    expect(parseSteps(file([step()])).flows).toEqual([])
  })

  it('reads the flows of a tour and the flow of each step', () => {
    const f = parseSteps(
      file([step({ flow: 'hold' }), step({ id: 'check', flow: 'checkin' })], {
        flows: [
          { id: 'hold', title: 'Place a hold', text: 'Reserve a title.' },
          { id: 'checkin', title: 'Check in' },
        ],
      }),
    )
    expect(f.flows).toEqual([
      { id: 'hold', title: 'Place a hold', text: 'Reserve a title.' },
      { id: 'checkin', title: 'Check in', text: '' },
    ])
    expect(f.steps.map(s => s.flow)).toEqual(['hold', 'checkin'])
  })

  it('refuses bad flows, a step with no flow, a flow that is not known and an empty flow', () => {
    const msg = problems(
      file([step({ flow: 'hold' }), step({ id: 'two' }), step({ id: 'three', flow: 'gone' })], {
        flows: [
          { id: 'hold', title: 'Place a hold' },
          { id: 'hold', title: 'Again' },
          { id: 'Bad Id', title: 'Bad' },
          { id: 'empty', title: '' },
          { id: 'extra', title: 'Extra', color: 'red' },
        ],
      }),
    )
    expect(msg).toMatch(/flows\[1\]\.id: "hold" is used two times/)
    expect(msg).toMatch(/flows\[2\]\.id: /)
    expect(msg).toMatch(/flows\[3\]\.title: must be text/)
    expect(msg).toMatch(/flows\[4\]: has a key that is not known: color/)
    expect(msg).toMatch(/steps\[1\]\.flow: .*each step needs one/)
    expect(msg).toMatch(/steps\[2\]\.flow: "gone" is not in `flows`/)
    expect(msg).toMatch(/flows\[3\]: "empty" has no steps/)
    expect(problems(file([step({ flow: 'hold' })]))).toMatch(/steps\[0\]\.flow: .*no `flows`/)
    expect(problems(file([step()], { flows: 'hold' }))).toMatch(/flows: must be a list/)
  })

  it('accepts a flow with no steps when the file has no steps yet, as after `new`', () => {
    const f = parseSteps(file([], { flows: [{ id: 'main', title: 'Main' }] }))
    expect(f.flows).toEqual([{ id: 'main', title: 'Main', text: '' }])
    expect(f.steps).toEqual([])
  })
})
