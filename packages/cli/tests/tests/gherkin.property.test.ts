// Rules that are true for each input. fast-check makes the inputs, and prints the seed and the
// smallest input of a failure. `fc.assert` gives a promise: with no `await`, a failure is not a
// failure of its test.
import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { scenarioNames, stepPattern } from '../../src/tests/gherkin'

test('a step with no parameter and no optional text matches only itself', async () => {
  const plain = fc.stringMatching(/^[^{}()\r\n]+$/)
  await fc.assert(
    fc.property(plain, plain, (step, other) => {
      expect(stepPattern(step).test(step)).toBe(true)
      expect(stepPattern(step).test(other)).toBe(step === other)
    }),
  )
})

test('{int} matches each integer', async () => {
  await fc.assert(
    fc.property(fc.integer(), n => {
      expect(stepPattern('I hold {int} titles').test(`I hold ${n} titles`)).toBe(true)
    }),
  )
})

test('{string} matches each text in quotes, with its quotes and backslashes escaped', async () => {
  const quote = fc.constantFrom('"', "'")
  await fc.assert(
    fc.property(quote, fc.string(), (q, text) => {
      const escaped = text.replace(/["'\\]/g, '\\$&')
      expect(stepPattern('say {string} now').test(`say ${q}${escaped}${q} now`)).toBe(true)
    }),
  )
})

test('the name of each scenario comes back', async () => {
  const name = fc.stringMatching(/^[^\s](?:[^\r\n\u2028\u2029]*[^\s])?$/)
  await fc.assert(
    fc.property(fc.array(name, { maxLength: 6 }), names => {
      const feature = ['Feature: Holds', ...names.map(n => `  Scenario: ${n}`)].join('\n')
      expect(scenarioNames(feature)).toEqual(names)
    }),
  )
})
