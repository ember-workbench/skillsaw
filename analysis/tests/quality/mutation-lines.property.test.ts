import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { mutationLines } from '../../src/quality/mutation/lines'
import type { Survivor } from '../../src/quality/mutation/mutate'

const from = (first: number, last: number) =>
  Array.from({ length: last - first + 1 }, (_, i) => first + i)

/** The line numbers in a text such as `2-5, 9`. */
const numbersIn = (text: string) =>
  text.split(', ').flatMap(range => {
    const [first, last = first] = range.split('-').map(Number)
    return from(first!, last!)
  })

const span = fc.record({
  file: fc.constantFrom('a.ts', 'b.ts'),
  line: fc.integer({ min: 1, max: 60 }),
  more: fc.nat(6),
})

test('the text of each file has each line that no test runs, one time and in order', async () => {
  await fc.assert(
    fc.property(fc.array(span, { minLength: 1, maxLength: 15 }), spans => {
      // `mutate` gives the survivors in this order.
      const survivors = spans
        .map(({ file, line, more }): Survivor => {
          return { file, line, endLine: line + more, tested: false, mutator: '', from: '', to: '' }
        })
        .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
      const files = [...new Set(survivors.map(s => s.file))]
      const counts = { seen: 0, survived: 0, noCoverage: survivors.length }
      const rest = { untested: [], notChecked: [], notes: [] }
      const text = mutationLines({ schema: 1, base: 'main', files, counts, survivors, ...rest })

      for (const file of files) {
        const own = survivors.filter(s => s.file === file)
        const expected = new Set(own.flatMap(s => from(s.line, s.endLine)))
        const line = text.find(l => l.startsWith(`  ${file}: `))!
        expect(numbersIn(line.slice(`  ${file}: `.length))).toEqual(
          [...expected].sort((a, b) => a - b),
        )
      }
    }),
  )
})
