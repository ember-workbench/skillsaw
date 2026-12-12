// The markup of the house style in the page that `prd new` writes: the shared top, the summary
// table, a one-line summary and a fold in each section, and rows with a fold.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse, type Node } from '../../src/core/html'
import { OPTIONAL_SECTIONS } from '../../src/prd/check-base'
import { newPrd } from '../../src/prd/new'
import { newOnePager } from '../../src/one-pager/one-pager'
import { makeRepo } from './helpers'

const SUMMARY_ROWS = ['Problem', 'Change', 'Scope', 'Top risk', 'Ships as']
// These sections have no fold of their own: the rows or the list are the detail.
// The build writes the fold of #tests from the tests of the criteria.
const NO_FOLD = ['summary', 'customers', 'requirements', 'tests', 'open-questions']

function page(greenfield: boolean, onePager?: string): { root: string; doc: Node } {
  const root = makeRepo()
  if (onePager) newOnePager(root, { slug: 'plan', title: 'Plan', owner: 'J', date: '2026-10-20' })
  const path = newPrd(root, {
    slug: 'sample',
    title: 'Sample PRD',
    owner: 'Joe',
    date: '2026-10-23',
    greenfield,
    onePager,
  })
  return { root, doc: parse(readFileSync(path, 'utf8')) }
}

const summaryOf = (d: Node): string =>
  d
    .elements()
    .find(e => e.tag === 'summary')!
    .text()
    .trim()
const directFolds = (n: Node): Node[] =>
  n.elements().filter(e => e.tag === 'details' && e.classes().has('more'))

describe.each([false, true])('prd new template (greenfield: %s)', greenfield => {
  const { doc } = page(greenfield)
  const sections = doc.findAll('section').filter(s => s.attrs.id)

  it('starts with the shared top: the TL;DR lead beside a picture', () => {
    const tldr = doc.findAll('header')[0]!.findAll('div', 'tldr')[0]!
    expect(tldr.findAll('p', 'lead')).toHaveLength(1)
    expect(tldr.findAll('img', 'shot')).toHaveLength(1)
  })

  it('gives the summary a table with the five rows', () => {
    const summary = sections.find(s => s.attrs.id === 'summary')!
    const rows = summary
      .findAll('table', 'sum')[0]!
      .findAll('th')
      .map(th => th.text().trim())
    expect(rows).toEqual(SUMMARY_ROWS)
  })

  it('starts each section with an h2, then a one-line summary', () => {
    for (const s of sections) {
      const [h2, p] = s.elements()
      expect(h2?.tag, s.attrs.id).toBe('h2')
      expect(p?.tag, s.attrs.id).toBe('p')
    }
  })

  it('puts the detail of each section in a fold whose summary names its content', () => {
    for (const s of sections.filter(s => !NO_FOLD.includes(s.attrs.id!)))
      expect(directFolds(s).length, s.attrs.id).toBeGreaterThan(0)
    for (const d of doc.findAll('details', 'more')) {
      expect(summaryOf(d)).toMatch(/^Show /)
      expect(d.elements().filter(e => e.classes().has('more-body'))).toHaveLength(1)
    }
  })

  it('makes each requirement, work item, future item and decision a row with a fold', () => {
    for (const cls of ['req', 'work', 'future', 'decision']) {
      const rows = doc.findAll('article', cls)
      expect(rows.length, cls).toBeGreaterThan(0)
      for (const row of rows) {
        expect(row.elements()[0]?.tag, row.attrs.id).toBe('h3')
        const folds = directFolds(row)
        expect(folds, row.attrs.id).toHaveLength(1)
        expect(summaryOf(folds[0]!)).toBe(cls === 'decision' ? 'Show the options' : 'Show more')
      }
    }
    for (const req of doc.findAll('article', 'req'))
      expect(directFolds(req)[0]!.findAll('ul', 'ac')).toHaveLength(1)
    for (const dec of doc.findAll('article', 'decision'))
      expect(directFolds(dec)[0]!.findAll('table', 'options')).toHaveLength(1)
  })

  it('keeps the optional sections, each with a note that the agent can delete it', () => {
    const optional = OPTIONAL_SECTIONS.filter(id => !(greenfield && id === 'current-state'))
    for (const id of optional) {
      const s = sections.find(x => x.attrs.id === id)
      expect(s, id).toBeDefined()
      expect(s!.elements()[1]!.text(), id).toMatch(/optional.*delete/i)
    }
  })

  it('closes the fold of the interview record', () => {
    const interview = sections.find(s => s.attrs.id === 'interview')!
    const [fold] = directFolds(interview)
    expect(fold!.attrs.open).toBeUndefined()
    expect(fold!.findAll('table', 'interview')).toHaveLength(1)
  })
})

describe('prd new summary link', () => {
  it('links up to the one-pager as a chip', () => {
    const { doc } = page(false, 'docs/one-pagers/2026-10-20-plan')
    const summary = doc.findAll('section').find(s => s.attrs.id === 'summary')!
    const chip = summary.findAll('a', 'chip')[0]!
    expect(chip.attrs.href).toBe('../../one-pagers/2026-10-20-plan/index.html')
    expect(chip.text()).toBe('One-pager: Plan')
  })

  it('has no chip and no placeholder for it when there is no one-pager', () => {
    const { doc } = page(false)
    const summary = doc.findAll('section').find(s => s.attrs.id === 'summary')!
    expect(summary.findAll('a', 'chip')).toHaveLength(0)
    expect(summary.text()).not.toContain('ONE_PAGER')
  })
})
