import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { parseRef } from '../../src/tests/ref'

test('the path and the name of a ref come back', async () => {
  const folder = fc.stringMatching(/^[\w-][\w.-]{0,11}$/)
  const name = fc.string({ minLength: 1 }).filter(s => s.trim() !== '')
  await fc.assert(
    fc.property(fc.array(folder, { minLength: 1, maxLength: 4 }), name, (folders, test) => {
      const path = folders.join('/')
      expect(parseRef(`${path}#${test}`)).toEqual({ path, name: test.trim() })
    }),
  )
})
