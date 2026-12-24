import { describe, expect, it } from 'vitest'
import { changeHealth, direction, fileHealth, fnHealth, score } from '../../src/quality/health'
import { loadSpec } from '../../src/quality/spec'

const t = loadSpec().defaults
const fn = (over: object) => ({
  name: 'f',
  line: 1,
  end: 10,
  floc: 10,
  cc: 1,
  param: 1,
  nest: 0,
  ...over,
})

describe('score', () => {
  it('is 100 at half of the limit, 50 at the limit and 0 at two times the limit', () => {
    expect(score(5, 10)).toBe(100)
    expect(score(10, 10)).toBe(50)
    expect(score(15, 10)).toBe(25)
    expect(score(20, 10)).toBe(0)
    expect(score(99, 10)).toBe(0)
    expect(score(7.5, 10)).toBe(75)
  })
})

describe('fnHealth', () => {
  it('is the score of the worst metric, with the name of that metric', () => {
    expect(fnHealth(fn({ cc: 12, param: 6 }), t)).toEqual({ health: 40, key: 'cc', value: 12 })
    expect(fnHealth(fn({}), t).health).toBe(100)
  })

  it('gives 100 to a parameter list within its limit, and the usual score above the limit', () => {
    const { param } = t
    expect(fnHealth(fn({ param: param - 1 }), t).health).toBe(100)
    expect(fnHealth(fn({ param }), t).health).toBe(100)
    expect(fnHealth(fn({ param: param + 1 }), t)).toEqual({
      health: score(param + 1, param),
      key: 'param',
      value: param + 1,
    })
    expect(fnHealth(fn({ param: param * 2 }), t).health).toBe(0)
    // The other metrics still lose points before their limit.
    expect(fnHealth(fn({ cc: t.cc, param }), t)).toEqual({ health: 50, key: 'cc', value: t.cc })
    expect(fnHealth(fn({ nest: t.nest }), t).health).toBe(50)
  })

  it('leaves an exempt metric out of the score', () => {
    expect(fnHealth(fn({ cc: 12, param: 10, exempt: ['param'] }), t)).toEqual({
      health: 40,
      key: 'cc',
      value: 12,
    })
    expect(fnHealth(fn({ param: 10, exempt: ['param'] }), t).health).toBe(100)
    expect(fnHealth(fn({ cc: 99, exempt: ['cc', 'floc', 'param', 'nest'] }), t).health).toBe(100)
  })
})

describe('fileHealth', () => {
  it('is the mean of the functions, weighted by code lines', () => {
    expect(fileHealth([fn({ floc: 10 }), fn({ floc: 30, cc: 20 })], t)).toBe(25)
  })
  it('is undefined when the functions were not measured', () => {
    expect(fileHealth(undefined, t)).toBeUndefined()
  })
})

// The intended properties of the formula. The quality notes of 2026-12-02 gave the case: a file
// of 575 code lines went from health 28 to 15 after a split of its worst function, because the
// file length was a cap on the health and the split added lines.
describe('the properties of the health', () => {
  const healthy = Array.from({ length: 8 }, (_, i) => fn({ name: `ok${i}`, floc: 20, cc: 3 }))
  /** `parts` functions that have the code of `whole` between them, plus 3 lines for each new function. */
  const split = (whole: { floc: number; cc: number }, parts: number) =>
    Array.from({ length: parts }, (_, i) =>
      fn({
        name: `part${i}`,
        floc: Math.ceil(whole.floc / parts) + 3,
        cc: Math.ceil((whole.cc + parts - 1) / parts),
      }),
    )
  const inLimits = (f: { floc: number; cc: number }) => f.floc <= t.floc && f.cc <= t.cc

  // The mean has code lines as weights. So the property has one condition: the split does not
  // make the code much longer. Here: the parts have at most 1.5 times the lines of the function.
  const grows = (floc: number, parts: { floc: number }[]) =>
    parts.reduce((sum, p) => sum + p.floc, 0) > 1.5 * floc

  it('does not go down when one function over a limit becomes several functions in the limits', () => {
    for (const cc of [11, 15, 19, 40, 115])
      for (const floc of [20, 51, 80, 200, 400])
        for (const parts of [2, 3, 5, 8, 15]) {
          const after = split({ floc, cc }, parts)
          if (!after.every(inLimits) || grows(floc, after)) continue
          for (const rest of [[], healthy, [fn({ name: 'bad', floc: 90, cc: 30 })]]) {
            const was = fileHealth([...rest, fn({ floc, cc })], t)!
            const now = fileHealth([...rest, ...after], t)!
            expect(now, `cc ${cc}, ${floc} lines, ${parts} parts`).toBeGreaterThanOrEqual(was)
          }
        }
  })

  it('does not go down in a long file: the file length is CQ-LOC, and it is not in the health', () => {
    const long = Array.from({ length: 20 }, (_, i) => fn({ name: `f${i}`, floc: 28, cc: 4 }))
    const was = fileHealth([...long, fn({ floc: 60, cc: 115 })], t)!
    const now = fileHealth([...long, ...split({ floc: 60, cc: 115 }, 15)], t)!
    expect(now).toBeGreaterThan(was)
  })

  it('does not go down when a function comes back inside a limit and nothing else changes', () => {
    for (const key of ['cc', 'floc', 'param', 'nest'] as const)
      for (const over of [1.02, 1.5, 2, 10]) {
        const bad = fn({ [key]: Math.ceil(t[key] * over) + 1 })
        const fixed = fn({ [key]: t[key] })
        const others = [{ fn: fn({ floc: 30, cc: 14 }), t }, ...healthy.map(f => ({ fn: f, t }))]
        expect(fileHealth([bad, ...healthy], t)!).toBeLessThanOrEqual(
          fileHealth([fixed, ...healthy], t)!,
        )
        expect(changeHealth([{ fn: bad, t }, ...others])!).toBeLessThanOrEqual(
          changeHealth([{ fn: fixed, t }, ...others])!,
        )
      }
  })
})

describe('changeHealth', () => {
  it('is the weighted mean of the touched functions, or undefined with none', () => {
    expect(
      changeHealth([
        { fn: fn({ floc: 10 }), t },
        { fn: fn({ floc: 10, cc: 20 }), t },
      ]),
    ).toBe(50)
    expect(changeHealth([])).toBeUndefined()
  })
})

describe('direction', () => {
  it('is UP or DOWN for a change of one point or more', () => {
    expect(direction(70, 71.2)).toBe('UP')
    expect(direction(70, 68.6)).toBe('DOWN')
    expect(direction(70, 70.3)).toBe('SAME')
  })
  it('is NEW for new code: with no score before, there is nothing to compare', () => {
    expect(direction(undefined, 90)).toBe('NEW')
    expect(direction(undefined, 12)).toBe('NEW')
  })
  it('is SAME when nothing was measured', () => {
    expect(direction(80, undefined)).toBe('SAME')
  })
})
