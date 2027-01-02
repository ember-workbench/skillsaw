// Rules that are true for each input. fast-check makes the inputs, and prints the seed and the
// smallest input of a failure. `fc.assert` gives a promise: with no `await`, a failure is not a
// failure of its test.
import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { direction, fileHealth, fnHealth, score, type Fn } from '../../src/quality/health'
import { loadSpec, thresholdsFor } from '../../src/quality/spec'

const t = thresholdsFor(loadSpec(), 'typescript', undefined)
const limit = fc.integer({ min: 1, max: 1000 })
const value = fc.integer({ min: 0, max: 5000 })
const functions = fc.array(
  fc.record<Fn>({
    name: fc.string(),
    line: fc.nat(),
    end: fc.nat(),
    floc: fc.nat(500),
    cc: fc.nat(80),
    param: fc.nat(20),
    nest: fc.nat(12),
  }),
  { minLength: 1, maxLength: 20 },
)
/** The health of a file has one decimal. */
const ROUNDING = 0.051

test('a score is from 0 to 100', async () => {
  await fc.assert(
    fc.property(value, limit, (v, l) => {
      expect(score(v, l)).toBeGreaterThanOrEqual(0)
      expect(score(v, l)).toBeLessThanOrEqual(100)
    }),
  )
})

test('a larger value never has a better score', async () => {
  await fc.assert(
    fc.property(value, fc.nat(5000), limit, (v, more, l) => {
      expect(score(v + more, l)).toBeLessThanOrEqual(score(v, l))
    }),
  )
})

test('the health of a file is between its worst and its best function', async () => {
  await fc.assert(
    fc.property(functions, fns => {
      const each = fns.map(fn => fnHealth(fn, t).health)
      expect(fileHealth(fns, t)).toBeGreaterThanOrEqual(Math.min(...each) - ROUNDING)
      expect(fileHealth(fns, t)).toBeLessThanOrEqual(Math.max(...each) + ROUNDING)
    }),
  )
})

test('a change in the other direction has the opposite result', async () => {
  const opposite = { UP: 'DOWN', DOWN: 'UP', SAME: 'SAME', NEW: 'NEW' }
  const health = fc.double({ min: 0, max: 100, noNaN: true })
  await fc.assert(
    fc.property(health, health, (a, b) => {
      expect(direction(b, a)).toBe(opposite[direction(a, b)])
    }),
  )
})
