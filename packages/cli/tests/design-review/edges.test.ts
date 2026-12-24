import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildReview } from '../../src/design-review/build'
import { checkReview } from '../../src/design-review/check'
import type { Review, Step } from '../../src/design-review/core'
import { newReview } from '../../src/design-review/new'
import { makeRepo, plan, sample, writeSample } from './helpers'

/** The sample with other values in its first step. */
const withStep = (over: Partial<Step>): Review => {
  const review = sample()
  review.steps[0] = { ...review.steps[0]!, ...over }
  return review
}

describe('the build of a review with an unusual review.json', () => {
  it('keeps a stage file that is in stages/ itself', () => {
    const root = makeRepo()
    const variants = [
      { key: 'now', label: 'Now', stage: { kind: 'mockup' as const, src: 'stages/mine.html' } },
    ]
    const dir = writeSample(root, withStep({ variants }))
    mkdirSync(join(dir, 'stages'))
    writeFileSync(join(dir, 'stages/mine.html'), '<p>Mine</p>')
    writeFileSync(join(dir, 'stages/old-now.html'), '<p>Old</p>')
    expect(() => buildReview(root, dir)).toThrow(
      'the stage file stages/mine.html is in stages/, which the build writes; move it',
    )
    expect(readFileSync(join(dir, 'stages/mine.html'), 'utf8')).toBe('<p>Mine</p>')
    expect(checkReview(root, dir).errors).toContain(
      'shelf/now: the stage file stages/mine.html is in stages/, which the build writes; move it',
    )
  })

  it('writes no stage copy outside stages/', () => {
    const root = makeRepo()
    const outside = join(root, 'docs/x-now.html')
    const dir = writeSample(root, withStep({ id: '../../../x' }))
    expect(() => buildReview(root, dir)).toThrow(
      'the step id "../../../x" must be lower case words with hyphens',
    )
    expect(existsSync(outside)).toBe(false)
    const stage = { kind: 'mockup' as const, src: '../../../mock/a.html' }
    writeSample(root, withStep({ variants: [{ key: 'a/../../../../x', label: 'X', stage }] }))
    expect(() => buildReview(root, dir)).toThrow(
      'shelf: the variant key "a/../../../../x" must have no slash',
    )
  })

  it('checks and builds a step with no list of variants', () => {
    const root = makeRepo()
    const review = sample()
    delete (review.steps[1] as Partial<Step>).variants
    const dir = writeSample(root, review)
    buildReview(root, dir)
    expect(checkReview(root, dir).errors).toEqual([])
    delete (review.steps[0] as Partial<Step>).variants
    writeSample(root, review)
    expect(checkReview(root, dir).errors).toContain('shelf: a compare step needs 1 to 4 variants')
  })
})

describe('the check of a review', () => {
  it('names the list of review.json that is not a list', () => {
    const root = makeRepo()
    const dir = writeSample(root, sample({ steps: {} as Step[] }))
    expect(() => checkReview(root, dir)).toThrow('review.json: steps must be a list')
  })

  it('counts the last line of a file with no newline at its end', () => {
    const root = makeRepo()
    writeFileSync(join(root, 'src/app.ts'), 'one\ntwo')
    const errors = (ref: string) => {
      const dir = writeSample(root, withStep({ evidence: [{ ref }] }))
      buildReview(root, dir)
      return checkReview(root, dir).errors
    }
    expect(errors('src/app.ts:2')).toEqual([])
    expect(errors('src/app.ts:3')).toEqual(['shelf: src/app.ts:3: the file has 2 lines'])
  })

  it('finds a verdict set that is not there, also when its name is constructor', () => {
    const root = makeRepo()
    const dir = writeSample(root, withStep({ verdicts: 'constructor' }))
    expect(checkReview(root, dir).errors).toContain(
      'shelf: the verdict set "constructor" is not there',
    )
  })
})

describe('review new', () => {
  it('leaves no folder when a mock-up of the one-pager is missing, so that it can run again', () => {
    const root = makeRepo()
    plan(root)
    const mock = join(root, 'docs/one-pagers/2026-12-01-shelf/ui/grid.html')
    const text = readFileSync(mock, 'utf8')
    rmSync(mock)
    const make = () =>
      newReview(root, {
        slug: 'layout',
        title: 'Shelf layout',
        owner: 'Sam',
        date: '2026-12-02',
        fromOnePager: 'docs/one-pagers/2026-12-01-shelf',
      })
    expect(make).toThrow('ui/grid.html is missing')
    expect(existsSync(join(root, 'docs/design-reviews/2026-12-02-layout'))).toBe(false)
    writeFileSync(mock, text)
    expect(existsSync(make())).toBe(true)
  })
})
