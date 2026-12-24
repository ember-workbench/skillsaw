import { symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { measure } from '../../src/quality/measure'
import { fakeRun, pyRepo } from './helpers'

describe('a measurement of an unusual repo', () => {
  it('has no warning about the work tree for a link to a file that is not there', () => {
    const root = pyRepo()
    symlinkSync('no-such-file.py', join(root, 'link.py'))
    expect(measure(root, { run: fakeRun(root) }).warnings).toEqual([])
  })
})
